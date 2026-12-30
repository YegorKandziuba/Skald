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

  it('a shuffled playlist starts from another track every time', () => {
    const p = lists.create('Сон', [addTrack(t.db), addTrack(t.db), addTrack(t.db)]);
    lists.update(p.id, { shuffle: true });
    let last: string | undefined;
    for (let i = 0; i < 20; i++) {
      rooms.start(room, p.id);
      assert.notEqual(music()?.trackId, last);
      last = music()?.trackId ?? undefined;
    }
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

  it('a pool plays by wanted and unwanted tags, all or any; when nothing fits it says which', () => {
    const [battle, song, tavern] = [addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    env.repo.batch({ ids: [battle, song], addTags: ['Бой'] });
    env.repo.batch({ ids: [song], addTags: ['Песня'] });
    env.repo.batch({ ids: [tavern], addTags: ['Таверна'] });
    const drawn = (rules: { tags: string[]; not?: string[]; match?: 'all' | 'any' }) => {
      const pad = board.addPad(page, { type: 'tag_pool', label: 'Пул', color: null, config: { ...rules, kind: 'music', preset: null, where: { room } } });
      const played = new Set<string | undefined>();
      for (let i = 0; i < 8; i++) { pads.trigger(pad.id); played.add(music()?.trackId); }
      return [...played].sort();
    };
    assert.deepEqual(drawn({ tags: ['Бой'], not: ['Песня'] }), [battle]);
    assert.deepEqual(drawn({ tags: ['Бой', 'Таверна'], not: ['Песня'], match: 'any' }), [battle, tavern].sort());
    assert.deepEqual(drawn({ tags: [], not: ['Бой'] }), [tavern]);
    assert.throws(() => drawn({ tags: ['Бой', 'Таверна'] }), /с тегами Бой \+ Таверна/);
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

describe('pressing a pad again while it plays', () => {
  let board: BoardRepo;
  let pads: PadRunner;
  let queue: QueueService;
  let page: number;
  beforeEach(() => {
    board = new BoardRepo(t.db);
    board.ensureDefault();
    page = board.board().projects[0]!.pages[0]!.id;
    queue = new QueueService(lists, env.playback, env.repo);
    pads = new PadRunner(board, env.repo, env.playback, queue, rooms);
  });
  const playing = (trackId: string) => env.playback.view().playing.filter((p) => p.trackId === trackId && !p.deck);
  const deckOf = (trackId: string) => (['A', 'B'] as const).filter((d) => { const v = env.playback.view().decks[d]; return v.trackId === trackId && v.status === 'playing'; });
  /** Past the double-tap guard. */
  const later = () => mock.timers.tick(1000);

  it('by default works as before: music starts again, a layer goes off, a sound plays once more', () => {
    const song = addTrack(t.db, { title: 'Таверна' });
    const layer = addTrack(t.db, { kind: 'ambience' });
    const fx = addTrack(t.db, { kind: 'sfx' });
    const sp = board.addPad(page, { type: 'track', label: 'Таверна', color: null, config: { trackId: song, mode: 'transition', preset: 'smooth' } });
    const lp = board.addPad(page, { type: 'ambience_layer', label: 'Дождь', color: null, config: { trackId: layer, volume: 1 } });
    const fp = board.addPad(page, { type: 'sfx', label: 'Гром', color: null, config: { trackId: fx, duck: null } });
    pads.trigger(sp.id); pads.trigger(lp.id); pads.trigger(fp.id);
    later();
    assert.equal(deckOf(song).length, 1);
    pads.trigger(sp.id);
    assert.ok(deckOf(song).length >= 1, 'the track plays again (through the transition), not stopped');
    pads.trigger(lp.id);
    assert.equal(playing(layer).length, 0, 'the layer goes off');
    pads.trigger(fp.id);
    assert.equal(playing(fx).length, 2, 'a one-shot plays once more');
  });

  it('follows the default chosen for its kind, and its own choice before that', () => {
    const song = addTrack(t.db);
    const layer = addTrack(t.db, { kind: 'ambience' });
    const sp = board.addPad(page, { type: 'track', label: 'Бой', color: null, config: { trackId: song, mode: 'transition', preset: 'smooth' } });
    const lp = board.addPad(page, { type: 'ambience_layer', label: 'Ветер', color: null, config: { trackId: layer, volume: 1, repress: 'ignore' } });
    env.playback.updateSettings({ repress: { music: 'stop', ambience: 'stop', sfx: 'again' } });
    pads.trigger(sp.id); pads.trigger(lp.id);
    later();
    pads.trigger(sp.id);
    assert.equal(deckOf(song).length, 0, 'music set to stop: the deck fades out');
    pads.trigger(lp.id);
    assert.equal(playing(layer).length, 1, 'the pad’s own "do nothing" wins over the default');
    board.putPad(page, board.pad(lp.id)!.slot, { type: 'ambience_layer', label: 'Ветер', color: null, config: { trackId: layer, volume: 1, repress: 'again' } });
    pads.trigger(lp.id);
    assert.equal(playing(layer).length, 1, '"again" starts the layer over: still one layer');
  });

  it('a double tap does not stop what the first tap started; a later press does', () => {
    const layer = addTrack(t.db, { kind: 'ambience' });
    const lp = board.addPad(page, { type: 'ambience_layer', label: 'Дождь', color: null, config: { trackId: layer, volume: 1 } });
    pads.trigger(lp.id);
    mock.timers.tick(150);
    pads.trigger(lp.id);
    assert.equal(playing(layer).length, 1, 'a tap 150 ms later is a mistake');
    mock.timers.tick(1000);
    pads.trigger(lp.id);
    assert.equal(playing(layer).length, 0);
  });

  it('a scene goes off when pressed with all its layers on, and comes back whole when only some are', () => {
    const [a, b] = [addTrack(t.db, { kind: 'ambience' }), addTrack(t.db, { kind: 'ambience' })];
    const sc = board.addPad(page, { type: 'ambience_scene', label: 'Лес', color: null, config: { layers: [{ trackId: a, volume: 1 }, { trackId: b, volume: 0.5 }] } });
    pads.trigger(sc.id);
    later();
    for (const id of playing(b).map((p) => p.id)) env.playback.stop(id);
    pads.trigger(sc.id);
    assert.equal(playing(a).length + playing(b).length, 2, 'only partly on: the scene is applied again');
    later();
    pads.trigger(sc.id);
    assert.equal(playing(a).length + playing(b).length, 0, 'all on: pressed again, it goes off');
  });

  it('a playlist set to stop lets go of the decks and fades its track out', () => {
    const [a, b] = [addTrack(t.db), addTrack(t.db)];
    const p = lists.create('Бой', [a, b]);
    const pad = board.addPad(page, { type: 'playlist', label: 'Бой', color: null, config: { playlistId: p.id, repress: 'stop' } });
    pads.trigger(pad.id);
    later();
    assert.equal(queue.view()?.active, true);
    pads.trigger(pad.id);
    assert.equal(queue.view()?.active, false);
    assert.equal(deckOf(a).length + deckOf(b).length, 0);
  });
});
