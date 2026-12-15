// Playlists: ordered track lists with their own playback settings, sorted into folders by the game master.
import { asc, eq, inArray } from 'drizzle-orm';
import { PLAYLIST_FOLDER_DEPTH, type Playlist, type PlaylistFolder, type PlaylistPatch } from '@skald/shared';
import { chunked, type Db } from '../db/index.ts';
import { playlistFolders, playlistItems, playlists, tracks } from '../db/schema.ts';
import { tr } from '../i18n.ts';

export class PlaylistError extends Error {}

export class PlaylistRepo {
  constructor(private readonly db: Db) {}

  list(): Playlist[] {
    const items = this.db.select().from(playlistItems).orderBy(asc(playlistItems.position), asc(playlistItems.id)).all();
    return this.db.select().from(playlists).orderBy(asc(playlists.sort), asc(playlists.id)).all().map((p) => ({
      id: p.id, name: p.name, sort: p.sort, folderId: p.folderId ?? null, mode: p.mode, shuffle: p.shuffle, repeat: p.repeat, preset: p.preset ?? null,
      transitionMs: p.transitionMs, trackIds: items.filter((i) => i.playlistId === p.id).map((i) => i.trackId),
    }));
  }

  get(id: number): Playlist | null {
    return this.list().find((p) => p.id === id) ?? null;
  }

  create(name: string, trackIds: string[] = [], folderId: number | null = null): Playlist {
    if (folderId !== null) this.#mustFolder(folderId);
    const sort = this.db.select({ id: playlists.id }).from(playlists).all().length;
    const id = Number(this.db.insert(playlists).values({ name: name.trim() || tr('Плейлист'), sort, folderId }).run().lastInsertRowid);
    if (trackIds.length) this.setTracks(id, trackIds);
    return this.get(id)!;
  }

  update(id: number, p: PlaylistPatch) {
    this.#must(id);
    if (p.folderId != null) this.#mustFolder(p.folderId);
    this.db.update(playlists).set(p).where(eq(playlists.id, id)).run();
  }

  /** Replace the whole order (reorder, remove). Unknown tracks are left out; a track appears once. */
  setTracks(id: number, trackIds: string[]) {
    this.#must(id);
    const known = this.#known(trackIds);
    const order = [...new Set(trackIds)].filter((t) => known.has(t));
    this.db.transaction((tx) => {
      tx.delete(playlistItems).where(eq(playlistItems.playlistId, id)).run();
      // Three values a row: 5 000 rows a statement stays well under SQLite's limit.
      for (const rows of chunked(order.map((trackId, position) => ({ playlistId: id, trackId, position })), 5_000)) tx.insert(playlistItems).values(rows).run();
    });
  }

  /** Add tracks at the end (or at `position`); tracks already in the playlist stay where they are. */
  addTracks(id: number, trackIds: string[], position?: number): number {
    const current = this.#must(id).trackIds;
    const fresh = [...new Set(trackIds)].filter((t) => !current.includes(t));
    const at = position === undefined ? current.length : Math.max(0, Math.min(current.length, position));
    this.setTracks(id, [...current.slice(0, at), ...fresh, ...current.slice(at)]);
    return fresh.length;
  }

  delete(id: number) {
    this.db.delete(playlists).where(eq(playlists.id, id)).run();
  }

  // ------------------------------------------------------------ folders

  /** By name, so "Кампания 2" follows "Кампания 1" and "Кампания 10" comes after both. */
  folders(): PlaylistFolder[] {
    return this.db.select({ id: playlistFolders.id, name: playlistFolders.name, sort: playlistFolders.sort, parentId: playlistFolders.parentId }).from(playlistFolders).all()
      .map((f) => ({ ...f, parentId: f.parentId ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.id - b.id);
  }

  /** A new folder, at the top or inside another one (no deeper than PLAYLIST_FOLDER_DEPTH). */
  createFolder(name: string, parentId: number | null = null): PlaylistFolder {
    if (parentId !== null) {
      const all = this.#folderMap();
      if (!all.has(parentId)) throw new PlaylistError('Папка не найдена');
      if (depthOf(all, parentId) >= PLAYLIST_FOLDER_DEPTH) throw new PlaylistError(TOO_DEEP);
    }
    const clean = name.trim() || tr('Папка');
    const id = Number(this.db.insert(playlistFolders).values({ name: clean, parentId }).run().lastInsertRowid);
    return { id, name: clean, sort: 0, parentId };
  }

  /**
   * The folder at this path of names (letter case aside), made where missing: for imports and restored backups.
   * A path deeper than PLAYLIST_FOLDER_DEPTH keeps its last levels together in the last folder's name ("C / D").
   */
  folderPath(names: string[]): number | null {
    const parts = names.map((n) => n.trim()).filter(Boolean);
    if (!parts.length) return null;
    const levels = parts.length > PLAYLIST_FOLDER_DEPTH
      ? [...parts.slice(0, PLAYLIST_FOLDER_DEPTH - 1), parts.slice(PLAYLIST_FOLDER_DEPTH - 1).join(' / ')]
      : parts;
    let parent: number | null = null;
    for (const name of levels) {
      const want = name.toLowerCase();
      const found = this.folders().find((f) => f.parentId === parent && f.name.trim().toLowerCase() === want);
      parent = found?.id ?? this.createFolder(name, parent).id;
    }
    return parent;
  }

  renameFolder(id: number, name: string) {
    this.#mustFolder(id);
    this.db.update(playlistFolders).set({ name: name.trim() || tr('Папка') }).where(eq(playlistFolders.id, id)).run();
  }

  /** Put a folder (with all it holds) into another one, or at the top (null). */
  moveFolder(id: number, parentId: number | null) {
    const all = this.#folderMap();
    if (!all.has(id)) throw new PlaylistError('Папка не найдена');
    if (parentId !== null) {
      if (!all.has(parentId)) throw new PlaylistError('Папка не найдена');
      for (let at: number | null = parentId, guard = 0; at !== null && guard < 64; at = all.get(at)?.parentId ?? null, guard++) {
        if (at === id) throw new PlaylistError('Папку нельзя положить в неё саму или в её же вложенную папку');
      }
      if (depthOf(all, parentId) + heightOf(all, id) > PLAYLIST_FOLDER_DEPTH) throw new PlaylistError(TOO_DEEP);
    }
    this.db.update(playlistFolders).set({ parentId }).where(eq(playlistFolders.id, id)).run();
  }

  /** The folder goes; what it held (playlists and folders) moves one level up. */
  deleteFolder(id: number) {
    const parentId = this.#folderMap().get(id)?.parentId ?? null;
    this.db.transaction((tx) => {
      tx.update(playlists).set({ folderId: parentId }).where(eq(playlists.folderId, id)).run();
      tx.update(playlistFolders).set({ parentId }).where(eq(playlistFolders.parentId, id)).run();
      tx.delete(playlistFolders).where(eq(playlistFolders.id, id)).run();
    });
  }

  #folderMap() {
    return new Map(this.folders().map((f) => [f.id, f]));
  }

  #mustFolder(id: number) {
    if (!this.db.select({ id: playlistFolders.id }).from(playlistFolders).where(eq(playlistFolders.id, id)).get()) throw new PlaylistError('Папка не найдена');
  }

  #must(id: number): Playlist {
    const p = this.get(id);
    if (!p) throw new PlaylistError('Плейлист не найден');
    return p;
  }

  #known(ids: string[]): Set<string> {
    if (!ids.length) return new Set();
    return new Set(chunked([...new Set(ids)]).flatMap((part) => this.db.select({ id: tracks.id }).from(tracks).where(inArray(tracks.id, part)).all().map((r) => r.id)));
  }
}

const TOO_DEEP = 'Глубже трёх уровней папки не вкладываются';

/** 1 for a folder at the top. */
function depthOf(all: Map<number, PlaylistFolder>, id: number): number {
  let depth = 0;
  for (let at: number | null = id; at !== null && depth < 64; at = all.get(at)?.parentId ?? null) depth++;
  return depth;
}

/** Levels a folder takes up, itself included: 1 when it holds no folders. */
function heightOf(all: Map<number, PlaylistFolder>, id: number, guard = 0): number {
  if (guard > 64) return 1;
  let below = 0;
  for (const f of all.values()) if (f.parentId === id) below = Math.max(below, heightOf(all, f.id, guard + 1));
  return 1 + below;
}
