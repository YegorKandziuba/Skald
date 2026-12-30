// WebSocket protocol between the Companion server and its clients: web consoles and the Foundry module.
import type { AudioCommand, BusId, DeckId, PlaybackSnapshot, PlayerAudioStatus, RoomMode } from './audio.ts';
import type { Pad, PadFamily, PadWhere, Repress } from './board.ts';
import type { AddonKind, LanguagePack } from './addons.ts';
import type { FoundryImportProgress, FoundryPlaylist, SoundFetchItem } from './foundry.ts';
import type { PlaylistMode, ScanStatus, Tag, TagCategory, Track, TrackKind, UploadStatus } from './models.ts';

export type ClientRole = 'console' | 'foundry';

/** First message every client sends after connecting. */
export interface HelloMessage {
  type: 'hello';
  role: ClientRole;
  clientName?: string;
}

/** What a console sees about one playing sound. */
export interface PlayingView {
  id: string;
  trackId: string;
  title: string;
  kind: TrackKind;
  bus: BusId;
  deck?: DeckId;
  loop: boolean;
  volume: number;
  duck: boolean;
  duration: number | null;
  /** Server clock (ms) when the position was `offset`: the console extrapolates the progress. */
  since: number;
  offset: number;
  /** Plays in this room only (absent: at the table). */
  room?: string;
  /** A whisper to these players. */
  to?: string[];
}

/** A room: players taken away from the table to hear their own music and ambience. */
export interface RoomView {
  id: string;
  name: string;
  mode: RoomMode;
  /** Foundry user ids. A player is in one room at most; players in no room are at the table. */
  players: string[];
  /** The room's music (a sound id in `playing`), or null. */
  music: string | null;
  /** The volume of the room's music, 0..1: kept from track to track, like a deck's fader. */
  volume: number;
  /** A playlist leading the room's music, or null. */
  queue: RoomQueueView | null;
  /**
   * A room of a Foundry scene: players pulled to a scene that is not the active one hear that scene's pads in it.
   * Skald makes it and removes it by itself. Absent for the rooms the game master makes.
   */
  scene?: string;
}

/** A playlist playing in a room: one track after another, each change a crossfade. */
export interface RoomQueueView {
  playlistId: number;
  name: string;
  /** manual: the track loops until "next"; auto: each track plays once and the next one comes in. */
  mode: PlaylistMode;
  index: number;
  total: number;
  /** The title of the track that comes next, or null after the last one. */
  next: string | null;
}

/** A user of the Foundry world, online or not. */
export interface WorldUser {
  id: string;
  name: string;
  /** The user's colour in Foundry, as #rrggbb. */
  color: string | null;
  isGM: boolean;
  /** A small picture of the player's character token (a data: URL), or of the user's avatar; null without one. */
  avatar?: string | null;
}

/**
 * How one deck moves from the other:
 * - smooth: clean equal-power crossfade;
 * - filter_wash: the outgoing deck closes through a low-pass filter while it fades;
 * - impact_cut: a stinger hits, and at its peak the old deck cuts and the new one starts.
 */
export type TransitionPreset = 'smooth' | 'filter_wash' | 'impact_cut';
export const TRANSITIONS: readonly TransitionPreset[] = ['smooth', 'filter_wash', 'impact_cut'];
export const AUTOMIX_SECONDS = [2, 4, 6, 8] as const;

/** idle: empty; cued: loaded and waiting at its start point; playing; paused: stopped mid-track, resumes from there. */
export type DeckStatus = 'idle' | 'cued' | 'playing' | 'paused';

export interface DeckView {
  id: DeckId;
  status: DeckStatus;
  trackId: string | null;
  title: string | null;
  loop: boolean;
  /** Deck volume 0..1, before the track's gain offset and the crossfader. */
  volume: number;
  duration: number | null;
  cueStartSec: number;
  /** Position `offset` at server time `since`; while playing the console extrapolates it. */
  offset: number;
  since: number;
  /** A part of the track looping right now (seconds), or null. */
  loopRegion: { start: number; end: number } | null;
}

/** Transition and mix preferences, kept by the server between sessions. */
export interface MixSettings {
  preset: TransitionPreset;
  /** Auto-mix length in ms: 2, 4, 6 or 8 seconds. */
  autoMixMs: number;
  /** Sound effect played by the impact cut. */
  stingerId: string | null;
  /** Delay from the stinger's start to its peak, when the decks switch. */
  impactDelayMs: number;
  /** How far music and ambience dip under a ducking sound effect, 0..1 (0.35 = −35 %). */
  duckDepth: number;
  /** How far they dip while the game master speaks (the "Голос мастера" button). */
  talkDepth: number;
  /** Seam of a loop inside a track: its end blends into its start over this many ms. */
  loopSmoothMs: number;
  /** What pressing a pad again does, for each kind of pad (a pad may choose its own). */
  repress: Record<PadFamily, Repress>;
  /** Foundry scenes start the pads bound to them. */
  sceneSound: boolean;
}

export interface MixView {
  /** Crossfader move: from → to over ms, started at server time `since`. Settled when ms is 0. */
  xfade: { from: number; to: number; ms: number; since: number };
  /** The "Голос мастера" button is on. */
  talk: boolean;
  transition: { preset: TransitionPreset; from: DeckId; to: DeckId; since: number; ms: number } | null;
  settings: MixSettings;
}

/** The playlist feeding the decks. */
export interface QueueView {
  playlistId: number;
  name: string;
  mode: PlaylistMode;
  /** false: the user took the decks over (or it ended); the queue remembers where it was. */
  active: boolean;
  finished: boolean;
  index: number;
  total: number;
  current: { trackId: string; title: string } | null;
  next: { trackId: string; title: string } | null;
  /** Auto-mix: server time when the next track starts mixing in. */
  autoAt: number | null;
}

export interface PlaybackView {
  buses: Record<BusId, { volume: number }>;
  playing: PlayingView[];
  decks: Record<DeckId, DeckView>;
  mix: MixView;
  queue: QueueView | null;
  rooms: RoomView[];
  /** The room the game master listens to (null: the table). */
  monitor: string | null;
}

export interface FoundryLink {
  connected: boolean;
  world?: string;
  user?: string;
  version?: string;
  /** The Skald module's version in that Foundry (modules before 0.15.4 do not say). */
  module?: string;
  /** Who is in the world and whether they hear the deck. */
  players?: PlayerAudioStatus[];
  /** Everyone the world has, online or not (modules before 0.16 do not say). */
  users?: WorldUser[];
  /**
   * What the module can do: "rooms" — rooms and whispers (modules before 0.16 would play them to everyone);
   * "scenes" — it reports the world's scenes and who is on which.
   */
  features?: string[];
  /** The world's scenes (modules before 0.16.1 do not say). */
  scenes?: FoundryScene[];
  /** The scene the players are on (Foundry's active scene). */
  activeScene?: string | null;
  /** Which scene each player online looks at: user id → scene id (null: none). */
  viewers?: Record<string, string | null>;
}

/** A scene of the Foundry world. */
export interface FoundryScene {
  id: string;
  name: string;
  /** Foundry's own playlist that the scene starts: it would play along with Skald. */
  playlist?: string | null;
}

/** Commands a console sends to the server. */
export type ConsoleCommand =
  /** "Play now": music goes through the decks with the current transition, ambience becomes a layer, effects fire. */
  | { type: 'cmd.play'; trackId: string; volume?: number; room?: string; to?: string[] }
  | { type: 'cmd.stop'; id: string; fadeMs?: number }
  | { type: 'cmd.volume'; id: string; volume: number }
  | { type: 'cmd.bus'; bus: BusId; volume: number }
  | { type: 'cmd.fadeOutAll'; fadeMs?: number }
  | { type: 'cmd.hardStop' }
  | { type: 'cmd.deck.load'; deck?: DeckId; trackId: string }
  | { type: 'cmd.deck.play'; deck: DeckId }
  | { type: 'cmd.deck.pause'; deck: DeckId }
  | { type: 'cmd.deck.stop'; deck: DeckId }
  | { type: 'cmd.deck.eject'; deck: DeckId }
  | { type: 'cmd.deck.volume'; deck: DeckId; volume: number }
  | { type: 'cmd.deck.loop'; deck: DeckId; loop: boolean }
  /** Jump within the track (or move the start of a stopped deck). */
  | { type: 'cmd.deck.seek'; deck: DeckId; sec: number }
  /** Loop a part of the track (start null: release the loop, the track goes on). */
  | { type: 'cmd.deck.loopRegion'; deck: DeckId; start: number | null; end?: number }
  | { type: 'cmd.talk'; on: boolean }
  | { type: 'cmd.xfade'; x: number }
  | { type: 'cmd.transition'; preset?: TransitionPreset; ms?: number }
  | { type: 'cmd.mix.settings'; settings: Partial<MixSettings> }
  /** Press a soundboard pad; `next` skips to another track of a tag pool. */
  | { type: 'cmd.pad'; padId: number; action?: 'next'; where?: PadWhere }
  /** Move a pad to another cell of its page (a pad already there takes its place); from the pads window in Foundry. */
  | { type: 'cmd.pad.move'; padId: number; slot: number }
  /** Play a playlist through the decks: from track `index` of its list, or from its beginning (any track when shuffled). */
  | { type: 'cmd.queue.start'; playlistId: number; index?: number }
  | { type: 'cmd.queue.next' }
  /** Let go of the decks; the music keeps playing. */
  | { type: 'cmd.queue.stop' }
  | { type: 'cmd.queue.resume' }
  /** A new room, possibly with players moved into it at once. */
  | { type: 'cmd.room.create'; name: string; mode?: RoomMode; players?: string[] }
  /** `volume`: the room's music, 0..1 (the music playing now glides to it, the next track starts at it). */
  | { type: 'cmd.room.update'; room: string; name?: string; mode?: RoomMode; volume?: number }
  /** The room's sounds fade out and its players go back to the table. */
  | { type: 'cmd.room.remove'; room: string }
  /** Move a player into a room (null: back to the table). */
  | { type: 'cmd.room.move'; userId: string; room: string | null }
  /** The game master listens to a room (null: the table). */
  | { type: 'cmd.room.monitor'; room: string | null }
  /** A playlist leads the room's music (`index` as in cmd.queue.start). */
  | { type: 'cmd.room.playlist'; room: string; playlistId: number; index?: number }
  /** The room's playlist moves on to its next track. */
  | { type: 'cmd.room.next'; room: string };

/** The few commands the game master may send from the panel inside Foundry (the rest stays on the console). */
export const FOUNDRY_COMMANDS = ['cmd.deck.play', 'cmd.deck.pause', 'cmd.transition', 'cmd.queue.next', 'cmd.queue.resume', 'cmd.queue.stop', 'cmd.fadeOutAll', 'cmd.hardStop', 'cmd.stop', 'cmd.talk', 'cmd.pad', 'cmd.pad.move'] as const satisfies readonly ConsoleCommand['type'][];

/**
 * A page of pads for the window in Foundry: the pads, with what is needed to draw them and light the ones that play
 * (the module has no library of its own).
 */
export interface FoundryPadPage {
  /** Every project with its pages, for the page choice. */
  projects: { id: number; name: string; pages: { id: number; name: string }[] }[];
  page: { id: number; projectId: number; name: string; cols: number; rows: number };
  pads: Pad[];
  /** Names of the tracks the pads play. */
  titles: Record<string, string>;
  /** Names of the playlists the pads start. */
  playlists: Record<number, string>;
  /** The tracks of each tag pool pad, by pad id: the pad is lit while one of them plays. */
  pools: Record<number, string[]>;
  /** Pads whose track is no longer in the library. */
  missing: number[];
}

/** Messages the Foundry module sends to the server. */
export type FoundryReport =
  /** `module`: the Skald module's own version (absent before 0.15.4). */
  | { type: 'foundry.status'; world: string; user: string; version: string; module?: string; users?: WorldUser[]; features?: string[] }
  | { type: 'foundry.ended'; id: string }
  /** What the game master's client is playing right now (positions as of now): lets a restarted server pick up. */
  | { type: 'foundry.state'; snapshot: PlaybackSnapshot }
  | { type: 'foundry.clients'; clients: PlayerAudioStatus[] }
  /** Upload mode: the files already in Foundry's folder for the deck (file name → path to play it by). */
  | { type: 'foundry.storage'; files: Record<string, string> }
  | { type: 'foundry.uploaded'; key: string; path: string }
  | { type: 'foundry.uploadFailed'; key: string; error: string }
  /** The world's playlists, the answer to foundry.playlists.request. */
  | { type: 'foundry.playlists'; requestId: string; playlists: FoundryPlaylist[] }
  /** The module took the sounds of foundry.sounds.fetch on (an older module stays silent). */
  | { type: 'foundry.sounds.ack'; token: string }
  /** A sound of foundry.sounds.fetch could not be downloaded or sent. */
  | { type: 'foundry.sounds.failed'; token: string; key: string; error: string }
  /** The pads window in Foundry opens or shows another page (absent: the one shown last, or the first). Since 0.16.1. */
  | { type: 'foundry.pads'; page?: number }
  /** Foundry is in a language the module has no words for: the app sends a community language of that code, if it has one. */
  | { type: 'foundry.lang'; lang: string }
  /** The world's scenes, the active one, and which scene each player online looks at. */
  | { type: 'foundry.scenes'; scenes: FoundryScene[]; active: string | null; viewers: Record<string, string | null> };

export type ClientMessage = HelloMessage | { type: 'ping'; t: number } | ConsoleCommand | FoundryReport;

export type ServerMessage =
  | { type: 'welcome'; serverVersion: string }
  | { type: 'pong'; t: number; serverTime: number }
  | { type: 'library.track'; track: Track }
  /** Several tracks changed (tags, type…): replace them in place. */
  | { type: 'library.tracks'; tracks: Track[] }
  | { type: 'library.tags'; tags: Tag[]; categories: TagCategory[] }
  /** Tracks taken out of the library. */
  | { type: 'library.removed'; ids: string[] }
  | { type: 'library.changed' }
  | { type: 'scan.status'; status: ScanStatus }
  | { type: 'playback.state'; state: PlaybackView; serverTime: number }
  | { type: 'foundry.link'; link: FoundryLink }
  /** Projects, pages or pads changed: reload the board. */
  | { type: 'board.changed' }
  /** A page of pads for the pads window in Foundry. */
  | { type: 'pads.page'; page: FoundryPadPage }
  /** A community theme or language was added, changed or removed (id: which one; null: the folder as a whole). */
  | { type: 'addons.changed'; kind: AddonKind; id: string | null }
  /** The answer to foundry.lang: null when the app has no such language. */
  | { type: 'lang.pack'; pack: LanguagePack | null }
  | { type: 'playlists.changed' }
  | { type: 'error'; message: string }
  /** To the Foundry module only. */
  | { type: 'audio'; cmd: AudioCommand }
  | { type: 'audio.snapshot'; snapshot: PlaybackSnapshot }
  /** Upload mode: list what Foundry holds in this folder (then report foundry.storage). */
  | { type: 'upload.config'; folder: string }
  /** Upload mode: fetch each file from the deck (url on this server) and upload it into Foundry. */
  | { type: 'upload.request'; items: UploadItem[] }
  /** Read the world's playlists for the import (answer: foundry.playlists). */
  | { type: 'foundry.playlists.request'; requestId: string }
  /** Download these sounds from Foundry and send each to the deck (answer: foundry.sounds.ack, then the files). */
  | { type: 'foundry.sounds.fetch'; token: string; items: SoundFetchItem[] }
  /** To the consoles. */
  | { type: 'upload.status'; status: UploadStatus }
  /** An import is taking sounds in from Foundry (null: it is over). */
  | { type: 'foundry.import.progress'; progress: FoundryImportProgress | null };

/** One file for the module to upload: `key` comes back in the report. */
export interface UploadItem {
  key: string;
  /** Path on the deck's server, e.g. /media/<id>.ogg. */
  url: string;
  /** Folder in Foundry's storage and the file name there. */
  dir: string;
  name: string;
  size: number;
}
