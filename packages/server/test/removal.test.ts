// Taking tracks out of the library: the file stays on the disk and the scanner does not add it again; brought back, it
// is the same track with all it had. A track that sounds stays; playlists and decks let go of one that is gone.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { BoardRepo } from '../src/board/repo.ts';
import { loadConfig, type AppConfig } from '../src/config.ts';
import { removedTracks, tracks } from '../src/db/schema.ts';
import { TrackRemoval } from '../src/library/removal.ts';
import { Scanner } from '../src/library/scanner.ts';
import { QueueService } from '../src/playlists/queue.ts';
import { PlaylistRepo } from '../src/playlists/repo.ts';
import { RoomQueues } from '../src/playlists/rooms.ts';
import type { Hub } from '../src/ws/hub.ts';
import { addTrack, CACHE, playbackFor, tempDb, type TestDb } from './helpers.ts';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
let sample = '';
let samples = '';
let root = '';
let music = '';
let cfg: AppConfig;
let t: TestDb;

before(() => {
  samples = mkdtempSync(path.join(os.tmpdir(), 'skald-sample-'));
  sample = path.join(samples, 'sample.wav');
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=1', '-ac', '2', sample]);
});
after(() => rmSync(samples, { recursive: true, force: true }));
beforeEach(() => {
  t = tempDb();
  root = mkdtempSync(path.join(os.tmpdir(), 'skald-removal-'));
  music = path.join(root, 'Музыка');
  mkdirSync(path.join(music, 'Таверна'), { recursive: true });
  mkdirSync(path.join(root, 'Data'));
  const configFile = path.join(root, 'config.json');
  writeFileSync(configFile, JSON.stringify({ sourceDirs: [music], foundryDataPath: path.join(root, 'Data'), dataDir: path.join(root, 'data'), cacheFolder: CACHE }));
  cfg = loadConfig(configFile, root);
});
afterEach(() => { t.close(); rmSync(root, { recursive: true, force: true }); });

async function until(ok: () => boolean) {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(ok(), 'timed out');
}

let minute = 0;
/** A music file of its own time (files of one size and time count as the same file moved). */
function put(name: string): string {
  const file = path.join(music, 'Таверна', name);
  copyFileSync(sample, file);
  const at = new Date(Date.UTC(2024, 4, 1, 12, ++minute));
  utimesSync(file, at, at);
  return file;
}

function setup() {
  const { repo, hub, playback } = playbackFor(t.db);
  const scanner = new Scanner(cfg, t.db, repo, hub as unknown as Hub);
  const playlists = new PlaylistRepo(t.db);
  const board = new BoardRepo(t.db);
  board.ensureDefault();
  const queue = new QueueService(playlists, playback, repo);
  const rooms = new RoomQueues(playlists, playback, repo);
  const removal = new TrackRemoval({ db: t.db, repo, scanner, playlists, board, playback, queue, rooms, hub: hub as unknown as Hub });
  const add = async (file: string) => {
    await scanner.upsert(file);
    const id = repo.rowByPath(file)!.id;
    await until(() => repo.get(id)?.cacheStatus === 'ready');
    return id;
  };
  return { repo, hub, playback, scanner, playlists, board, queue, rooms, removal, add };
}

const copyOf = (id: string) => path.join(cfg.cacheDir, `${id}.ogg`);

describe('taking a track out of the library', () => {
  it('keeps the file, drops the copy, and the scanner does not add the file again, even renamed or in a new scan', async () => {
    const s = setup();
    const file = put('Песня.wav');
    const id = await s.add(file);
    assert.ok(existsSync(copyOf(id)));
    s.hub.clear();
    assert.deepEqual(await s.removal.remove([id, 'нет такого']), { removed: 1, playing: [] });
    assert.equal(s.repo.get(id), null);
    assert.ok(existsSync(file), 'the music file is untouched');
    assert.ok(!existsSync(copyOf(id)), 'the copy for Foundry is gone');
    assert.ok(!existsSync(path.join(cfg.dataDirAbs, 'peaks', `${id}.json`)));
    assert.deepEqual(s.hub.sent.filter((m) => m.msg.type === 'library.removed').map((m) => m.msg), [{ type: 'library.removed', ids: [id] }]);

    await s.scanner.upsert(file);
    await s.scanner.upsert(file, { force: true });
    assert.equal(s.repo.list().length, 0, 'seen again, not added again');

    const renamed = path.join(music, 'Таверна', 'Песня трактирщика.wav');
    renameSync(file, renamed);
    await s.scanner.upsert(renamed);
    assert.equal(s.repo.list().length, 0, 'renamed on the disk, still out');
    assert.deepEqual(s.removal.list().map((r) => [r.title, r.relDir]), [['Песня', 'Таверна']]);

    // Another new file is added as ever.
    await s.add(put('Другая.wav'));
    // A whole scan (as on the next start) passes it over too.
    const scan = new Scanner(cfg, t.db, s.repo, s.hub as unknown as Hub);
    await scan.start();
    await until(() => !scan.status.scanning);
    assert.deepEqual(s.repo.list().map((x) => x.title), ['Другая']);
    await scan.stop();

    assert.deepEqual(await s.removal.restore(), { restored: 1, notFound: 0 });
    assert.equal(s.repo.rowByPath(renamed)?.id, id, 'the same track, at its new path');
    await until(() => s.repo.get(id)?.cacheStatus === 'ready');
  });

  it('brings a track back as it was: id, edits, marks, tags, places in playlists, pads', async () => {
    const s = setup();
    const [a, b, c] = [await s.add(put('А.wav')), await s.add(put('Б.wav')), await s.add(put('В.wav'))];
    s.repo.patch(b, { title: 'Погоня', kind: 'music', playback: 'loop', cueStartSec: 0.25, loopArea: { start: 0.1, end: 1.1 }, gainOffsetDb: -3, hotCues: [0.5, null, null, null], cueNames: ['Удар', null, null, null] });
    s.repo.batch({ ids: [b], addTags: ['Битва', 'Лес'] });
    const list = s.playlists.create('Поход', [a, b, c]);
    const page = s.board.board().projects[0]!.pages[0]!.id;
    s.board.putPad(page, 0, { type: 'track', label: 'Погоня', color: null, config: { trackId: b } } as never);
    const before = s.repo.get(b)!;

    await s.removal.remove([a, b]);
    assert.deepEqual(s.playlists.get(list.id)?.trackIds, [c]);
    assert.ok(s.hub.sent.some((m) => m.msg.type === 'board.changed'), 'the pads that played it are told');
    s.repo.deleteTag(s.repo.listTags().find((x) => x.name === 'Лес')!.id);

    assert.deepEqual(await s.removal.restore({ ids: [b, a] }), { restored: 2, notFound: 0 });
    await until(() => s.repo.get(b)?.cacheStatus === 'ready');
    const back = s.repo.get(b)!;
    const keep = (x: typeof back) => ({ id: x.id, title: x.title, kind: x.kind, playback: x.playback, cue: x.cueStartSec, area: x.loopArea, gain: x.gainOffsetDb, hot: x.hotCues, names: x.cueNames, edited: x.userFields, dir: x.relDir });
    assert.deepEqual(keep(back), keep(before));
    assert.deepEqual(back.tags, ['Битва'], 'a tag deleted meanwhile does not come back');
    assert.deepEqual(s.playlists.get(list.id)?.trackIds, [a, b, c], 'in its old place');
    assert.deepEqual(s.removal.list(), []);
    await until(() => s.scanner.status.queued + s.scanner.status.processing === 0);
  });

  it('a track whose file was gone returns by itself when the file turns up, in another folder too', async () => {
    const s = setup();
    const file = put('Пропажа.wav');
    const id = await s.add(file);
    s.repo.batch({ ids: [id], addTags: ['Битва'] });
    const away = path.join(root, 'away.wav');
    renameSync(file, away);
    t.db.update(tracks).set({ missing: true }).where(eq(tracks.id, id)).run();
    await s.removal.remove([id]);
    assert.deepEqual(s.removal.list(), [], 'nothing to bring back: the file is not there');
    assert.deepEqual(await s.removal.restore({ ids: [id] }), { restored: 0, notFound: 1 });

    const moved = path.join(music, 'Пропажа.wav');
    renameSync(away, moved);
    await s.scanner.upsert(moved);
    assert.equal(s.repo.rowByPath(moved)?.id, id);
    assert.deepEqual(s.repo.get(id)?.tags, ['Битва']);
    assert.equal(t.db.select().from(removedTracks).all().length, 0);
    await until(() => s.scanner.status.queued + s.scanner.status.processing === 0);
  });

  it('a sound imported from a Foundry playlist again returns, with the new way of playing', async () => {
    const s = setup();
    const file = path.join(root, 'Data', 'гонг.wav');
    copyFileSync(sample, file);
    const id = (await s.scanner.adopt(file, { src: 'гонг.wav', original: false }))!;
    await until(() => s.repo.get(id)?.cacheStatus === 'ready');
    await s.removal.remove([id]);
    assert.equal(await s.scanner.adopt(file, { src: 'гонг.wav', original: true }), id);
    assert.equal(s.repo.get(id)?.playOriginal, true);
    assert.deepEqual(s.removal.list(), []);
    await until(() => s.scanner.status.queued + s.scanner.status.processing === 0);
  });

  it('a track removed while its copy is being made leaves no copy behind', async () => {
    const s = setup();
    const file = put('Долгая.wav');
    await s.scanner.upsert(file);
    const id = s.repo.rowByPath(file)!.id;
    await s.removal.remove([id]);
    await until(() => s.scanner.status.queued + s.scanner.status.processing === 0);
    assert.ok(!existsSync(copyOf(id)));
    assert.ok(!existsSync(path.join(cfg.dataDirAbs, 'peaks', `${id}.json`)));
  });
});

describe('removing tracks that are in use', () => {
  it('leaves a track that sounds, takes the others; a deck that only holds one is emptied', async () => {
    const s = setup();
    const [a, b, layer] = [addTrack(t.db, { title: 'Играет' }), addTrack(t.db), addTrack(t.db, { kind: 'ambience', title: 'Дождь' })];
    s.playback.load(a, 'A');
    s.playback.deckPlay('A');
    s.playback.load(b, 'B');
    s.playback.play({ trackId: layer });
    s.playback.updateSettings({ stingerId: b });
    const r = await s.removal.remove([a, b, layer]);
    assert.equal(r.removed, 1);
    assert.deepEqual(r.playing.sort(), ['Дождь', 'Играет']);
    assert.equal(s.playback.deckState('A').status, 'playing');
    assert.equal(s.playback.deckState('B').status, 'idle');
    assert.equal(s.playback.settings.stingerId, null);
    assert.ok(s.repo.get(a) && s.repo.get(layer) && !s.repo.get(b));
    s.playback.hardStop();
  });

  it('a playlist that plays goes on without them: the next track is another one', async () => {
    const s = setup();
    const [a, b, c, d] = [addTrack(t.db), addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const list = s.playlists.create('Поход', [a, b, c, d]);
    s.queue.start(list.id, 1);
    assert.equal(s.queue.view()?.next?.trackId, c);
    await s.removal.remove([a, c]);
    const v = s.queue.view()!;
    assert.deepEqual([v.current?.trackId, v.next?.trackId, v.index, v.total, v.active], [b, d, 0, 2, true]);
    const waiting = (['A', 'B'] as const).map((x) => s.playback.deckState(x)).find((x) => x.status === 'cued');
    assert.equal(waiting?.trackId, d, 'the next one waits on the other deck');
    s.playback.hardStop();
  });

  it('a paused track of the playlist can go: the playlist steps aside and goes on with the track after it', async () => {
    const s = setup();
    const [a, b, c] = [addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const list = s.playlists.create('Поход', [a, b, c]);
    s.queue.start(list.id, 0);
    s.playback.deckPause(s.playback.liveDeck!);
    await s.removal.remove([a]);
    assert.equal(s.queue.view()?.active, false);
    s.queue.resume();
    assert.equal(s.queue.view()?.current?.trackId, b);
    assert.equal(s.queue.view()?.next?.trackId, c);
    s.playback.hardStop();
  });

  it("a room's playlist passes them over", async () => {
    const s = setup();
    const [a, b, c] = [addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const list = s.playlists.create('Подвал', [a, b, c]);
    s.playback.createRoom('Подвал', 'replace', []);
    const room = s.playback.view().rooms[0]!.id;
    s.rooms.start(room, list.id, 0);
    await s.removal.remove([b]);
    s.rooms.next(room);
    assert.equal(s.playback.view().playing.find((p) => p.room === room && p.trackId === c)?.trackId, c);
    s.playback.hardStop();
  });
});
