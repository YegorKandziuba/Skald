// Data models shared by the Companion server, the web console and the Foundry module.

/** What a track is used for: music goes to the decks, ambience to the layer mixer, sfx to one-shots. */
export type TrackKind = 'music' | 'ambience' | 'sfx';
/** Whether a track plays in a loop or once. */
export type PlaybackMode = 'loop' | 'shot';
/**
 * State of the web-ready copy of a track. 'uploading': the copy is ready here and on its way to a Foundry that
 * runs elsewhere (the module uploads it); it plays once it has arrived.
 */
export type CacheStatus = 'pending' | 'processing' | 'uploading' | 'ready' | 'error';

/**
 * How tracks reach Foundry: 'local' — written straight into the Data folder of a Foundry on this computer;
 * 'upload' — the module uploads them into Foundry (a server, The Forge…).
 */
export type Delivery = 'local' | 'upload';

export interface Track {
  id: string;
  sourcePath: string;
  relDir: string;
  title: string;
  artist: string | null;
  album: string | null;
  trackNo: number | null;
  year: number | null;
  genre: string | null;
  /** The file's comment tag, or the user's own note. */
  comment: string | null;
  /** Fields edited in the console; the file itself is never changed. */
  userFields: string[];
  /** Up to four marks inside the track (seconds) to jump to from a deck; null for an empty slot. */
  hotCues: (number | null)[];
  /** The game master's names for those marks, slot by slot (null or missing: "Mark N"). */
  cueNames: (string | null)[];
  durationSec: number | null;
  kind: TrackKind;
  playback: PlaybackMode;
  cueStartSec: number;
  /** An ambience layer repeats only this part, its end flowing into its beginning; null: the whole file. */
  loopArea: LoopArea | null;
  /** The separate copy of that part (tracks over ten minutes only); until it is ready, the whole file plays. */
  loopCopy: 'making' | 'ready' | 'error' | null;
  gainOffsetDb: number;
  /** While this track plays as a sound effect, music and ambience dip (auto-ducking). */
  duck: boolean;
  loudnessLufs: number | null;
  hasCover: boolean;
  hasPeaks: boolean;
  cacheStatus: CacheStatus;
  cacheError: string | null;
  /** Path of the web-ready file relative to the Foundry Data folder, e.g. "skald-cache/ab12.ogg". */
  foundryPath: string | null;
  /** A sound taken in from Foundry's playlists: its path (or address) in Foundry; null for a file of the library. */
  foundrySrc: string | null;
  /** Foundry plays its own file as it is (no Skald copy); `normGainDb` evens out its loudness while it plays. */
  playOriginal: boolean;
  /** Loudness correction applied while a track played as it is sounds (dB; 0 for Skald's copies, already even). */
  normGainDb: number;
  missing: boolean;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

/** A part of a track, in seconds from its beginning. */
export interface LoopArea { start: number; end: number }

/** The shortest part of an ambience track that may repeat. */
export const LOOP_AREA_MIN_SEC = 1;

/**
 * Foundry streams tracks longer than this instead of keeping them in memory. A part of such a track cannot be looped
 * by the module: Skald makes a separate copy of that part, already joined end to start.
 */
export const LONG_TRACK_SEC = 600;

/**
 * The part an ambience layer repeats; null: the whole file (also for music, sounds and layers that play once).
 * A file replaced by a shorter one keeps what is left of the part.
 */
export function layerArea(t: Pick<Track, 'kind' | 'playback' | 'loopArea' | 'durationSec'>): LoopArea | null {
  if (t.kind !== 'ambience' || t.playback !== 'loop' || !t.loopArea) return null;
  const { start } = t.loopArea;
  const end = Math.min(t.loopArea.end, t.durationSec ?? t.loopArea.end);
  return end - start >= LOOP_AREA_MIN_SEC ? { start, end } : null;
}

/** How long the end of a layer's part flows into its beginning, at most. */
const LAYER_SEAM_SEC = 1.5;

/**
 * The seam of a repeated part: how long it is, and what it is made of. The sound that follows the part's end fades out
 * under its beginning ("after"); when too little follows, the sound before the beginning fades in under the end
 * ("before"). The Foundry module joins loops by the same rule (loop.ts), so a layer sounds the same either way.
 */
export function layerSeam(a: LoopArea, duration: number): { sec: number; from: 'after' | 'before' } {
  // A little less than there is: the decoded sound may be some milliseconds shorter than the file says.
  const spare = Math.max(duration - a.end, a.start) - 0.02;
  const sec = Math.max(0, Math.min(LAYER_SEAM_SEC, (a.end - a.start) / 3, spare));
  return { sec, from: duration - a.end >= sec ? 'after' : 'before' };
}

/** How loud a track is played: the user's own gain plus the correction of a Foundry file played as it is. */
export const playGainDb = (t: Pick<Track, 'gainOffsetDb' | 'normGainDb'>) => t.gainOffsetDb + t.normGainDb;

export interface Tag {
  id: number;
  name: string;
  /** Its own colour; null: the colour of its category. */
  color: string | null;
  count: number;
  /** The category it is sorted into; null: none. */
  categoryId: number | null;
}

/** A shelf for tags ("Scene", "Mood"): the lists of tags are laid out by it, in the order the user gave. */
export interface TagCategory {
  id: number;
  name: string;
  color: string | null;
}

/** 'all': a track needs every chosen tag (strict); 'any': one of them is enough (loose). */
export type TagMatch = 'all' | 'any';

/** Which tracks a choice of tags lets through: in the library's filter, in the pickers and on a pool pad. */
export interface TagRules {
  /** Wanted tags; none — any track. */
  tags: string[];
  /** Unwanted tags: a track with one of them is out, whatever the match. */
  not?: string[];
  /** Absent: 'all', as it was before there was a choice. */
  match?: TagMatch;
}

export const hasTagRules = (r: TagRules) => r.tags.length > 0 || !!r.not?.length;

export function tagsFit(has: readonly string[], r: TagRules): boolean {
  if (r.not?.some((n) => has.includes(n))) return false;
  if (!r.tags.length) return true;
  return r.match === 'any' ? r.tags.some((n) => has.includes(n)) : r.tags.every((n) => has.includes(n));
}

/** The choice in one line, the same in every language: "Бой + Эпик − Песня" (all of them), "Бой / Босс" (any). */
export function tagRulesLabel(r: TagRules): string {
  const wanted = r.tags.join(r.match === 'any' ? ' / ' : ' + ');
  const not = (r.not ?? []).map((n) => `− ${n}`).join(' ');
  return [wanted, not].filter(Boolean).join(' ');
}

export interface LibraryQuery extends Partial<TagRules> {
  q?: string;
  kind?: TrackKind;
  dir?: string;
}

/** Editable track details. They live in the library only: the source file and its Foundry copy stay as they are. */
export interface TrackPatch {
  title?: string;
  artist?: string | null;
  album?: string | null;
  trackNo?: number | null;
  year?: number | null;
  genre?: string | null;
  comment?: string | null;
  hotCues?: (number | null)[];
  cueNames?: (string | null)[];
  kind?: TrackKind;
  playback?: PlaybackMode;
  cueStartSec?: number;
  loopArea?: LoopArea | null;
  gainOffsetDb?: number;
  duck?: boolean;
  /** A sound from Foundry: play Foundry's own file as it is (true) or a Skald copy (false). */
  playOriginal?: boolean;
}

/** Longest name of a mark, in characters. */
export const CUE_NAME_MAX = 40;

/** Names of the four marks as kept: trimmed, an empty one is no name, the rest of the slots dropped. */
export const cleanCueNames = (names: readonly (string | null | undefined)[]): (string | null)[] => {
  const out = [0, 1, 2, 3].map((i) => names[i]?.trim().slice(0, CUE_NAME_MAX) || null);
  while (out.length && out[out.length - 1] === null) out.pop();
  return out;
};

/** `playOriginal` touches only the tracks taken from Foundry; the rest stay as they are. */
export interface BatchPatch extends Pick<TrackPatch, 'kind' | 'playback' | 'gainOffsetDb' | 'duck' | 'artist' | 'album' | 'genre' | 'year' | 'playOriginal'> {
  ids: string[];
  addTags?: string[];
  removeTags?: string[];
}

/** What came of taking tracks out of the library: `playing` are the titles that sound now and were left in it. */
export interface RemoveResult { removed: number; playing: string[] }

/** A track taken out of the library; its file is still on the disk and the track can be brought back. */
export interface RemovedTrack {
  key: string;
  title: string;
  /** Its folder, as the library showed it. */
  relDir: string;
  removedAt: string;
}

/** What came of bringing tracks back: `notFound` had no readable file any more. */
export interface RestoreResult { restored: number; notFound: number }

export interface ScanStatus {
  scanning: boolean;
  queued: number;
  processing: number;
  done: number;
  failed: number;
  lastScanAt: string | null;
}

export interface ServerInfo {
  version: string;
  port: number;
  sourceDirs: string[];
  foundryDataPath: string;
  delivery: Delivery;
  /** The address the game master opens Foundry at (upload mode): its pages may talk to the deck. */
  foundryUrl: string;
  cacheFolder: string;
  lanUrls: string[];
  /** What has to be set before the library works; empty when ready. */
  problems: string[];
  /** The system the server runs on (Node's process.platform: win32, linux, darwin): paths are written its way. */
  platform: string;
  /** The Skald module of a Foundry on this computer (the desktop app with Foundry on the same computer), else null. */
  foundryModule?: FoundryModuleInfo | null;
}

/** The module in Foundry's Data/modules/skald next to the one the app carries (the app's own version). */
export interface FoundryModuleInfo {
  bundled: string;
  /** Null when the module is not there. */
  installed: string | null;
  /** That folder. */
  dir: string;
}

/** Settings the user can change from the console. */
export interface Settings {
  sourceDirs: string[];
  foundryDataPath: string;
  delivery: Delivery;
  foundryUrl: string;
  port: number;
}

/** Upload mode: how many tracks still have to reach Foundry. */
export interface UploadStatus {
  pending: number;
  active: number;
  failed: number;
  /** Foundry is connected and has said what it already holds. */
  ready: boolean;
}

/** manual: each track loops until "next"; auto: each track plays once and mixes into the next. */
export type PlaylistMode = 'manual' | 'auto';

/** A folder of playlists (one level). */
export interface PlaylistFolder {
  id: number;
  name: string;
  sort: number;
  /** The folder it sits in; null at the top. */
  parentId: number | null;
}

/** How deep playlist folders go: a folder in a folder in a folder, and no further. */
export const PLAYLIST_FOLDER_DEPTH = 3;

export interface Playlist {
  id: number;
  name: string;
  sort: number;
  /** null: not in a folder. */
  folderId: number | null;
  mode: PlaylistMode;
  shuffle: boolean;
  /** Start over after the last track. */
  repeat: boolean;
  /** null: the transition chosen on the console. */
  preset: 'smooth' | 'filter_wash' | 'impact_cut' | null;
  transitionMs: number;
  trackIds: string[];
}

export type PlaylistPatch = Partial<Pick<Playlist, 'name' | 'folderId' | 'mode' | 'shuffle' | 'repeat' | 'preset' | 'transitionMs'>>;
