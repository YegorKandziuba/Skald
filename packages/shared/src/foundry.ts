// Playlists of the Foundry world, read by the module, and their import into the deck.

/** A playlist of the Foundry world as the module reads it. */
export interface FoundryPlaylist {
  id: string;
  name: string;
  /** Folder names from the top (empty: not in a folder). */
  folder: string[];
  /** Order in the sidebar within its folder. */
  sort: number;
  /** Foundry's mode: -1 soundboard only, 0 in order, 1 shuffled, 2 all at once. */
  mode: number;
  /** The audio channel: music, environment or interface. */
  channel: string;
  /** Crossfade between sounds, ms (null: none). */
  fade: number | null;
  /** In the order Foundry shows them. `path` is relative to Foundry's Data folder (or a full address). */
  sounds: { name: string; path: string; repeat: boolean; volume: number }[];
}

/**
 * How a sound was found in the library: `path` the very file (Foundry on this computer), `file` the same file name,
 * `name` the same name with another extension or spelling, `title` a track whose title is the sound's name.
 */
export type ImportMatch = 'path' | 'file' | 'name' | 'title';

/**
 * What to do with the sounds the library lacks: `convert` take them in as Skald tracks (one conversion each,
 * even loudness, a copy for Foundry), `original` let Foundry play its own files as they are (only their loudness
 * is measured), `skip` leave them out (only what the library has goes into the playlists).
 */
export type ImportMethod = 'convert' | 'original' | 'skip';
export const IMPORT_METHODS: readonly ImportMethod[] = ['convert', 'original', 'skip'];

export interface FoundryImportSound {
  name: string;
  path: string;
  trackId: string | null;
  how: ImportMatch | null;
  /**
   * A sound the library lacks: where Skald can take it from — `data` Foundry's Data folder on this computer
   * (read in place), `module` downloaded through the module; null when found, or when Foundry has no file for it.
   */
  from: 'data' | 'module' | null;
}

export interface FoundryImportPlaylist {
  id: string;
  name: string;
  folder: string[];
  mode: number;
  channel: string;
  sounds: FoundryImportSound[];
  /** Sounds found in the library. */
  found: number;
  /** The deck already has a playlist of this name. */
  exists: boolean;
}

export interface FoundryImportPreview {
  world: string;
  playlists: FoundryImportPlaylist[];
}

export interface FoundryImportResult {
  created: { id: number; name: string; tracks: number; missing: number }[];
  /** Sounds taken into the library from Foundry by this import. */
  added: number;
  /** Sounds that could not be taken in, and why. */
  failed: { name: string; path: string; error: string }[];
}

/** An import taking sounds in from Foundry: how far it got. */
export interface FoundryImportProgress {
  total: number;
  /** Taken in or failed. */
  done: number;
  failed: number;
  /** The sound being read or downloaded now. */
  current: string | null;
}

/** A sound for the module to download from Foundry and send to the deck (POST /api/foundry/sounds/<token>/<key>). */
export interface SoundFetchItem {
  key: string;
  /** Its path in Foundry (relative to Foundry's address) or a full address. */
  src: string;
}
