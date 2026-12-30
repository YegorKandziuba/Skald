// Upkeep: what the Foundry cache holds and cleaning it, and a full backup of the library (tags, marks, edits,
// playlists, pads) to a file and back.
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { BoardExport, LoopArea, Playlist } from '@skald/shared';
import type { BoardRepo } from '../board/repo.ts';
import type { AppConfig } from '../config.ts';
import { chunked, type Db } from '../db/index.ts';
import { tags, tracks } from '../db/schema.ts';
import { layerCopyName } from '../library/layer-copies.ts';
import { playsOriginal, type LibraryRepo } from '../library/repo.ts';
import type { Scanner } from '../library/scanner.ts';
import type { PlaylistRepo } from '../playlists/repo.ts';
import type { Hub } from '../ws/hub.ts';
import { askedLang, words } from '../i18n.ts';
import { LoopAreaBody } from './routes.ts';

const EDITABLE = ['title', 'artist', 'album', 'trackNo', 'year', 'genre', 'comment'] as const;

interface BackupTrack {
  id: string;
  file: string;
  relDir: string;
  title: string;
  kind: 'music' | 'ambience' | 'sfx';
  playback: 'loop' | 'shot';
  cueStartSec: number;
  /** The part an ambience layer repeats (since 0.16.3). */
  loopArea?: LoopArea | null;
  gainOffsetDb: number;
  duck: boolean;
  hotCues: (number | null)[];
  /** Names of the marks (absent in backups made before they could be named). */
  cueNames?: (string | null)[];
  tags: string[];
  /** Only the details the user edited, with their values. */
  edits: Record<string, unknown>;
}

interface LibraryBackup {
  /** File format id, kept from before the rename so older backups still restore. */
  format: 'audio-deck-library';
  version: 1;
  exportedAt: string;
  tracks: BackupTrack[];
  /** `category` (since 0.16.2): the name of the one it is sorted into. */
  tags: { name: string; color: string | null; category?: string | null }[];
  tagCategories?: { name: string; color: string | null }[];
  playlists: Playlist[];
  /** Since 0.16: the folders the playlists' folderId point at, and the folders they sit in. */
  playlistFolders?: { id: number; name: string; parentId?: number | null }[];
  board: BoardExport;
}

interface Deps {
  db: Db;
  repo: LibraryRepo;
  hub: Hub;
  cfg: AppConfig;
  board: BoardRepo;
  playlists: PlaylistRepo;
  scanner: Scanner;
  /** A backup was put back: the tracks' settings may be others now. */
  onRestored?: () => void;
}

/** Where earlier versions kept cover thumbnails, one per track. */
const OLD_THUMB_DIR = 'covers/thumbs';

function cacheInventory(cfg: AppConfig, db: Db, repo: LibraryRepo) {
  const rows = db.select({ id: tracks.id, missing: tracks.missing, playOriginal: tracks.playOriginal, foundrySrc: tracks.foundrySrc }).from(tracks).all();
  // A Foundry sound now played as it is needs no copy: an old one is not needed any more.
  const known = new Map(rows.filter((r) => !playsOriginal(r)).map((r) => [r.id, r.missing]));
  // The parts long ambience layers repeat are copies too, beside the tracks' own (of vanished files as well).
  for (const row of repo.withLoopArea()) { const name = layerCopyName(row); if (name) known.set(name.replace(/\.ogg$/, ''), row.missing); }
  const out = { files: 0, bytes: 0, orphans: [] as string[], orphanBytes: 0, missing: [] as string[], missingBytes: 0, clips: 0, clipBytes: 0, oldThumbs: 0, oldThumbBytes: 0 };
  // Cover thumbnails of earlier versions, one per track (now one per picture, in another folder).
  const old = path.join(cfg.dataDirAbs, OLD_THUMB_DIR);
  if (existsSync(old)) for (const f of readdirSync(old)) { out.oldThumbs++; out.oldThumbBytes += statSync(path.join(old, f)).size; }
  if (!cfg.cacheDir || !existsSync(cfg.cacheDir)) return out;
  for (const f of readdirSync(cfg.cacheDir)) {
    const full = path.join(cfg.cacheDir, f);
    if (f === 'loops') {
      for (const c of readdirSync(full)) { out.clips++; out.clipBytes += statSync(path.join(full, c)).size; }
      continue;
    }
    if (!f.endsWith('.ogg')) continue;
    const size = statSync(full).size;
    out.files++;
    out.bytes += size;
    const id = f.replace(/\.part\.ogg$|\.ogg$/, '');
    if (!known.has(id) || f.endsWith('.part.ogg')) { out.orphans.push(f); out.orphanBytes += size; } else if (known.get(id)) { out.missing.push(f); out.missingBytes += size; }
  }
  return out;
}

export function registerMaintenanceRoutes(app: FastifyInstance, d: Deps) {
  /** What the Foundry cache holds: copies of tracks no longer in the library, of tracks whose file is gone, loop clips. */
  app.get('/api/maintenance/cache', async () => {
    const inv = cacheInventory(d.cfg, d.db, d.repo);
    return { files: inv.files, bytes: inv.bytes, orphans: inv.orphans.length, orphanBytes: inv.orphanBytes, missing: inv.missing.length, missingBytes: inv.missingBytes, clips: inv.clips, clipBytes: inv.clipBytes, oldThumbs: inv.oldThumbs, oldThumbBytes: inv.oldThumbBytes };
  });

  /** Delete what nobody needs: copies of tracks not in the library, loop clips, and (on request) copies of vanished tracks. */
  app.post('/api/maintenance/clean-cache', async (req) => {
    const includeMissing = !!(req.body as { includeMissing?: boolean } | undefined)?.includeMissing;
    const inv = cacheInventory(d.cfg, d.db, d.repo);
    let removed = 0;
    let bytes = 0;
    for (const f of [...inv.orphans, ...(includeMissing ? inv.missing : [])]) {
      const full = path.join(d.cfg.cacheDir, f);
      try { bytes += statSync(full).size; rmSync(full, { force: true }); removed++; } catch { /* in use or gone */ }
    }
    if (includeMissing && inv.missing.length) {
      const ids = inv.missing.map((f) => f.replace(/\.ogg$/, ''));
      for (const part of chunked(ids)) d.db.update(tracks).set({ cacheStatus: 'pending', cachePath: null }).where(inArray(tracks.id, part)).run();
    }
    const loops = path.join(d.cfg.cacheDir, 'loops');
    if (existsSync(loops)) { bytes += inv.clipBytes; removed += inv.clips; rmSync(loops, { recursive: true, force: true }); }
    const oldThumbs = path.join(d.cfg.dataDirAbs, OLD_THUMB_DIR);
    if (existsSync(oldThumbs)) { bytes += inv.oldThumbBytes; removed += inv.oldThumbs; rmSync(oldThumbs, { recursive: true, force: true }); }
    return { removed, bytes };
  });

  /** Everything the library knows beyond the files themselves, in one file. */
  app.get('/api/library/export', async (req, reply) => {
    const all = d.repo.list();
    const categories = d.repo.listCategories();
    const data: LibraryBackup = {
      format: 'audio-deck-library',
      version: 1,
      exportedAt: new Date().toISOString(),
      tracks: all.map((t) => ({
        id: t.id, file: t.sourcePath, relDir: t.relDir, title: t.title, kind: t.kind, playback: t.playback, cueStartSec: t.cueStartSec, loopArea: t.loopArea,
        gainOffsetDb: t.gainOffsetDb, duck: t.duck, hotCues: t.hotCues, cueNames: t.cueNames, tags: t.tags,
        edits: Object.fromEntries(t.userFields.filter((f) => (EDITABLE as readonly string[]).includes(f)).map((f) => [f, t[f as (typeof EDITABLE)[number]]])),
      })),
      tags: d.repo.listTags().map((t) => ({ name: t.name, color: t.color, category: categories.find((c) => c.id === t.categoryId)?.name ?? null })),
      tagCategories: categories.map((c) => ({ name: c.name, color: c.color })),
      playlists: d.playlists.list(),
      playlistFolders: d.playlists.folders().map((f) => ({ id: f.id, name: f.name, parentId: f.parentId })),
      board: d.board.export(),
    };
    const day = new Date().toISOString().slice(0, 10);
    reply.header('Content-Disposition', `attachment; filename="skald-backup-${day}.json"; filename*=UTF-8''${encodeURIComponent(words(askedLang(req.query))`Skald — копия библиотеки ${day}.json`)}`);
    return data;
  });

  /**
   * Put a backup back. Tracks are found by id, then by file path, then by folder and title.
   * Track details, tags and marks are restored in place; playlists and pad projects are added when the library
   * has none with that name (so restoring twice does not duplicate them).
   */
  app.post('/api/library/import', { bodyLimit: 50 * 1024 * 1024 }, async (req, reply) => {
    const body = req.body as LibraryBackup;
    if (!body || body.format !== 'audio-deck-library' || !Array.isArray(body.tracks)) return reply.code(400).send({ error: 'Это не файл копии библиотеки Skald' });
    const rows = d.db.select({ id: tracks.id, sourcePath: tracks.sourcePath, relDir: tracks.relDir, title: tracks.title }).from(tracks).all();
    const low = (s: string) => s.trim().toLowerCase();
    const byId = new Set(rows.map((r) => r.id));
    const byPath = new Map(rows.map((r) => [low(r.sourcePath), r.id]));
    const byDirTitle = new Map(rows.map((r) => [`${low(r.relDir)}|${low(r.title)}`, r.id]));
    const resolve = (t: { id: string; file?: string; relDir?: string; title?: string }) =>
      (byId.has(t.id) ? t.id : null) ?? (t.file ? byPath.get(low(t.file)) : undefined) ?? (t.relDir !== undefined && t.title ? byDirTitle.get(`${low(t.relDir)}|${low(t.title)}`) : undefined) ?? null;
    const idMap = new Map<string, string>();

    const TrackBody = z.object({
      kind: z.enum(['music', 'ambience', 'sfx']), playback: z.enum(['loop', 'shot']), cueStartSec: z.number().min(0), loopArea: LoopAreaBody, gainOffsetDb: z.number().min(-24).max(24),
      duck: z.boolean(), hotCues: z.array(z.number().nullable()).max(4), cueNames: z.array(z.string().max(200).nullable()).max(4), tags: z.array(z.string().min(1).max(60)),
    }).partial();
    let restored = 0;
    let notFound = 0;
    d.db.transaction(() => {
      d.repo.ensureTags((body.tags ?? []).map((t) => t.name));
      // Categories the library lacks are added after its own; the ones it has keep their colour and place.
      const have = new Map(d.repo.listCategories().map((c) => [low(c.name), c.id]));
      for (const c of body.tagCategories ?? []) if (c.name && !have.has(low(c.name))) have.set(low(c.name), d.repo.createCategory(c.name, c.color ?? null));
      for (const t of body.tags ?? []) {
        const categoryId = t.category ? have.get(low(t.category)) : undefined;
        const set = { ...(t.color !== undefined && { color: t.color }), ...(categoryId !== undefined && { categoryId }) };
        if (Object.keys(set).length) d.db.update(tags).set(set).where(eq(tags.name, t.name)).run();
      }
      for (const bt of body.tracks) {
        const id = resolve(bt);
        if (!id) { notFound++; continue; }
        idMap.set(bt.id, id);
        const ok = TrackBody.safeParse(bt);
        if (!ok.success) continue;
        const v = ok.data;
        const edits = Object.fromEntries(Object.entries(bt.edits ?? {}).filter(([k]) => (EDITABLE as readonly string[]).includes(k)));
        d.repo.patch(id, { kind: v.kind, playback: v.playback, cueStartSec: v.cueStartSec, loopArea: v.loopArea, gainOffsetDb: v.gainOffsetDb, duck: v.duck, hotCues: v.hotCues, cueNames: v.cueNames, ...edits });
        if (v.tags?.length) d.repo.batch({ ids: [id], addTags: v.tags });
        restored++;
      }
    });

    const existing = new Set(d.playlists.list().map((p) => p.name));
    // A playlist's folder, as the path of names from the top: found or made again in this library.
    const savedFolders = new Map((body.playlistFolders ?? []).map((f) => [f.id, f]));
    const pathOf = (id: number) => {
      const names: string[] = [];
      for (let at: number | null = id, guard = 0; at !== null && guard < 16; guard++) {
        const f = savedFolders.get(at);
        if (!f) break;
        names.unshift(f.name);
        at = f.parentId ?? null;
      }
      return names;
    };
    let playlistsAdded = 0;
    const playlistIdMap = new Map<number, number>();
    for (const p of body.playlists ?? []) {
      const ids = p.trackIds.map((x) => idMap.get(x)).filter((x): x is string => !!x);
      if (existing.has(p.name)) continue;
      const created = d.playlists.create(p.name, ids, p.folderId != null ? d.playlists.folderPath(pathOf(p.folderId)) : null);
      d.playlists.update(created.id, { mode: p.mode, shuffle: p.shuffle, repeat: p.repeat, preset: p.preset, transitionMs: p.transitionMs });
      playlistIdMap.set(p.id, created.id);
      playlistsAdded++;
    }
    let projectsAdded: string[] = [];
    if (body.board?.projects?.length) {
      const have = new Set(d.board.board().projects.map((p) => p.name));
      const fresh = { ...body.board, projects: body.board.projects.filter((p) => !have.has(p.name)), playlists: [] };
      // Pads that start a playlist point at the playlists restored above.
      for (const p of fresh.projects) for (const g of p.pages) for (const pad of g.pads) {
        if (pad.type === 'playlist') pad.config = { playlistId: playlistIdMap.get(pad.config.playlistId) ?? pad.config.playlistId };
      }
      if (fresh.projects.length) projectsAdded = d.board.import(fresh).projects;
    }
    d.onRestored?.();
    d.hub.broadcast({ type: 'library.changed' }, 'console');
    d.hub.broadcast({ type: 'playlists.changed' }, 'console');
    d.hub.broadcast({ type: 'board.changed' });
    return { restored, notFound, playlistsAdded, projectsAdded };
  });
}
