// Soundboard: projects hold pages, pages hold a fixed grid of pads. Empty cells keep their place.
import type { TrackKind } from './models.ts';
import type { TransitionPreset } from './ws.ts';

/**
 * - track: a music track, through a transition or just loaded onto the free deck;
 * - tag_pool: a random track (never the same twice in a row) from the tracks that have all the tags;
 * - ambience_layer: one ambience layer on and off;
 * - ambience_scene: a whole ambience mix: missing layers fade in, the rest fade out;
 * - playlist: start a playlist through the decks;
 * - sfx: a sound effect (a looping one toggles).
 */
export type PadType = 'track' | 'tag_pool' | 'playlist' | 'ambience_layer' | 'ambience_scene' | 'sfx';
export const PAD_TYPES: readonly PadType[] = ['track', 'tag_pool', 'playlist', 'ambience_layer', 'ambience_scene', 'sfx'];

/** Where a pad plays: absent — at the table; in a room; or whispered to some players. */
export type PadWhere = { room: string } | { to: string[] };

export interface TrackPadConfig {
  trackId: string;
  /** transition: play now through a transition; cue: load onto the free deck and wait. */
  mode: 'transition' | 'cue';
  /** null: the transition currently chosen on the console. */
  preset: TransitionPreset | null;
  /** In a room the track becomes the room's music (the decks stay with the table). */
  where?: PadWhere;
}
export interface PoolPadConfig { tags: string[]; kind: TrackKind; preset: TransitionPreset | null; where?: PadWhere }
/** `where`: a room only (a playlist is music, and music is not whispered). */
export interface PlaylistPadConfig { playlistId: number; where?: PadWhere }
export interface LayerPadConfig { trackId: string; volume: number; where?: PadWhere }
export interface SceneLayer { trackId: string; volume: number }
export interface ScenePadConfig { layers: SceneLayer[]; where?: PadWhere }
export interface SfxPadConfig {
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
