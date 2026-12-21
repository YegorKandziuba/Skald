// The library scanner with real files. On every start each file is seen again, and a file that did not change must
// not send a message (thousands of them froze the console). A folder of identical copies (same size and time) must
// scan quickly, each copy its own track, while a moved file keeps its track.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { loadConfig, type AppConfig } from '../src/config.ts';
import { LibraryRepo } from '../src/library/repo.ts';
import { Scanner } from '../src/library/scanner.ts';
import { Limiter } from '../src/media/queue.ts';
import { tracks } from '../src/db/schema.ts';
import { eq } from 'drizzle-orm';
import type { Hub } from '../src/ws/hub.ts';
import { CACHE, FakeHub, tempDb, type TestDb } from './helpers.ts';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
let root = '';
let file = '';
let cfg: AppConfig;
let t: TestDb;

before(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'skald-scan-'));
  const music = path.join(root, 'Музыка', 'Таверна');
  mkdirSync(music, { recursive: true });
  mkdirSync(path.join(root, 'Data'));
  file = path.join(music, 'Весёлый вечер.wav');
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=1', '-ac', '2', file]);
  const configFile = path.join(root, 'config.json');
  writeFileSync(configFile, JSON.stringify({ sourceDirs: [path.join(root, 'Музыка')], foundryDataPath: path.join(root, 'Data'), dataDir: path.join(root, 'data'), cacheFolder: CACHE }));
  cfg = loadConfig(configFile, root);
});
after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => { t = tempDb(); });
afterEach(() => t.close());

async function until(ok: () => boolean) {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(ok(), 'timed out');
}

describe('scanner', () => {
  it('tells the console about a new or changed file, and says nothing about one seen again unchanged', async () => {
    const hub = new FakeHub();
    const scanner = new Scanner(cfg, t.db, new LibraryRepo(t.db, CACHE), hub as unknown as Hub);
    const told = () => hub.sent.filter((m) => m.msg.type === 'library.track').length;

    await scanner.upsert(file);
    await until(() => scanner.status.done + scanner.status.failed >= 1);
    assert.ok(told() >= 1, 'a new file is announced');

    hub.clear();
    await scanner.upsert(file);
    assert.equal(told(), 0, 'the same file again: nothing to say');

    const later = new Date(Date.now() + 60_000);
    utimesSync(file, later, later);
    await scanner.upsert(file);
    assert.ok(told() >= 1, 'a changed file is announced');
    await until(() => scanner.status.done + scanner.status.failed >= 2);
  });

  it('scans a folder of identical copies: each is its own track, the scan ends once all are read, a moved one keeps its id', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'skald-copies-'));
    try {
      const music = path.join(dir, 'Звуки');
      mkdirSync(music);
      mkdirSync(path.join(dir, 'Data'));
      const same = new Date('2024-05-01T12:00:00Z');
      const N = 12;
      for (let i = 1; i <= N; i++) {
        const copy = path.join(music, `Скрип ${i}.wav`);
        copyFileSync(file, copy);
        utimesSync(copy, same, same);
      }
      const configFile = path.join(dir, 'config.json');
      writeFileSync(configFile, JSON.stringify({ sourceDirs: [music], foundryDataPath: path.join(dir, 'Data'), dataDir: path.join(dir, 'data'), cacheFolder: CACHE }));
      const hub = new FakeHub();
      const scanner = new Scanner(loadConfig(configFile, dir), t.db, new LibraryRepo(t.db, CACHE), hub as unknown as Hub);
      const rows = () => t.db.select().from(tracks).all();
      await scanner.start();
      await until(() => !scanner.status.scanning);
      assert.equal(rows().length, N, 'the scan says it is done only when every file is in');
      const before = rows().find((r) => r.sourcePath.endsWith('Скрип 3.wav'))!;
      renameSync(before.sourcePath, path.join(music, 'Скрип двери.wav'));
      await until(() => rows().some((r) => r.sourcePath.endsWith('Скрип двери.wav')));
      const after = rows().find((r) => r.sourcePath.endsWith('Скрип двери.wav'))!;
      assert.equal(after.id, before.id, 'a moved file keeps its track');
      assert.equal(rows().length, N);
      await scanner.stop();
      await until(() => scanner.status.queued + scanner.status.processing === 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('scanner, one file twice at once', () => {
  it('reads a file seen twice at the same moment once after the other, so the second finds the track the first made', async () => {
    // On Windows reading a file is itself reported as a change: the watcher asks for it again while it is being read.
    const errors: unknown[] = [];
    const log = console.error;
    console.error = (...args: unknown[]) => { errors.push(args); };
    try {
      const scanner = new Scanner(cfg, t.db, new LibraryRepo(t.db, CACHE), new FakeHub() as unknown as Hub);
      await Promise.all([scanner.upsert(file), scanner.upsert(file), scanner.upsert(file)]);
      // The conversion it started holds the file open: Windows will not delete the folder until it is over.
      await until(() => scanner.status.done + scanner.status.failed >= 1);
      assert.deepEqual(errors, []);
      assert.equal(t.db.select().from(tracks).all().length, 1);
    } finally {
      console.error = log;
    }
  });
});

describe('limiter', () => {
  it('does not try a failed track again on its own, but prepares it again when asked (the retry in the library)', async () => {
    const repo = new LibraryRepo(t.db, CACHE);
    const scanner = new Scanner(cfg, t.db, repo, new FakeHub() as unknown as Hub);
    await scanner.upsert(file);
    await until(() => repo.list().some((x) => x.cacheStatus === 'ready'));
    const id = repo.list()[0]!.id;
    // As if the conversion had failed (a locked file, a full disk) for this very file.
    t.db.update(tracks).set({ cacheStatus: 'error', cacheError: 'Диск переполнен' }).where(eq(tracks.id, id)).run();
    const before = scanner.status.done + scanner.status.failed;
    await scanner.upsert(file, { force: true });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(repo.get(id)!.cacheStatus, 'error', 'not retried on a rescan of the same file');
    assert.equal(scanner.status.done + scanner.status.failed, before);

    scanner.queueTranscode(id);
    await until(() => repo.get(id)!.cacheStatus === 'ready');
    assert.equal(repo.get(id)!.cacheError, null);
  });

  it('runs at most the limit at once, in order, and says when all are done', async () => {
    const limit = new Limiter(3);
    let now = 0;
    let most = 0;
    const order: number[] = [];
    const jobs = Array.from({ length: 10 }, (_, i) => limit.run(async () => {
      now++; most = Math.max(most, now);
      await new Promise((r) => setTimeout(r, 5 + (i % 3) * 5));
      order.push(i); now--;
      return i;
    }));
    let idle = false;
    void limit.idle().then(() => { idle = true; });
    assert.deepEqual(await Promise.all(jobs), [...Array(10).keys()]);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(most, 3);
    assert.equal(order.length, 10);
    assert.ok(idle && limit.busy === 0);
  });
});
