// Plays audio commands with Foundry's own audio engine. Runs the same way on the GM and on every player.
//
// Each of Foundry's three audio contexts gets a bus in front of its master gain (the player's volume slider):
//   sound → [sound gain] → bus.input → bus.duck → bus.fader → ctx.gainNode → speakers
// Music on a deck takes a detour through the deck's own filter and crossfader gain:
//   sound → deck.input → deck.filter (filter transition) → deck.gain (crossfader) → music bus.input
// The engine keeps the *desired* state even before the browser lets audio play (no click yet),
// and starts everything at the right position as soon as audio is unlocked.
//
// Rooms and whispers: every client keeps every sound, but plays only those it hears (`hears` in the shared package).
// A player moved to another room fades out what they no longer hear and fades in, at the right place in the track,
// what they hear now. The game master's client keeps the full picture too: it answers players who join late.
import {
  BUSES, DECKS, FILTER_OPEN_HZ, NO_AUDIENCE, PARAM_DEFAULTS, PARAMS, hears, rampValue, xfadeGain,
  type Audience, type AudioCommand, type BusId, type DeckId, type ParamId, type PlaybackSnapshot, type Ramp, type SoundState,
} from '@skald/shared';
import { LoopPlayer } from './loop.ts';

interface Bus {
  input: GainNode;
  duck: GainNode;
  fader: GainNode;
}

interface Deck {
  input: GainNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

interface Entry {
  state: SoundState & { at: number };
  sound: FoundrySound | null;
  starting: boolean;
  cancelled: boolean;
  /** How late (ms) the sound really started on this client; null until it starts. */
  shift: number | null;
  /** Transition commands timed against this sound, waiting for it to start. */
  followers: AudioCommand[];
  /** A loop inside the track is playing instead of the Foundry sound. */
  loop?: LoopPlayer;
  /** The decoded track, kept to build loops from. */
  buffer?: AudioBuffer | null;
  /** The loaded Foundry sound, idle while a loop plays: it takes over again when the loop is released. */
  idle?: FoundrySound;
  /** This client hears the sound (its room, or a whisper to it). Sounds it does not hear are kept, not played. */
  heard: boolean;
  /** A one-shot this client does not hear: forgotten when it would have ended. */
  endTimer?: number;
}

const LOOP_LEAD_SEC = 0.03;
const LOOP_FADE_SEC = 0.05;
const DEFAULT_SMOOTH_MS = 600;

type TimedRamp = Ramp & { at: number };

const END_SLACK_SEC = 0.05;
/** Ducking: quick dip, slow recovery (time constants of setTargetAtTime: ~3τ to settle). */
const DUCK_ATTACK_TAU = 0.05;
const DUCK_RELEASE_TAU = 0.27;
const DUCKED_BUSES: readonly BusId[] = ['music', 'environment'];
/** The "game master speaking" dip shares the ducking with sound effects under this id. */
const TALK_ID = '__talk';

/** Does a sound loop a part of its track? */
const hasRegion = (s: SoundState) => s.loopStart !== undefined && s.loopEnd !== undefined && s.loopEnd > s.loopStart;

/** Schedule a parameter move on an AudioParam, picking it up midway when the move already started. */
function schedule(param: AudioParam, ctx: BaseAudioContext, id: ParamId, r: TimedRamp, map: (v: number) => number) {
  const nowMs = game.time.serverTime;
  const ct = ctx.currentTime;
  param.cancelScheduledValues(ct);
  const endMs = r.at + r.ms;
  if (endMs <= nowMs) { param.setValueAtTime(map(r.to), ct); return; }
  const startMs = Math.max(nowMs, r.at);
  const t0 = ct + (startMs - nowMs) / 1000;
  // Hold the starting value until the move begins (commands carry a small head start).
  if (startMs > nowMs) param.setValueAtTime(map(r.from), ct);
  if (r.ms <= 0) { param.setValueAtTime(map(r.to), t0); return; }
  const dur = (endMs - startMs) / 1000;
  const n = Math.max(2, Math.min(1200, Math.ceil(dur * 100)));
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) curve[i] = map(rampValue(id, r, r.at, startMs + ((endMs - startMs) * i) / (n - 1)));
  try {
    param.setValueCurveAtTime(curve, t0, dur);
  } catch {
    param.setValueAtTime(map(r.to), t0 + dur);
  }
}

export class AudioEngine {
  #buses = new Map<BusId, Bus>();
  #decks = new Map<DeckId, Deck>();
  #entries = new Map<string, Entry>();
  #params = new Map<ParamId, TimedRamp>();
  /** Parameter moves due later (the filter reopening after a wash): applied shortly before their time. */
  #deferred = new Map<ParamId, number>();
  #stopTimers = new Map<string, number>();
  /** Loads in flight, by file: two loads of the same file at once can stall the browser, so they never overlap. */
  #loads = new Map<string, Promise<void>>();
  /** Preloaded music sounds not used yet: the deck that starts the file takes it. */
  #spare = new Map<string, FoundrySound>();
  /** Sounds that make music and ambience dip, with their depth. */
  #duckers = new Map<string, number>();
  #duckTarget = 1;
  busVolumes: Record<BusId, number> = { music: 1, environment: 1, interface: 1 };
  /** Called when a one-shot finishes by itself. */
  onEnded: ((id: string) => void) | null = null;
  /** Something failed to play on this client (reported to the game master). */
  /** A sound failed to start (the reason), or null once one starts fine again. */
  onError: ((message: string | null) => void) | null = null;
  /** Foundry sounds that already carry our "end" listener (an idle sound is reused after a loop). */
  #listening = new WeakSet<FoundrySound>();
  /** Who is in which room. */
  #audience: Audience = NO_AUDIENCE;

  constructor() {
    if (game.audio.locked) void game.audio.awaitFirstGesture().then(() => this.#realize());
  }

  get unlocked() {
    return !game.audio.locked && !!game.audio.music;
  }

  #ctx(bus: BusId): FoundryAudioContext | undefined {
    return game.audio[bus];
  }

  #bus(id: BusId): Bus | null {
    const existing = this.#buses.get(id);
    if (existing) return existing;
    const ctx = this.#ctx(id);
    if (!ctx) return null;
    const input = ctx.createGain();
    const duck = ctx.createGain();
    const fader = ctx.createGain();
    fader.gain.value = this.busVolumes[id];
    duck.gain.value = DUCKED_BUSES.includes(id) ? this.#duckTarget : 1;
    input.connect(duck).connect(fader).connect(ctx.gainNode ?? ctx.destination);
    const bus = { input, duck, fader };
    this.#buses.set(id, bus);
    return bus;
  }

  #deck(id: DeckId): Deck | null {
    const existing = this.#decks.get(id);
    if (existing) return existing;
    const ctx = this.#ctx('music');
    const bus = this.#bus('music');
    if (!ctx || !bus) return null;
    const input = ctx.createGain();
    const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: FILTER_OPEN_HZ, Q: 1 });
    const gain = ctx.createGain();
    gain.gain.value = xfadeGain(id, this.#paramNow('xfade'));
    input.connect(filter).connect(gain).connect(bus.input);
    const deck = { input, filter, gain };
    this.#decks.set(id, deck);
    this.#scheduleParam('xfade');
    this.#scheduleParam(id === 'A' ? 'filterA' : 'filterB');
    return deck;
  }

  /** Apply one command. Returns quickly: loading and fades continue in the background. */
  apply(cmd: AudioCommand) {
    switch (cmd.op) {
      case 'play': {
        const { op: _op, fadeMs, delayMs: _d, ...state } = cmd;
        this.#upsert({ ...state, at: cmd.at ?? game.time.serverTime }, fadeMs);
        return;
      }
      case 'stop': {
        const c = this.#follow(cmd);
        if (!c || c.op !== 'stop') return;
        const wait = (c.at ?? 0) - game.time.serverTime;
        window.clearTimeout(this.#stopTimers.get(c.id));
        if (wait > 15) {
          this.#stopTimers.set(c.id, window.setTimeout(() => { this.#stopTimers.delete(c.id); this.#stop(c.id, c.fadeMs); }, wait));
          return;
        }
        return this.#stop(c.id, c.fadeMs);
      }
      case 'keep':
        window.clearTimeout(this.#stopTimers.get(cmd.id));
        this.#stopTimers.delete(cmd.id);
        for (const e of this.#entries.values()) e.followers = e.followers.filter((f) => !(f.op === 'stop' && f.id === cmd.id));
        return;
      case 'volume': return this.#volume(cmd.id, cmd.volume, cmd.rampMs);
      case 'loop': return this.#loop(cmd.id, cmd.loop);
      case 'seek': return this.#seek(cmd.id, cmd.offset, cmd.fadeMs, cmd.at ?? game.time.serverTime);
      case 'loopRegion': return this.#loopRegion(cmd.id, cmd.start, cmd.end, cmd.loop, cmd.smoothMs, cmd.clip);
      case 'talk': return this.#setDucker(TALK_ID, cmd.depth);
      case 'bus': return this.#busVolume(cmd.bus, cmd.volume, cmd.rampMs);
      case 'param': {
        const c = this.#follow(cmd);
        if (!c || c.op !== 'param') return;
        return this.#setParam(c.param, { from: c.from, to: c.to, ms: c.ms, at: c.at ?? game.time.serverTime }, !!c.follow);
      }
      case 'preload': return this.#preload(cmd.src, cmd.bus);
      case 'stopAll':
        for (const t of this.#stopTimers.values()) window.clearTimeout(t);
        this.#stopTimers.clear();
        for (const id of [...this.#entries.keys()]) this.#stop(id, cmd.fadeMs);
        return;
      case 'audience':
        this.#audience = cmd.audience;
        return this.#rehear(cmd.fadeMs);
      case 'snapshot': return this.reconcile(cmd.snapshot);
      case 'batch': for (const c of cmd.cmds) this.apply(c); return;
    }
  }

  /** The state every client should be in right now: used to answer players who join or reload. */
  snapshot(): PlaybackSnapshot {
    const buses = Object.fromEntries(BUSES.map((b) => [b, { volume: this.busVolumes[b] }])) as PlaybackSnapshot['buses'];
    const sounds = [...this.#entries.values()].filter((e) => !e.cancelled).map((e) => ({ ...e.state }));
    return { buses, sounds, params: Object.fromEntries(this.#params), talk: this.#duckers.get(TALK_ID) ?? null, audience: this.#audience };
  }

  /** The same, with every position as of right now (no `at`): for a server that restarted and picks up. */
  snapshotNow(): PlaybackSnapshot {
    const snap = this.snapshot();
    snap.sounds = [...this.#entries.values()].filter((e) => !e.cancelled).map((e) => {
      const ctx = this.#ctx(e.state.bus);
      let offset = ctx ? this.#positionOf(e, ctx, 0) : e.state.offset + Math.max(0, game.time.serverTime - e.state.at) / 1000;
      if (!e.loop && e.state.loop && e.state.duration) offset %= e.state.duration;
      const { at: _at, ...rest } = e.state;
      return { ...rest, offset };
    });
    return snap;
  }

  /** Is audio allowed in this browser yet (the first click in the Foundry window)? */
  get audible() {
    return this.unlocked;
  }

  /** Bring this client in line with a snapshot: start what is missing, stop what is extra, fix volumes and the mix. */
  reconcile(snap: PlaybackSnapshot) {
    const now = game.time.serverTime;
    if (snap.audience) this.#audience = snap.audience;
    for (const b of BUSES) if (snap.buses[b]) this.#busVolume(b, snap.buses[b].volume, 300);
    for (const p of PARAMS) {
      const r = snap.params?.[p] ?? { from: PARAM_DEFAULTS[p], to: PARAM_DEFAULTS[p], ms: 0 };
      this.#setParam(p, { ...r, at: r.at ?? now });
    }
    this.#setDucker(TALK_ID, snap.talk ?? null);
    const wanted = new Set(snap.sounds.map((s) => s.id));
    for (const id of [...this.#entries.keys()]) if (!wanted.has(id)) this.#stop(id, 600);
    for (const s of snap.sounds) {
      const e = this.#entries.get(s.id);
      if (e && !e.cancelled) { this.#volume(s.id, s.volume, 300); this.#loop(s.id, s.loop); }
      else this.#upsert({ ...s, at: s.at ?? now }, 600);
    }
    this.#rehear(600);
  }

  // ------------------------------------------------------------ rooms

  #hears(state: SoundState): boolean {
    return hears(this.#audience, state, { id: game.user.id, isGM: game.user.isGM });
  }

  /** Who is where changed: start what this client hears now, silence what it no longer does. */
  #rehear(fadeMs: number) {
    for (const e of this.#entries.values()) {
      if (e.cancelled) continue;
      const now = this.#hears(e.state);
      if (now === e.heard) continue;
      e.heard = now;
      if (now) {
        window.clearTimeout(e.endTimer);
        e.endTimer = undefined;
        if (this.unlocked && !e.sound && !e.loop && !e.starting) void this.#start(e, fadeMs);
      } else this.#silence(e, fadeMs);
    }
  }

  /** Stop playing a sound this client no longer hears, but keep it: it may come back, and late joiners need it. */
  #silence(e: Entry, fadeMs: number) {
    this.#setDucker(e.state.id, null);
    const s = e.sound;
    e.sound = null;
    if (s?.playing) { void s.stop({ fade: fadeMs }); }
    e.loop?.stop(fadeMs / 1000);
    e.loop = undefined;
    // Transition steps waiting for this sound to start would wait for ever.
    if (e.shift === null) this.#release(e, 0);
    this.#armEnd(e);
  }

  /** A one-shot nobody here hears still ends: forget it then (and the game master's client reports the end). */
  #armEnd(e: Entry) {
    window.clearTimeout(e.endTimer);
    e.endTimer = undefined;
    const s = e.state;
    if (s.loop || hasRegion(s) || !s.duration) return;
    const left = s.at + (s.duration - s.offset) * 1000 - game.time.serverTime;
    e.endTimer = window.setTimeout(() => {
      if (this.#entries.get(s.id) !== e || e.heard) return;
      this.#entries.delete(s.id);
      this.onEnded?.(s.id);
    }, Math.max(0, left) + 50);
  }

  // ------------------------------------------------------------ mix parameters

  #paramNow(id: ParamId): number {
    const r = this.#params.get(id);
    return r ? rampValue(id, r, r.at, game.time.serverTime) : PARAM_DEFAULTS[id];
  }

  /**
   * A fresh move replaces whatever this parameter was doing, including transition moves still waiting.
   * A transition's later step (`timed`) instead waits for its moment, so it does not cut the move before it.
   */
  #setParam(id: ParamId, r: TimedRamp, timed = false) {
    const wait = r.at - game.time.serverTime;
    if (timed && wait > 250) {
      window.clearTimeout(this.#deferred.get(id));
      this.#deferred.set(id, window.setTimeout(() => { this.#deferred.delete(id); this.#setParam(id, r, true); }, wait - 100));
      return;
    }
    if (!timed) {
      window.clearTimeout(this.#deferred.get(id));
      this.#deferred.delete(id);
      for (const e of this.#entries.values()) e.followers = e.followers.filter((f) => !(f.op === 'param' && f.param === id));
    }
    this.#params.set(id, r);
    this.#scheduleParam(id);
  }

  /**
   * Time a transition command against the incoming sound: shifted by its lateness once it plays,
   * held back while it is still loading (null), or left as is when this client does not have it.
   */
  #follow(cmd: AudioCommand): AudioCommand | null {
    if ((cmd.op !== 'param' && cmd.op !== 'stop') || !cmd.follow) return cmd;
    const e = this.#entries.get(cmd.follow);
    if (!e || e.cancelled || !e.heard) return cmd;
    if (e.shift === null) { e.followers.push(cmd); return null; }
    return e.shift > 0 && cmd.at !== undefined ? { ...cmd, at: cmd.at + e.shift } : cmd;
  }

  /** The incoming sound started (or failed): run what was waiting for it. */
  #release(entry: Entry, shift: number) {
    entry.shift = shift;
    const waiting = entry.followers;
    entry.followers = [];
    for (const c of waiting) this.apply(c);
  }

  /** The audio params a mix parameter drives, and how its value maps onto each. */
  #targets(id: ParamId): { param: AudioParam; ctx: BaseAudioContext; map: (v: number) => number }[] {
    const hz = (v: number) => v;
    switch (id) {
      case 'xfade':
        return DECKS.flatMap((d) => {
          const deck = this.#decks.get(d);
          return deck ? [{ param: deck.gain.gain, ctx: deck.gain.context, map: (v: number) => xfadeGain(d, v) }] : [];
        });
      case 'filterA':
      case 'filterB': {
        const deck = this.#decks.get(id === 'filterA' ? 'A' : 'B');
        return deck ? [{ param: deck.filter.frequency, ctx: deck.filter.context, map: hz }] : [];
      }
      default:
        // A parameter this version does not have (an older deck app): nothing to drive.
        return [];
    }
  }

  #scheduleParam(id: ParamId) {
    const r = this.#params.get(id);
    if (!r) return;
    for (const t of this.#targets(id)) schedule(t.param, t.ctx, id, r, t.map);
  }

  // ------------------------------------------------------------ ducking

  #setDucker(id: string, depth: number | null) {
    if (depth) this.#duckers.set(id, depth);
    else if (!this.#duckers.delete(id)) return;
    const target = 1 - Math.max(0, ...this.#duckers.values());
    if (target === this.#duckTarget) return;
    const tau = target < this.#duckTarget ? DUCK_ATTACK_TAU : DUCK_RELEASE_TAU;
    this.#duckTarget = target;
    for (const b of DUCKED_BUSES) {
      const bus = this.#buses.get(b);
      if (bus) bus.duck.gain.setTargetAtTime(target, bus.duck.context.currentTime, tau);
    }
  }

  // ------------------------------------------------------------ sounds

  #upsert(state: SoundState & { at: number }, fadeMs: number) {
    const old = this.#entries.get(state.id);
    if (old && !old.cancelled) return;
    const entry: Entry = { state, sound: null, starting: false, cancelled: false, shift: null, followers: [], heard: this.#hears(state) };
    this.#entries.set(state.id, entry);
    if (!entry.heard) this.#armEnd(entry);
    else if (this.unlocked) void this.#start(entry, fadeMs);
  }

  /** Build the buses and decks and start every desired sound (after the first click unlocks audio). */
  #realize() {
    for (const b of BUSES) this.#bus(b);
    for (const d of DECKS) this.#deck(d);
    for (const p of PARAMS) this.#scheduleParam(p);
    for (const e of this.#entries.values()) if (!e.sound && !e.loop && !e.starting && !e.cancelled && e.heard) void this.#start(e, 800);
  }

  async #start(entry: Entry, fadeMs: number) {
    const { state } = entry;
    const ctx = this.#ctx(state.bus);
    const bus = this.#bus(state.bus);
    const deck = state.deck ? this.#deck(state.deck) : null;
    if (!ctx || !bus) return;
    entry.starting = true;
    try {
      const sound = entry.idle ?? await this.#load(state.src, ctx);
      entry.idle = undefined;
      if (entry.cancelled) return;
      // Moved out of the room while the file loaded: keep the file for when it comes back.
      if (!entry.heard) { entry.idle = sound; return; }
      entry.buffer = sound.buffer ?? null;
      sound.destination = deck?.input ?? bus.input;
      // Work out where the track should be at this very moment: loading takes time and players join late.
      const lateSec = (game.time.serverTime - state.at) / 1000;
      const duration = state.duration ?? sound.duration ?? null;
      const region = hasRegion(state);
      let offset = state.offset + Math.max(0, lateSec);
      if (region && state.offset < state.loopEnd! && offset >= state.loopEnd!) {
        offset = state.loopStart! + ((offset - state.loopStart!) % (state.loopEnd! - state.loopStart!));
      } else if (state.loop && duration) offset %= duration;
      if (!state.loop && !region && duration && offset >= duration - END_SLACK_SEC) { this.#entries.delete(state.id); this.#release(entry, 0); return; }
      const delay = lateSec < 0 ? -lateSec : 0;
      if (region && (sound.buffer || state.loopClip)) {
        const into = offset >= state.loopStart! && offset < state.loopEnd! ? offset - state.loopStart! : 0;
        const src = sound.buffer ?? (await this.#load(state.loopClip!.src, ctx)).buffer;
        if (!src) throw new Error('клип петли не загрузился');
        const base = sound.buffer ? 0 : state.loopClip!.offset;
        if (entry.cancelled) return;
        if (!entry.heard) { entry.idle = sound; return; }
        entry.loop = new LoopPlayer(ctx, src, state.loopStart! - base, state.loopEnd! - base, (state.loopSmoothMs ?? DEFAULT_SMOOTH_MS) / 1000,
          deck?.input ?? bus.input, state.volume, into, ctx.currentTime + delay, Math.max(LOOP_FADE_SEC, fadeMs / 1000), base);
        entry.idle = sound;
        this.#release(entry, Math.max(0, game.time.serverTime - state.at));
        this.onError?.(null);
        return;
      }
      entry.sound = sound;
      if (!this.#listening.has(sound)) {
        this.#listening.add(sound);
        sound.addEventListener('end', () => {
          if (this.#entries.get(state.id) !== entry || entry.sound !== sound) return;
          this.#entries.delete(state.id);
          this.#setDucker(state.id, null);
          this.onEnded?.(state.id);
        });
      }
      await sound.play({ loop: state.loop, offset, volume: state.volume, fade: fadeMs, delay });
      // A stop that arrived while we were starting could not stop a sound that was not playing yet.
      if (entry.cancelled) { await sound.stop({ fade: 200 }); return; }
      // The same for a move to another room.
      // Not awaited: a move straight back must find the sound free to start again.
      if (!entry.heard) { if (entry.sound === sound) entry.sound = null; void sound.stop({ fade: 200 }); return; }
      if (state.duck) this.#setDucker(state.id, state.duck);
      this.#release(entry, Math.max(0, game.time.serverTime - state.at));
      this.onError?.(null);
    } catch (err) {
      console.error('Skald | не удалось запустить', state.src, err);
      this.onError?.(`не удалось запустить ${state.src.split('/').pop()}: ${(err as Error)?.message ?? err}`);
      if (this.#entries.get(state.id) === entry) this.#entries.delete(state.id);
      this.#release(entry, 0);
    } finally {
      entry.starting = false;
    }
  }

  #stop(id: string, fadeMs: number) {
    const e = this.#entries.get(id);
    this.#setDucker(id, null);
    if (!e) return;
    window.clearTimeout(e.endTimer);
    e.cancelled = true;
    this.#entries.delete(id);
    if (e.sound?.playing) void e.sound.stop({ fade: fadeMs });
    e.loop?.stop(fadeMs / 1000);
    e.loop = undefined;
  }

  #volume(id: string, volume: number, rampMs: number) {
    const e = this.#entries.get(id);
    if (!e) return;
    e.state.volume = volume;
    if (e.sound?.playing) void e.sound.fade(volume, { duration: rampMs });
    e.loop?.setVolume(volume, rampMs / 1000);
  }

  #loop(id: string, loop: boolean) {
    const e = this.#entries.get(id);
    if (!e || e.state.loop === loop) return;
    e.state.loop = loop;
    // While a part of the track loops, the flag waits: it applies once the loop is released.
    if (e.sound && !e.loop) e.sound.loop = loop;
  }

  /** Jump within a playing sound: the old playback dips out, a new one starts at `offset` at time `at`. */
  #seek(id: string, offset: number, fadeMs: number, at: number) {
    const e = this.#entries.get(id);
    if (!e) return;
    e.state.offset = offset;
    e.state.at = at;
    if (!e.heard) { this.#armEnd(e); return; }
    if (e.starting) return; // the start under way reads the new position when it is ready
    if (e.loop) {
      const s = e.state;
      if (hasRegion(s) && offset >= s.loopStart! && offset < s.loopEnd!) { e.loop.jump(offset - s.loopStart!, fadeMs / 1000); return; }
      e.loop.stop(fadeMs / 1000);
      e.loop = undefined;
    }
    const old = e.sound;
    e.sound = null;
    if (old?.playing) void old.stop({ fade: fadeMs });
    if (this.unlocked) void this.#start(e, fadeMs);
  }

  /** A long (streamed) track: its loop plays from the clip the server cut of that part. */
  async #loopFromClip(e: Entry, ctx: BaseAudioContext, start: number, end: number, smoothMs: number | undefined, clip: { src: string; offset: number }) {
    let buffer: AudioBuffer | null;
    try {
      buffer = (await this.#load(clip.src, ctx as AudioContext)).buffer;
    } catch (err) {
      this.onError?.(`клип петли не загрузился: ${(err as Error)?.message ?? err}`);
      return;
    }
    // The loop may have changed, the sound stopped or the player left the room while the clip was loading.
    if (!buffer || this.#entries.get(e.state.id) !== e || !e.heard || e.state.loopStart !== start || e.state.loopEnd !== end) return;
    const pos = this.#positionOf(e, ctx, LOOP_LEAD_SEC);
    const into = pos >= start && pos < end ? pos - start : 0;
    const dest = e.state.deck ? this.#deck(e.state.deck)?.input : this.#bus(e.state.bus)?.input;
    if (!dest) return;
    const old = e.loop;
    e.loop = new LoopPlayer(ctx, buffer, start - clip.offset, end - clip.offset, (smoothMs ?? DEFAULT_SMOOTH_MS) / 1000, dest, e.state.volume, into,
      ctx.currentTime + LOOP_LEAD_SEC, LOOP_FADE_SEC, clip.offset);
    old?.stop(LOOP_FADE_SEC);
    if (e.sound) {
      const s = e.sound;
      e.sound = null;
      e.idle = s;
      if (s.playing) void s.stop({ fade: LOOP_FADE_SEC * 1000 });
    }
    e.state.offset = start + into;
    e.state.at = game.time.serverTime + LOOP_LEAD_SEC * 1000;
  }

  /** Where a sound is in its track (seconds), `lead` seconds from now. */
  #positionOf(e: Entry, ctx: BaseAudioContext, lead: number): number {
    if (e.loop) return e.loop.positionAt(ctx.currentTime + lead);
    let pos = e.state.offset + (game.time.serverTime + lead * 1000 - e.state.at) / 1000;
    if (e.state.loop && e.state.duration) pos %= e.state.duration;
    return pos;
  }

  /**
   * Loop a part of a playing track, or release it. The loop takes over from the track with a short crossfade
   * at the same place in the music, and hands back the same way.
   */
  #loopRegion(id: string, start: number | null, end: number | null, loop: boolean, smoothMs?: number, clip?: { src: string; offset: number }) {
    const e = this.#entries.get(id);
    if (!e) return;
    e.state.loop = loop;
    e.state.loopStart = start ?? undefined;
    e.state.loopEnd = end ?? undefined;
    e.state.loopSmoothMs = smoothMs;
    e.state.loopClip = clip;
    // A start under way (or after the first click, or on coming into the room) reads the new loop.
    if (e.starting || !this.unlocked || !e.heard) return;
    const ctx = this.#ctx(e.state.bus);
    if (!ctx) return;
    if (start === null || end === null) {
      if (!e.loop) return;
      const pos = e.loop.positionAt(ctx.currentTime + LOOP_LEAD_SEC);
      e.loop.stop(LOOP_FADE_SEC);
      e.loop = undefined;
      e.state.offset = pos;
      e.state.at = game.time.serverTime + LOOP_LEAD_SEC * 1000;
      void this.#start(e, LOOP_FADE_SEC * 1000);
      return;
    }
    if (!e.buffer && !clip) { console.warn('Skald | петля недоступна: нет клипа для длинного трека'); return; }
    if (!e.buffer) return void this.#loopFromClip(e, ctx, start, end, smoothMs, clip!);
    const pos = this.#positionOf(e, ctx, LOOP_LEAD_SEC);
    const into = pos >= start && pos < end ? pos - start : 0;
    const dest = e.state.deck ? this.#deck(e.state.deck)?.input : this.#bus(e.state.bus)?.input;
    if (!dest) return;
    const old = e.loop;
    e.loop = new LoopPlayer(ctx, e.buffer, start, end, (smoothMs ?? DEFAULT_SMOOTH_MS) / 1000, dest, e.state.volume, into, ctx.currentTime + LOOP_LEAD_SEC, LOOP_FADE_SEC);
    old?.stop(LOOP_FADE_SEC);
    if (e.sound) {
      const s = e.sound;
      e.sound = null;
      e.idle = s;
      if (s.playing) void s.stop({ fade: LOOP_FADE_SEC * 1000 });
    }
    e.state.offset = start + into;
    e.state.at = game.time.serverTime + LOOP_LEAD_SEC * 1000;
  }

  #busVolume(bus: BusId, volume: number, rampMs: number) {
    this.busVolumes[bus] = volume;
    const b = this.#buses.get(bus);
    const ctx = this.#ctx(bus);
    if (!b || !ctx) return;
    const t = ctx.currentTime;
    b.fader.gain.cancelScheduledValues(t);
    b.fader.gain.setValueAtTime(b.fader.gain.value, t);
    b.fader.gain.linearRampToValueAtTime(volume, t + rampMs / 1000);
  }

  /** A loaded sound for a file: the preloaded one if it is waiting, otherwise a fresh load (after any load of the same file). */
  async #load(src: string, ctx: AudioContext): Promise<FoundrySound> {
    const take = () => {
      const spare = this.#spare.get(src);
      if (!spare || spare.context !== ctx) return null;
      this.#spare.delete(src);
      return spare;
    };
    const ready = take();
    if (ready) return ready;
    const inflight = this.#loads.get(src);
    if (inflight) {
      await inflight;
      const spare = take();
      if (spare) return spare;
    }
    const sound = new foundry.audio.Sound(src, { context: ctx });
    const p = sound.load().then(() => undefined);
    this.#loads.set(src, p);
    try { await p; } finally { if (this.#loads.get(src) === p) this.#loads.delete(src); }
    if (!sound.loaded || sound.failed) throw new Error(`файл не загрузился: ${src}`);
    return sound;
  }

  /** Load a file ahead of its start (a cued deck), so the transition begins without a network wait. */
  #preload(src: string, bus: BusId) {
    const ctx = this.#ctx(bus);
    if (!ctx || this.#spare.has(src) || this.#loads.has(src)) return;
    const sound = new foundry.audio.Sound(src, { context: ctx });
    const p = sound.load().then(() => {
      if (!sound.loaded || sound.failed) return;
      this.#spare.set(src, sound);
      // Keep only the latest few: each holds a decoded track in memory.
      while (this.#spare.size > 4) this.#spare.delete(this.#spare.keys().next().value!);
    }).catch((err) => console.warn('Skald | предзагрузка не удалась', src, err));
    this.#loads.set(src, p);
    void p.finally(() => { if (this.#loads.get(src) === p) this.#loads.delete(src); });
  }

  /** Debug view of what this client is playing and how the mix stands. */
  get debug() {
    return {
      sounds: [...this.#entries.values()].map((e) => ({
        id: e.state.id, src: e.state.src, bus: e.state.bus, deck: e.state.deck ?? null, loop: e.state.loop, playing: !!e.sound?.playing || !!e.loop,
        heard: e.heard, room: e.state.room ?? null, to: e.state.to ?? null,
        time: e.loop ? e.loop.positionAt(e.loop ? (this.#ctx(e.state.bus)?.currentTime ?? 0) : 0) : e.sound?.currentTime ?? null,
        region: e.loop ? { start: e.loop.start, end: e.loop.end, period: e.loop.period } : null,
      })),
      params: Object.fromEntries(PARAMS.map((p) => [p, Math.round(this.#paramNow(p) * 1000) / 1000])),
      nodes: {
        deckA: this.#decks.get('A') ? { gain: this.#decks.get('A')!.gain.gain.value, hz: this.#decks.get('A')!.filter.frequency.value } : null,
        deckB: this.#decks.get('B') ? { gain: this.#decks.get('B')!.gain.gain.value, hz: this.#decks.get('B')!.filter.frequency.value } : null,
        duck: { music: this.#buses.get('music')?.duck.gain.value ?? null, environment: this.#buses.get('environment')?.duck.gain.value ?? null },
      },
      duckers: Object.fromEntries(this.#duckers),
    };
  }
}
