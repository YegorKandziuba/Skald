// The whole server on this system, the way the desktop app runs it: a music folder is found, its tracks are
// converted into the Foundry folder and listed over HTTP. On Linux "Ночь.wav" and "ночь.wav" are two files and
// must become two tracks; on Windows and macOS they would be one file, so there the second track has another name.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { after, before, describe, it } from 'node:test';
import type { Board, FoundryImportPreview, FoundryImportResult, Pad, Playlist, PlaylistFolder, PoolPadConfig, ScanStatus, ServerInfo, ServerMessage, Tag, TagCategory, Track } from '@skald/shared';
import { startServer, VERSION, type RunningServer } from '../src/app.ts';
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
  // Foundry with an older Skald module, and the module the "app" carries.
  mkdirSync(path.join(dir, 'Foundry', 'modules', 'skald', 'scripts'), { recursive: true });
  writeFileSync(path.join(dir, 'Foundry', 'modules', 'skald', 'module.json'), JSON.stringify({ id: 'skald', version: '0.15.2' }));
  writeFileSync(path.join(dir, 'Foundry', 'modules', 'skald', 'scripts', 'main.js'), '// 0.15.2');
  writeFileSync(path.join(dir, 'Foundry', 'modules', 'skald', 'scripts', 'main.js.map'), '{}');
  mkdirSync(path.join(dir, 'app-module', 'scripts'), { recursive: true });
  mkdirSync(path.join(dir, 'app-module', 'lang'));
  writeFileSync(path.join(dir, 'app-module', 'module.json'), JSON.stringify({ id: 'skald', version: VERSION }));
  writeFileSync(path.join(dir, 'app-module', 'scripts', 'main.js'), `// ${VERSION}`);
  writeFileSync(path.join(dir, 'app-module', 'lang', 'en.json'), '{}');
  const port = await freePort();
  const configFile = path.join(dir, 'config.json');
  writeFileSync(configFile, JSON.stringify({ port, host: '127.0.0.1', sourceDirs: [path.join(dir, 'Музыка')], foundryDataPath: path.join(dir, 'Foundry'), dataDir: 'data' }));
  const web = path.join(dir, 'web');
  mkdirSync(path.join(web, 'assets'), { recursive: true });
  writeFileSync(path.join(web, 'index.html'), '<!doctype html><script type="module" src="/assets/old.js"></script>');
  writeFileSync(path.join(web, 'assets', 'old.js'), 'export {};');
  server = await startServer({ configFile, baseDir: dir, migrationsDir: MIGRATIONS, webDist: web, moduleDir: path.join(dir, 'app-module') });
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await server?.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe('the Skald module in Foundry', () => {
  it('compares the module in Foundry on this computer with the app’s, puts the app’s there, and hears the version a connected module reports', async () => {
    const modDir = path.join(dir, 'Foundry', 'modules', 'skald');
    const before = await get<ServerInfo>('/api/info');
    assert.deepEqual(before.foundryModule, { bundled: VERSION, installed: '0.15.2', dir: modDir });

    const res = await fetch(base + '/api/foundry/module/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.deepEqual(await res.json(), { version: VERSION });
    assert.equal(readFileSync(path.join(modDir, 'scripts', 'main.js'), 'utf8'), `// ${VERSION}`);
    assert.ok(existsSync(path.join(modDir, 'lang', 'en.json')));
    // Nothing else is removed, and no temporary file stays behind.
    assert.ok(existsSync(path.join(modDir, 'scripts', 'main.js.map')));
    assert.deepEqual(readdirSync(modDir, { recursive: true }).map(String).filter((f) => f.endsWith('.skald-new')), []);
    assert.equal((await get<ServerInfo>('/api/info')).foundryModule?.installed, VERSION);

    // A module from 0.15.4 on tells its own version along with Foundry's.
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const console_ = new WebSocket(base.replace('http', 'ws') + '/ws');
    await new Promise((resolve, reject) => { console_.onopen = resolve; console_.onerror = reject; });
    try {
      const heard = new Promise<ServerMessage>((resolve) => {
        console_.onmessage = (ev) => {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          if (msg.type === 'foundry.link' && msg.link.connected) resolve(msg);
        };
      });
      console_.send(JSON.stringify({ type: 'hello', role: 'console', clientName: 'test' }));
      ws.send(JSON.stringify({ type: 'hello', role: 'foundry', clientName: 'Foundry: GM' }));
      ws.send(JSON.stringify({ type: 'foundry.status', world: 'Бордо', user: 'GM', version: '14', module: '0.15.3' }));
      const msg = await heard;
      assert.equal(msg.type === 'foundry.link' && msg.link.module, '0.15.3');
    } finally {
      ws.close();
      console_.close();
    }
  });

  it('plays rooms and whispers only through a module that keeps them to their players, and tells it who is where', async () => {
    const open = async () => {
      const s = new WebSocket(base.replace('http', 'ws') + '/ws');
      await new Promise((resolve, reject) => { s.onopen = resolve; s.onerror = reject; });
      const got: ServerMessage[] = [];
      s.onmessage = (ev) => got.push(JSON.parse(String(ev.data)) as ServerMessage);
      const next = async <T extends ServerMessage>(test: (m: ServerMessage) => m is T): Promise<T> => {
        for (let i = 0; i < 50; i++) {
          const at = got.findIndex(test);
          if (at >= 0) return got.splice(at, 1)[0] as T;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error('no such message');
      };
      return { s, got, next };
    };
    const foundry = await open();
    const desk = await open();
    const isError = (m: ServerMessage): m is Extract<ServerMessage, { type: 'error' }> => m.type === 'error';
    try {
      desk.s.send(JSON.stringify({ type: 'hello', role: 'console', clientName: 'test' }));
      foundry.s.send(JSON.stringify({ type: 'hello', role: 'foundry', clientName: 'Foundry: GM' }));
      // A module from before rooms: a whisper would reach everyone, so it is refused.
      foundry.s.send(JSON.stringify({ type: 'foundry.status', world: 'Бордо', user: 'GM', version: '14', module: '0.15.3' }));
      await desk.next((m): m is ServerMessage => m.type === 'foundry.link' && m.link.connected);
      desk.s.send(JSON.stringify({ type: 'cmd.play', trackId: 'nope', to: ['u-ilya'] }));
      assert.match((await desk.next(isError)).message, /устарел/);
      // A module that knows rooms: the whisper goes on (and fails only for want of the track); the world's users reach the console.
      foundry.s.send(JSON.stringify({
        type: 'foundry.status', world: 'Бордо', user: 'GM', version: '14', module: '0.16.0', features: ['rooms'],
        users: [
          { id: 'u-ilya', name: 'Илья', color: '#d85a30', isGM: false, avatar: 'data:image/webp;base64,UklGRg==' },
          // Only a small picture drawn by the module gets through: not a link, not a script, not a huge one.
          { id: 'u-gm', name: 'GM', color: 'red', isGM: true, avatar: 'javascript:alert(1)' },
          { id: 'u-big', name: 'Маша', color: null, isGM: false, avatar: `data:image/png;base64,${'A'.repeat(60_000)}` },
        ],
      }));
      const link = await desk.next((m): m is Extract<ServerMessage, { type: 'foundry.link' }> => m.type === 'foundry.link' && !!m.link.features);
      assert.deepEqual(link.link.users, [
        { id: 'u-ilya', name: 'Илья', color: '#d85a30', isGM: false, avatar: 'data:image/webp;base64,UklGRg==' },
        { id: 'u-gm', name: 'GM', color: null, isGM: true, avatar: null },
        { id: 'u-big', name: 'Маша', color: null, isGM: false, avatar: null },
      ]);
      desk.s.send(JSON.stringify({ type: 'cmd.play', trackId: 'nope', to: ['u-ilya'] }));
      assert.match((await desk.next(isError)).message, /Трек не найден/);
      // A room with Илья in it: Foundry learns who is where, the console sees the room.
      desk.s.send(JSON.stringify({ type: 'cmd.room.create', name: 'Видение', players: ['u-ilya'] }));
      const told = await foundry.next((m): m is Extract<ServerMessage, { type: 'audio' }> => m.type === 'audio' && m.cmd.op === 'audience' && m.cmd.audience.rooms.length > 0);
      const audience = told.cmd.op === 'audience' ? told.cmd.audience : null;
      assert.deepEqual(audience?.rooms.map((r) => [r.mode, r.players]), [['replace', ['u-ilya']]]);
      const state = await desk.next((m): m is Extract<ServerMessage, { type: 'playback.state' }> => m.type === 'playback.state' && m.state.rooms.length > 0);
      assert.equal(state.state.rooms[0]!.name, 'Видение');
      desk.s.send(JSON.stringify({ type: 'cmd.room.remove', room: state.state.rooms[0]!.id }));
      await desk.next((m): m is ServerMessage => m.type === 'playback.state' && m.state.rooms.length === 0);

      // The pads window in Foundry: a page of pads with the console's projects, word when the pads change, and a
      // press that the app takes as one on the console (here it fails for want of the track, and says so).
      const board = await get<Board>("/api/board");
      const page = board.projects[0]!.pages[0]!;
      const made = await fetch(`${base}/api/pages/${page.id}/pads`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'sfx', label: 'Гром', color: null, config: { trackId: 'nope', duck: null, repress: 'stop' } }),
      });
      assert.equal(made.status, 200);
      const pad = (await made.json()) as Pad;
      assert.equal(pad.type === 'sfx' && pad.config.repress, 'stop', 'a pad keeps its own choice for pressing again');
      await foundry.next((m): m is ServerMessage => m.type === 'board.changed');
      foundry.s.send(JSON.stringify({ type: 'foundry.pads', page: page.id }));
      const shown = await foundry.next((m): m is Extract<ServerMessage, { type: 'pads.page' }> => m.type === 'pads.page');
      assert.equal(shown.page.page.id, page.id);
      assert.ok(shown.page.projects.some((p) => p.pages.some((g) => g.id === page.id)));
      assert.ok(shown.page.pads.some((p) => p.id === pad.id));
      assert.deepEqual(shown.page.missing.includes(pad.id), true, 'a pad whose track is gone is marked');
      foundry.s.send(JSON.stringify({ type: 'cmd.pad', padId: pad.id }));
      assert.match((await foundry.next(isError)).message, /Трек не найден/);
      // A pad dragged to another cell in that window moves on the console too.
      foundry.s.send(JSON.stringify({ type: 'cmd.pad.move', padId: pad.id, slot: 5 }));
      await desk.next((m): m is ServerMessage => m.type === 'board.changed');
      assert.equal((await get<Board>('/api/board')).pads.find((p) => p.id === pad.id)?.slot, 5);
      foundry.s.send(JSON.stringify({ type: 'cmd.pad.move', padId: pad.id, slot: 9999 }));
      assert.match((await foundry.next(isError)).message, /Такой ячейки нет/);

      // The world's scenes reach the console (for choosing a pad's scenes), kept to sane sizes.
      foundry.s.send(JSON.stringify({
        type: 'foundry.scenes', active: 'sc-tavern', viewers: { 'u-ilya': 'sc-road', 'u-big': 42 },
        scenes: [{ id: 'sc-tavern', name: 'Таверна', playlist: 'Таверна' }, { id: 'sc-road', name: 'Дорога', playlist: null }, { name: 'без id' }],
      }));
      const withScenes = await desk.next((m): m is Extract<ServerMessage, { type: 'foundry.link' }> => m.type === 'foundry.link' && !!m.link.scenes);
      assert.deepEqual(withScenes.link.scenes, [{ id: 'sc-tavern', name: 'Таверна', playlist: 'Таверна' }, { id: 'sc-road', name: 'Дорога' }]);
      assert.equal(withScenes.link.activeScene, 'sc-tavern');
      assert.deepEqual(withScenes.link.viewers, { 'u-ilya': 'sc-road', 'u-big': null });
    } finally {
      foundry.s.close();
      desk.s.close();
    }
  });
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

  it('sets the part an ambience layer repeats, refuses a wrong one, and plays its seam to the game master', async () => {
    const [t] = await get<Track[]>('/api/tracks');
    const patch = async (body: unknown) => {
      const res = await fetch(`${base}/api/tracks/${t!.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return { status: res.status, body: (await res.json()) as Track & { error?: string } };
    };
    assert.deepEqual([t!.loopArea, t!.loopCopy], [null, null]);
    const set = await patch({ kind: 'ambience', loopArea: { start: 0.501, end: 2.5 } });
    // Shorter than ten minutes: no copy is needed.
    assert.deepEqual([set.status, set.body.loopArea, set.body.loopCopy], [200, { start: 0.5, end: 2.5 }, null]);
    assert.match((await patch({ loopArea: { start: 1, end: 1.5 } })).body.error!, /слишком короткий/);
    assert.match((await patch({ loopArea: { start: 1, end: 30 } })).body.error!, /за конец трека/);
    const seam = await fetch(`${base}/api/tracks/${t!.id}/seam?start=0.5&end=2.5`);
    assert.deepEqual([seam.status, seam.headers.get('content-type')], [200, 'audio/ogg']);
    assert.equal(Buffer.from(await seam.arrayBuffer()).subarray(0, 4).toString(), 'OggS');
    assert.equal((await fetch(`${base}/api/tracks/${t!.id}/seam?start=x&end=2`)).status, 400);
    assert.deepEqual((await patch({ kind: 'music', loopArea: null })).body.loopArea, null);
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

  it('sorts tags into categories; a pad follows a renamed tag; a backup brings the categories back', async () => {
    const call = (method: string, url: string, body?: unknown) => fetch(base + url, { method, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
    const tag = async (name: string) => (await get<Tag[]>('/api/tags')).find((x) => x.name === name);
    const names = async () => (await get<TagCategory[]>('/api/tag-categories')).map((c) => c.name);
    assert.equal((await call('POST', '/api/tag-categories', { name: 'Сцена', color: '#c0574c' })).status, 200);
    assert.equal((await call('POST', '/api/tag-categories', { name: '🎭 Настроение' })).status, 200);
    assert.equal((await call('POST', '/api/tag-categories', { name: 'сцена' })).status, 409, 'the same name in small letters');
    const [scene, mood] = await get<TagCategory[]>('/api/tag-categories');
    assert.equal((await call('PUT', '/api/tag-categories/order', { ids: [mood!.id, scene!.id] })).status, 200);
    assert.deepEqual(await names(), ['🎭 Настроение', 'Сцена']);

    assert.equal((await call('POST', '/api/tags', { name: 'Бой', categoryId: scene!.id })).status, 200);
    assert.equal((await call('POST', '/api/tags', { name: 'Песня', color: '#123abc' })).status, 200);
    assert.equal((await call('POST', '/api/tags', { name: 'бой' })).status, 409);
    assert.equal((await call('POST', '/api/tags', { name: 'Эпик', categoryId: 9999 })).status, 404);
    for (const color of ['red', '#abc', '#12345678', 'url(x)']) assert.equal((await call('PATCH', `/api/tags/${(await tag('Бой'))!.id}`, { color })).status, 400, color);

    const [one, two] = await get<Track[]>('/api/tracks');
    await call('POST', '/api/tracks/batch', { ids: [one!.id, two!.id], addTags: ['Бой'] });
    await call('POST', '/api/tracks/batch', { ids: [two!.id], addTags: ['Песня'] });
    const found = async (query: string) => (await get<Track[]>(`/api/tracks?${query}`)).map((x) => x.id).sort();
    assert.deepEqual(await found(`tags=${encodeURIComponent('Бой')}&not=${encodeURIComponent('Песня')}`), [one!.id]);
    assert.deepEqual(await found(`tags=${encodeURIComponent('Бой,Песня')}&match=any`), [one!.id, two!.id].sort());
    assert.deepEqual(await found(`tags=${encodeURIComponent('Бой,Песня')}`), [two!.id]);

    const page = (await get<Board>('/api/board')).projects[0]!.pages[0]!;
    const made = await call('POST', `/api/pages/${page.id}/pads`, { type: 'tag_pool', label: 'Драка', color: null, config: { tags: ['Бой'], not: ['Песня'], match: 'any', kind: 'music', preset: null } });
    assert.equal(made.status, 200);
    const pad = (await made.json()) as Pad;
    const rules = async () => { const { tags, not } = (await get<Board>('/api/board')).pads.find((p) => p.id === pad.id)!.config as PoolPadConfig; return [tags, not]; };
    assert.equal((await call('PATCH', `/api/tags/${(await tag('Бой'))!.id}`, { name: '⚔️ Бой' })).status, 200);
    assert.deepEqual(await rules(), [['⚔️ Бой'], ['Песня']]);

    const backup = await get<unknown>('/api/library/export');
    for (const c of [scene!, mood!]) assert.equal((await call('DELETE', `/api/tag-categories/${c.id}`)).status, 200);
    assert.equal((await tag('⚔️ Бой'))!.categoryId, null, 'the tag stays, without a category');
    assert.equal((await call('POST', '/api/library/import', backup)).status, 200);
    assert.deepEqual(await names(), ['🎭 Настроение', 'Сцена']);
    const back = (await get<TagCategory[]>('/api/tag-categories')).find((c) => c.name === 'Сцена')!;
    assert.deepEqual([back.color, (await tag('⚔️ Бой'))!.categoryId, (await tag('Песня'))!.color], ['#c0574c', back.id, '#123abc']);

    assert.equal((await call('DELETE', `/api/tags/${(await tag('Песня'))!.id}`)).status, 200);
    assert.deepEqual(await rules(), [['⚔️ Бой'], undefined], 'an unwanted tag that is gone leaves the pad');
  });

  it('takes in the sounds the library lacks: from the Data folder in place, the rest sent by the module; plays them as they are', async () => {
    // A quiet sound in Foundry's Data folder, and a loud one only Foundry's server has (the module sends it).
    const forestFile = path.join(dir, 'Foundry', 'worlds', 'bordo', 'music', 'Лес.wav');
    mkdirSync(path.dirname(forestFile), { recursive: true });
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-af', 'volume=0.05', '-ac', '2', forestFile]);
    const remote = path.join(dir, 'remote-storm.wav');
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=550:duration=3', '-af', 'volume=6', '-ac', '2', remote]);
    const forestSrc = `worlds/bordo/music/${encodeURIComponent('Лес.wav')}`;
    const stormSrc = 'https://assets.example.com/abc/storm.wav';
    const posted: number[] = [];
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = async (ev) => {
      const msg = JSON.parse(String(ev.data)) as ServerMessage;
      if (msg.type === 'foundry.playlists.request') {
        ws.send(JSON.stringify({ type: 'foundry.playlists', requestId: msg.requestId, playlists: [
          { id: 'pl2', name: 'Буря над Бордо', folder: [], sort: 1, mode: 0, channel: 'environment', fade: null, sounds: [
            { name: 'Лес', path: forestSrc, repeat: true, volume: 0.5 },
            { name: 'Буря', path: stormSrc, repeat: true, volume: 0.5 },
            { name: 'Сломан', path: 'worlds/bordo/music/broken.ogg', repeat: true, volume: 0.5 },
          ] },
        ] }));
      }
      // The module: downloads each sound from Foundry and sends it to the deck as it is.
      if (msg.type === 'foundry.sounds.fetch') {
        ws.send(JSON.stringify({ type: 'foundry.sounds.ack', token: msg.token }));
        for (const it of msg.items) {
          if (it.src.includes('broken')) { ws.send(JSON.stringify({ type: 'foundry.sounds.failed', token: msg.token, key: it.key, error: 'HTTP 404' })); continue; }
          const res = await fetch(`${base}/api/foundry/sounds/${msg.token}/${it.key}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: readFileSync(remote) });
          posted.push(res.status);
        }
      }
    };
    ws.send(JSON.stringify({ type: 'hello', role: 'foundry', clientName: 'Foundry: GM' }));
    ws.send(JSON.stringify({ type: 'foundry.status', world: 'Бордо', user: 'GM', version: '14' }));
    const post = (url: string, body: unknown, method = 'POST') => fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const until = async <T>(read: () => Promise<T | undefined>): Promise<T> => {
      for (let i = 0; i < 300; i++) { const v = await read(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
      throw new Error('timed out');
    };
    try {
      const preview = await until(async () => { const r = await fetch(base + '/api/foundry/playlists'); return r.status === 200 ? (await r.json()) as FoundryImportPreview : undefined; });
      assert.deepEqual(preview.playlists.find((p) => p.id === 'pl2')!.sounds.map((s) => s.from), ['data', 'module', 'module']);
      // Nobody waits for a sound under a made-up token.
      assert.equal((await fetch(`${base}/api/foundry/sounds/nope/0`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: 'x' })).status, 404);

      const result = (await (await post('/api/foundry/playlists/import', { ids: ['pl2'], method: 'original' })).json()) as FoundryImportResult;
      assert.equal(result.added, 2);
      assert.deepEqual(result.failed, [{ name: 'Сломан', path: 'worlds/bordo/music/broken.ogg', error: 'HTTP 404' }]);
      assert.deepEqual(result.created.map((c) => [c.name, c.tracks, c.missing]), [['Буря над Бордо', 2, 1]]);
      assert.deepEqual(posted, [200]);

      // Measured, not converted: Foundry plays its own files, louder or quieter to sound even.
      const ready = await until(async () => {
        const all = await get<Track[]>('/api/tracks');
        const two = [all.find((t) => t.foundrySrc === forestSrc), all.find((t) => t.foundrySrc === stormSrc)];
        return two.every((t) => t?.cacheStatus === 'ready') ? two as Track[] : undefined;
      });
      const [forest, storm] = ready as [Track, Track];
      assert.deepEqual([forest.sourcePath, forest.relDir, forest.playOriginal, forest.foundryPath, forest.kind, forest.playback], [forestFile, 'Foundry/worlds/bordo/music', true, forestSrc, 'ambience', 'loop']);
      assert.equal(forest.normGainDb, 6, 'a quiet sound is raised, at most by 6 dB');
      assert.ok(storm.normGainDb < 0, 'a loud one is lowered');
      assert.deepEqual([storm.sourcePath, storm.foundryPath, storm.relDir], [path.join(dir, 'data', 'foundry-files', 'abc', 'storm.wav'), stormSrc, 'Foundry/abc']);
      assert.ok(forest.hasPeaks);
      assert.ok(!existsSync(path.join(dir, 'Foundry', 'skald-cache', `${forest.id}.ogg`)), 'no copy is made');
      // Headphones play the source file, in parts.
      const part = await fetch(`${base}/api/tracks/${storm.id}/source`, { headers: { range: 'bytes=0-99' } });
      assert.equal(part.status, 206);
      assert.equal(part.headers.get('content-range'), `bytes 0-99/${statSync(storm.sourcePath).size}`);
      assert.equal((await part.arrayBuffer()).byteLength, 100);

      // Imported again: found by their Foundry paths, nothing is taken in twice.
      const again = (await (await post('/api/foundry/playlists/import', { ids: ['pl2'], method: 'original' })).json()) as FoundryImportResult;
      assert.deepEqual([again.added, again.created[0]?.tracks], [0, 2]);
      assert.deepEqual(posted, [200]);

      // Switched to a Skald copy: converted once, played at even loudness from the copy.
      assert.equal((await post(`/api/tracks/${forest.id}`, { playOriginal: false }, 'PATCH')).status, 200);
      const copied = await until(async () => {
        const t = (await get<Track[]>('/api/tracks')).find((x) => x.id === forest.id);
        return t?.cacheStatus === 'ready' && !t.playOriginal ? t : undefined;
      });
      assert.equal(copied.normGainDb, 0);
      assert.match(copied.foundryPath ?? '', new RegExp(`/${forest.id}\\.ogg$`));
      assert.ok(existsSync(path.join(dir, 'Foundry', copied.foundryPath!)));

      // A whole selection switched back at once: only the Foundry sounds that play otherwise change.
      const plain = (await get<Track[]>('/api/tracks')).find((t) => !t.foundrySrc)!;
      const batch = (await (await post('/api/tracks/batch', { ids: [forest.id, storm.id, plain.id], playOriginal: true })).json()) as Track[];
      const byId = new Map(batch.map((t) => [t.id, t]));
      assert.deepEqual([byId.get(forest.id)?.cacheStatus, byId.get(storm.id)?.cacheStatus, byId.get(plain.id)?.playOriginal], ['pending', 'ready', false]);
      const back = await until(async () => {
        const t = (await get<Track[]>('/api/tracks')).find((x) => x.id === forest.id);
        return t?.cacheStatus === 'ready' ? t : undefined;
      });
      assert.deepEqual([back.playOriginal, back.foundryPath, back.normGainDb], [true, forestSrc, 6]);
    } finally {
      ws.close();
    }
  });
});
