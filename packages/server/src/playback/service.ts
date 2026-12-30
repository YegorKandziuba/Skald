// The server is the source of truth for what plays. It turns console intents into low-level audio commands
// for the Foundry module and keeps enough state to rebuild playback after a reload (the snapshot).
//
// Music runs on two decks, A and B, mixed by an equal-power crossfader. A transition starts the waiting deck
// and moves the crossfader to it (smooth), closes the outgoing deck through a low-pass filter (filter wash),
// or cuts on the peak of a stinger (impact cut). Ambience plays as up to six looping layers, sound effects as
// one-shots that can make the music and ambience dip.
//
// Rooms take players away from the table: a room has its own music (one track, changed with a crossfade), its own
// layers and sounds, and either replaces the table for its players or plays on top of it. A whisper is a sound only
// some players hear. The server only labels each sound with its room or listeners and tells everyone who is where;
// each Foundry client works out for itself what it hears (see `hears` in the shared package).
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  BUSES, DECKS, FILTER_OPEN_HZ, LONG_TRACK_SEC, PARAM_DEFAULTS, PARAMS, ROOM_MODES, dbToGain, layerArea, layerSeam, otherDeck, playGainDb, rampValue, xfadeGain,
  type AudioCommand, type Audience, type BusId, type DeckId, type DeckStatus, type DeckView, type MixSettings, type ParamId,
  type PlaybackSnapshot, type PlaybackView, type QueueView, type Ramp, type RoomMode, type RoomQueueView, type SceneLayer, type SoundState, type Track, type TrackKind, type TransitionPreset,
} from '@skald/shared';
import { layerCopyOf } from '../library/layer-copies.ts';
import type { LibraryRepo } from '../library/repo.ts';
import type { Hub } from '../ws/hub.ts';
import { cleanMixSettings } from './settings.ts';
import { MAX_ROOMS, ROOM_NAME_MAX, memoryRooms, type RoomStore } from './rooms.ts';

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

interface RoomSlot {
  id: string;
  name: string;
  mode: RoomMode;
  players: string[];
  /** The room's music: a sound id, or null. */
  music: string | null;
  /** The room's music volume, 0..1: the next track starts at it. */
  volume: number;
  /** A room of a Foundry scene (made and removed by the scene director). */
  scene?: string;
}

/** Where a sound goes: the table (null), a room, or a whisper to some players. */
type Where = { room: string; to?: undefined } | { to: string[]; room?: undefined } | null;

/** Cuts the clip a long track's loop plays from: track, loop start and end, seam length in ms. */
export type LoopClipper = (trackId: string, start: number, end: number, smoothMs: number) => Promise<{ src: string; offset: number }>;

export interface MixStore {
  load(): MixSettings;
  save(s: MixSettings): void;
}

const BUS_FOR_KIND: Record<TrackKind, BusId> = { music: 'music', ambience: 'environment', sfx: 'interface' };
const STOP_FADE: Record<BusId, number> = { music: 1500, environment: 2000, interface: 150 };
const MAX_LAYERS = 6;
/** Moving between rooms: what a player stops hearing fades out, what they start hearing fades in. */
const ROOM_FADE_MS = 2000;
/** A room's music changes with a crossfade this long. */
const ROOM_MUSIC_FADE_MS = 2500;
const MAX_WHISPER = 32;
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
/** A layer moves over to another part of its track, or back to the whole file, with a crossfade this long. */
const RELAYER_FADE_MS = 1500;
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
  #rooms: RoomSlot[] = [];
  #monitor: string | null = null;
  /** The playlist queue listens to every change (to follow the decks) and shows itself in the view. */
  onChange: (() => void) | null = null;
  /** A deck's track played to its end by itself (not stopped by anyone). */
  onDeckEnded: ((deck: DeckId, soundId: string) => void) | null = null;
  queueView: () => QueueView | null = () => null;
  /** The rooms' playlists follow every change too (a room removed, its music stopped or replaced by hand). */
  onRoomsChange: (() => void) | null = null;
  /** A room's music played to its end by itself: its playlist moves on. */
  onRoomMusicEnded: ((room: string, soundId: string) => void) | null = null;
  roomQueueView: (room: string) => RoomQueueView | null = () => null;

  /** Set by the server: cuts loop clips for long tracks. */
  loopClipper: LoopClipper | null = null;
  /** Set by the server: the separate copy of a long track's repeated part, by its path in Foundry (null: not ready). */
  layerCopy: (trackId: string) => string | null = () => null;
  /** The newest loop request per deck: a slow clip must not override a newer request. */
  #loopRequest: Record<DeckId, number> = { A: 0, B: 0 };

  constructor(private readonly repo: LibraryRepo, private readonly hub: Hub, private readonly store: MixStore, private readonly roomStore: RoomStore = memoryRooms()) {
    this.settings = store.load();
    const saved = roomStore.load();
    this.#rooms = saved.rooms.map((r) => ({ ...r, players: [...r.players], music: null, volume: r.volume ?? 1 }));
    this.#monitor = saved.monitor;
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
    this.onRoomsChange?.();
  }

  /**
   * The server restarted while Foundry kept playing: take over what the game master's client plays instead of
   * silencing it. Only when the server itself has nothing going on (it is the source of truth otherwise).
   */
  adopt(snap: PlaybackSnapshot): boolean {
    if (this.#sounds.size || !snap.sounds.length) return false;
    const now = Date.now();
    for (const b of BUSES) if (snap.buses?.[b]) this.buses[b] = { volume: clamp(snap.buses[b].volume, 0, 1) };
    const gone: AudioCommand[] = [];
    for (const st of snap.sounds) {
      // A room removed while the server was away: nobody is in it, its sounds go.
      const room = st.room ? this.#rooms.find((r) => r.id === st.room) : undefined;
      if (st.room && !room) { gone.push({ op: 'stop', id: st.id, fadeMs: ROOM_FADE_MS }); continue; }
      const trackId = layerCopyOf(st.src)?.trackId ?? path.basename(st.src, path.extname(st.src));
      const t = this.repo.get(trackId);
      const s: ActiveSound = {
        id: st.id, bus: st.bus, deck: st.deck, src: st.src, loop: st.loop, volume: st.volume, duration: st.duration, offset: st.offset,
        duck: st.duck, loopStart: st.loopStart, loopEnd: st.loopEnd, loopSmoothMs: st.loopSmoothMs, loopClip: st.loopClip,
        room: st.room, to: st.to,
        since: now, trackId, title: t?.title ?? trackId,
        kind: t?.kind ?? (st.bus === 'environment' ? 'ambience' : st.bus === 'interface' ? 'sfx' : 'music'),
      };
      this.#sounds.set(s.id, s);
      this.#setEndTimer(s);
      if (room && s.bus === 'music' && !s.deck) room.music = s.id;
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
    this.#sendAll(gone);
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
    this.#forgetRoomMusic(id);
    return { op: 'stop', id, fadeMs, delayMs };
  }

  #forgetRoomMusic(id: string) {
    for (const r of this.#rooms) if (r.music === id) r.music = null;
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
        ...(s.room ? { room: s.room } : {}), ...(s.to ? { to: [...s.to] } : {}),
      })),
      decks,
      mix: {
        xfade: { ...this.#params.xfade },
        talk: this.#talk,
        transition: t ? { preset: t.preset, from: t.from, to: t.to, since: t.since, ms: t.ms } : null,
        settings: { ...this.settings },
      },
      queue: this.queueView(),
      rooms: this.#rooms.map((r) => ({ id: r.id, name: r.name, mode: r.mode, players: [...r.players], music: r.music, volume: r.volume, queue: this.roomQueueView(r.id), ...(r.scene && { scene: r.scene }) })),
      monitor: this.#monitor,
    };
  }

  /** What every client should be playing right now: sounds at their current position, moves still under way. */
  snapshot(): PlaybackSnapshot {
    const now = Date.now();
    const sounds: SoundState[] = [];
    for (const s of this.#sounds.values()) {
      const offset = this.#positionNow(s);
      if (!s.loop && s.duration && offset >= s.duration) continue;
      sounds.push({
        id: s.id, bus: s.bus, deck: s.deck, src: s.src, loop: s.loop, volume: s.volume, duration: s.duration, offset, duck: s.duck,
        loopStart: s.loopStart, loopEnd: s.loopEnd, loopSmoothMs: s.loopSmoothMs, loopClip: s.loopClip, room: s.room, to: s.to,
      });
    }
    const params: Partial<Record<ParamId, Ramp>> = {};
    for (const p of PARAMS) {
      const m = this.#params[p];
      const left = m.since + m.ms - now;
      params[p] = left > 0 ? { from: this.#param(p, now), to: m.to, ms: Math.min(left, m.ms) } : { from: m.to, to: m.to, ms: 0 };
    }
    return { buses: structuredClone(this.buses), sounds, params, talk: this.#talk ? this.settings.talkDepth : null, audience: this.audience() };
  }

  /** Who is in which room: every Foundry client decides from it what it hears. */
  audience(): Audience {
    return { rooms: this.#rooms.map((r) => ({ id: r.id, mode: r.mode, players: [...r.players] })), monitor: this.#monitor };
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
    if (slot.status === 'idle') throw new Error(`Дека ${d} пуста. Загрузите на неё трек`);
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
      if (this.#inTransition(d)) throw new Error('Сейчас идёт переход. Подождите, пока он закончится');
      if (this.#audible(d) && !force) throw new Error(`Дека ${d} сейчас играет. Загрузите трек на другую деку.`);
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

  /** Whether a file is being played in Foundry right now. */
  plays(src: string): boolean {
    return [...this.#sounds.values()].some((s) => s.src === src);
  }

  /** Tracks that sound right now, anywhere: decks, layers, effects, rooms, whispers. */
  playingTracks(): Set<string> {
    return new Set([...this.#sounds.values()].map((s) => s.trackId));
  }

  /** Tracks left the library (never one that sounds): decks that held one are emptied, and it is not the stinger any more. */
  forget(gone: ReadonlySet<string>) {
    for (const d of DECKS) {
      const slot = this.#decks[d];
      if (slot.trackId && slot.status !== 'playing' && gone.has(slot.trackId)) this.deckEject(d);
    }
    if (this.settings.stingerId && gone.has(this.settings.stingerId)) this.updateSettings({ stingerId: null });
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
    if (b - a < MIN_LOOP_SEC) throw new Error('Петля слишком короткая. Минимум — полсекунды');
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
    if (this.#decks[target].status === 'idle') throw new Error(`Дека ${target} пуста. Загрузите на неё трек`);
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
   * `room`: play it in a room (music becomes the room's music); `to`: whisper it to these players.
   */
  play(p: { trackId: string; volume?: number; preset?: TransitionPreset; duck?: boolean | null; room?: string; to?: string[] }) {
    const t = this.#ready(p.trackId);
    const where = this.#where(p);
    if (t.kind === 'music') {
      if (where?.to) throw new Error('Музыка не играет шёпотом. Отправьте её в комнату');
      if (where?.room) { this.#roomMusic(where.room, t); return; }
      return this.#playMusicNow(t, p.preset);
    }
    const bus = BUS_FOR_KIND[t.kind];
    if (bus === 'environment' && this.#layersAt(where).length >= MAX_LAYERS) {
      throw new Error(`Слоёв эмбиента уже ${MAX_LAYERS}. Сначала уберите один`);
    }
    const s = this.#soundFor(t, p.volume ?? 1, p.duck ?? null);
    if (where?.room) s.room = where.room;
    if (where?.to) s.to = where.to;
    this.#send(this.#add(s, t.kind === 'ambience' ? 2000 : 0));
    this.#emitView();
  }

  /** Where a sound asked for goes: a whisper to real listeners, a room that exists, or the table. */
  #where(p: { room?: string; to?: string[] }): Where {
    if (Array.isArray(p.to) && p.to.length) {
      const to = [...new Set(p.to.filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, 64)))].slice(0, MAX_WHISPER);
      if (to.length) return { to };
    }
    if (p.room) return { room: this.#roomOf(p.room).id };
    return null;
  }

  /** Ambience layers in one place (the table, or a room); whispers are not layers of any place. */
  #layers(room?: string) {
    return [...this.#sounds.values()].filter((s) => s.bus === 'environment' && !s.to && (s.room ?? null) === (room ?? null));
  }

  /** Ambience layers in one place: the table, a room, or whispered to the same players. */
  #layersAt(where: Where) {
    return [...this.#sounds.values()].filter((s) => s.bus === 'environment' && PlaybackService.#samePlace(s, where));
  }

  /** Whether a room exists. */
  hasRoom(id: string): boolean {
    return this.#rooms.some((r) => r.id === id);
  }

  /** Same place: the same room, or a whisper to the same players. */
  static #samePlace(s: SoundState, where: Where) {
    if (where?.to) return !!s.to && [...s.to].sort().join() === [...where.to].sort().join();
    return !s.to && (s.room ?? null) === (where?.room ?? null);
  }

  #soundFor(t: Track & { foundryPath: string }, volume: number, duck: boolean | null): ActiveSound {
    const ducks = (duck ?? t.duck) && t.kind === 'sfx';
    return {
      id: newId(), bus: BUS_FOR_KIND[t.kind], src: t.foundryPath, loop: t.playback === 'loop', volume: clamp(volume * dbToGain(playGainDb(t)), 0, 2),
      duration: t.durationSec, offset: t.cueStartSec, since: Date.now(), trackId: t.id, title: t.title, kind: t.kind,
      duck: ducks ? this.settings.duckDepth : undefined,
      ...this.#repeated(t),
    };
  }

  /** A layer that repeats only a part of its track: joined by the module, or (a long track) a copy already joined. */
  #repeated(t: Track): Partial<ActiveSound> {
    const area = layerArea(t);
    if (!area) return {};
    const at = t.cueStartSec >= area.start && t.cueStartSec < area.end ? t.cueStartSec : area.start;
    if ((t.durationSec ?? 0) > LONG_TRACK_SEC) {
      const src = this.layerCopy(t.id);
      // Still being made: the whole file for now, relayer() moves over when it is ready.
      return src ? { src, duration: area.end - area.start, offset: at - area.start } : {};
    }
    const smoothMs = Math.max(10, Math.round(layerSeam(area, t.durationSec ?? area.end).sec * 1000));
    return { loopStart: area.start, loopEnd: area.end, loopSmoothMs: smoothMs, offset: at };
  }

  /**
   * The part a track's layers repeat was changed (or its copy is ready): those that sound go over to it, from the
   * same place in the track when it is within the part.
   */
  relayer(trackId: string) {
    const t = this.repo.get(trackId);
    if (!t?.foundryPath || t.missing || t.kind !== 'ambience') return;
    const cmds: (AudioCommand | null)[] = [];
    for (const s of [...this.#sounds.values()]) {
      if (s.trackId !== trackId || s.bus !== 'environment') continue;
      const next = this.#soundFor(t as Track & { foundryPath: string }, 1, null);
      if (next.src === s.src && next.loopStart === s.loopStart && next.loopEnd === s.loopEnd) continue;
      const area = layerArea(t);
      const whole = next.src === t.foundryPath && next.loopStart === undefined;
      // The copy of the new part is still being made: the old part plays on until then, not the whole file.
      if (whole && area && layerCopyOf(s.src)) continue;
      const place = this.#positionNow(s) + (layerCopyOf(s.src)?.start ?? 0);
      const from = layerCopyOf(next.src)?.start ?? 0;
      if (whole || (area && place >= area.start && place < area.end)) next.offset = place - from;
      cmds.push(this.#drop(s.id, RELAYER_FADE_MS), this.#add({ ...next, volume: s.volume, room: s.room, to: s.to }, RELAYER_FADE_MS));
    }
    if (!cmds.length) return;
    this.#sendAll(cmds);
    this.#emitView();
  }

  /** Ids of the sounds (outside the decks) now playing a track in one place (the table unless told otherwise). */
  soundsOf(trackId: string, where: { room?: string; to?: string[] } | null = null): string[] {
    const w = (where?.to?.length ? { to: where.to } : where?.room ? { room: where.room } : null) as Where;
    return [...this.#sounds.values()].filter((s) => s.trackId === trackId && !s.deck && PlaybackService.#samePlace(s, w)).map((s) => s.id);
  }

  /** Whether a track is the one the audience hears on the decks. */
  musicAudible(trackId: string) {
    return DECKS.some((d) => this.#decks[d].trackId === trackId && this.#audible(d));
  }

  /**
   * An ambience scene: its layers fade in (or glide to their volume when already on),
   * every other ambience layer fades out. In a room, only that room's layers change.
   */
  applyScene(layers: SceneLayer[], where: { room?: string; to?: string[] } | null = null) {
    if (where?.to?.length) throw new Error('Сцену эмбиента можно включить за столом или в комнате, но не шёпотом');
    const room = where?.room ? this.#roomOf(where.room).id : undefined;
    const wanted = new Map(layers.map((l) => [l.trackId, l.volume]));
    const cmds: (AudioCommand | null)[] = [];
    const kept = new Set<string>();
    for (const s of this.#layers(room)) {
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
      const s = this.#soundFor(t as Track & { foundryPath: string }, v, null);
      if (room) s.room = room;
      cmds.push(this.#add(s, 2000));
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
    // The room's music: the room keeps the volume for its next track.
    for (const r of this.#rooms) if (r.music === id) { r.volume = clamp(s.volume, 0, 1); this.#saveRoomsSoon(); }
    this.#send({ op: 'volume', id, volume: s.volume, rampMs: 120 });
    this.#emitView();
  }

  setBus(bus: BusId, volume: number) {
    if (!BUSES.includes(bus)) return;
    this.buses[bus].volume = clamp(volume, 0, 1);
    this.#send({ op: 'bus', bus, volume: this.buses[bus].volume, rampMs: 100 });
    this.#emitView();
  }

  /** Everything fades out, in every room too; the decks keep their tracks, cued at the start point. */
  fadeOutAll(fadeMs = 2500) {
    const t = this.#transition;
    if (t) { clearTimeout(t.timer); this.#transition = null; }
    for (const d of DECKS) this.#haltDeck(d, fadeMs);
    for (const s of this.#sounds.values()) clearTimeout(s.endTimer);
    this.#sounds.clear();
    for (const r of this.#rooms) r.music = null;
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
    const room = this.#rooms.find((r) => r.music === id);
    this.#forgetRoomMusic(id);
    if (room) this.onRoomMusicEnded?.(room.id, id);
    if (s.deck && this.#decks[s.deck].soundId === id) {
      const slot = this.#decks[s.deck];
      slot.soundId = null;
      slot.status = 'cued';
      slot.position = slot.cueStartSec;
      this.onDeckEnded?.(s.deck, id);
    }
    this.#emitView();
  }

  // ---------------------------------------------------------------- rooms

  #roomOf(id: string): RoomSlot {
    const r = this.#rooms.find((x) => x.id === id);
    if (!r) throw new Error('Комната не найдена');
    return r;
  }

  /**
   * A room's music: the new track crossfades with the one playing there. The same track again changes nothing,
   * unless `again` (a playlist that comes back to it). `loop`: as the track is set, unless told. Returns the sound.
   */
  #roomMusic(roomId: string, t: Track & { foundryPath: string }, loop?: boolean, again = false): string {
    const room = this.#roomOf(roomId);
    const cur = room.music ? this.#sounds.get(room.music) : undefined;
    if (cur?.trackId === t.id && !again) return cur.id;
    const cmds: (AudioCommand | null)[] = [cur ? this.#drop(cur.id, ROOM_MUSIC_FADE_MS) : null];
    const s = this.#soundFor(t, room.volume, null);
    s.room = room.id;
    if (loop !== undefined) s.loop = loop;
    cmds.push(this.#add(s, ROOM_MUSIC_FADE_MS));
    room.music = s.id;
    this.#sendAll(cmds);
    this.#emitView();
    return s.id;
  }

  /** For a room's playlist: play a track as the room's music; returns its sound id. */
  roomMusic(roomId: string, trackId: string, opts: { loop?: boolean; again?: boolean } = {}): string {
    return this.#roomMusic(roomId, this.#ready(trackId), opts.loop, opts.again);
  }

  /** The sound playing as a room's music, or null; undefined when there is no such room. */
  roomMusicId(roomId: string): string | null | undefined {
    return this.#rooms.find((r) => r.id === roomId)?.music;
  }

  /** Seconds a sound that plays once has left; null for a loop or an unknown sound. */
  secondsLeft(id: string): number | null {
    const s = this.#sounds.get(id);
    if (!s || s.loop || !s.duration) return null;
    return Math.max(0, s.duration - this.#positionNow(s) + Math.max(0, s.since - Date.now()) / 1000);
  }

  /** A new room; the players given move into it at once. Returns its id. `scene`: a room of a Foundry scene. */
  createRoom(name: string, mode: RoomMode = 'replace', players: string[] = [], scene?: string): string {
    if (this.#rooms.length >= MAX_ROOMS) throw new Error(`Комнат уже ${MAX_ROOMS}. Сначала уберите одну`);
    const room: RoomSlot = {
      id: newId(), name: String(name ?? '').trim().slice(0, ROOM_NAME_MAX) || `Комната ${this.#rooms.length + 1}`,
      mode: ROOM_MODES.includes(mode) ? mode : 'replace', players: [], music: null, volume: 1,
      ...(typeof scene === 'string' && scene && { scene: scene.slice(0, 64) }),
    };
    this.#rooms.push(room);
    for (const u of Array.isArray(players) ? players : []) this.#place(u, room);
    this.#roomsChanged();
    return room.id;
  }

  updateRoom(id: string, patch: { name?: string; mode?: RoomMode; volume?: number }) {
    const r = this.#roomOf(id);
    const name = typeof patch.name === 'string' ? patch.name.trim().slice(0, ROOM_NAME_MAX) : '';
    const mode = patch.mode && ROOM_MODES.includes(patch.mode) && patch.mode !== r.mode ? patch.mode : null;
    if (typeof patch.volume === 'number' && Number.isFinite(patch.volume)) {
      // The fader: the music playing now glides there; nobody moves, so no new audience for the clients.
      r.volume = clamp(patch.volume, 0, 1);
      const s = r.music ? this.#sounds.get(r.music) : undefined;
      if (s) { s.volume = r.volume; this.#send({ op: 'volume', id: s.id, volume: s.volume, rampMs: 120 }); }
    }
    if (name) r.name = name;
    if (mode) r.mode = mode;
    if (mode) return this.#roomsChanged();
    // A fader sends many updates in a row: the settings table is written once it rests.
    if (name) this.#saveRooms();
    else this.#saveRoomsSoon();
    this.#emitView();
  }

  #saveTimer: NodeJS.Timeout | undefined;
  #saveRoomsSoon() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => this.#saveRooms(), 500);
    this.#saveTimer.unref?.();
  }

  /** The room's sounds fade out and its players are back at the table, hearing it again. */
  removeRoom(id: string) {
    const r = this.#roomOf(id);
    const cmds = [...this.#sounds.values()].filter((s) => s.room === id).map((s) => this.#drop(s.id, ROOM_FADE_MS));
    this.#rooms = this.#rooms.filter((x) => x !== r);
    if (this.#monitor === id) this.#monitor = null;
    this.#saveRooms();
    this.#sendAll([...cmds, this.#audienceCmd()]);
    this.#emitView();
  }

  /** Move a player into a room, or back to the table (null). */
  movePlayer(userId: string, roomId: string | null) {
    if (typeof userId !== 'string' || !userId) return;
    this.#place(userId, roomId ? this.#roomOf(roomId) : null);
    this.#roomsChanged();
  }

  /** The game master listens to a room (null: the table). */
  setMonitor(roomId: string | null) {
    this.#monitor = roomId ? this.#roomOf(roomId).id : null;
    this.#roomsChanged();
  }

  /** A player is in one room at most. */
  #place(userId: string, room: RoomSlot | null) {
    const u = String(userId).slice(0, 64);
    for (const r of this.#rooms) r.players = r.players.filter((p) => p !== u);
    if (room && u) room.players.push(u);
  }

  #audienceCmd(): AudioCommand {
    return { op: 'audience', audience: this.audience(), fadeMs: ROOM_FADE_MS };
  }

  #saveRooms() {
    clearTimeout(this.#saveTimer);
    this.roomStore.save({ rooms: this.#rooms.map(({ id, name, mode, players, volume, scene }) => ({ id, name, mode, players: [...players], volume, ...(scene && { scene }) })), monitor: this.#monitor });
  }

  #roomsChanged() {
    this.#saveRooms();
    this.#send(this.#audienceCmd());
    this.#emitView();
  }
}
