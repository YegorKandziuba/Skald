// The playback service: decks, transitions, loops (also on long tracks), and handing state over after a restart.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { eq } from 'drizzle-orm';
import { tracks } from '../src/db/schema.ts';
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
    assert.throws(() => env.playback.load(b, 'A'), /звучит/);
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
