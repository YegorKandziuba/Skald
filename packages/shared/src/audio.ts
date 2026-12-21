// Low-level audio commands executed by the Foundry module on the GM client and re-broadcast to every player.
// The Companion server decides *what* plays; these commands say *how* to play it.

/** Foundry's three audio contexts: players keep their own volume slider for each. */
export type BusId = 'music' | 'environment' | 'interface';
export const BUSES: readonly BusId[] = ['music', 'environment', 'interface'];

/** The two music decks. Each has its own low-pass filter and crossfader gain inside the music bus. */
export type DeckId = 'A' | 'B';
export const DECKS: readonly DeckId[] = ['A', 'B'];
export const otherDeck = (d: DeckId): DeckId => (d === 'A' ? 'B' : 'A');

/**
 * Mix parameters that every client automates the same way:
 * - xfade: crossfader 0 (only deck A) … 1 (only deck B), equal-power curve;
 * - filterA / filterB: low-pass cutoff of a deck in Hz (20000 = open), used by the filter transition.
 */
export type ParamId = 'xfade' | 'filterA' | 'filterB';
export const PARAMS: readonly ParamId[] = ['xfade', 'filterA', 'filterB'];
export const FILTER_OPEN_HZ = 20000;
export const PARAM_DEFAULTS: Record<ParamId, number> = {
  xfade: 0, filterA: FILTER_OPEN_HZ, filterB: FILTER_OPEN_HZ,
};
/** Frequencies glide exponentially (sounds even to the ear), the crossfader linearly. */
const PARAM_EXP: Record<ParamId, boolean> = { xfade: false, filterA: true, filterB: true };

/** A parameter moving from `from` to `to` over `ms`, starting at Foundry time `at` (absent: right now). */
export interface Ramp {
  from: number;
  to: number;
  ms: number;
  at?: number;
}

/** Value of a ramp at time `t`, on the same clock as `start`. */
export function rampValue(param: ParamId, r: Ramp, start: number, t: number): number {
  if (r.ms <= 0 || t >= start + r.ms) return r.to;
  if (t <= start) return r.from;
  const k = (t - start) / r.ms;
  if (PARAM_EXP[param] && r.from > 0 && r.to > 0) return r.from * Math.pow(r.to / r.from, k);
  return r.from + (r.to - r.from) * k;
}

/** Equal-power crossfader: the sum of the two decks' power stays constant across the whole move. */
export const xfadeGain = (deck: DeckId, x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return deck === 'A' ? Math.cos((c * Math.PI) / 2) : Math.sin((c * Math.PI) / 2);
};

/** One sound as it should be playing right now. */
export interface SoundState {
  /** Unique id of this playback (not the track id: the same track can play twice). */
  id: string;
  bus: BusId;
  /** Music on a deck goes through that deck's filter and crossfader gain. */
  deck?: DeckId;
  /** Path served by Foundry, relative to its Data folder, e.g. "skald-cache/ab12.ogg". */
  src: string;
  loop: boolean;
  /** Linear gain 0..2 after the track's gain offset. */
  volume: number;
  /** Track duration in seconds, if known: used to wrap loops and skip finished one-shots on late join. */
  duration: number | null;
  /**
   * Position in the track, in seconds, at the moment `at`.
   * Between the server and the GM module `at` is absent and `offset` means "right now".
   */
  offset: number;
  /** Foundry server time (ms) at which the sound is at `offset`. Set by the GM module before broadcasting. */
  at?: number;
  /** While this sound plays, music and ambience dip by this share (0.35 = −35 %). */
  duck?: number;
  /** A loop inside the track (seconds): the part between them repeats until released. */
  loopStart?: number;
  loopEnd?: number;
  /** How long the end of the loop blends into its start (ms), so the seam is not heard. */
  loopSmoothMs?: number;
  /**
   * Tracks over ten minutes stream in Foundry and cannot be cut in memory: their loop plays from a short clip
   * of that part, cut by the server (`src`), which starts at `offset` seconds of the track.
   */
  loopClip?: { src: string; offset: number };
  /** The room the sound plays in: only that room's players hear it. Absent: the table. */
  room?: string;
  /** A whisper: only these players (Foundry user ids) hear it, and the game master. */
  to?: string[];
}

/** "Вместо стола": the room's players hear only the room. "Поверх стола": the table and the room on top of it. */
export type RoomMode = 'replace' | 'overlay';
export const ROOM_MODES: readonly RoomMode[] = ['replace', 'overlay'];

/** Who is where: every client works out from it what it hears. */
export interface Audience {
  rooms: { id: string; mode: RoomMode; players: string[] }[];
  /** The room the game master listens to (null: the table, like everyone who is in no room). */
  monitor: string | null;
}

export const NO_AUDIENCE: Audience = { rooms: [], monitor: null };

/**
 * Does this user hear the sound? A player hears the room they are in (and the table too when the room only adds to it),
 * or the table when they are in no room. The game master is wherever they listen, and hears every whisper.
 */
export function hears(a: Audience, s: { room?: string; to?: string[] }, user: { id: string; isGM: boolean }): boolean {
  if (s.to) return user.isGM || s.to.includes(user.id);
  const place = a.rooms.find((r) => r.players.includes(user.id)) ?? (user.isGM ? a.rooms.find((r) => r.id === a.monitor) : undefined);
  if (s.room) return place?.id === s.room;
  return !place || place.mode === 'overlay';
}

export interface BusState {
  /** Bus fader, linear gain 0..1. Players' own volume sliders still apply on top. */
  volume: number;
}

export interface PlaybackSnapshot {
  buses: Record<BusId, BusState>;
  sounds: SoundState[];
  /** Mix parameters, possibly in the middle of a move. Missing ones are at their defaults. */
  params: Partial<Record<ParamId, Ramp>>;
  /** "Game master speaking": music and ambience held down by this share; null when off. */
  talk?: number | null;
  /** Who is in which room (absent from older versions: everyone at the table). */
  audience?: Audience;
}

/**
 * `follow`: the command belongs to a transition and is timed against the start of the incoming deck's sound.
 * A client that loads that sound late shifts the whole transition by the same amount, so the old deck never
 * fades out (or cuts) before the new one is actually heard.
 */
export type AudioCommand =
  | ({ op: 'play'; fadeMs: number; delayMs?: number } & SoundState)
  | { op: 'stop'; id: string; fadeMs: number; delayMs?: number; at?: number; follow?: string }
  /** Cancel a stop scheduled for this sound (a transition the user interrupted). */
  | { op: 'keep'; id: string }
  /** Jump to another place in the track (a short dip, then on from `offset` on every client together). */
  | { op: 'seek'; id: string; offset: number; fadeMs: number; delayMs?: number; at?: number }
  /** Loop a part of the track, or release it (start null). `loop`: whether the whole track loops once released. */
  | { op: 'loopRegion'; id: string; start: number | null; end: number | null; loop: boolean; smoothMs?: number; clip?: { src: string; offset: number } }
  /** Hold music and ambience down while the game master speaks (depth 0..1), or let them back (null). */
  | { op: 'talk'; depth: number | null }
  | { op: 'volume'; id: string; volume: number; rampMs: number }
  | { op: 'loop'; id: string; loop: boolean }
  | { op: 'bus'; bus: BusId; volume: number; rampMs: number }
  | ({ op: 'param'; param: ParamId; delayMs?: number; follow?: string } & Ramp)
  | { op: 'preload'; src: string; bus: BusId }
  | { op: 'stopAll'; fadeMs: number }
  /** Players moved between rooms (or the game master listens elsewhere): what each one hears changes over `fadeMs`. */
  | { op: 'audience'; audience: Audience; fadeMs: number }
  | { op: 'snapshot'; snapshot: PlaybackSnapshot }
  /** Several commands on one clock: a transition starts the new deck, moves the crossfader and fires the stinger together. */
  | { op: 'batch'; cmds: AudioCommand[] };

/** Whether a Foundry client actually hears the deck, as the game master sees it on the console. */
export interface PlayerAudioStatus {
  userId: string;
  name: string;
  isGM: boolean;
  /** The browser lets the page play sound only after a first click in the Foundry window. */
  unlocked: boolean;
  /** The last thing that failed to play on that client. */
  error: string | null;
}

/** Messages on the Foundry game socket channel "module.skald". */
export type SocketMessage =
  | { kind: 'cmd'; cmd: AudioCommand }
  | { kind: 'snapshotRequest'; userId: string }
  | { kind: 'snapshot'; to: string; snapshot: PlaybackSnapshot }
  | { kind: 'clientStatus'; status: PlayerAudioStatus };

export const dbToGain = (db: number) => Math.pow(10, db / 20);
