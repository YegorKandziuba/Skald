// Soundboard: projects hold pages, pages hold a fixed grid of pads. Empty cells keep their place.
import type { TagRules, TrackKind } from './models.ts';
import type { TransitionPreset } from './ws.ts';

/**
 * - track: a music track, through a transition or just loaded onto the free deck;
 * - tag_pool: a random track (never the same twice in a row) from the tracks its tags let through;
 * - ambience_layer: one ambience layer on and off;
 * - ambience_scene: a whole ambience mix: missing layers fade in, the rest fade out;
 * - playlist: start a playlist through the decks;
 * - sfx: a sound effect (a looping one toggles).
 */
export type PadType = 'track' | 'tag_pool' | 'playlist' | 'ambience_layer' | 'ambience_scene' | 'sfx';
export const PAD_TYPES: readonly PadType[] = ['track', 'tag_pool', 'playlist', 'ambience_layer', 'ambience_scene', 'sfx'];

/** Pad colour when none is chosen: the colour of what it plays (the same on the console and in Foundry). */
export const PAD_COLORS: Readonly<Record<PadType, string>> = {
  track: '#a8423a',
  tag_pool: '#9a7fd1',
  playlist: '#6e9bd8',
  ambience_layer: '#4b7a5a',
  ambience_scene: '#5fb3b3',
  sfx: '#b07f2c',
};

/** Where a pad plays: absent — at the table; in a room; or whispered to some players. */
export type PadWhere = { room: string } | { to: string[] };

/**
 * What pressing a pad does while what it started still plays:
 * - again: start it again (a track from its start, a pool's next track, a playlist from its first track, one more copy
 *   of a sound; a looping sound cannot play twice, so it stops);
 * - stop: fade it out (a pad then works as on and off);
 * - ignore: nothing (a second tap by mistake changes nothing).
 */
export type Repress = 'again' | 'stop' | 'ignore';
export const REPRESS: readonly Repress[] = ['again', 'stop', 'ignore'];
/** The three kinds of pads that have a default for pressing again: music, ambience, sounds. */
export type PadFamily = 'music' | 'ambience' | 'sfx';
export const PAD_FAMILIES: readonly PadFamily[] = ['music', 'ambience', 'sfx'];
/** As pads behaved before there was a choice: music starts again, ambience goes on and off, a sound plays again. */
export const REPRESS_DEFAULTS: Readonly<Record<PadFamily, Repress>> = { music: 'again', ambience: 'stop', sfx: 'again' };

/** A pad's type with its settings (a pad, or one being edited). */
export type PadKindOf = { [K in PadType]: { type: K; config: PadConfigFor[K] } }[PadType];

/** Which default a pad follows: a pool by the kind of its tracks, the rest by their type. */
export function padFamily(p: PadKindOf): PadFamily {
  switch (p.type) {
    case 'track': case 'playlist': return 'music';
    case 'ambience_layer': case 'ambience_scene': return 'ambience';
    case 'sfx': return 'sfx';
    case 'tag_pool': return p.config.kind === 'ambience' ? 'ambience' : p.config.kind === 'sfx' ? 'sfx' : 'music';
  }
}

/** What pressing this pad again does: its own choice, or the default for its kind. */
export function padRepress(p: PadKindOf, defaults: Readonly<Record<PadFamily, Repress>> = REPRESS_DEFAULTS): Repress {
  return p.config.repress ?? defaults[padFamily(p)] ?? REPRESS_DEFAULTS[padFamily(p)];
}

/** A Foundry scene: its id in the world, and its name to show while Foundry is not connected. */
export interface SceneRef { id: string; name: string }
export const MAX_PAD_SCENES = 50;

/**
 * Every pad may choose what pressing it again does; absent — the default for its kind (MixSettings.repress).
 * `scenes`: Foundry scenes that start the pad by themselves (the server's SceneDirector).
 */
interface PadCommon { repress?: Repress; scenes?: SceneRef[] }

export interface TrackPadConfig extends PadCommon {
  trackId: string;
  /** transition: play now through a transition; cue: load onto the free deck and wait. */
  mode: 'transition' | 'cue';
  /** null: the transition currently chosen on the console. */
  preset: TransitionPreset | null;
  /** In a room the track becomes the room's music (the decks stay with the table). */
  where?: PadWhere;
}
export interface PoolPadConfig extends PadCommon, TagRules { kind: TrackKind; preset: TransitionPreset | null; where?: PadWhere }
/** `where`: a room only (a playlist is music, and music is not whispered). */
export interface PlaylistPadConfig extends PadCommon { playlistId: number; where?: PadWhere }
export interface LayerPadConfig extends PadCommon { trackId: string; volume: number; where?: PadWhere }
export interface SceneLayer { trackId: string; volume: number }
export interface ScenePadConfig extends PadCommon { layers: SceneLayer[]; where?: PadWhere }
export interface SfxPadConfig extends PadCommon {
  trackId: string;
  /** null: as set on the track. */
  duck: boolean | null;
  where?: PadWhere;
}

export type PadConfigFor = {
  track: TrackPadConfig;
  tag_pool: PoolPadConfig;
  playlist: PlaylistPadConfig;
  ambience_layer: LayerPadConfig;
  ambience_scene: ScenePadConfig;
  sfx: SfxPadConfig;
};

interface PadBase { id: number; pageId: number; slot: number; label: string; color: string | null }
export type Pad = { [K in PadType]: PadBase & { type: K; config: PadConfigFor[K] } }[PadType];
/** A pad being created or edited. */
export type PadInput = { [K in PadType]: { type: K; label: string; color: string | null; config: PadConfigFor[K] } }[PadType];

export interface Page { id: number; projectId: number; name: string; sort: number; cols: number; rows: number }
export interface Project { id: number; name: string; sort: number; pages: Page[] }

/** The whole board as the console sees it. */
export interface Board { projects: Project[]; pads: Pad[] }

/** Portable file: tracks are described so another library can find them again. */
export interface BoardExport {
  /** File format id, kept from before the rename so older files still import. */
  format: 'audio-deck-board';
  version: 1;
  exportedAt: string;
  projects: { name: string; pages: { name: string; cols: number; rows: number; pads: (PadInput & { slot: number })[] }[] }[];
  tracks: Record<string, { title: string; artist: string | null; album: string | null; relDir: string; file: string }>;
  /** Playlists the pads start (the export keeps its own ids to link them). */
  playlists?: { id: number; name: string; mode: 'manual' | 'auto'; shuffle: boolean; repeat: boolean; preset: TransitionPreset | null; transitionMs: number; trackIds: string[] }[];
}

export interface ImportResult {
  projects: string[];
  pads: number;
  /** Pads whose tracks were not found in this library (they stay, and can be re-pointed). */
  missingTracks: number;
}
