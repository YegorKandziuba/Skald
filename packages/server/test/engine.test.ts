// The Foundry module's audio engine with rooms and whispers, on a pretend Foundry: each client plays only what it
// hears, a move between rooms fades one out and the other in at the right place, and the game master's client still
// keeps every sound for players who join late.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { Audience, AudioCommand, PlaybackSnapshot, SoundState } from '@skald/shared';

// ---------------------------------------------------------------- a pretend browser and Foundry

class FakeParam {
  value = 1;
  setTargetAtTime(v: number) { this.value = v; }
  cancelScheduledValues() {}
  setValueAtTime(v: number) { this.value = v; }
  linearRampToValueAtTime(v: number) { this.value = v; }
  setValueCurveAtTime(c: Float32Array) { this.value = c[c.length - 1]!; }
}
class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  constructor(readonly context: FakeCtx) {}
  connect<T>(n: T) { return n; }
}
class FakeCtx {
  currentTime = 0;
  destination = {};
  gainNode = new FakeNode(this);
  createGain() { return new FakeNode(this); }
}

type Event = { op: 'play' | 'stop'; src: string; offset?: number; fade?: number };
let events: Event[] = [];
let now = 1_000_000;

class FakeSound {
  loaded = false;
  failed = false;
  playing = false;
  duration = 100;
  buffer = null;
  destination: unknown = null;
  loop = false;
  #end: (() => void) | null = null;
  readonly context: FakeCtx;
  constructor(readonly src: string, o: { context: FakeCtx }) { this.context = o.context; }
  async load() { this.loaded = true; return this; }
  async play(o: { offset: number; fade: number }) { this.playing = true; events.push({ op: 'play', src: this.src, offset: Math.round(o.offset * 10) / 10, fade: o.fade }); return this; }
  async stop(o: { fade?: number } = {}) { this.playing = false; events.push({ op: 'stop', src: this.src, fade: o.fade }); return this; }
  async fade() {}
  addEventListener(type: string, fn: () => void) { if (type === 'end') this.#end = fn; }
  get currentTime() { return 0; }
  /** The track played to its end. */
  end() { this.playing = false; this.#end?.(); }
}

const g = globalThis as Record<string, unknown>;
g.window = { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: number) => clearTimeout(t) };
g.BiquadFilterNode = class extends FakeNode {};
g.foundry = { audio: { Sound: FakeSound } };
const user = { id: 'u-ilya', name: 'Илья', isGM: false };
g.game = {
  user,
  time: { get serverTime() { return now; } },
  audio: { locked: false, music: new FakeCtx(), environment: new FakeCtx(), interface: new FakeCtx(), awaitFirstGesture: async () => {} },
};

// Loaded by a path in a variable, so the server's type check (no browser, no Foundry types) does not take the module in.
interface Engine { apply(cmd: AudioCommand): void; snapshot(): PlaybackSnapshot; onEnded: (id: string) => void }
const ENGINE = '../../foundry-module/src/engine.ts';
const { AudioEngine } = (await import(ENGINE)) as { AudioEngine: new () => Engine };

// ---------------------------------------------------------------- helpers

/** Let loads and starts (promises) run. */
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
const sound = (id: string, p: Partial<SoundState> = {}): AudioCommand => ({
  op: 'play', fadeMs: 600, id, bus: 'environment', src: `skald-cache/${id}.ogg`, loop: true, volume: 1, duration: 100, offset: 10, at: now, ...p,
});
const audience = (a: Audience, fadeMs = 2000): AudioCommand => ({ op: 'audience', audience: a, fadeMs });
const vision: Audience = { rooms: [{ id: 'r1', mode: 'replace', players: ['u-ilya'] }], monitor: null };
const heartbeat: Audience = { rooms: [{ id: 'r1', mode: 'overlay', players: ['u-ilya'] }], monitor: null };
const table: Audience = { rooms: [{ id: 'r1', mode: 'replace', players: [] }], monitor: null };
const as = (id: string, isGM = false) => { user.id = id; user.isGM = isGM; };
const starts = () => events.filter((e) => e.op === 'play').map((e) => e.src.slice(12, -4));
const stops = () => events.filter((e) => e.op === 'stop').map((e) => e.src.slice(12, -4));

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
  events = [];
  now = 1_000_000;
  as('u-ilya');
});
afterEach(() => mock.timers.reset());

describe('the engine in rooms', () => {
  it('a player in a room that replaces the table hears only the room; back at the table, the table comes back where it is now', async () => {
    const e = new AudioEngine();
    e.apply(audience(vision, 0));
    e.apply(sound('rain'));
    e.apply(sound('dream', { room: 'r1', bus: 'music' }));
    await settle();
    assert.deepEqual(starts(), ['dream']);
    // Five seconds later Илья is back at the table: the dream fades out over 2 s, the rain fades in at 15 s.
    now += 5000;
    events = [];
    e.apply(audience(table));
    await settle();
    assert.deepEqual(events, [
      { op: 'stop', src: 'skald-cache/dream.ogg', fade: 2000 },
      { op: 'play', src: 'skald-cache/rain.ogg', offset: 15, fade: 2000 },
    ]);
    // The game master's snapshot for late joiners still has both sounds, and who is where.
    const snap = e.snapshot();
    assert.deepEqual(snap.sounds.map((s) => s.id).sort(), ['dream', 'rain']);
    assert.deepEqual(snap.audience, table);
  });

  it('a room on top of the table adds to it; the game master listens wherever chosen and hears every whisper', async () => {
    const e = new AudioEngine();
    e.apply(audience(heartbeat, 0));
    e.apply(sound('rain'));
    e.apply(sound('heart', { room: 'r1' }));
    e.apply(sound('psst', { to: ['u-masha'], bus: 'interface', loop: false, duration: 3, offset: 0 }));
    await settle();
    assert.deepEqual(starts().sort(), ['heart', 'rain'], 'Илья: the table and the room, not Маша’s whisper');

    as('u-gm', true);
    events = [];
    const gm = new AudioEngine();
    gm.apply(audience(heartbeat, 0));
    gm.apply(sound('rain'));
    gm.apply(sound('heart', { room: 'r1' }));
    gm.apply(sound('psst', { to: ['u-masha'], bus: 'interface', loop: false, duration: 3, offset: 0 }));
    await settle();
    assert.deepEqual(starts().sort(), ['psst', 'rain'], 'the game master: the table and the whisper');
    events = [];
    gm.apply(audience({ ...heartbeat, monitor: 'r1' }));
    await settle();
    assert.deepEqual(starts(), ['heart'], 'listening to the room (it adds to the table, so the rain stays)');
  });

  it('a transition at the table does not wait for a deck a player in a room never starts', async () => {
    const e = new AudioEngine();
    e.apply(audience(vision, 0));
    e.apply(sound('old', { bus: 'music', deck: 'A' }));
    e.apply({ op: 'batch', cmds: [
      sound('new', { bus: 'music', deck: 'B' }),
      { op: 'stop', id: 'old', fadeMs: 300, at: now + 4000, follow: 'new' },
    ] });
    await settle();
    assert.deepEqual(starts(), []);
    now += 4100;
    mock.timers.tick(4100);
    await settle();
    // Back at the table later: only the new deck plays, the old one is gone for good.
    e.apply(audience(table));
    await settle();
    assert.deepEqual(starts(), ['new']);
    assert.deepEqual(e.snapshot().sounds.map((s) => s.id), ['new']);
  });

  it('a one-shot nobody here hears is forgotten when it would have ended, and the game master’s client reports the end', async () => {
    as('u-gm', true);
    const gm = new AudioEngine();
    const ended: string[] = [];
    gm.onEnded = (id) => ended.push(id);
    gm.apply(audience(vision, 0));
    // Only Илья's room hears this one; the game master listens to the table.
    gm.apply(sound('bell', { room: 'r1', bus: 'interface', loop: false, duration: 3, offset: 0 }));
    await settle();
    assert.deepEqual(starts(), []);
    now += 3100;
    mock.timers.tick(3100);
    assert.deepEqual(ended, ['bell']);
    assert.deepEqual(gm.snapshot().sounds, []);
  });

  it('a sound stopped while silent stays stopped, and a quick move back and forth leaves it playing once', async () => {
    const e = new AudioEngine();
    e.apply(audience(table, 0));
    e.apply(sound('rain'));
    await settle();
    e.apply(audience(vision));
    e.apply(audience(table));
    await settle();
    assert.deepEqual(starts(), ['rain', 'rain']);
    assert.deepEqual(stops(), ['rain']);
    e.apply(audience(vision));
    e.apply({ op: 'stop', id: 'rain', fadeMs: 500 });
    e.apply(audience(table));
    await settle();
    assert.equal(starts().length, 2, 'not started again after the stop');
  });
});
