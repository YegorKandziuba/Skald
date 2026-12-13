// Watches the source folders (read-only), keeps the tracks table in sync and queues transcoding.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { watch, type FSWatcher } from 'chokidar';
import { and, eq, inArray } from 'drizzle-orm';
import { parseFile } from 'music-metadata';
import { AUDIO_EXTENSIONS, type ScanStatus } from '@skald/shared';
import type { AppConfig } from '../config.ts';
import { chunked, type Db } from '../db/index.ts';
import { settings, tracks } from '../db/schema.ts';
import { computePeaks, transcodeNormalized } from '../media/ffmpeg.ts';
import { JobQueue, Limiter } from '../media/queue.ts';
import { caseInsensitiveFs, pathKey } from './paths.ts';
import type { Hub } from '../ws/hub.ts';
import type { LibraryRepo } from './repo.ts';

const AUDIO = new Set<string>(AUDIO_EXTENSIONS);
const COVER_NAMES = ['cover', 'folder', 'front', 'album'];
/**
 * Files whose tags are read at once. On start every file of the library is reported at once, and reading them all
 * together keeps thousands of files open (Linux allows 1024 by default; network disks choke well before that).
 * 32 keeps a fast disk busy: 1500 small files take about 9 s instead of 6.5 s with no limit.
 */
const READ_AT_ONCE = 32;

/** Id of a newly found track. A track keeps its id when its file is later renamed or moved (see #findMoved). */
export const trackIdFor = (absPath: string) => createHash('sha1').update(pathKey(path.resolve(absPath))).digest('hex').slice(0, 16);

/** Source folders that are not inside another source folder: a nested one would list its tracks twice. */
export function effectiveRoots(dirs: string[], insensitive = caseInsensitiveFs): string[] {
  const all = [...new Set(dirs.map((d) => path.resolve(d)))];
  const key = (p: string) => pathKey(p, insensitive).replace(/[\\/]+$/, '');
  return all.filter((d) => !all.some((o) => o !== d && key(d).startsWith(key(o) + path.sep)));
}

const COMMENT_MAX = 2000;
type TagFields = { title: string; artist: string | null; album: string | null; trackNo: number | null; year: number | null; genre: string | null; comment: string | null };
export const EDITABLE_FIELDS = ['title', 'artist', 'album', 'trackNo', 'year', 'genre', 'comment'] as const;

export class Scanner {
  #watcher: FSWatcher | null = null;
  #queue: JobQueue;
  /** A track's web-ready copy was (re)made: upload mode sends it on to Foundry. */
  onTranscoded: ((id: string) => void) | null = null;
  #scanning = false;
  #lastScanAt: string | null = null;
  #reads = new Limiter(READ_AT_ONCE);
  /** Files the watcher reported as present: a row pointing at one of them is not a moved file. */
  #present = new Set<string>();

  constructor(private readonly cfg: AppConfig, private readonly db: Db, private readonly repo: LibraryRepo, private readonly hub: Hub) {
    this.#queue = new JobQueue(cfg.transcode.concurrency, () => this.#emitStatus());
  }

  get status(): ScanStatus {
    return {
      scanning: this.#scanning,
      queued: this.#queue.queued,
      processing: this.#queue.active,
      done: this.#queue.done,
      failed: this.#queue.failed,
      lastScanAt: this.#lastScanAt,
    };
  }

  #emitStatus() {
    this.hub.broadcast({ type: 'scan.status', status: this.status }, 'console');
  }

  get #roots() {
    return effectiveRoots(this.cfg.sourceDirs);
  }

  /**
   * Folder of a track as the library shows it. With one music folder the tree starts inside it;
   * with several, each one is a top-level folder.
   */
  #relDir(abs: string): string {
    const roots = this.#roots;
    const root = roots.find((d) => pathKey(abs).startsWith(pathKey(d) + path.sep));
    if (!root) return path.basename(path.dirname(abs));
    const base = roots.length === 1 ? root : path.dirname(root);
    return path.relative(base, path.dirname(abs)).split(path.sep).join('/');
  }

  /** Folders are worked out again on every start: the music folders may have changed since the scan. */
  #recomputeRelDirs() {
    const rows = this.db.select({ id: tracks.id, sourcePath: tracks.sourcePath, relDir: tracks.relDir }).from(tracks).all();
    let changed = 0;
    this.db.transaction((tx) => {
      for (const r of rows) {
        const rel = this.#relDir(r.sourcePath);
        if (rel !== r.relDir) { tx.update(tracks).set({ relDir: rel }).where(eq(tracks.id, r.id)).run(); changed++; }
      }
    });
    if (changed) this.hub.broadcast({ type: 'library.changed' }, 'console');
  }

  /**
   * A file that was renamed or moved in Windows: same size and modification time as a track whose file is gone.
   * The track keeps its id, so its Foundry copy, edits, tags, pads and playlists stay with it.
   */
  #findMoved(size: number, mtimeMs: number) {
    // Only what is needed: whole rows of hundreds of copies cost more than the search itself.
    const rows = this.db.select({ id: tracks.id, sourcePath: tracks.sourcePath, missing: tracks.missing }).from(tracks)
      .where(and(eq(tracks.fileSize, size), eq(tracks.mtimeMs, mtimeMs))).all();
    // A row whose file the watcher has seen is a copy, not the old place of this one: no need to look on disk.
    // Looking for every row made hundreds of copies of one sound take minutes to scan.
    // (Stored paths are already resolved, like the watcher's.)
    return rows.find((r) => r.missing) ?? rows.find((r) => !this.#present.has(r.sourcePath) && !existsSync(r.sourcePath));
  }

  /** Covers and peaks live in the data folder: keep their paths relative, so the folder can move (dev → desktop app). */
  #relocateDataFiles() {
    const rows = this.db.select({ id: tracks.id, coverPath: tracks.coverPath, peaksPath: tracks.peaksPath }).from(tracks).all();
    for (const r of rows) {
      const fix = (p: string | null, sub: string) => {
        if (!p || !path.isAbsolute(p)) return p;
        const rel = `${sub}/${path.basename(p)}`;
        if (path.basename(p).startsWith(r.id) && existsSync(path.join(this.cfg.dataDirAbs, rel))) return rel;
        return existsSync(p) ? p : null;
      };
      const coverPath = fix(r.coverPath, 'covers');
      const peaksPath = fix(r.peaksPath, 'peaks');
      if (coverPath !== r.coverPath || peaksPath !== r.peaksPath) this.db.update(tracks).set({ coverPath, peaksPath }).where(eq(tracks.id, r.id)).run();
    }
  }

  async start() {
    this.#relocateDataFiles();
    this.#recomputeRelDirs();
    // A transcode interrupted by a restart left the row in "processing": try it again.
    this.db.update(tracks).set({ cacheStatus: 'pending' }).where(eq(tracks.cacheStatus, 'processing')).run();
    this.#scanning = true;
    this.#emitStatus();
    const seen = this.#present;
    this.#watcher = watch(this.#roots, {
      persistent: true,
      ignoreInitial: false,
      awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 250 },
      ignored: (p, stats) => !!stats?.isFile() && !AUDIO.has(path.extname(p).toLowerCase()),
    });
    this.#watcher
      .on('add', (p) => { seen.add(path.resolve(p)); void this.upsert(p); })
      .on('change', (p) => void this.upsert(p))
      .on('unlink', (p) => { seen.delete(path.resolve(p)); this.#markMissing(p); })
      // Every file has been reported; the scan is over once the last of them has been read.
      .on('ready', () => void this.#reads.idle().then(() => {
        this.#scanning = false;
        this.#lastScanAt = new Date().toISOString();
        this.#reconcile(seen);
        this.#emitStatus();
        void this.#refreshTagsOnce();
      }))
      .on('error', (e) => console.error('[scanner]', e));
  }

  async stop() {
    await this.#watcher?.close();
  }

  /** Year, genre and comment arrived in a later version: read the tags of the existing tracks once more, once. */
  async #refreshTagsOnce() {
    const key = 'scanner.tagsVersion';
    if (this.db.select().from(settings).where(eq(settings.key, key)).get()?.value === 2) return;
    const rows = this.db.select({ sourcePath: tracks.sourcePath, missing: tracks.missing }).from(tracks).all();
    for (const r of rows) if (!r.missing && existsSync(r.sourcePath)) await this.upsert(r.sourcePath, { force: true });
    this.db.insert(settings).values({ key, value: 2 }).onConflictDoUpdate({ target: settings.key, set: { value: 2 } }).run();
  }

  /** Rows whose source vanished while the server was off get flagged as missing. */
  #reconcile(seen: Set<string>) {
    const rows = this.db.select({ id: tracks.id, sourcePath: tracks.sourcePath, missing: tracks.missing }).from(tracks).all();
    const gone = rows.filter((r) => !r.missing && !seen.has(path.resolve(r.sourcePath)) && !existsSync(r.sourcePath)).map((r) => r.id);
    if (gone.length) {
      // In parts: a disk that is not plugged in can take tens of thousands of tracks with it.
      for (const ids of chunked(gone)) this.db.update(tracks).set({ missing: true }).where(inArray(tracks.id, ids)).run();
      this.hub.broadcast({ type: 'library.changed' }, 'console');
    }
  }

  #markMissing(p: string) {
    const row = this.repo.rowByPath(path.resolve(p));
    if (!row) return;
    this.db.update(tracks).set({ missing: true }).where(eq(tracks.id, row.id)).run();
    const t = this.repo.get(row.id);
    if (t) this.hub.broadcast({ type: 'library.track', track: t }, 'console');
  }

  async #findCover(dir: string): Promise<string | null> {
    try {
      const files = await readdir(dir);
      const img = files.find((f) => /\.(jpe?g|png|webp)$/i.test(f) && COVER_NAMES.some((n) => f.toLowerCase().startsWith(n)))
        ?? files.find((f) => /\.(jpe?g|png|webp)$/i.test(f));
      return img ? path.join(dir, img) : null;
    } catch {
      return null;
    }
  }

  /** Read metadata for a source file, insert or update its row and queue transcoding when needed. */
  upsert(p: string, opts: { force?: boolean } = {}): Promise<void> {
    return this.#reads.run(() => this.#upsert(p, opts));
  }

  async #upsert(p: string, opts: { force?: boolean }) {
    const abs = path.resolve(p);
    let id = trackIdFor(abs);
    // Whether the console needs to hear about it: on every start each file is seen again, and an unchanged
    // file must not send a message (thousands of them froze the console for seconds).
    let changed = false;
    try {
      const st = await stat(abs);
      let existing = this.repo.rowByPath(abs);
      if (!existing) {
        const moved = this.#findMoved(st.size, Math.round(st.mtimeMs));
        if (moved) {
          this.db.update(tracks).set({ sourcePath: abs, relDir: this.#relDir(abs), missing: false, updatedAt: new Date().toISOString() }).where(eq(tracks.id, moved.id)).run();
          existing = this.repo.row(moved.id);
          changed = true;
        }
      }
      if (existing) id = existing.id;
      const unchanged = existing && existing.fileSize === st.size && existing.mtimeMs === Math.round(st.mtimeMs) && !opts.force;
      if (!unchanged) {
        changed = true;
        const meta = await parseFile(abs, { duration: true, skipCovers: false });
        const c = meta.common;
        let coverPath: string | null = null;
        const pic = c.picture?.[0];
        if (pic) {
          const ext = pic.format.includes('png') ? 'png' : 'jpg';
          coverPath = `covers/${id}.${ext}`;
          await writeFile(path.join(this.cfg.dataDirAbs, coverPath), pic.data);
        } else {
          coverPath = await this.#findCover(path.dirname(abs));
        }
        const durationSec = meta.format.duration ?? null;
        const comment = c.comments?.map((x) => x.text ?? '').filter(Boolean).join('\n').slice(0, COMMENT_MAX) || null;
        const tagged: Partial<TagFields> = {
          title: c.title?.trim() || path.basename(abs, path.extname(abs)),
          artist: c.artist ?? c.albumArtist ?? null,
          album: c.album ?? null,
          trackNo: c.trackNumber ?? null,
          year: c.year ?? null,
          genre: c.genres?.[0] ?? null,
          comment,
        };
        // Fields the user edited in the console win over the file's tags, now and on every rescan.
        for (const f of existing?.userFields ?? []) delete tagged[f as keyof TagFields];
        const values = {
          sourcePath: abs,
          relDir: this.#relDir(abs),
          fileSize: st.size,
          mtimeMs: Math.round(st.mtimeMs),
          ...tagged,
          durationSec,
          coverPath,
          missing: false,
          updatedAt: new Date().toISOString(),
        };
        if (existing) {
          this.db.update(tracks).set(values).where(eq(tracks.id, id)).run();
        } else {
          // Short files are most likely sound effects that play once.
          const short = durationSec !== null && durationSec < 15;
          this.db.insert(tracks).values({ id, ...values, title: values.title ?? path.basename(abs), kind: short ? 'sfx' : 'music', playback: short ? 'shot' : 'loop' }).run();
        }
      } else if (existing?.missing) {
        this.db.update(tracks).set({ missing: false }).where(eq(tracks.id, id)).run();
        changed = true;
      }
      if (changed) this.#emitTrack(id);
      this.#maybeQueue(id);
    } catch (err) {
      console.error(`[scanner] ${abs}:`, err);
    }
  }

  #maybeQueue(id: string) {
    const row = this.repo.row(id);
    if (!row || row.missing) return;
    const cacheFile = path.join(this.cfg.cacheDir, `${id}.ogg`);
    const fresh = row.cacheStatus === 'ready' && existsSync(cacheFile) && row.cachedFromSize === row.fileSize && row.cachedFromMtimeMs === row.mtimeMs;
    if (fresh) return;
    if (row.cacheStatus === 'error' && row.cachedFromSize === row.fileSize && row.cachedFromMtimeMs === row.mtimeMs) return;
    this.queueTranscode(id);
  }

  /** Queue (re)transcoding of a track, e.g. after a source change or by request. */
  queueTranscode(id: string) {
    this.#queue.push(id, () => this.#transcode(id));
  }

  async #transcode(id: string) {
    const row = this.repo.row(id);
    if (!row) return;
    const out = path.join(this.cfg.cacheDir, `${id}.ogg`);
    this.db.update(tracks).set({ cacheStatus: 'processing', cacheError: null }).where(eq(tracks.id, id)).run();
    this.#emitTrack(id);
    try {
      const lufs = await transcodeNormalized(row.sourcePath, out, this.cfg.transcode);
      let peaksPath: string | null = null;
      if (row.durationSec) {
        peaksPath = `peaks/${id}.json`;
        await computePeaks(out, row.durationSec, path.join(this.cfg.dataDirAbs, peaksPath));
      }
      this.db.update(tracks).set({
        cacheStatus: 'ready',
        cachePath: out,
        // A new copy: an uploaded older one no longer matches.
        remoteSrc: null,
        peaksPath,
        loudnessLufs: lufs,
        cachedFromSize: row.fileSize,
        cachedFromMtimeMs: row.mtimeMs,
        updatedAt: new Date().toISOString(),
      }).where(eq(tracks.id, id)).run();
    } catch (err) {
      this.db.update(tracks).set({
        cacheStatus: 'error',
        cacheError: String((err as Error).message ?? err).slice(0, 500),
        cachedFromSize: row.fileSize,
        cachedFromMtimeMs: row.mtimeMs,
      }).where(eq(tracks.id, id)).run();
      throw err;
    } finally {
      this.#emitTrack(id);
      this.onTranscoded?.(id);
    }
  }

  /** Absolute path of a cover or peaks file stored relative to the data folder. */
  dataFile(p: string | null): string | null {
    if (!p) return null;
    return path.isAbsolute(p) ? p : path.join(this.cfg.dataDirAbs, p);
  }

  #emitTrack(id: string) {
    const t = this.repo.get(id);
    if (t) this.hub.broadcast({ type: 'library.track', track: t }, 'console');
  }
}
