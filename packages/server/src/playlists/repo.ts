// Playlists: ordered track lists with their own playback settings.
import { asc, eq, inArray } from 'drizzle-orm';
import type { Playlist, PlaylistPatch } from '@skald/shared';
import { chunked, type Db } from '../db/index.ts';
import { playlistItems, playlists, tracks } from '../db/schema.ts';
import { tr } from '../i18n.ts';

export class PlaylistError extends Error {}

export class PlaylistRepo {
  constructor(private readonly db: Db) {}

  list(): Playlist[] {
    const items = this.db.select().from(playlistItems).orderBy(asc(playlistItems.position), asc(playlistItems.id)).all();
    return this.db.select().from(playlists).orderBy(asc(playlists.sort), asc(playlists.id)).all().map((p) => ({
      id: p.id, name: p.name, sort: p.sort, mode: p.mode, shuffle: p.shuffle, repeat: p.repeat, preset: p.preset ?? null,
      transitionMs: p.transitionMs, trackIds: items.filter((i) => i.playlistId === p.id).map((i) => i.trackId),
    }));
  }

  get(id: number): Playlist | null {
    return this.list().find((p) => p.id === id) ?? null;
  }

  create(name: string, trackIds: string[] = []): Playlist {
    const sort = this.db.select({ id: playlists.id }).from(playlists).all().length;
    const id = Number(this.db.insert(playlists).values({ name: name.trim() || tr('Плейлист'), sort }).run().lastInsertRowid);
    if (trackIds.length) this.setTracks(id, trackIds);
    return this.get(id)!;
  }

  update(id: number, p: PlaylistPatch) {
    this.#must(id);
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
