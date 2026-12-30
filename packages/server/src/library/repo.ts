// Library queries: tracks, tags and their links, returned as shared DTOs.
import path from 'node:path';
import { and, asc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { cleanCueNames, type BatchPatch, type LibraryQuery, type Tag, type TagCategory, type Track, type TrackPatch } from '@skald/shared';
import { chunked, SQL_CHUNK, type Db } from '../db/index.ts';
import { tagCategories, tags, tracks, trackTags } from '../db/schema.ts';
import { caseInsensitiveFs } from './paths.ts';

export type TrackRow = typeof tracks.$inferSelect;

/** A Foundry sound played as it is: Foundry plays its own file, Skald keeps no copy of it. */
export const playsOriginal = (row: Pick<TrackRow, 'playOriginal' | 'foundrySrc'>) => row.playOriginal && !!row.foundrySrc;

/** The file the deck's ears work from (waveforms, loop clips): Skald's copy, or the source of a track played as it is. */
export const audioFileOf = (row: TrackRow): string | null => (playsOriginal(row) ? row.sourcePath : row.cachePath);

/** A Foundry sound switched to the other way of playing: its copy is made, or its loudness measured, anew. */
const methodReset = (playOriginal: boolean) =>
  ({ playOriginal, cacheStatus: 'pending', cacheError: null, cachedFromSize: null, cachedFromMtimeMs: null, remoteSrc: null, normGainDb: 0 }) satisfies Partial<TrackRow>;

/** Track details that can be edited in the console (the file is never written). */
const META_FIELDS = ['title', 'artist', 'album', 'trackNo', 'year', 'genre', 'comment'] as const;

export class LibraryRepo {
  /** Set by LayerCopies: how the separate copy of a long layer's part is doing. */
  loopCopy: (row: TrackRow) => Track['loopCopy'] = () => null;

  /** `upload`: Foundry runs elsewhere and plays a track only once the module has uploaded it. */
  constructor(private readonly db: Db, private readonly cacheFolder: string, private readonly upload = false) {}

  toDto(row: TrackRow, tagNames: string[]): Track {
    return {
      id: row.id,
      sourcePath: row.sourcePath,
      relDir: row.relDir,
      title: row.title,
      artist: row.artist,
      album: row.album,
      trackNo: row.trackNo,
      year: row.year,
      genre: row.genre,
      comment: row.comment,
      userFields: row.userFields ?? [],
      hotCues: row.hotCues ?? [],
      cueNames: row.cueNames ?? [],
      durationSec: row.durationSec,
      kind: row.kind,
      playback: row.playback,
      cueStartSec: row.cueStartSec,
      loopArea: row.loopArea ?? null,
      loopCopy: row.loopArea ? this.loopCopy(row) : null,
      gainOffsetDb: row.gainOffsetDb,
      duck: row.duck,
      loudnessLufs: row.loudnessLufs,
      hasCover: !!row.coverPath,
      hasPeaks: !!row.peaksPath,
      cacheStatus: this.upload && row.cacheStatus === 'ready' && !row.remoteSrc && !playsOriginal(row) ? 'uploading' : row.cacheStatus,
      cacheError: row.cacheError,
      foundryPath: row.cacheStatus !== 'ready' ? null : playsOriginal(row) ? row.foundrySrc : this.upload ? row.remoteSrc : `${this.cacheFolder}/${row.id}.ogg`,
      foundrySrc: row.foundrySrc,
      playOriginal: playsOriginal(row),
      normGainDb: playsOriginal(row) ? row.normGainDb : 0,
      missing: row.missing,
      tags: tagNames,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /** Names of the tags of these tracks. */
  tagsFor(ids: string[]): Map<string, string[]> {
    const map = new Map<string, string[]>();
    if (!ids.length) return map;
    const query = this.db
      .select({ trackId: trackTags.trackId, name: tags.name })
      .from(trackTags)
      .innerJoin(tags, eq(tags.id, trackTags.tagId));
    // Many tracks (the whole library): every link at once, the unwanted ones skipped here. Listing tens of
    // thousands of ids in the query is slower and over SQLite's limit failed outright.
    const wanted = ids.length > SQL_CHUNK ? new Set(ids) : null;
    const rows = wanted ? query.all().filter((r) => wanted.has(r.trackId)) : query.where(inArray(trackTags.trackId, ids)).all();
    for (const r of rows) {
      const list = map.get(r.trackId);
      if (list) list.push(r.name); else map.set(r.trackId, [r.name]);
    }
    return map;
  }

  row(id: string): TrackRow | undefined {
    return this.db.select().from(tracks).where(eq(tracks.id, id)).get();
  }

  rowByPath(absPath: string): TrackRow | undefined {
    // Same case rules on both sides: SQLite lower() changes only Latin letters, JS toLowerCase() changes all of them,
    // and mixing the two never matched a path with capital Cyrillic letters ("Тест", "Бордо").
    // On Linux file names are case-sensitive: only the exact path is the same file.
    const exact = this.db.select().from(tracks).where(eq(tracks.sourcePath, absPath)).get();
    if (exact || !caseInsensitiveFs) return exact;
    return this.db.select().from(tracks).where(sql`lower(${tracks.sourcePath}) = lower(${absPath})`).get();
  }

  get(id: string): Track | null {
    const row = this.row(id);
    return row ? this.toDto(row, this.tagsFor([id]).get(id) ?? []) : null;
  }

  list(q: LibraryQuery = {}): Track[] {
    const where = [];
    if (q.kind) where.push(eq(tracks.kind, q.kind));
    if (q.dir) where.push(eq(tracks.relDir, q.dir));
    if (q.q?.trim()) {
      const like = `%${q.q.trim().toLowerCase()}%`;
      where.push(sql`(lower(${tracks.title}) like ${like} or lower(coalesce(${tracks.artist}, '')) like ${like} or lower(coalesce(${tracks.album}, '')) like ${like} or lower(${tracks.relDir}) like ${like} or lower(coalesce(${tracks.genre}, '')) like ${like} or lower(coalesce(${tracks.comment}, '')) like ${like})`);
    }
    // The same rules as tagsFit() of the shared package, asked of the database.
    const tagged = (names: string[]) =>
      sql`exists (select 1 from ${trackTags} tt join ${tags} t on t.id = tt.tag_id where tt.track_id = ${tracks.id} and t.name in (${sql.join(names.map((n) => sql`${n}`), sql`, `)}))`;
    if (q.tags?.length) where.push(...(q.match === 'any' ? [tagged(q.tags)] : q.tags.map((n) => tagged([n]))));
    if (q.not?.length) where.push(sql`not ${tagged(q.not)}`);
    const rows = this.db
      .select()
      .from(tracks)
      .where(where.length ? and(...where) : undefined)
      .orderBy(tracks.relDir, tracks.trackNo, tracks.title)
      .all();
    const tagMap = this.tagsFor(rows.map((r) => r.id));
    return rows.map((r) => this.toDto(r, tagMap.get(r.id) ?? []));
  }

  patch(id: string, p: TrackPatch): Track | null {
    const row = this.row(id);
    if (!row) return null;
    const set: Partial<TrackRow> = {};
    // Details the user edits are remembered as theirs, so a rescan of the file does not undo them.
    const edited = new Set(row.userFields ?? []);
    for (const f of META_FIELDS) {
      if (p[f] === undefined) continue;
      (set as Record<string, unknown>)[f] = p[f];
      edited.add(f);
    }
    if (edited.size !== (row.userFields ?? []).length) set.userFields = [...edited];
    if (p.hotCues !== undefined) set.hotCues = p.hotCues;
    if (p.cueNames !== undefined) set.cueNames = cleanCueNames(p.cueNames);
    if (p.kind !== undefined) set.kind = p.kind;
    if (p.playback !== undefined) set.playback = p.playback;
    if (p.cueStartSec !== undefined) set.cueStartSec = p.cueStartSec;
    if (p.loopArea !== undefined) set.loopArea = p.loopArea;
    if (p.gainOffsetDb !== undefined) set.gainOffsetDb = p.gainOffsetDb;
    if (p.duck !== undefined) set.duck = p.duck;
    // A Foundry sound changes how it plays: its copy is made, or its loudness measured, anew (the caller queues it).
    if (p.playOriginal !== undefined && row.foundrySrc && p.playOriginal !== row.playOriginal) Object.assign(set, methodReset(p.playOriginal));
    if (Object.keys(set).length) this.db.update(tracks).set({ ...set, updatedAt: new Date().toISOString() }).where(eq(tracks.id, id)).run();
    return this.get(id);
  }

  /** The cache moved with the Foundry Data folder: point every copy at its new place. */
  rebaseCachePaths(cacheDir: string) {
    const rows = this.db.select({ id: tracks.id, cachePath: tracks.cachePath }).from(tracks).all().filter((r) => r.cachePath);
    this.db.transaction((tx) => {
      for (const r of rows) tx.update(tracks).set({ cachePath: path.join(cacheDir, `${r.id}.ogg`) }).where(eq(tracks.id, r.id)).run();
    });
  }

  /** Tracks with a part of their own to repeat. */
  withLoopArea(): TrackRow[] {
    return this.db.select().from(tracks).where(isNotNull(tracks.loopArea)).all();
  }

  /** Upload mode: where Foundry now holds a track (null: it has to be uploaded again). */
  setRemoteSrc(id: string, src: string | null) {
    this.db.update(tracks).set({ remoteSrc: src }).where(eq(tracks.id, id)).run();
  }

  /** Forget the user's edits of a track's details: the next read takes them from the file again. */
  clearEdits(id: string) {
    this.db.update(tracks).set({ userFields: [] }).where(eq(tracks.id, id)).run();
  }

  ensureTags(names: string[]): number[] {
    const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
    if (!clean.length) return [];
    this.db.insert(tags).values(clean.map((name) => ({ name }))).onConflictDoNothing().run();
    return this.db.select({ id: tags.id }).from(tags).where(inArray(tags.name, clean)).all().map((r) => r.id);
  }

  /** The tracks a batch switches to the other way of playing (the caller queues them anew). */
  switching(p: BatchPatch): string[] {
    if (p.playOriginal === undefined) return [];
    return chunked(p.ids).flatMap((ids) => this.db.select({ id: tracks.id }).from(tracks)
      .where(and(inArray(tracks.id, ids), isNotNull(tracks.foundrySrc), ne(tracks.playOriginal, p.playOriginal!))).all().map((r) => r.id));
  }

  batch(p: BatchPatch): Track[] {
    const switching = this.switching(p);
    this.db.transaction((tx) => {
      if (p.playOriginal !== undefined && switching.length) {
        const at = new Date().toISOString();
        for (const ids of chunked(switching)) tx.update(tracks).set({ ...methodReset(p.playOriginal), updatedAt: at }).where(inArray(tracks.id, ids)).run();
      }
      const set: Partial<TrackRow> = {};
      if (p.kind) set.kind = p.kind;
      if (p.playback) set.playback = p.playback;
      if (p.gainOffsetDb !== undefined) set.gainOffsetDb = p.gainOffsetDb;
      if (p.duck !== undefined) set.duck = p.duck;
      const meta = (['artist', 'album', 'genre', 'year'] as const).filter((f) => p[f] !== undefined);
      for (const f of meta) (set as Record<string, unknown>)[f] = p[f];
      // In parts: "select all" in a big library gives more tracks than one SQLite statement takes.
      const parts = chunked(p.ids);
      if (meta.length) {
        for (const ids of parts) {
          for (const r of tx.select({ id: tracks.id, userFields: tracks.userFields }).from(tracks).where(inArray(tracks.id, ids)).all()) {
            tx.update(tracks).set({ userFields: [...new Set([...(r.userFields ?? []), ...meta])] }).where(eq(tracks.id, r.id)).run();
          }
        }
      }
      if (Object.keys(set).length) {
        const at = new Date().toISOString();
        for (const ids of parts) tx.update(tracks).set({ ...set, updatedAt: at }).where(inArray(tracks.id, ids)).run();
      }
      const add = this.ensureTags(p.addTags ?? []);
      if (add.length) {
        for (const rows of chunked(p.ids.flatMap((trackId) => add.map((tagId) => ({ trackId, tagId }))), 5_000)) tx.insert(trackTags).values(rows).onConflictDoNothing().run();
      }
      if (p.removeTags?.length) {
        const rm = tx.select({ id: tags.id }).from(tags).where(inArray(tags.name, p.removeTags)).all().map((r) => r.id);
        if (rm.length) for (const ids of parts) tx.delete(trackTags).where(and(inArray(trackTags.trackId, ids), inArray(trackTags.tagId, rm))).run();
      }
    });
    const tagMap = this.tagsFor(p.ids);
    return chunked(p.ids).flatMap((ids) => this.db.select().from(tracks).where(inArray(tracks.id, ids)).all()).map((r) => this.toDto(r, tagMap.get(r.id) ?? []));
  }

  listTags(): Tag[] {
    return this.db
      .select({ id: tags.id, name: tags.name, color: tags.color, categoryId: tags.categoryId, count: sql<number>`count(${trackTags.trackId})` })
      .from(tags)
      .leftJoin(trackTags, eq(trackTags.tagId, tags.id))
      .groupBy(tags.id)
      .orderBy(tags.name)
      .all();
  }

  updateTag(id: number, p: { name?: string; color?: string | null; categoryId?: number | null }) {
    this.db.update(tags).set(p).where(eq(tags.id, id)).run();
  }

  deleteTag(id: number) {
    this.db.delete(tags).where(eq(tags.id, id)).run();
  }

  /** What the consoles list tags by. */
  tagLists(): { tags: Tag[]; categories: TagCategory[] } {
    return { tags: this.listTags(), categories: this.listCategories() };
  }

  listCategories(): TagCategory[] {
    return this.db.select({ id: tagCategories.id, name: tagCategories.name, color: tagCategories.color })
      .from(tagCategories).orderBy(asc(tagCategories.sort), asc(tagCategories.id)).all();
  }

  /** A new category goes to the end. */
  createCategory(name: string, color: string | null): number {
    const last = this.db.select({ sort: sql<number | null>`max(${tagCategories.sort})` }).from(tagCategories).get()?.sort ?? -1;
    return Number(this.db.insert(tagCategories).values({ name, color, sort: last + 1 }).run().lastInsertRowid);
  }

  updateCategory(id: number, p: { name?: string; color?: string | null }) {
    this.db.update(tagCategories).set(p).where(eq(tagCategories.id, id)).run();
  }

  /** Its tags stay, without a category; the ones that took its colour lose it. */
  deleteCategory(id: number) {
    this.db.delete(tagCategories).where(eq(tagCategories.id, id)).run();
  }

  /** The categories in this order; the ones not named keep theirs, after the named. */
  orderCategories(ids: number[]) {
    const rest = this.listCategories().map((c) => c.id).filter((id) => !ids.includes(id));
    this.db.transaction((tx) => {
      [...ids, ...rest].forEach((id, sort) => tx.update(tagCategories).set({ sort }).where(eq(tagCategories.id, id)).run());
    });
  }

  dirs(): string[] {
    return this.db.selectDistinct({ d: tracks.relDir }).from(tracks).orderBy(tracks.relDir).all().map((r) => r.d);
  }
}
