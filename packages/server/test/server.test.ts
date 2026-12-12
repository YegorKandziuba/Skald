// The whole server on this system, the way the desktop app runs it: a music folder is found, its tracks are
// converted into the Foundry folder and listed over HTTP. On Linux "Ночь.wav" and "ночь.wav" are two files and
// must become two tracks; on Windows and macOS they would be one file, so there the second track has another name.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import type { ScanStatus, Track } from '@skald/shared';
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
});
