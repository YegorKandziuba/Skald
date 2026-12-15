// Playlist folders as a tree: a folder holds playlists and folders, three levels deep at most.
import { PLAYLIST_FOLDER_DEPTH, type Playlist, type PlaylistFolder } from '@skald/shared';

export interface FolderNode {
  folder: PlaylistFolder;
  /** 1 at the top. */
  depth: number;
  parent: FolderNode | null;
  children: FolderNode[];
  playlists: Playlist[];
}

export interface PlaylistTree {
  roots: FolderNode[];
  /** Playlists in no folder (or in one that is gone). */
  loose: Playlist[];
  byId: Map<number, FolderNode>;
  /** Every folder, each followed by what it holds: the order of a picker. */
  flat: FolderNode[];
}

export function buildPlaylistTree(folders: PlaylistFolder[], playlists: Playlist[]): PlaylistTree {
  const byId = new Map<number, FolderNode>();
  for (const folder of folders) byId.set(folder.id, { folder, depth: 1, parent: null, children: [], playlists: [] });
  const roots: FolderNode[] = [];
  for (const node of byId.values()) {
    const parent = node.folder.parentId === null ? undefined : byId.get(node.folder.parentId);
    if (parent && parent !== node) { node.parent = parent; parent.children.push(node); } else roots.push(node);
  }
  const flat: FolderNode[] = [];
  const seen = new Set<FolderNode>();
  const walk = (node: FolderNode, depth: number) => {
    seen.add(node);
    node.depth = depth;
    flat.push(node);
    for (const child of node.children) if (!seen.has(child)) walk(child, depth + 1);
  };
  for (const node of roots) walk(node, 1);
  // Folders caught in a loop (never made by the server, but a hand-edited database could): shown at the top.
  for (const node of byId.values()) if (!seen.has(node)) { node.parent?.children.splice(node.parent.children.indexOf(node), 1); node.parent = null; roots.push(node); walk(node, 1); }
  const loose: Playlist[] = [];
  for (const p of playlists) {
    const node = p.folderId === null ? undefined : byId.get(p.folderId);
    if (node) node.playlists.push(p); else loose.push(p);
  }
  return { roots, loose, byId, flat };
}

/** Levels the folder takes up, itself included. */
export function heightOf(node: FolderNode): number {
  let below = 0;
  for (const child of node.children) below = Math.max(below, heightOf(child));
  return 1 + below;
}

export function* playlistsUnder(node: FolderNode): Generator<Playlist> {
  yield* node.playlists;
  for (const child of node.children) yield* playlistsUnder(child);
}

export function countUnder(node: FolderNode): number {
  let n = node.playlists.length;
  for (const child of node.children) n += countUnder(child);
  return n;
}

/** From the top folder down to this one. */
export function pathOf(node: FolderNode): FolderNode[] {
  const out: FolderNode[] = [];
  for (let at: FolderNode | null = node; at; at = at.parent) out.unshift(at);
  return out;
}

export const pathLabel = (node: FolderNode) => pathOf(node).map((n) => n.folder.name).join(' / ');

/** A folder can be made inside this one (null: at the top). */
export const holdsMoreFolders = (node: FolderNode | null) => (node?.depth ?? 0) < PLAYLIST_FOLDER_DEPTH;

/** Folder `id` may go into `target` (null: to the top): not into itself or below itself, and no deeper than allowed. */
export function canMoveFolder(tree: PlaylistTree, id: number, target: number | null): boolean {
  const node = tree.byId.get(id);
  if (!node) return false;
  if (target === null) return true;
  const into = tree.byId.get(target);
  if (!into) return false;
  for (let at: FolderNode | null = into; at; at = at.parent) if (at === node) return false;
  return into.depth + heightOf(node) <= PLAYLIST_FOLDER_DEPTH;
}

/** Inside `node` (itself included). */
export function isWithin(node: FolderNode, id: number): boolean {
  for (let at: FolderNode | null = node; at; at = at.parent) if (at.folder.id === id) return true;
  return false;
}

/** A folder's name in an `<option>`, set in by its depth. */
export const optionLabel = (node: FolderNode) => '   '.repeat(node.depth - 1) + node.folder.name;
