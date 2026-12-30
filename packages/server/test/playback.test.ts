// The playback service: decks, transitions, loops (also on long tracks), and handing state over after a restart.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { eq } from 'drizzle-orm';
import { hears } from '@skald/shared';
import { tracks } from '../src/db/schema.ts';
import { PlaybackService } from '../src/playback/service.ts';
import { memoryRooms } from '../src/playback/rooms.ts';
import { DEFAULT_MIX } from '../src/playback/settings.ts';
import { addTrack, playbackFor, tempDb, type TestDb } from './helpers.ts';

let t: TestDb;
let env: ReturnType<typeof playbackFor>;

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  t = tempDb();
  env = playbackFor(t.db);
});
afterEach(() => {
  env.playback.hardStop();
  mock.timers.reset();
  t.close();
});

const deck = (d: 'A' | 'B') => env.playback.view().decks[d];

describe('decks', () => {
  it('loads into a free deck and pre-loads the file in Foundry', () => {
    const id = addTrack(t.db);
    assert.equal(env.playback.load(id), 'A');
    assert.equal(deck('A').status, 'cued');
    assert.equal(deck('A').trackId, id);
    assert.deepEqual(env.hub.ops(), ['preload']);
  });

  it('refuses a track that is not converted yet', () => {
    const id = addTrack(t.db, { ready: false });
    assert.throws(() => env.playback.load(id), /не готов/);
  });

  it('plays a Foundry file as it is by its Foundry path, its loudness correction added to the gain', () => {
    const id = addTrack(t.db, { kind: 'ambience' });
    t.db.update(tracks).set({ foundrySrc: 'worlds/bordo/%D0%9B%D0%B5%D1%81.mp3', playOriginal: true, normGainDb: 4, gainOffsetDb: 2, cachePath: null }).where(eq(tracks.id, id)).run();
    const played = () => env.hub.audio().flatMap((c) => (c.op === 'play' ? [c] : [])).at(-1)!;
    env.playback.play({ trackId: id, volume: 0.5 });
    assert.equal(played().src, 'worlds/bordo/%D0%9B%D0%B5%D1%81.mp3');
    // 0.5 at +6 dB (4 to even it out, 2 of the user's own).
    assert.ok(Math.abs(played().volume - 0.5 * 10 ** (6 / 20)) < 1e-9);
    // No louder than twice the volume, whatever the lift.
    env.playback.hardStop();
    t.db.update(tracks).set({ normGainDb: 6, gainOffsetDb: 6 }).where(eq(tracks.id, id)).run();
    env.playback.play({ trackId: id, volume: 1 });
    assert.equal(played().volume, 2);
  });

  it('plays a deck on its own and moves the crossfader to it', () => {
    const id = addTrack(t.db);
    env.playback.load(id, 'B');
    env.hub.clear();
    env.playback.deckPlay('B');
    assert.equal(deck('B').status, 'playing');
    assert.equal(env.playback.liveDeck, 'B');
    const ops = env.hub.ops();
    assert.ok(ops.includes('play'));
    assert.ok(ops.includes('param'), 'crossfader move');
  });

  it('the next load goes to the deck the audience does not hear; the heard one is protected', () => {
    const a = addTrack(t.db);
    const b = addTrack(t.db);
    env.playback.load(a);
    env.playback.deckPlay('A');
    assert.equal(env.playback.load(b), 'B');
    assert.throws(() => env.playback.load(b, 'A'), /сейчас играет/);
    assert.doesNotThrow(() => env.playback.load(b, 'A', true));
  });
});

describe('transition', () => {
  it('crossfades to the other deck and cues the old one when done', () => {
    const a = addTrack(t.db);
    const b = addTrack(t.db);
    env.playback.load(a, 'A');
    env.playback.deckPlay('A');
    env.playback.load(b, 'B');
    env.hub.clear();
    env.playback.transition('smooth', 4000);
    assert.equal(env.playback.transitioning, true);
    assert.throws(() => env.playback.transition(), /уже идёт/);
    const cmds = env.hub.audio();
    const play = cmds.find((c) => c.op === 'play');
    assert.ok(play && play.op === 'play');
    // The old deck stops after the move, timed against the new deck's start.
    const stop = cmds.find((c) => c.op === 'stop');
    assert.ok(stop && stop.op === 'stop' && stop.follow === play.id && (stop.delayMs ?? 0) >= 4000);

    mock.timers.tick(4200);
    assert.equal(env.playback.transitioning, false);
    assert.equal(env.playback.liveDeck, 'B');
    assert.equal(deck('A').status, 'cued');
    assert.equal(deck('B').status, 'playing');
  });

  it('with an empty target deck says what to do', () => {
    const a = addTrack(t.db);
    env.playback.load(a, 'A');
    env.playback.deckPlay('A');
    assert.throws(() => env.playback.transition(), /пуста/);
  });
});

describe('loops', () => {
  it('sets and releases a loop inside the track', () => {
    const a = addTrack(t.db, { duration: 200 });
    env.playback.load(a, 'A');
    env.playback.deckPlay('A');
    env.playback.deckLoopRegion('A', 30, 38);
    assert.deepEqual(deck('A').loopRegion, { start: 30, end: 38 });
    const s = env.playback.snapshot().sounds.find((x) => x.deck === 'A')!;
    assert.equal(s.loopStart, 30);
    assert.equal(s.loopEnd, 38);
    assert.ok(env.hub.ops().includes('loopRegion'));
    env.playback.deckLoopRegion('A', null);
    assert.equal(deck('A').loopRegion, null);
  });

  it('refuses a loop shorter than half a second and clamps to the track', () => {
    const a = addTrack(t.db, { duration: 60 });
    env.playback.load(a, 'A');
    assert.throws(() => env.playback.deckLoopRegion('A', 10, 10.2), /короткая/);
    env.playback.deckLoopRegion('A', 55, 70);
    assert.deepEqual(deck('A').loopRegion, { start: 55, end: 60 });
  });

  it('a track over 10 minutes loops from a clip the server cuts', async () => {
    const a = addTrack(t.db, { duration: 900 });
    const calls: number[][] = [];
    env.playback.loopClipper = async (_id, start, end) => { calls.push([start, end]); return { src: `skald-cache/loops/${a}.ogg`, offset: start - 1 }; };
    env.playback.load(a, 'A');
    env.playback.deckPlay('A');
    env.playback.deckLoopRegion('A', 400, 408);
    assert.equal(deck('A').loopRegion, null, 'waits for the clip');
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(calls, [[400, 408]]);
    assert.deepEqual(deck('A').loopRegion, { start: 400, end: 408 });
    const s = env.playback.snapshot().sounds.find((x) => x.deck === 'A')!;
    assert.deepEqual(s.loopClip, { src: `skald-cache/loops/${a}.ogg`, offset: 399 });
  });

  it('a slow clip does not override a newer loop request', async () => {
    const a = addTrack(t.db, { duration: 900 });
    const pending: ((v: { src: string; offset: number }) => void)[] = [];
    env.playback.loopClipper = (_id, start) => new Promise((r) => pending.push(() => r({ src: `clip-${start}`, offset: start })));
    env.playback.load(a, 'A');
    env.playback.deckPlay('A');
    env.playback.deckLoopRegion('A', 100, 108);
    env.playback.deckLoopRegion('A', 200, 208);
    pending[1]!({ src: '', offset: 0 });
    pending[0]!({ src: '', offset: 0 });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(deck('A').loopRegion, { start: 200, end: 208 });
  });

  it('without a clipper a long track explains why', () => {
    const a = addTrack(t.db, { duration: 900 });
    env.playback.load(a, 'A');
    assert.throws(() => env.playback.deckLoopRegion('A', 10, 18), /10 минут/);
  });
});

describe('handing state over after a restart', () => {
  it('a fresh server adopts what Foundry still plays', () => {
    const a = addTrack(t.db, { duration: 200 });
    const amb = addTrack(t.db, { kind: 'ambience' });
    env.playback.load(a, 'A');
    env.playback.deckPlay('A');
    env.playback.deckLoopRegion('A', 20, 30);
    env.playback.play({ trackId: amb });
    env.playback.setBus('environment', 0.4);
    const snap = env.playback.snapshot();

    const fresh = playbackFor(t.db);
    assert.equal(fresh.playback.adopt(snap), true);
    const v = fresh.playback.view();
    assert.equal(v.decks.A.status, 'playing');
    assert.equal(v.decks.A.trackId, a);
    assert.deepEqual(v.decks.A.loopRegion, { start: 20, end: 30 });
    assert.equal(v.buses.environment.volume, 0.4);
    assert.equal(fresh.playback.snapshot().sounds.length, 2);
    fresh.playback.hardStop();
  });

  it('does not adopt over its own sound, nor an empty snapshot', () => {
    const a = addTrack(t.db);
    const empty = env.playback.snapshot();
    assert.equal(env.playback.adopt(empty), false);
    env.playback.load(a, 'A');
    env.playback.deckPlay('A');
    assert.equal(env.playback.adopt(env.playback.snapshot()), false);
  });
});

describe('safety', () => {
  it('a hard stop silences everything', () => {
    const a = addTrack(t.db);
    const amb = addTrack(t.db, { kind: 'ambience' });
    env.playback.load(a, 'A');
    env.playback.deckPlay('A');
    env.playback.play({ trackId: amb });
    env.hub.clear();
    env.playback.hardStop();
    assert.equal(env.playback.snapshot().sounds.length, 0);
    assert.ok(env.hub.ops().includes('stopAll'));
    assert.notEqual(deck('A').status, 'playing');
  });
});

describe('rooms and whispers', () => {
  const ilya = { id: 'u-ilya', isGM: false };
  const masha = { id: 'u-masha', isGM: false };
  const gm = { id: 'u-gm', isGM: true };
  const plays = () => env.hub.audio().flatMap((c) => (c.op === 'play' ? [c] : []));
  const audiences = () => env.hub.audio().flatMap((c) => (c.op === 'audience' ? [c.audience] : []));

  it('each client works out what it hears: its room, the table, or a whisper', () => {
    const a = { rooms: [{ id: 'r1', mode: 'replace' as const, players: [ilya.id] }, { id: 'r2', mode: 'overlay' as const, players: [masha.id] }], monitor: null };
    // The table: everyone in no room, and those in a room that only adds to it.
    assert.deepEqual([ilya, masha, gm].map((u) => hears(a, {}, u)), [false, true, true]);
    // A room: its players only; the game master hears it when listening there.
    assert.deepEqual([ilya, masha, gm].map((u) => hears(a, { room: 'r1' }, u)), [true, false, false]);
    assert.equal(hears({ ...a, monitor: 'r1' }, { room: 'r1' }, gm), true);
    assert.equal(hears({ ...a, monitor: 'r1' }, {}, gm), false, 'listening to a room that replaces the table');
    // A whisper: the players named, and the game master.
    assert.deepEqual([ilya, masha, gm].map((u) => hears(a, { to: [masha.id] }, u)), [false, true, true]);
  });

  it('music sent into a room is the room’s music, changed with a crossfade, and leaves the decks alone', () => {
    const a = addTrack(t.db);
    const b = addTrack(t.db);
    const room = env.playback.createRoom('Видение Ильи', 'replace', [ilya.id]);
    env.hub.clear();
    env.playback.play({ trackId: a, room });
    const first = plays()[0]!;
    assert.deepEqual([first.room, first.bus, first.deck, first.to], [room, 'music', undefined, undefined]);
    assert.equal(deck('A').status, 'idle');
    assert.equal(env.playback.view().rooms[0]!.music, first.id);
    // The same track again changes nothing; another one crossfades.
    env.hub.clear();
    env.playback.play({ trackId: a, room });
    assert.deepEqual(env.hub.ops(), []);
    env.playback.play({ trackId: b, room });
    assert.deepEqual(env.hub.ops(), ['stop', 'play']);
    assert.equal(env.playback.view().rooms[0]!.music, plays()[0]!.id);
    assert.throws(() => env.playback.play({ trackId: a, room: 'nope' }), /Комната не найдена/);
  });

  it('whispers effects and ambience to some players, but not music', () => {
    const fx = addTrack(t.db, { kind: 'sfx' });
    const music = addTrack(t.db);
    env.playback.play({ trackId: fx, to: [masha.id, masha.id, ilya.id] });
    assert.deepEqual(plays()[0]!.to, [masha.id, ilya.id]);
    assert.deepEqual(env.playback.view().playing[0]!.to, [masha.id, ilya.id]);
    assert.throws(() => env.playback.play({ trackId: music, to: [masha.id] }), /шёпотом/);
  });

  it('counts ambience layers per place, and a scene changes only its own place', () => {
    const room = env.playback.createRoom('Подвал');
    const layers = Array.from({ length: 7 }, () => addTrack(t.db, { kind: 'ambience' }));
    for (const id of layers.slice(0, 6)) env.playback.play({ trackId: id });
    assert.throws(() => env.playback.play({ trackId: layers[6]! }), /уже 6/);
    // A room has six of its own.
    env.playback.play({ trackId: layers[6]!, room });
    env.hub.clear();
    env.playback.applyScene([{ trackId: layers[0]!, volume: 1 }], { room });
    const stopped = env.hub.audio().flatMap((c) => (c.op === 'stop' ? [c.id] : []));
    assert.equal(stopped.length, 1, 'only the room’s own layer goes');
    assert.equal(plays()[0]!.room, room);
    assert.equal(env.playback.soundsOf(layers[0]!).length, 1, 'the table keeps its layer');
    assert.equal(env.playback.soundsOf(layers[0]!, { room }).length, 1);
    assert.throws(() => env.playback.applyScene([{ trackId: layers[0]!, volume: 1 }], { to: [ilya.id] }), /шёпотом/);
  });

  it('tells every client who is where, keeps it between sessions, and a removed room fades out', () => {
    const amb = addTrack(t.db, { kind: 'ambience' });
    const store = memoryRooms();
    const s = new PlaybackService(env.repo, env.hub as never, { load: () => DEFAULT_MIX, save: () => {} }, store);
    const room = s.createRoom('  Видение  ', 'replace');
    s.movePlayer(ilya.id, room);
    s.movePlayer(masha.id, room);
    s.setMonitor(room);
    assert.deepEqual(audiences().at(-1), { rooms: [{ id: room, mode: 'replace', players: [ilya.id, masha.id] }], monitor: room });
    // A player is in one room at most.
    const other = s.createRoom('Лес', 'overlay', [masha.id]);
    assert.deepEqual(s.audience().rooms.map((r) => r.players), [[ilya.id], [masha.id]]);
    // Rooms survive a restart: names, modes, players, where the game master listens.
    const again = new PlaybackService(env.repo, env.hub as never, { load: () => DEFAULT_MIX, save: () => {} }, store);
    assert.deepEqual(again.view().rooms.map((r) => [r.name, r.mode, r.players]), [['Видение', 'replace', [ilya.id]], ['Лес', 'overlay', [masha.id]]]);
    assert.equal(again.view().monitor, room);
    // Removing a room stops its sounds and brings its players back to the table.
    s.play({ trackId: amb, room });
    env.hub.clear();
    s.removeRoom(room);
    assert.deepEqual(env.hub.ops(), ['stop', 'audience']);
    assert.deepEqual(s.audience(), { rooms: [{ id: other, mode: 'overlay', players: [masha.id] }], monitor: null });
    s.hardStop();
    again.hardStop();
  });

  it('a snapshot carries rooms and whispers, and a restarted server picks the room’s music back up', () => {
    const music = addTrack(t.db);
    const fx = addTrack(t.db, { kind: 'ambience' });
    const store = memoryRooms();
    const s = new PlaybackService(env.repo, env.hub as never, { load: () => DEFAULT_MIX, save: () => {} }, store);
    const room = s.createRoom('Видение', 'replace', [ilya.id]);
    s.play({ trackId: music, room });
    s.play({ trackId: fx, to: [masha.id] });
    const snap = s.snapshot();
    assert.deepEqual(snap.sounds.map((x) => [x.room, x.to]), [[room, undefined], [undefined, [masha.id]]]);
    assert.deepEqual(snap.audience?.rooms[0]?.players, [ilya.id]);
    const fresh = new PlaybackService(env.repo, env.hub as never, { load: () => DEFAULT_MIX, save: () => {} }, store);
    assert.equal(fresh.adopt(snap), true);
    assert.equal(fresh.view().rooms[0]!.music, snap.sounds[0]!.id);
    assert.deepEqual(fresh.view().playing.map((p) => p.to ?? p.room), [room, [masha.id]]);
    s.hardStop();
    fresh.hardStop();
  });
});
