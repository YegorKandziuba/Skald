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

export interface FoundryImportSound {
  name: string;
  path: string;
  trackId: string | null;
  how: ImportMatch | null;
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
  /**
   * Foundry on this computer: folders inside its Data folder that hold sounds the library lacks
   * (full paths). Adding them to the library lets the next import find those sounds.
   */
  suggestDirs: string[];
}

export interface FoundryImportResult {
  created: { id: number; name: string; tracks: number; missing: number }[];
}
