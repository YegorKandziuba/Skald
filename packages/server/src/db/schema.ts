// SQLite schema (Drizzle ORM). Playback state is not stored here: it lives in memory and in the snapshot.
import { sql } from 'drizzle-orm';
import type { LoopArea } from '@skald/shared';
import { integer, primaryKey, real, sqliteTable, text, uniqueIndex, index, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export const tracks = sqliteTable(
  'tracks',
  {
    id: text('id').primaryKey(),
    sourcePath: text('source_path').notNull(),
    relDir: text('rel_dir').notNull(),
    fileSize: integer('file_size').notNull(),
    mtimeMs: integer('mtime_ms').notNull(),
    title: text('title').notNull(),
    artist: text('artist'),
    album: text('album'),
    trackNo: integer('track_no'),
    year: integer('year'),
    genre: text('genre'),
    comment: text('comment'),
    /** Fields the user edited in the console: a rescan keeps them instead of the file's tags. */
    userFields: text('user_fields', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    /** Up to four jump marks inside the track, in seconds (null: empty slot). */
    hotCues: text('hot_cues', { mode: 'json' }).$type<(number | null)[]>().notNull().default(sql`'[]'`),
    /** The game master's names for those marks, slot by slot (null: just "Mark N"). */
    cueNames: text('cue_names', { mode: 'json' }).$type<(string | null)[]>().notNull().default(sql`'[]'`),
    durationSec: real('duration_sec'),
    kind: text('kind', { enum: ['music', 'ambience', 'sfx'] }).notNull().default('music'),
    playback: text('playback', { enum: ['loop', 'shot'] }).notNull().default('loop'),
    cueStartSec: real('cue_start_sec').notNull().default(0),
    /** The part an ambience layer repeats (seconds); null: the whole file. */
    loopArea: text('loop_area', { mode: 'json' }).$type<LoopArea>(),
    gainOffsetDb: real('gain_offset_db').notNull().default(0),
    /** Played as a sound effect, the track makes music and ambience dip. */
    duck: integer('duck', { mode: 'boolean' }).notNull().default(false),
    loudnessLufs: real('loudness_lufs'),
    coverPath: text('cover_path'),
    peaksPath: text('peaks_path'),
    cachePath: text('cache_path'),
    cacheStatus: text('cache_status', { enum: ['pending', 'processing', 'ready', 'error'] }).notNull().default('pending'),
    cacheError: text('cache_error'),
    /** Size and mtime of the source when the cached copy was made: a mismatch means re-transcode. */
    cachedFromSize: integer('cached_from_size'),
    cachedFromMtimeMs: integer('cached_from_mtime_ms'),
    /** Upload mode: the path Foundry plays this track by, once the module has uploaded it (null: not there yet). */
    remoteSrc: text('remote_src'),
    /** A sound taken in from Foundry's playlists: its path (or address) in Foundry. */
    foundrySrc: text('foundry_src'),
    /** Foundry plays its own file as it is: no copy is made, only its loudness is measured (see normGainDb). */
    playOriginal: integer('play_original', { mode: 'boolean' }).notNull().default(false),
    /** Loudness correction of a track played as it is, applied at playback (dB). */
    normGainDb: real('norm_gain_db').notNull().default(0),
    missing: integer('missing', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('tracks_source_path_uq').on(t.sourcePath), index('tracks_rel_dir_idx').on(t.relDir), index('tracks_kind_idx').on(t.kind),
    // Looking up a new file: by its path in any letter case (Windows, macOS) and, failing that, as a moved or renamed
    // file by its size and time. Without these every new file read the whole table, and scanning a big library
    // slowed down with every track found.
    index('tracks_source_path_lower_idx').on(sql`lower(${t.sourcePath})`),
    index('tracks_size_mtime_idx').on(t.fileSize, t.mtimeMs),
  ],
);

/** What a track taken out of the library had beyond its file: put back with it. */
export interface RemovedTrackData {
  kind: 'music' | 'ambience' | 'sfx';
  playback: 'loop' | 'shot';
  cueStartSec: number;
  /** Absent in notes made before layers could repeat a part. */
  loopArea?: LoopArea | null;
  gainOffsetDb: number;
  duck: boolean;
  hotCues: (number | null)[];
  cueNames: (string | null)[];
  foundrySrc: string | null;
  playOriginal: boolean;
  userFields: string[];
  /** The details the user edited (the fields listed in userFields), with their values. */
  edits: Record<string, string | number | null>;
  tags: string[];
  /** Its places in playlists (counted from 0). */
  playlists: { id: number; position: number }[];
}

/**
 * Tracks the game master took out of the library. Their files stay on the disk, so the scanner keeps meeting them:
 * it passes these over, until the track is brought back (or its sound is taken in from a Foundry playlist again).
 */
export const removedTracks = sqliteTable(
  'removed_tracks',
  {
    /** The file's path as it is compared (letter case aside where the system ignores it). */
    pathKey: text('path_key').primaryKey(),
    sourcePath: text('source_path').notNull(),
    /** The track's id: pads refer to it, so a track brought back must get it again. */
    trackId: text('track_id').notNull(),
    title: text('title').notNull(),
    relDir: text('rel_dir').notNull(),
    fileSize: integer('file_size').notNull(),
    mtimeMs: integer('mtime_ms').notNull(),
    data: text('data', { mode: 'json' }).$type<RemovedTrackData>().notNull(),
    /**
     * Its file was already gone when the track was taken out. Such a file is not passed over: should it turn up again
     * (a disk plugged back in, the folder it was moved to added), the track returns with its settings and tags.
     */
    fileMissing: integer('file_missing', { mode: 'boolean' }).notNull().default(false),
    removedAt: text('removed_at').notNull().default(now),
  },
  // A removed file that was then renamed or moved is known by its size and time, as in the tracks table.
  (t) => [index('removed_tracks_size_mtime_idx').on(t.fileSize, t.mtimeMs)],
);

/** What the user sorts tags by ("Scene", "Mood"), in their own order. */
export const tagCategories = sqliteTable('tag_categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  color: text('color'),
  sort: integer('sort').notNull().default(0),
});

export const tags = sqliteTable('tags', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  /** Its own colour; null: the category's. */
  color: text('color'),
  categoryId: integer('category_id').references(() => tagCategories.id, { onDelete: 'set null' }),
});

export const trackTags = sqliteTable(
  'track_tags',
  {
    trackId: text('track_id').notNull().references(() => tracks.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.trackId, t.tagId] }), index('track_tags_tag_idx').on(t.tagId)],
);

export const projects = sqliteTable('projects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
  createdAt: text('created_at').notNull().default(now),
});

export const pages = sqliteTable('pages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: integer('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
  cols: integer('cols').notNull().default(8),
  rows: integer('rows').notNull().default(5),
});

export const pads = sqliteTable(
  'pads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    pageId: integer('page_id').notNull().references(() => pages.id, { onDelete: 'cascade' }),
    /** Cell index in the grid: empty cells keep their place for muscle memory. */
    slot: integer('slot').notNull(),
    type: text('type', { enum: ['track', 'tag_pool', 'playlist', 'ambience_layer', 'ambience_scene', 'sfx'] }).notNull(),
    label: text('label').notNull(),
    color: text('color'),
    /** Type-specific settings: track and transition, pool tags, scene layers, ducking. */
    config: text('config', { mode: 'json' }).notNull().default(sql`'{}'`),
  },
  (t) => [uniqueIndex('pads_page_slot_uq').on(t.pageId, t.slot)],
);

export const ambienceScenes = sqliteTable('ambience_scenes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** [{ trackId, volume }] */
  layers: text('layers', { mode: 'json' }).notNull().default(sql`'[]'`),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
});

/** Music playlists: an ordered list of tracks that feeds the two decks. */
/** Folders the game master sorts playlists into (one level, like a campaign or a mood). */
export const playlistFolders = sqliteTable('playlist_folders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
  /** The folder it sits in (null: at the top); at most PLAYLIST_FOLDER_DEPTH levels, kept by the repository. */
  parentId: integer('parent_id').references((): AnySQLiteColumn => playlistFolders.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(now),
});

export const playlists = sqliteTable('playlists', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
  /** null: not in a folder. A deleted folder leaves its playlists in the general list. */
  folderId: integer('folder_id').references(() => playlistFolders.id, { onDelete: 'set null' }),
  /** manual: each track loops until "next"; auto: each track plays once and mixes into the next. */
  mode: text('mode', { enum: ['manual', 'auto'] }).notNull().default('manual'),
  shuffle: integer('shuffle', { mode: 'boolean' }).notNull().default(false),
  repeat: integer('repeat', { mode: 'boolean' }).notNull().default(true),
  /** null: the transition chosen on the console. */
  preset: text('preset', { enum: ['smooth', 'filter_wash', 'impact_cut'] }),
  transitionMs: integer('transition_ms').notNull().default(6000),
  createdAt: text('created_at').notNull().default(now),
});

export const playlistItems = sqliteTable(
  'playlist_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    playlistId: integer('playlist_id').notNull().references(() => playlists.id, { onDelete: 'cascade' }),
    trackId: text('track_id').notNull().references(() => tracks.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  // By track too: taking tracks out of the library takes them out of the playlists.
  (t) => [index('playlist_items_playlist_idx').on(t.playlistId, t.position), index('playlist_items_track_idx').on(t.trackId)],
);
