// The server is the source of truth for what plays. It turns console intents into low-level audio commands
// for the Foundry module and keeps enough state to rebuild playback after a reload (the snapshot).
//
// Music runs on two decks, A and B, mixed by an equal-power crossfader. A transition starts the waiting deck
// and moves the crossfader to it (smooth), closes the outgoing deck through a low-pass filter (filter wash),
// or cuts on the peak of a stinger (impact cut). Ambience plays as up to six looping layers, sound effects as
// one-shots that can make the music and ambience dip.
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  BUSES, DECKS, FILTER_OPEN_HZ, PARAM_DEFAULTS, PARAMS, dbToGain, otherDeck, playGainDb, rampValue, xfadeGain,
  type AudioCommand, type BusId, type DeckId, type DeckStatus, type DeckView, type MixSettings, type ParamId,
  type PlaybackSnapshot, type PlaybackView, type QueueView, type Ramp, type SceneLayer, type SoundState, type Track, type TrackKind, type TransitionPreset,
} from '@skald/shared';
import type { LibraryRepo } from '../library/repo.ts';
import type { Hub } from '../ws/hub.ts';
import { cleanMixSettings } from './settings.ts';

interface ActiveSound extends SoundState {
  trackId: string;
  title: string;
  kind: TrackKind;
  /** Server clock (ms) when the sound is at `offset`; in the future for a sound that starts after a delay. */
  since: number;
  endTimer?: NodeJS.Timeout;
}

interface DeckSlot {
  status: DeckStatus;
  trackId: string | null;
  title: string | null;
  src: string | null;
  loop: boolean;
  /** Deck volume 0..1, set by the user. */
  volume: number;
  gainDb: number;
  duration: number | null;
  cueStartSec: number;
  soundId: string | null;
  /** Where the deck starts from when cued or paused. */
  position: number;
  /** A part of the track looping (seconds), kept while the deck pauses and resumes. */
  loopRegion: { start: number; end: number } | null;
  /** The clip a long track's loop plays from (see SoundState.loopClip). */
  loopClip: { src: string; offset: number } | null;
}

/** A parameter move on the server clock. */
interface Move { from: number; to: number; ms: number; since: number }

interface Transition {
  preset: TransitionPreset;
  from: DeckId;
  to: DeckId;
  since: number;
  ms: number;
  timer: NodeJS.Timeout;
  /** The outgoing deck's sound: clients stop it themselves at the end of their transition. */
  oldSoundId: string | null;
}

/** Cuts the clip a long track's loop plays from: track, loop start and end, seam length in ms. */
export type LoopClipper = (trackId: string, start: number, end: number, smoothMs: number) => Promise<{ src: string; offset: number }>;

export interface MixStore {
  load(): MixSettings;
  save(s: MixSettings): void;
}

const BUS_FOR_KIND: Record<TrackKind, BusId> = { music: 'music', ambience: 'environment', sfx: 'interface' };
const STOP_FADE: Record<BusId, number> = { music: 1500, environment: 2000, interface: 150 };
const MAX_LAYERS = 6;
const WASH_HZ = 300;
const IMPACT_CUT_MS = 200;
/**
 * Clients run the end of a transition themselves, timed against the moment the new deck really started for them.
 * Long after that the server repeats the clean-up for anyone who joined mid-transition.
 */
const SAFETY_CLEANUP_MS = 10000;
const FILTER_PARAM: Record<DeckId, ParamId> = { A: 'filterA', B: 'filterB' };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const newId = () => randomUUID().slice(0, 12);
const MIN_LOOP_SEC = 0.5;
const SEEK_FADE_MS = 60;
/** Foundry streams tracks longer than this from a media element: their loops play from a clip. */
const LONG_TRACK_SEC = 600;
const emptyDeck = (): DeckSlot => ({
  loopRegion: null,
  loopClip: null,
  status: 'idle', trackId: null, title: null, src: null, loop: true, volume: 1, gainDb: 0, duration: null, cueStartSec: 0, soundId: null, position: 0,
});

export class PlaybackService {
  buses: Record<BusId, { volume: number }> = { music: { volume: 1 }, environment: { volume: 1 }, interface: { volume: 1 } };
  settings: MixSettings;
  #sounds = new Map<string, ActiveSound>();
  #decks: Record<DeckId, DeckSlot> = { A: emptyDeck(), B: emptyDeck() };
  #params = Object.fromEntries(PARAMS.map((p) => [p, { from: PARAM_DEFAULTS[p], to: PARAM_DEFAULTS[p], ms: 0, since: 0 }])) as Record<ParamId, Move>;
  #talk = false;
  #transition: Transition | null = null;
  /** The playlist queue listens to every change (to follow the decks) and shows itself in the view. */
  onChange: (() => void) | null = null;
  /** A deck's track played to its end by itself (not stopped by anyone). */
  onDeckEnded: ((deck: DeckId, soundId: string) => void) | null = null;
  queueView: () => QueueView | null = () => null;

  /** Set by the server: cuts loop clips for long tracks. */
  loopClipper: LoopClipper | null = null;
  /** The newest loop request per deck: a slow clip must not override a newer request. */
  #loopRequest: Record<DeckId, number> = { A: 0, B: 0 };

  constructor(private readonly repo: LibraryRepo, private readonly hub: Hub, private readonly store: MixStore) {
    this.settings = store.load();
  }

  // ---------------------------------------------------------------- plumbing

  #send(cmd: AudioCommand) {
    this.hub.broadcast({ type: 'audio', cmd }, 'foundry');
  }

  #sendAll(cmds: (AudioCommand | null)[]) {
    const list = cmds.filter((c): c is AudioCommand => !!c);
    if (list.length === 1) this.#send(list[0]!);
    else if (list.length) this.#send({ op: 'batch', cmds: list });
  }

  #emitView() {
    // The consoles and the game master's panel in Foundry.
    this.hub.broadcast({ type: 'playback.state', state: this.view(), serverTime: Date.now() }, 'all');
    this.onChange?.();
  }

  /**
   * The server restarted while Foundry kept playing: take over what the game master's client plays instead of
   * silencing it. Only when the server itself has nothing going on (it is the source of truth otherwise).
   */
  adopt(snap: PlaybackSnapshot): boolean {
    if (this.#sounds.size || !snap.sounds.length) return false;
    const now = Date.now();
    for (const b of BUSES) if (snap.buses?.[b]) this.buses[b] = { volume: clamp(snap.buses[b].volume, 0, 1) };
    for (const st of snap.sounds) {
      const trackId = path.basename(st.src, path.extname(st.src));
      const t = this.repo.get(trackId);
      const s: ActiveSound = {
        id: st.id, bus: st.bus, deck: st.deck, src: st.src, loop: st.loop, volume: st.volume, duration: st.duration, offset: st.offset,
        duck: st.duck, loopStart: st.loopStart, loopEnd: st.loopEnd, loopSmoothMs: st.loopSmoothMs, loopClip: st.loopClip,
        since: now, trackId, title: t?.title ?? trackId,
        kind: t?.kind ?? (st.bus === 'environment' ? 'ambience' : st.bus === 'interface' ? 'sfx' : 'music'),
      };
      this.#sounds.set(s.id, s);
      this.#setEndTimer(s);
      if (st.deck) {
        const gainDb = t ? playGainDb(t) : 0;
        Object.assign(this.#decks[st.deck], {
          status: 'playing', trackId, title: s.title, src: st.src, loop: st.loop, volume: clamp(st.volume / dbToGain(gainDb), 0, 1), gainDb,
          duration: st.duration, cueStartSec: t?.cueStartSec ?? 0, soundId: s.id, position: st.offset,
          loopRegion: st.loopStart !== undefined && st.loopEnd !== undefined ? { start: st.loopStart, end: st.loopEnd } : null,
          loopClip: st.loopClip ?? null,
        } satisfies Partial<DeckSlot>);
      }
    }
    for (const p of PARAMS) {
      const r = snap.params?.[p];
      if (r) this.#params[p] = { from: r.to, to: r.to, ms: 0, since: now };
    }
    this.#talk = snap.talk != null;
    this.#emitView();
    return true;
  }

  /** Let the queue refresh the consoles after it changed its own state. */
  emitView() {
    this.#emitView();
  }

  /** Track that can play in Foundry right now, or an error the console shows. */
  #ready(trackId: string): Track & { foundryPath: string } {
    const t = this.repo.get(trackId);
    if (!t) throw new Error('Трек не найден');
    if (!t.foundryPath || t.missing) throw new Error(`«${t.title}» ещё не готов для Foundry`);
    return t as Track & { foundryPath: string };
  }

  /** Position of a sound right now, wrapped for loops (a loop inside the track first, then the whole track). */
  #positionNow(s: ActiveSound): number {
    let pos = s.offset + Math.max(0, Date.now() - s.since) / 1000;
    if (s.loopStart !== undefined && s.loopEnd !== undefined && s.offset < s.loopEnd && pos >= s.loopEnd) {
      pos = s.loopStart + ((pos - s.loopStart) % (s.loopEnd - s.loopStart));
    } else if (s.loop && s.duration) pos %= s.duration;
    return pos;
  }

  /** Make the sound's position "now" its new starting point (before a change of how it wraps). */
  #reanchor(s: ActiveSound) {
    s.offset = this.#positionNow(s);
    s.since = Date.now();
  }

  #param(id: ParamId, t = Date.now()): number {
    const m = this.#params[id];
    return rampValue(id, m, m.since, t);
  }

  /** Move a mix parameter to `to` over `ms`, starting `delayMs` from now (from the start of sound `follow`, if given). */
  #move(id: ParamId, to: number, ms: number, delayMs = 0, follow?: string): AudioCommand {
    const since = Date.now() + delayMs;
    const from = this.#param(id, since);
    this.#params[id] = { from, to, ms, since };
    return { op: 'param', param: id, from, to, ms, delayMs, follow };
  }

  #setEndTimer(s: ActiveSound) {
    clearTimeout(s.endTimer);
    s.endTimer = undefined;
    if (s.loop || !s.duration || s.loopEnd !== undefined) return;
    // The GM module reports the end of a one-shot; this timer is the fallback when it does not.
    const left = s.duration - s.offset + Math.max(0, s.since - Date.now()) / 1000;
    s.endTimer = setTimeout(() => this.ended(s.id), left * 1000 + 3000);
  }

  #add(s: ActiveSound, fadeMs: number, delayMs = 0): AudioCommand {
    this.#sounds.set(s.id, s);
    this.#setEndTimer(s);
    const { trackId: _t, title: _ti, kind: _k, since: _s, endTimer: _e, ...state } = s;
    return { op: 'play', fadeMs, delayMs, ...state };
  }

  #drop(id: string, fadeMs: number, delayMs = 0): AudioCommand | null {
    const s = this.#sounds.get(id);
    if (!s) return null;
    clearTimeout(s.endTimer);
    this.#sounds.delete(id);
    return { op: 'stop', id, fadeMs, delayMs };
  }

  // ---------------------------------------------------------------- views and snapshot

  view(): PlaybackView {
    const now = Date.now();
    const decks = Object.fromEntries(DECKS.map((d) => {
      const slot = this.#decks[d];
      const s = slot.soundId ? this.#sounds.get(slot.soundId) : undefined;
      const view: DeckView = {
        id: d, status: slot.status, trackId: slot.trackId, title: slot.title, loop: slot.loop, volume: slot.volume,
        duration: slot.duration, cueStartSec: slot.cueStartSec,
        offset: s ? s.offset : slot.position, since: s ? s.since : now, loopRegion: slot.loopRegion,
      };
      return [d, view];
    })) as Record<DeckId, DeckView>;
    const t = this.#transition;
    return {
      buses: structuredClone(this.buses),
      playing: [...this.#sounds.values()].map((s) => ({
        id: s.id, trackId: s.trackId, title: s.title, kind: s.kind, bus: s.bus, deck: s.deck, loop: s.loop, volume: s.volume,
        duck: !!s.duck, duration: s.duration, since: s.since, offset: s.offset,
      })),
      decks,
      mix: {
        xfade: { ...this.#params.xfade },
        talk: this.#talk,
        transition: t ? { preset: t.preset, from: t.from, to: t.to, since: t.since, ms: t.ms } : null,
        settings: { ...this.settings },
      },
      queue: this.queueView(),
    };
  }

  /** What every client should be playing right now: sounds at their current position, moves still under way. */
  snapshot(): PlaybackSnapshot {
    const now = Date.now();
    const sounds: SoundState[] = [];
    for (const s of this.#sounds.values()) {
      const offset = this.#positionNow(s);
      if (!s.loop && s.duration && offset >= s.duration) continue;
      sounds.push({ id: s.id, bus: s.bus, deck: s.deck, src: s.src, loop: s.loop, volume: s.volume, duration: s.duration, offset, duck: s.duck, loopStart: s.loopStart, loopEnd: s.loopEnd, loopSmoothMs: s.loopSmoothMs, loopClip: s.loopClip });
    }
    const params: Partial<Record<ParamId, Ramp>> = {};
    for (const p of PARAMS) {
      const m = this.#params[p];
      const left = m.since + m.ms - now;
      params[p] = left > 0 ? { from: this.#param(p, now), to: m.to, ms: Math.min(left, m.ms) } : { from: m.to, to: m.to, ms: 0 };
    }
    return { buses: structuredClone(this.buses), sounds, params, talk: this.#talk ? this.settings.talkDepth : null };
  }

  // ---------------------------------------------------------------- decks

  /** What a deck holds right now, with its position (for the playlist queue). */
  deckState(d: DeckId) {
    const slot = this.#decks[d];
    const s = slot.soundId ? this.#sounds.get(slot.soundId) : undefined;
    return {
      status: slot.status, trackId: slot.trackId, soundId: slot.soundId, loop: slot.loop, duration: slot.duration,
      position: s ? this.#positionNow(s) : slot.position,
    };
  }

  get liveDeck(): DeckId | null {
    return this.#liveDeck();
  }

  get sideDeck(): DeckId {
    return this.#sideDeck();
  }

  get transitioning(): boolean {
    return !!this.#transition;
  }

  /** Start a loaded deck on its own: the crossfader moves to it. */
  startSolo(d: DeckId) {
    this.#startSolo(d);
  }

  /** The deck the audience hears: the only one playing, or the one the crossfader leans to. */
  #liveDeck(): DeckId | null {
    const playing = DECKS.filter((d) => this.#decks[d].status === 'playing');
    if (playing.length <= 1) return playing[0] ?? null;
    return this.#param('xfade') < 0.5 ? 'A' : 'B';
  }

  #audible(d: DeckId) {
    return this.#decks[d].status === 'playing' && xfadeGain(d, this.#param('xfade')) > 0.05;
  }

  #inTransition(d: DeckId) {
    return !!this.#transition && (this.#transition.from === d || this.#transition.to === d);
  }

  /** Start a cued or paused deck: returns the play command, or null when it already plays. */
  #startDeck(d: DeckId, fadeMs: number, delayMs = 0): AudioCommand | null {
    const slot = this.#decks[d];
    if (slot.status === 'idle') throw new Error(`Дека ${d} пуста: загрузите в неё трек`);
    if (slot.status === 'playing') return null;
    if (slot.status === 'cued' && slot.trackId) {
      // The start point or gain may have been changed since the track was loaded.
      const t = this.repo.get(slot.trackId);
      if (t) { slot.cueStartSec = t.cueStartSec; slot.gainDb = playGainDb(t); slot.position = t.cueStartSec; }
    }
    const s: ActiveSound = {
      id: newId(), bus: 'music', deck: d, src: slot.src!, loop: slot.loop, volume: clamp(slot.volume * dbToGain(slot.gainDb), 0, 2),
      duration: slot.duration, offset: slot.position, since: Date.now() + delayMs, trackId: slot.trackId!, title: slot.title!, kind: 'music',
      loopStart: slot.loopRegion?.start, loopEnd: slot.loopRegion?.end, loopSmoothMs: slot.loopRegion ? this.settings.loopSmoothMs : undefined,
      loopClip: slot.loopRegion ? slot.loopClip ?? undefined : undefined,
    };
    slot.status = 'playing';
    slot.soundId = s.id;
    return this.#add(s, fadeMs, delayMs);
  }

  /** Stop a deck's sound and leave the deck cued at its start point (or paused where it was). */
  #haltDeck(d: DeckId, fadeMs: number, mode: 'cue' | 'pause' = 'cue', delayMs = 0): AudioCommand | null {
    const slot = this.#decks[d];
    if (slot.status === 'idle') return null;
    const s = slot.soundId ? this.#sounds.get(slot.soundId) : undefined;
    let pos = slot.cueStartSec;
    if (mode === 'pause') {
      pos = s ? this.#positionNow(s) : slot.position;
      if (!slot.loop && slot.duration && pos >= slot.duration - 0.5) { pos = slot.cueStartSec; mode = 'cue'; }
    }
    const cmd = slot.soundId ? this.#drop(slot.soundId, fadeMs, delayMs) : null;
    slot.soundId = null;
    slot.status = mode === 'pause' ? 'paused' : 'cued';
    slot.position = pos;
    // Stopped back to the start point: the loop inside the track goes too (a pause keeps it).
    if (mode === 'cue') slot.loopRegion = null;
    return cmd;
  }

  /** Put a track on a deck, ready to start from its start point. Every client preloads it. */
  load(trackId: string, deck?: DeckId, force = false): DeckId {
    const t = this.#ready(trackId);
    const live = this.#liveDeck();
    const d = deck ?? (live ? otherDeck(live) : this.#decks.A.status === 'idle' ? 'A' : this.#decks.B.status === 'idle' ? 'B' : otherDeck(this.#sideDeck()));
    const slot = this.#decks[d];
    const cmds: (AudioCommand | null)[] = [];
    if (slot.status === 'playing') {
      if (this.#inTransition(d)) throw new Error('Идёт переход: дождитесь его конца');
      if (this.#audible(d) && !force) throw new Error(`Дека ${d} сейчас звучит. Загрузите трек в другую деку.`);
      cmds.push(this.#haltDeck(d, 300));
    }
    Object.assign(slot, {
      status: 'cued', trackId: t.id, title: t.title, src: t.foundryPath, loop: t.playback === 'loop', gainDb: playGainDb(t),
      duration: t.durationSec, cueStartSec: t.cueStartSec, soundId: null, position: t.cueStartSec, loopRegion: null, loopClip: null,
    } satisfies Partial<DeckSlot>);
    cmds.push({ op: 'preload', src: t.foundryPath, bus: 'music' });
    this.#sendAll(cmds);
    this.#emitView();
    return d;
  }

  /** The deck the crossfader leans to. */
  #sideDeck(): DeckId {
    return this.#param('xfade') < 0.5 ? 'A' : 'B';
  }

  deckPlay(d: DeckId) {
    const slot = this.#decks[d];
    if (slot.status === 'playing') return;
    const alone = this.#decks[otherDeck(d)].status !== 'playing';
    // Nothing else plays: bring the crossfader to this deck so the start is heard.
    const cmds = alone ? [this.#move('xfade', d === 'A' ? 0 : 1, 0)] : [];
    cmds.push(this.#startDeck(d, slot.status === 'paused' ? 300 : alone ? 800 : 300)!);
    this.#sendAll(cmds);
    this.#emitView();
  }

  deckPause(d: DeckId) {
    if (this.#decks[d].status !== 'playing') return;
    if (this.#inTransition(d)) this.#abortTransition();
    this.#sendAll([this.#haltDeck(d, 400, 'pause')]);
    this.#emitView();
  }

  deckStop(d: DeckId) {
    if (this.#inTransition(d)) this.#abortTransition();
    this.#sendAll([this.#haltDeck(d, this.#audible(d) ? 1500 : 200)]);
    this.#emitView();
  }

  deckEject(d: DeckId) {
    if (this.#inTransition(d)) this.#abortTransition();
    const cmd = this.#haltDeck(d, this.#audible(d) ? 1500 : 200);
    const volume = this.#decks[d].volume;
    this.#decks[d] = { ...emptyDeck(), volume };
    this.#sendAll([cmd]);
    this.#emitView();
  }

  deckVolume(d: DeckId, volume: number) {
    const slot = this.#decks[d];
    slot.volume = clamp(volume, 0, 1);
    const s = slot.soundId ? this.#sounds.get(slot.soundId) : undefined;
    if (s) {
      s.volume = clamp(slot.volume * dbToGain(slot.gainDb), 0, 2);
      this.#send({ op: 'volume', id: s.id, volume: s.volume, rampMs: 120 });
    }
    this.#emitView();
  }

  deckLoop(d: DeckId, loop: boolean) {
    const slot = this.#decks[d];
    slot.loop = loop;
    const s = slot.soundId ? this.#sounds.get(slot.soundId) : undefined;
    if (s) {
      // Re-anchor the position so the end timer counts from the real place in the track.
      this.#reanchor(s);
      s.loop = loop;
      this.#setEndTimer(s);
      this.#send({ op: 'loop', id: s.id, loop });
    }
    this.#emitView();
  }

  /**
   * Jump within the track: a playing deck dips for a moment and goes on from `sec` for everyone together;
   * a stopped deck will start from there. A jump out of a running loop releases the loop.
   */
  deckSeek(d: DeckId, sec: number) {
    const slot = this.#decks[d];
    if (slot.status === 'idle') return;
    const max = Math.max(0, (slot.duration ?? Infinity) - 0.5);
    const to = clamp(sec, 0, max);
    const cmds: AudioCommand[] = [];
    const r = slot.loopRegion;
    if (r && (to < r.start || to >= r.end)) cmds.push(...this.#releaseLoop(d));
    const s = slot.soundId ? this.#sounds.get(slot.soundId) : undefined;
    if (s) {
      s.offset = to;
      s.since = Date.now();
      this.#setEndTimer(s);
      cmds.push({ op: 'seek', id: s.id, offset: to, fadeMs: SEEK_FADE_MS });
    } else {
      slot.position = to;
    }
    this.#sendAll(cmds);
    this.#emitView();
  }

  /** Loop the part of the track between `start` and `end` (seconds); start null releases the loop. */
  deckLoopRegion(d: DeckId, start: number | null, end?: number) {
    const slot = this.#decks[d];
    if (slot.status === 'idle') return;
    if (start === null) {
      this.#sendAll(this.#releaseLoop(d));
      this.#emitView();
      return;
    }
    const dur = slot.duration ?? Infinity;
    const a = clamp(start, 0, dur);
    const b = clamp(end ?? a + 8, 0, dur);
    if (b - a < MIN_LOOP_SEC) throw new Error('Петля слишком короткая: нужно хотя бы полсекунды');
    const request = ++this.#loopRequest[d];
    if ((slot.duration ?? 0) > LONG_TRACK_SEC) {
      // A streamed track: cut a clip of that part first (about a second), then loop it.
      if (!this.loopClipper) throw new Error('Петля для треков длиннее 10 минут сейчас недоступна');
      const trackId = slot.trackId!;
      void this.loopClipper(trackId, a, b, this.settings.loopSmoothMs).then((clip) => {
        if (this.#loopRequest[d] !== request || this.#decks[d].trackId !== trackId) return;
        this.#applyLoopRegion(d, a, b, clip);
      }).catch((err) => this.hub.broadcast({ type: 'error', message: `Не удалось подготовить петлю: ${(err as Error).message}` }, 'console'));
      return;
    }
    this.#applyLoopRegion(d, a, b, null);
  }

  #applyLoopRegion(d: DeckId, a: number, b: number, clip: { src: string; offset: number } | null) {
    const slot = this.#decks[d];
    if (slot.status === 'idle') return;
    slot.loopRegion = { start: a, end: b };
    slot.loopClip = clip;
    const cmds: AudioCommand[] = [];
    const s = slot.soundId ? this.#sounds.get(slot.soundId) : undefined;
    if (s) {
      const pos = this.#positionNow(s);
      s.loopStart = a;
      s.loopEnd = b;
      this.#setEndTimer(s);
      s.loopSmoothMs = this.settings.loopSmoothMs;
      s.loopClip = clip ?? undefined;
      cmds.push({ op: 'loopRegion', id: s.id, start: a, end: b, loop: s.loop, smoothMs: s.loopSmoothMs, clip: clip ?? undefined });
      // Outside the new loop: go to its start, so the loop is heard at once.
      if (pos < a || pos >= b) {
        s.offset = a;
        s.since = Date.now();
        cmds.push({ op: 'seek', id: s.id, offset: a, fadeMs: SEEK_FADE_MS });
      } else {
        s.offset = pos;
        s.since = Date.now();
      }
    } else if (slot.position < a || slot.position >= b) {
      slot.position = a;
    }
    this.#sendAll(cmds);
    this.#emitView();
  }

  /** Release a deck's loop: the track plays on from where it is. */
  #releaseLoop(d: DeckId): AudioCommand[] {
    const slot = this.#decks[d];
    this.#loopRequest[d]++;
    if (!slot.loopRegion) return [];
    slot.loopRegion = null;
    slot.loopClip = null;
    const s = slot.soundId ? this.#sounds.get(slot.soundId) : undefined;
    if (!s) return [];
    this.#reanchor(s);
    s.loopStart = undefined;
    s.loopEnd = undefined;
    s.loopClip = undefined;
    this.#setEndTimer(s);
    return [{ op: 'loopRegion', id: s.id, start: null, end: null, loop: s.loop }];
  }

  /** "Голос мастера": music and ambience stay down while the game master speaks. */
  talk(on: boolean) {
    this.#talk = on;
    this.#send({ op: 'talk', depth: on ? this.settings.talkDepth : null });
    this.#emitView();
  }

  // ---------------------------------------------------------------- crossfader and transitions

  /** Manual crossfader move: the console sends ~20 positions a second, each glides over 60 ms. */
  xfade(x: number) {
    this.#abortTransition();
    this.#send(this.#move('xfade', clamp(x, 0, 1), 60));
    this.#emitView();
  }

  /** Move from the deck the audience hears to the other one. Nothing playing: the loaded deck just starts. */
  transition(preset: TransitionPreset = this.settings.preset, ms: number = this.settings.autoMixMs) {
    if (this.#transition) throw new Error('Переход уже идёт');
    const live = this.#liveDeck();
    let target: DeckId;
    if (live) target = otherDeck(live);
    else {
      const side = this.#sideDeck();
      target = this.#decks[otherDeck(side)].status !== 'idle' ? otherDeck(side) : side;
    }
    if (this.#decks[target].status === 'idle') throw new Error(`Дека ${target} пуста: загрузите в неё трек`);
    if (!live) return this.#startSolo(target);

    const goal = target === 'A' ? 0 : 1;
    const oldSoundId = this.#decks[live].soundId;
    const cmds: (AudioCommand | null)[] = [];
    let total: number;
    // Everything after the new deck's start is timed against it (`follow`): see AudioCommand.
    const startNew = (fadeMs: number, delayMs = 0) => {
      const cmd = this.#startDeck(target, fadeMs, delayMs);
      cmds.push(cmd);
      return cmd?.op === 'play' ? cmd.id : undefined;
    };
    if (preset === 'impact_cut') {
      const peak = this.settings.impactDelayMs;
      const stinger = this.settings.stingerId ? this.repo.get(this.settings.stingerId) : null;
      if (stinger?.foundryPath && !stinger.missing) {
        // The stinger sits on the music bus, outside both decks: the crossfader does not touch it.
        cmds.push(this.#add({
          id: newId(), bus: 'music', src: stinger.foundryPath, loop: false, volume: clamp(dbToGain(playGainDb(stinger)), 0, 2),
          duration: stinger.durationSec, offset: 0, since: Date.now(), trackId: stinger.id, title: stinger.title, kind: stinger.kind,
        }, 0));
      }
      const anchor = startNew(0, peak);
      cmds.push(this.#move('xfade', goal, IMPACT_CUT_MS, peak, anchor));
      total = peak + IMPACT_CUT_MS;
      if (oldSoundId) cmds.push({ op: 'stop', id: oldSoundId, fadeMs: 100, delayMs: total + 50, follow: anchor });
    } else {
      const anchor = startNew(0);
      cmds.push(this.#move('xfade', goal, ms, 0, anchor));
      if (preset === 'filter_wash') cmds.push(this.#move(FILTER_PARAM[live], WASH_HZ, ms, 0, anchor));
      total = ms;
      if (oldSoundId) cmds.push({ op: 'stop', id: oldSoundId, fadeMs: 300, delayMs: total + 50, follow: anchor });
      if (preset === 'filter_wash') cmds.push(this.#move(FILTER_PARAM[live], FILTER_OPEN_HZ, 0, total + 500, anchor));
    }
    this.#transition = {
      preset, from: live, to: target, since: Date.now(), ms: total, oldSoundId,
      timer: setTimeout(() => this.#finishTransition(), total + 100),
    };
    this.#sendAll(cmds);
    this.#emitView();
  }

  /** Nothing is playing: start the deck on its own, crossfader on its side. */
  #startSolo(d: DeckId) {
    this.#sendAll([this.#move('xfade', d === 'A' ? 0 : 1, 0), this.#startDeck(d, this.#decks[d].status === 'paused' ? 300 : 1500)]);
    this.#emitView();
  }

  /** The crossfader reached the new deck: the old one is cued again. Clients already stop it on their own. */
  #finishTransition() {
    const t = this.#transition;
    if (!t) return;
    this.#transition = null;
    this.#haltDeck(t.from, 300);
    this.#emitView();
    // Clean-up for clients that joined mid-transition and never got the transition's own stop.
    setTimeout(() => {
      const cmds: AudioCommand[] = [];
      if (t.oldSoundId && !this.#sounds.has(t.oldSoundId)) cmds.push({ op: 'stop', id: t.oldSoundId, fadeMs: 300 });
      const washing = this.#transition?.preset === 'filter_wash' && this.#transition.from === t.from;
      if (t.preset === 'filter_wash' && !washing) cmds.push(this.#move(FILTER_PARAM[t.from], FILTER_OPEN_HZ, 0));
      this.#sendAll(cmds);
    }, SAFETY_CLEANUP_MS);
  }

  /** The user took over (crossfader, pause, stop): both decks keep playing where they are. */
  #abortTransition() {
    const t = this.#transition;
    if (!t) return;
    clearTimeout(t.timer);
    this.#transition = null;
    const cmds: AudioCommand[] = [];
    if (t.oldSoundId) cmds.push({ op: 'keep', id: t.oldSoundId });
    if (t.preset === 'filter_wash') cmds.push(this.#move(FILTER_PARAM[t.from], FILTER_OPEN_HZ, 400));
    this.#sendAll(cmds);
  }

  /** "Play now" for music: load into the deck the audience does not hear and run the current transition. */
  #playMusicNow(t: Track, preset?: TransitionPreset) {
    for (const d of DECKS) if (this.#decks[d].trackId === t.id && this.#audible(d)) return;
    if (this.#transition) throw new Error('Переход уже идёт');
    const live = this.#liveDeck();
    const target = live ? otherDeck(live) : this.#sideDeck();
    this.load(t.id, target, true);
    if (live) this.transition(preset);
    else this.#startSolo(target);
  }

  // ---------------------------------------------------------------- settings

  updateSettings(patch: Partial<MixSettings>) {
    this.settings = cleanMixSettings(patch, this.settings);
    this.store.save(this.settings);
    this.#emitView();
  }

  // ---------------------------------------------------------------- layers, effects and the rest

  /**
   * "Play now": music through the decks, ambience as a layer, effects as one-shots.
   * A pad may choose the transition (`preset`) and override the track's ducking (`duck`).
   */
  play(p: { trackId: string; volume?: number; preset?: TransitionPreset; duck?: boolean | null }) {
    const t = this.#ready(p.trackId);
    if (t.kind === 'music') return this.#playMusicNow(t, p.preset);
    const bus = BUS_FOR_KIND[t.kind];
    if (bus === 'environment' && this.#layers().length >= MAX_LAYERS) {
      throw new Error(`Слоёв эмбиента уже ${MAX_LAYERS}: сначала уберите один`);
    }
    this.#send(this.#add(this.#soundFor(t, p.volume ?? 1, p.duck ?? null), t.kind === 'ambience' ? 2000 : 0));
    this.#emitView();
  }

  #layers() {
    return [...this.#sounds.values()].filter((s) => s.bus === 'environment');
  }

  #soundFor(t: Track & { foundryPath: string }, volume: number, duck: boolean | null): ActiveSound {
    const ducks = (duck ?? t.duck) && t.kind === 'sfx';
    return {
      id: newId(), bus: BUS_FOR_KIND[t.kind], src: t.foundryPath, loop: t.playback === 'loop', volume: clamp(volume * dbToGain(playGainDb(t)), 0, 2),
      duration: t.durationSec, offset: t.cueStartSec, since: Date.now(), trackId: t.id, title: t.title, kind: t.kind,
      duck: ducks ? this.settings.duckDepth : undefined,
    };
  }

  /** Ids of the sounds (outside the decks) now playing a track. */
  soundsOf(trackId: string): string[] {
    return [...this.#sounds.values()].filter((s) => s.trackId === trackId && !s.deck).map((s) => s.id);
  }

  /** Whether a track is the one the audience hears on the decks. */
  musicAudible(trackId: string) {
    return DECKS.some((d) => this.#decks[d].trackId === trackId && this.#audible(d));
  }

  /**
   * An ambience scene: its layers fade in (or glide to their volume when already on),
   * every other ambience layer fades out.
   */
  applyScene(layers: SceneLayer[]) {
    const wanted = new Map(layers.map((l) => [l.trackId, l.volume]));
    const cmds: (AudioCommand | null)[] = [];
    const kept = new Set<string>();
    for (const s of this.#layers()) {
      const v = wanted.get(s.trackId);
      if (v === undefined || kept.has(s.trackId)) { cmds.push(this.#drop(s.id, 2000)); continue; }
      kept.add(s.trackId);
      const t = this.repo.get(s.trackId);
      s.volume = clamp(v * dbToGain(t ? playGainDb(t) : 0), 0, 2);
      cmds.push({ op: 'volume', id: s.id, volume: s.volume, rampMs: 1500 });
    }
    let missing = 0;
    for (const [trackId, v] of wanted) {
      if (kept.has(trackId)) continue;
      if (kept.size >= MAX_LAYERS) break;
      const t = this.repo.get(trackId);
      if (!t?.foundryPath || t.missing) { missing++; continue; }
      cmds.push(this.#add(this.#soundFor(t as Track & { foundryPath: string }, v, null), 2000));
      kept.add(trackId);
    }
    this.#sendAll(cmds);
    this.#emitView();
    if (missing) throw new Error(`Сцена включена, но ${missing} слой(я) не готовы или не найдены в библиотеке`);
  }

  stop(id: string, fadeMs?: number) {
    const s = this.#sounds.get(id);
    if (!s) return;
    if (s.deck && this.#decks[s.deck].soundId === id) return this.deckStop(s.deck);
    this.#sendAll([this.#drop(id, fadeMs ?? STOP_FADE[s.bus])]);
    this.#emitView();
  }

  setVolume(id: string, volume: number) {
    const s = this.#sounds.get(id);
    if (!s) return;
    if (s.deck) return this.deckVolume(s.deck, volume);
    s.volume = clamp(volume, 0, 2);
    this.#send({ op: 'volume', id, volume: s.volume, rampMs: 120 });
    this.#emitView();
  }

  setBus(bus: BusId, volume: number) {
    if (!BUSES.includes(bus)) return;
    this.buses[bus].volume = clamp(volume, 0, 1);
    this.#send({ op: 'bus', bus, volume: this.buses[bus].volume, rampMs: 100 });
    this.#emitView();
  }

  /** Everything fades out; the decks keep their tracks, cued at the start point. */
  fadeOutAll(fadeMs = 2500) {
    const t = this.#transition;
    if (t) { clearTimeout(t.timer); this.#transition = null; }
    for (const d of DECKS) this.#haltDeck(d, fadeMs);
    for (const s of this.#sounds.values()) clearTimeout(s.endTimer);
    this.#sounds.clear();
    const cmds: AudioCommand[] = [{ op: 'stopAll', fadeMs }];
    for (const d of DECKS) if (this.#param(FILTER_PARAM[d]) !== FILTER_OPEN_HZ) cmds.push(this.#move(FILTER_PARAM[d], FILTER_OPEN_HZ, 0, fadeMs + 100));
    this.#sendAll(cmds);
    this.#emitView();
  }

  hardStop() {
    this.fadeOutAll(0);
  }

  /** A one-shot finished on the GM client (or its fallback timer fired). */
  ended(id: string) {
    const s = this.#sounds.get(id);
    if (!s || s.loop) return;
    clearTimeout(s.endTimer);
    this.#sounds.delete(id);
    if (s.deck && this.#decks[s.deck].soundId === id) {
      const slot = this.#decks[s.deck];
      slot.soundId = null;
      slot.status = 'cued';
      slot.position = slot.cueStartSec;
      this.onDeckEnded?.(s.deck, id);
    }
    this.#emitView();
  }
}
