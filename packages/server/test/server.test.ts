// The whole server on this system, the way the desktop app runs it: a music folder is found, its tracks are
// converted into the Foundry folder and listed over HTTP. On Linux "Ночь.wav" and "ночь.wav" are two files and
// must become two tracks; on Windows and macOS they would be one file, so there the second track has another name.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { after, before, describe, it } from 'node:test';
import type { FoundryImportPreview, FoundryImportResult, Playlist, PlaylistFolder, ScanStatus, ServerMessage, Track } from '@skald/shared';
import { startServer, type RunningServer } from '../src/app.ts';
import { caseInsensitiveFs } from '../src/library/paths.ts';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
const MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');
const names = caseInsensitiveFs ? ['Ночь.wav', 'Таверна.wav'] : ['Ночь.wav', 'ночь.wav'];

let dir = '';
let server: RunningServer | null = null;
let base = '';

async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((resolve) => s.close(() => resolve()));
  return port;
}

const get = async <T>(url: string): Promise<T> => {
  const res = await fetch(base + url);
  assert.equal(res.status, 200, `${url} → ${res.status}`);
  return (await res.json()) as T;
};

before(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'skald-server-'));
  const music = path.join(dir, 'Музыка', 'Бордо');
  mkdirSync(music, { recursive: true });
  names.forEach((name, i) => {
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${220 + i * 110}:duration=3`, '-ac', '2', path.join(music, name)]);
  });
  // The album's cover, shared by both tracks.
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x6e9bd8:s=400x400', '-frames:v', '1', path.join(music, 'cover.jpg')]);
  mkdirSync(path.join(dir, 'Foundry'));
  const port = await freePort();
  const configFile = path.join(dir, 'config.json');
  writeFileSync(configFile, JSON.stringify({ port, host: '127.0.0.1', sourceDirs: [path.join(dir, 'Музыка')], foundryDataPath: path.join(dir, 'Foundry'), dataDir: 'data' }));
  const web = path.join(dir, 'web');
  mkdirSync(path.join(web, 'assets'), { recursive: true });
  writeFileSync(path.join(web, 'index.html'), '<!doctype html><script type="module" src="/assets/old.js"></script>');
  writeFileSync(path.join(web, 'assets', 'old.js'), 'export {};');
  server = await startServer({ configFile, baseDir: dir, migrationsDir: MIGRATIONS, webDist: web });
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await server?.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe('the server on this system', () => {
  it('serves a page rebuilt while it runs, and never the page in place of a missing script', async () => {
    const web = path.join(dir, 'web');
    writeFileSync(path.join(web, 'assets', 'new.js'), 'export const built = 2;');
    writeFileSync(path.join(web, 'index.html'), '<!doctype html><script type="module" src="/assets/new.js"></script>');
    const script = await fetch(base + '/assets/new.js');
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type') ?? '', /javascript/);
    assert.equal(await script.text(), 'export const built = 2;');
    const page = await fetch(base + '/');
    assert.match(await page.text(), /new\.js/);
    const screen = await fetch(base + '/library');
    assert.match(screen.headers.get('content-type') ?? '', /text\/html/);
    assert.equal((await fetch(base + '/assets/gone.js')).status, 404);
    assert.equal((await fetch(base + '/api/nothing-here')).status, 404);
  });


  it('finds the music folder, converts every track and lists them', async () => {
    const deadline = Date.now() + 90_000;
    let tracks: Track[] = [];
    for (;;) {
      const scan = await get<ScanStatus>('/api/scan/status');
      tracks = await get<Track[]>('/api/tracks');
      const settled = !scan.scanning && scan.queued === 0 && scan.processing === 0;
      if (settled && tracks.length === names.length && tracks.every((t) => t.cacheStatus === 'ready' || t.cacheStatus === 'error')) break;
      if (Date.now() > deadline) assert.fail(`not done in time: ${JSON.stringify({ scan, tracks: tracks.map((t) => [t.title, t.cacheStatus]) })}`);
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.deepEqual(tracks.map((t) => t.cacheStatus), names.map(() => 'ready'));
    assert.equal(new Set(tracks.map((t) => t.id)).size, names.length, 'each file is its own track');
    assert.deepEqual(tracks.map((t) => path.basename(t.sourcePath)).sort(), [...names].sort());
    assert.ok(tracks.every((t) => t.relDir === 'Бордо' && t.hasPeaks));

    const cache = path.join(dir, 'Foundry', 'skald-cache');
    assert.ok(existsSync(cache));
    const converted = readdirSync(cache, { recursive: true }).map(String).filter((f) => f.endsWith('.ogg'));
    assert.equal(converted.length, names.length, `converted files: ${converted.join(', ')}`);
  });

  it('lets the browser keep built scripts for good, but checks the page, the service worker and the manifest every time', async () => {
    const web = path.join(dir, 'web');
    writeFileSync(path.join(web, 'sw.js'), 'self.addEventListener("fetch", () => {});');
    writeFileSync(path.join(web, 'manifest.webmanifest'), '{}');
    const cache = async (at: string) => (await fetch(base + at)).headers.get('cache-control') ?? '';
    assert.match(await cache('/assets/new.js'), /immutable/);
    for (const at of ['/', '/library', '/sw.js', '/manifest.webmanifest', '/assets/gone.js']) assert.doesNotMatch(await cache(at), /immutable|max-age=[1-9]/, at);
  });

  it('makes one cover thumbnail for the tracks sharing a picture, and a new one once the picture changes', async () => {
    const list = await get<Track[]>('/api/tracks');
    assert.ok(list.length === names.length && list.every((t) => t.hasCover));
    const small = path.join(dir, 'data', 'covers', 'small');
    const thumb = async (id: string) => {
      const res = await fetch(`${base}/api/tracks/${id}/cover?s=96`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') ?? '', /image\/jpeg/);
      return Buffer.from(await res.arrayBuffer());
    };
    const first = await Promise.all(list.map((t) => thumb(t.id)));
    assert.equal(readdirSync(small).length, 1, 'one thumbnail for the whole album');
    assert.ok(first.every((b) => b.equals(first[0]!)));
    const cover = path.join(dir, 'Музыка', 'Бордо', 'cover.jpg');
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0xd86e6e:s=400x400', '-frames:v', '1', cover]);
    const later = new Date(Date.now() + 60_000);
    utimesSync(cover, later, later);
    const changed = await thumb(list[0]!.id);
    assert.equal(readdirSync(small).length, 2, 'the new picture gets its own thumbnail');
    assert.ok(!changed.equals(first[0]!), 'and the console sees the new picture');
  });

  it('sends big answers packed to a browser that can unpack them, and plain to one that cannot', async () => {
    const plain = await fetch(base + '/api/tracks', { headers: { 'accept-encoding': 'identity' } });
    const plainText = await plain.text();
    assert.equal(plain.headers.get('content-encoding'), null);
    assert.ok(plainText.length > 1024, 'the list is big enough to be packed');
    for (const [accept, encoding] of [['gzip, deflate, br', 'br'], ['gzip', 'gzip'], ['br;q=0, gzip', 'gzip']] as const) {
      const res = await fetch(base + '/api/tracks', { headers: { 'accept-encoding': accept } });
      assert.equal(res.headers.get('content-encoding'), encoding, accept);
      assert.match(res.headers.get('vary') ?? '', /accept-encoding/i);
      assert.equal(await res.text(), plainText, 'the same list once unpacked');
    }
    // The console's scripts: the packed copy the build made goes to a browser that takes it.
    const code = `export const lines = [${Array.from({ length: 400 }, (_, i) => `'строка ${i}'`).join(', ')}];`;
    writeFileSync(path.join(dir, 'web', 'assets', 'big.js'), code);
    writeFileSync(path.join(dir, 'web', 'assets', 'big.js.br'), brotliCompressSync(code));
    const packed = await fetch(base + '/assets/big.js', { headers: { 'accept-encoding': 'br' } });
    assert.equal(packed.headers.get('content-encoding'), 'br');
    assert.match(packed.headers.get('content-type') ?? '', /javascript/);
    assert.equal(await packed.text(), code);
    const unpacked = await fetch(base + '/assets/big.js', { headers: { 'accept-encoding': 'identity' } });
    assert.equal(unpacked.headers.get('content-encoding'), null);
    assert.equal(await unpacked.text(), code);
  });

  it('imports a playlist from a connected Foundry and sorts it into a folder', async () => {
    const tracks = await get<Track[]>('/api/tracks');
    const night = tracks.find((t) => t.sourcePath.endsWith(names[0]!))!;
    // A Foundry module that answers the request for the world's playlists.
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as ServerMessage;
      if (msg.type !== 'foundry.playlists.request') return;
      ws.send(JSON.stringify({ type: 'foundry.playlists', requestId: msg.requestId, playlists: [
        { id: 'pl1', name: 'Ночь в Бордо', folder: ['Бордо'], sort: 0, mode: 0, channel: 'music', fade: null,
          sounds: [{ name: 'Ночь', path: `worlds/bordo/music/${encodeURIComponent(names[0]!)}`, repeat: true, volume: 0.5 }, { name: 'Нет', path: 'nowhere.ogg', repeat: true, volume: 0.5 }] },
      ] }));
    };
    ws.send(JSON.stringify({ type: 'hello', role: 'foundry', clientName: 'Foundry: GM' }));
    ws.send(JSON.stringify({ type: 'foundry.status', world: 'Бордо', user: 'GM', version: '14' }));
    try {
      let preview: FoundryImportPreview | null = null;
      for (let i = 0; i < 20 && !preview; i++) {
        const res = await fetch(base + '/api/foundry/playlists');
        if (res.status === 200) preview = (await res.json()) as FoundryImportPreview;
        else await new Promise((r) => setTimeout(r, 100));
      }
      assert.ok(preview, 'the import sees the connected Foundry');
      assert.equal(preview.world, 'Бордо');
      assert.deepEqual(preview.playlists[0]!.sounds.map((x) => [x.trackId, x.how]), [[night.id, 'file'], [null, null]]);

      const res = await fetch(base + '/api/foundry/playlists/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: ['pl1'] }) });
      const result = (await res.json()) as FoundryImportResult;
      assert.deepEqual(result.created.map((c) => [c.name, c.tracks, c.missing]), [['Ночь в Бордо', 1, 1]]);
      const folders = await get<PlaylistFolder[]>('/api/playlist-folders');
      const made = (await get<Playlist[]>('/api/playlists')).find((p) => p.id === result.created[0]!.id)!;
      assert.deepEqual([made.trackIds, made.mode, made.folderId], [[night.id], 'manual', folders.find((f) => f.name === 'Бордо')?.id]);

      // Into a folder inside «Бордо»; a fourth level is refused; the inner folder goes and the playlist moves up.
      const patch = (url: string, body: unknown, method = 'PATCH') => fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const bordo = folders.find((f) => f.name === 'Бордо')!;
      const created = (await (await patch('/api/playlist-folders', { name: 'Ваншоты', parentId: bordo.id }, 'POST')).json()) as PlaylistFolder;
      assert.equal(created.parentId, bordo.id);
      const third = (await (await patch('/api/playlist-folders', { name: 'Лес', parentId: created.id }, 'POST')).json()) as PlaylistFolder;
      const tooDeep = await patch('/api/playlist-folders', { name: 'Глубже', parentId: third.id }, 'POST');
      assert.equal(tooDeep.status, 400);
      assert.match(((await tooDeep.json()) as { error: string }).error, /трёх уровней/);
      assert.equal((await patch(`/api/playlist-folders/${bordo.id}`, { parentId: third.id })).status, 400);
      assert.equal((await patch(`/api/playlist-folders/${third.id}`, { parentId: null, name: 'Лес у Бордо' })).status, 200);
      assert.deepEqual((await get<PlaylistFolder[]>('/api/playlist-folders')).filter((f) => f.id === third.id).map((f) => [f.name, f.parentId]), [['Лес у Бордо', null]]);
      assert.equal((await patch(`/api/playlists/${made.id}`, { folderId: created.id })).status, 200);
      assert.equal((await patch(`/api/playlists/${made.id}`, { folderId: 99999 })).status, 400);
      const backup = await get<unknown>('/api/library/export');
      assert.equal((await fetch(base + `/api/playlist-folders/${created.id}`, { method: 'DELETE' })).status, 200);
      const after = (await get<Playlist[]>('/api/playlists')).find((p) => p.id === made.id)!;
      assert.equal(after.folderId, bordo.id);

      // A backup puts the playlist back into the same folders, one inside the other.
      assert.ok((await fetch(base + `/api/playlists/${made.id}`, { method: 'DELETE' })).ok);
      assert.ok((await patch('/api/library/import', backup, 'POST')).ok);
      const back = (await get<Playlist[]>('/api/playlists')).find((p) => p.name === 'Ночь в Бордо')!;
      const now = await get<PlaylistFolder[]>('/api/playlist-folders');
      const backIn = now.find((f) => f.id === back.folderId);
      assert.deepEqual([backIn?.name, now.find((f) => f.id === backIn?.parentId)?.name, back.trackIds, back.mode], ['Ваншоты', 'Бордо', [night.id], 'manual']);
    } finally {
      ws.close();
    }
  });
});
