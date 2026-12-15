// The world's playlists, read for the import into the deck (nothing in Foundry changes).
import type { FoundryPlaylist } from '@skald/shared';

interface FolderDoc { name: string; folder?: FolderDoc | null }
interface SoundDoc { name: string; path?: string | null; repeat?: boolean; volume?: number; sort?: number }
interface PlaylistDoc {
  id: string;
  name: string;
  mode: number;
  channel?: string;
  fade?: number | null;
  sort?: number;
  sorting?: string;
  folder?: FolderDoc | null;
  sounds: { contents: SoundDoc[] };
}

/** Folder names from the top down to the playlist's own folder. */
function folderPath(folder: FolderDoc | null | undefined): string[] {
  const names: string[] = [];
  // Foundry nests folders a few levels deep; the guard only protects against a broken chain.
  for (let f = folder, depth = 0; f && depth < 10; f = f.folder, depth++) names.unshift(f.name);
  return names;
}

/** The sounds in the order the sidebar shows them: by hand ("m") or by name. */
function ordered(p: PlaylistDoc): SoundDoc[] {
  const byName = (a: SoundDoc, b: SoundDoc) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const list = [...p.sounds.contents];
  return p.sorting === 'm' ? list.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || byName(a, b)) : list.sort(byName);
}

export function readPlaylists(): FoundryPlaylist[] {
  return (game.playlists.contents as PlaylistDoc[]).map((p) => ({
    id: p.id,
    name: p.name,
    folder: folderPath(p.folder),
    sort: p.sort ?? 0,
    mode: p.mode,
    channel: p.channel ?? 'music',
    fade: p.fade ?? null,
    sounds: ordered(p).map((s) => ({ name: s.name, path: s.path ?? '', repeat: !!s.repeat, volume: s.volume ?? 1 })),
  }));
}
