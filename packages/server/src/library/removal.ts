// Taking tracks out of the library and bringing them back.
//
// The music file on the disk is never touched. Skald forgets the track, deletes the copy it made for Foundry and keeps
// a note (removed_tracks), so that the scanner passes the file over instead of adding it again. The note holds all the
// track had (settings, marks, tags, places in playlists): brought back, it is the same track with the same id, and the
// pads that play it work again.
import { existsSync } from 'node:fs';
import { desc, eq, inArray } from 'drizzle-orm';
import type { RemovedTrack, RemoveResult, RestoreResult } from '@skald/shared';
import { padTrackIds, type BoardRepo } from '../board/repo.ts';
import { chunked, type Db } from '../db/index.ts';
import { playlistItems, removedTracks, tracks, type RemovedTrackData } from '../db/schema.ts';
import type { PlaybackService } from '../playback/service.ts';
import type { QueueService } from '../playlists/queue.ts';
import type { PlaylistRepo } from '../playlists/repo.ts';
import type { RoomQueues } from '../playlists/rooms.ts';
import type { Hub } from '../ws/hub.ts';
import { pathKey } from './paths.ts';
import type { LibraryRepo } from './repo.ts';
import type { Scanner } from './scanner.ts';

type TrackRow = typeof tracks.$inferSelect;

interface Deps {
  db: Db;
  repo: LibraryRepo;
  scanner: Scanner;
  playlists: PlaylistRepo;
  board: BoardRepo;
  playback: PlaybackService;
  queue: QueueService;
  rooms: RoomQueues;
  hub: Hub;
}

export class TrackRemoval {
  constructor(private readonly d: Deps) {}

  /** Take tracks out of the library. One that sounds right now stays: the players must not lose it mid-scene. */
  async remove(ids: readonly string[]): Promise<RemoveResult> {
    const { db, repo, scanner, playlists, playback, queue, rooms, hub } = this.d;
    const sounding = playback.playingTracks();
    const found = chunked([...new Set(ids)]).flatMap((part) => db.select().from(tracks).where(inArray(tracks.id, part)).all());
    const playing = found.filter((r) => sounding.has(r.id)).map((r) => r.title);
    const rows = found.filter((r) => !sounding.has(r.id));
    if (!rows.length) return { removed: 0, playing };

    const gone = new Set(rows.map((r) => r.id));
    const places = new Map<string, { id: number; position: number }[]>();
    for (const p of playlists.list()) {
      p.trackIds.forEach((id, position) => { if (gone.has(id)) places.set(id, [...(places.get(id) ?? []), { id: p.id, position }]); });
    }
    const tagNames = repo.tagsFor([...gone]);
    const notes = new Map(rows.map((r) => [pathKey(r.sourcePath), {
      pathKey: pathKey(r.sourcePath), sourcePath: r.sourcePath, trackId: r.id, title: r.title, relDir: r.relDir, fileSize: r.fileSize, mtimeMs: r.mtimeMs,
      data: dataOf(r, tagNames.get(r.id) ?? [], places.get(r.id) ?? []), fileMissing: r.missing,
    } satisfies typeof removedTracks.$inferInsert]));
    db.transaction((tx) => {
      for (const keys of chunked([...notes.keys()])) tx.delete(removedTracks).where(inArray(removedTracks.pathKey, keys)).run();
      // Nine values a row: 3 000 rows a statement stays under SQLite's limit.
      for (const part of chunked([...notes.values()], 3_000)) tx.insert(removedTracks).values(part).run();
      for (const part of chunked([...gone])) {
        tx.delete(playlistItems).where(inArray(playlistItems.trackId, part)).run();
        tx.delete(tracks).where(inArray(tracks.id, part)).run();
      }
    });

    // The playlists first: they put their next track on a deck in place of the one that is gone.
    queue.forget(gone);
    rooms.forget(gone);
    playback.forget(gone);
    playback.emitView();
    hub.broadcast({ type: 'library.removed', ids: [...gone] }, 'console');
    if (places.size) hub.broadcast({ type: 'playlists.changed' }, 'console');
    this.#told(gone);
    await scanner.dropFiles([...gone]);
    return { removed: rows.length, playing };
  }

  /** Tracks that can be brought back, the last removed first. */
  list(): RemovedTrack[] {
    return this.d.db.select({ key: removedTracks.pathKey, title: removedTracks.title, relDir: removedTracks.relDir, removedAt: removedTracks.removedAt }).from(removedTracks)
      .where(eq(removedTracks.fileMissing, false)).orderBy(desc(removedTracks.removedAt), removedTracks.relDir, removedTracks.title).all();
  }

  /** Bring tracks back into the library: these (by their keys, or by the ids they had), or all of them. */
  async restore(which: { keys?: readonly string[]; ids?: readonly string[] } = {}): Promise<RestoreResult> {
    const { db, repo, scanner, playlists, hub } = this.d;
    const keys = which.keys && new Set(which.keys);
    const ids = which.ids && new Set(which.ids);
    const notes = db.select().from(removedTracks).all().filter((n) => (keys || ids ? keys?.has(n.pathKey) || ids?.has(n.trackId) : !n.fileMissing));
    const back = new Map<string, string>();
    await Promise.all(notes.map(async (n) => {
      if (!existsSync(n.sourcePath)) return;
      await scanner.upsert(n.sourcePath, { bringBack: true });
      const row = repo.rowByPath(n.sourcePath);
      if (row) back.set(n.pathKey, row.id);
    }));

    // Back to their places in the playlists that are still there, from the first place to the last.
    const puts = new Map<number, { position: number; trackId: string }[]>();
    for (const n of notes) {
      const trackId = back.get(n.pathKey);
      if (trackId) for (const p of n.data.playlists) puts.set(p.id, [...(puts.get(p.id) ?? []), { position: p.position, trackId }]);
    }
    let relisted = false;
    for (const [id, list] of puts) {
      const now = playlists.get(id)?.trackIds;
      if (!now) continue;
      for (const { position, trackId } of list.sort((a, b) => a.position - b.position)) if (!now.includes(trackId)) now.splice(position, 0, trackId);
      playlists.setTracks(id, now);
      relisted = true;
    }
    if (relisted) hub.broadcast({ type: 'playlists.changed' }, 'console');
    if (back.size) this.#told(new Set(back.values()));
    return { restored: back.size, notFound: notes.length - back.size };
  }

  /** The tag counts changed; pads that play these tracks (the window in Foundry shows them too) went dark or came back. */
  #told(ids: ReadonlySet<string>) {
    this.d.hub.broadcast({ type: 'library.tags', ...this.d.repo.tagLists() }, 'console');
    if (this.d.board.board().pads.some((p) => padTrackIds(p).some((id) => ids.has(id)))) this.d.hub.broadcast({ type: 'board.changed' });
  }
}

function dataOf(r: TrackRow, tags: string[], playlists: RemovedTrackData['playlists']): RemovedTrackData {
  const { kind, playback, cueStartSec, loopArea, gainOffsetDb, duck, hotCues, cueNames, foundrySrc, playOriginal, userFields } = r;
  const edits = Object.fromEntries(userFields.map((f) => [f, r[f as keyof TrackRow] as string | number | null]));
  return { kind, playback, cueStartSec, loopArea, gainOffsetDb, duck, hotCues, cueNames, foundrySrc, playOriginal, userFields, edits, tags, playlists };
}
