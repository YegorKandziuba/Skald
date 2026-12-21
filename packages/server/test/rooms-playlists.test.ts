// Playlists in rooms (one room's music, track after track), and pads played in a room or whispered this once.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { BoardRepo } from '../src/board/repo.ts';
import { PadRunner } from '../src/board/pads.ts';
import { QueueService } from '../src/playlists/queue.ts';
import { PlaylistRepo } from '../src/playlists/repo.ts';
import { RoomQueues } from '../src/playlists/rooms.ts';
import { addTrack, playbackFor, tempDb, type TestDb } from './helpers.ts';

let t: TestDb;
let env: ReturnType<typeof playbackFor>;
let lists: PlaylistRepo;
let rooms: RoomQueues;
let room: string;

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  t = tempDb();
  env = playbackFor(t.db);
  lists = new PlaylistRepo(t.db);
  rooms = new RoomQueues(lists, env.playback, env.repo);
  room = env.playback.createRoom('Видение', 'replace', ['u-ilya']);
});
afterEach(() => {
  env.playback.hardStop();
  mock.timers.reset();
  t.close();
});

const view = () => env.playback.view().rooms.find((r) => r.id === room)!;
const music = () => env.playback.view().playing.find((p) => p.id === view().music);
/** Microtasks run (the next track after an ended one starts in one). */
const settle = () => new Promise<void>((r) => { setImmediate(r); mock.timers.tick(0); });

describe('playlists in rooms', () => {
  it('manual: the track loops in the room, "next" moves on, and the decks stay free', () => {
    const [a, b] = [addTrack(t.db, { title: 'Первый' }), addTrack(t.db, { title: 'Второй' })];
    const p = lists.create('Сон', [a, b]);
    lists.update(p.id, { repeat: false });
    rooms.start(room, p.id);
    assert.equal(music()?.trackId, a);
    assert.equal(music()?.loop, true);
    assert.equal(music()?.room, room);
    assert.deepEqual(view().queue, { playlistId: p.id, name: 'Сон', mode: 'manual', index: 0, total: 2, next: 'Второй' });
    assert.equal(env.playback.view().decks.A.status, 'idle');
    assert.equal(env.playback.view().queue, null, 'the decks have no playlist');
    rooms.next(room);
    assert.equal(music()?.trackId, b);
    assert.equal(view().queue?.index, 1);
    assert.equal(view().queue?.next, null);
    assert.throws(() => rooms.next(room), /Дальше треков нет/);
  });

  it('auto: each track plays once and the next one crossfades in before it ends; the last one lets go', async () => {
    const [a, b] = [addTrack(t.db, { duration: 60 }), addTrack(t.db, { duration: 60 })];
    const p = lists.create('Погоня', [a, b]);
    lists.update(p.id, { mode: 'auto', repeat: false });
    rooms.start(room, p.id);
    assert.equal(music()?.loop, false);
    mock.timers.tick(60_000 - 2900 - 1);
    assert.equal(music()?.trackId, a);
    mock.timers.tick(2);
    assert.equal(music()?.trackId, b, 'the next track came in before the end');
    // The last track ends: the room goes quiet and the playlist lets go.
    env.playback.ended(view().music!);
    await settle();
    assert.equal(view().music, null);
    assert.equal(view().queue, null);
  });

  it('a track that ended moves on to the next; with "по кругу" the list starts over', async () => {
    const [a, b] = [addTrack(t.db), addTrack(t.db)];
    const p = lists.create('Таверна', [a, b]);
    lists.update(p.id, { mode: 'auto', repeat: true });
    rooms.start(room, p.id, 1);
    assert.equal(music()?.trackId, b);
    env.playback.ended(view().music!);
    await settle();
    assert.equal(music()?.trackId, a, 'round to the first');
    assert.equal(view().queue?.index, 0);
  });

  it('lets go when the room’s music is changed or stopped by hand, or the room is removed', () => {
    const [a, b, other] = [addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const p = lists.create('Сон', [a, b]);
    rooms.start(room, p.id);
    env.playback.play({ trackId: other, room });
    assert.equal(view().queue, null, 'another track by hand');
    rooms.start(room, p.id);
    env.playback.stop(view().music!);
    assert.equal(view().queue, null, 'stopped by hand');
    rooms.start(room, p.id);
    env.playback.removeRoom(room);
    assert.throws(() => rooms.next(room), /В комнате не играет плейлист/);
    assert.throws(() => rooms.start(room, p.id), /Комната не найдена/);
  });

  it('the room keeps its music volume: the next track starts there, and it is saved with the room', () => {
    const [a, b] = [addTrack(t.db), addTrack(t.db)];
    const p = lists.create('Тише', [a, b]);
    rooms.start(room, p.id);
    env.playback.updateRoom(room, { volume: 0.4 });
    assert.equal(view().volume, 0.4);
    assert.equal(music()?.volume, 0.4, 'the music playing glides there');
    rooms.next(room);
    assert.equal(music()?.trackId, b);
    assert.equal(music()?.volume, 0.4, 'the next track starts at the room’s volume');
    env.playback.updateRoom(room, { volume: 7 });
    assert.equal(view().volume, 1, 'kept to 0..1');
  });

  it('each room has its own playlist, apart from the decks', () => {
    const [a, b, c] = [addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const other = env.playback.createRoom('Подвал', 'overlay', ['u-masha']);
    rooms.start(room, lists.create('Один', [a]).id);
    rooms.start(other, lists.create('Два', [b, c]).id);
    const v = env.playback.view().rooms;
    assert.deepEqual(v.map((r) => r.queue?.name), ['Один', 'Два']);
    rooms.next(other);
    assert.equal(env.playback.view().rooms[0]!.queue?.name, 'Один', 'the other room is untouched');
  });
});

describe('pads in a room or a whisper', () => {
  let board: BoardRepo;
  let pads: PadRunner;
  let page: number;
  beforeEach(() => {
    board = new BoardRepo(t.db);
    board.ensureDefault();
    page = board.board().projects[0]!.pages[0]!.id;
    pads = new PadRunner(board, env.repo, env.playback, new QueueService(lists, env.playback, env.repo), rooms);
  });

  it('a pad dropped on a room plays there this once, whatever the pad says', () => {
    const fx = addTrack(t.db, { kind: 'sfx' });
    const pad = board.addPad(page, { type: 'sfx', label: 'Гром', color: null, config: { trackId: fx, duck: null } });
    pads.trigger(pad.id, undefined, { room });
    assert.equal(env.playback.view().playing.find((p) => p.trackId === fx)?.room, room);
    pads.trigger(pad.id, undefined, { to: ['u-masha'] });
    assert.deepEqual(env.playback.view().playing.find((p) => p.trackId === fx && p.to)?.to, ['u-masha']);
    assert.equal(board.pad(pad.id)?.config.where, undefined, 'the pad itself is unchanged');
    // Nonsense is ignored: the pad plays where it says.
    pads.trigger(pad.id, undefined, { room: 42 });
    assert.ok(env.playback.view().playing.some((p) => p.trackId === fx && !p.room && !p.to));
  });

  it('a playlist pad plays in a room, but not as a whisper', () => {
    const p = lists.create('Сон', [addTrack(t.db)]);
    const pad = board.addPad(page, { type: 'playlist', label: 'Сон', color: null, config: { playlistId: p.id } });
    pads.trigger(pad.id, undefined, { room });
    assert.equal(view().queue?.playlistId, p.id);
    assert.equal(env.playback.view().queue, null);
    assert.throws(() => pads.trigger(pad.id, undefined, { to: ['u-ilya'] }), /не шёпотом/);
  });

  it('a pad whose room is gone says so; a pool in a room skips the track the room plays', () => {
    const fx = addTrack(t.db, { kind: 'sfx' });
    const other = env.playback.createRoom('Подвал');
    const lost = board.addPad(page, { type: 'sfx', label: 'Капель', color: null, config: { trackId: fx, duck: null, where: { room: other } } });
    env.playback.removeRoom(other);
    assert.throws(() => pads.trigger(lost.id), /Комнаты пэда «Капель» больше нет/);
    const [a, b] = [addTrack(t.db), addTrack(t.db)];
    env.playback.play({ trackId: a, room });
    const pool = board.addPad(page, { type: 'tag_pool', label: 'Любая', color: null, config: { tags: [], kind: 'music', preset: null, where: { room } } });
    pads.trigger(pool.id);
    assert.equal(music()?.trackId, b, 'not the track already playing in the room');
  });

  it('whispers take six ambience layers per listener, like a room', () => {
    const amb = Array.from({ length: 7 }, () => addTrack(t.db, { kind: 'ambience' }));
    for (const id of amb.slice(0, 6)) env.playback.play({ trackId: id, to: ['u-masha'] });
    assert.throws(() => env.playback.play({ trackId: amb[6]!, to: ['u-masha'] }), /Слоёв эмбиента уже 6/);
    env.playback.play({ trackId: amb[6]!, to: ['u-ilya'] });
  });

  it('a music tag pool set to a room makes the room’s music', () => {
    const a = addTrack(t.db);
    const pad = board.addPad(page, { type: 'tag_pool', label: 'Любая', color: null, config: { tags: [], kind: 'music', preset: null, where: { room } } });
    pads.trigger(pad.id);
    assert.equal(music()?.trackId, a);
    assert.equal(env.playback.view().decks.A.status, 'idle');
  });
});
