// Watches the source folders (read-only), keeps the tracks table in sync and queues transcoding.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { watch, type FSWatcher } from 'chokidar';
import { and, eq, inArray, like, or } from 'drizzle-orm';
import { parseFile } from 'music-metadata';
import { AUDIO_EXTENSIONS, type ScanStatus, type TrackKind } from '@skald/shared';
import type { AppConfig } from '../config.ts';
import { chunked, type Db } from '../db/index.ts';
import { removedTracks, settings, tags, tracks, trackTags } from '../db/schema.ts';
import { foundryDir } from '../foundry/paths.ts';
import { computePeaks, measureGain, transcodeNormalized, UnreadableAudio } from '../media/ffmpeg.ts';
import { JobQueue, Limiter } from '../media/queue.ts';
import { caseInsensitiveFs, pathKey } from './paths.ts';
import type { Hub } from '../ws/hub.ts';
import { playsOriginal, type LibraryRepo } from './repo.ts';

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

/**
 * A sound of a Foundry playlist taken into the library: its path in Foundry, whether Foundry plays its own file
 * as it is (no Skald copy), and what kind of track its playlist suggests.
 */
export interface FoundryOrigin { src: string; original: boolean; kind?: TrackKind }

/** `force`: read the file again though it has not changed. `bringBack`: it was taken out of the library, and returns. */
interface ReadOptions { force?: boolean; foundry?: FoundryOrigin; bringBack?: boolean }
export const EDITABLE_FIELDS = ['title', 'artist', 'album', 'trackNo', 'year', 'genre', 'comment'] as const;

export class Scanner {
  #watcher: FSWatcher | null = null;
  #queue: JobQueue;
  /** A track's web-ready copy was (re)made: upload mode sends it on to Foundry. */
  onTranscoded: ((id: string) => void) | null = null;
  #scanning = false;
  #lastScanAt: string | null = null;
  #reads = new Limiter(READ_AT_ONCE);
  /** The latest read of each file still under way. */
  #reading = new Map<string, Promise<void>>();
  /** Files the watcher reported as present: a row pointing at one of them is not a moved file. */
  #present = new Set<string>();
  /** Aborted when the server stops: conversions under way end at once. */
  #stopping = new AbortController();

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
   * with several, each one is a top-level folder. A sound taken in from Foundry sits under "Foundry/".
   */
  #relDir(abs: string, foundrySrc?: string | null): string {
    const roots = this.#roots;
    const root = roots.find((d) => pathKey(abs).startsWith(pathKey(d) + path.sep));
    if (!root) return foundrySrc ? foundryDir(foundrySrc) : path.basename(path.dirname(abs));
    const base = roots.length === 1 ? root : path.dirname(root);
    return path.relative(base, path.dirname(abs)).split(path.sep).join('/');
  }

  /** Folders are worked out again on every start: the music folders may have changed since the scan. */
  #recomputeRelDirs() {
    const rows = this.db.select({ id: tracks.id, sourcePath: tracks.sourcePath, relDir: tracks.relDir, foundrySrc: tracks.foundrySrc }).from(tracks).all();
    let changed = 0;
    this.db.transaction((tx) => {
      for (const r of rows) {
        const rel = this.#relDir(r.sourcePath, r.foundrySrc);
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

  /**
   * The note about a track the game master took out of the library, if this is its file: by the path or, for a file
   * renamed or moved since then, by its size and time (the note then follows the file to its new place).
   */
  #takenOut(abs: string, size: number, mtimeMs: number, moved: boolean) {
    if (!moved) return this.db.select().from(removedTracks).where(eq(removedTracks.pathKey, pathKey(abs))).get();
    const note = this.db.select().from(removedTracks).where(and(eq(removedTracks.fileSize, size), eq(removedTracks.mtimeMs, mtimeMs))).all()
      .find((r) => !this.#present.has(r.sourcePath) && !existsSync(r.sourcePath));
    if (!note) return undefined;
    const place = { pathKey: pathKey(abs), sourcePath: abs, relDir: this.#relDir(abs, note.data.foundrySrc) };
    this.db.update(removedTracks).set(place).where(eq(removedTracks.pathKey, note.pathKey)).run();
    return { ...note, ...place };
  }

  /** Another track has this id, or had it when it was taken out of the library (it may come back). */
  #idTaken(id: string): boolean {
    return !!this.repo.row(id) || !!this.db.select({ id: removedTracks.trackId }).from(removedTracks).where(eq(removedTracks.trackId, id)).get();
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
    // A file that was only busy is worth another try (versions before 0.16.2 left such errors after a restart).
    this.db.update(tracks).set({ cacheStatus: 'pending', cacheError: null })
      .where(and(eq(tracks.cacheStatus, 'error'), or(like(tracks.cacheError, 'EBUSY:%'), like(tracks.cacheError, 'EPERM:%')))).run();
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
        if (this.#stopping.signal.aborted) return;
        this.#scanning = false;
        this.#lastScanAt = new Date().toISOString();
        this.#reconcile(seen);
        this.#emitStatus();
        void this.#refreshTagsOnce();
        void this.#checkFoundryFiles(seen);
      }))
      .on('error', (e) => console.error('[scanner]', e));
  }

  /**
   * Nothing goes on after this: an ffmpeg left running would hold its file, and the next start (the settings restart
   * the server) would fail on the same track. An interrupted conversion is made again on that start.
   */
  async stop() {
    this.#stopping.abort();
    await Promise.all([this.#queue.close(), this.#watcher?.close()]);
  }

  /** Year, genre and comment arrived in a later version: read the tags of the existing tracks once more, once. */
  async #refreshTagsOnce() {
    const key = 'scanner.tagsVersion';
    if (this.db.select().from(settings).where(eq(settings.key, key)).get()?.value === 2) return;
    const rows = this.db.select({ sourcePath: tracks.sourcePath, missing: tracks.missing }).from(tracks).all();
    for (const r of rows) if (!r.missing && existsSync(r.sourcePath)) await this.upsert(r.sourcePath, { force: true });
    this.db.insert(settings).values({ key, value: 2 }).onConflictDoUpdate({ target: settings.key, set: { value: 2 } }).run();
  }

  /**
   * Sounds taken in from Foundry lie outside the music folders, so nobody watches them: on start each one is looked
   * at once (a changed file is read again, an interrupted copy or measurement is made again).
   */
  async #checkFoundryFiles(seen: Set<string>) {
    const rows = this.db.select({ sourcePath: tracks.sourcePath, foundrySrc: tracks.foundrySrc, missing: tracks.missing }).from(tracks).all();
    for (const r of rows) {
      if (!r.foundrySrc || r.missing || seen.has(path.resolve(r.sourcePath)) || !existsSync(r.sourcePath)) continue;
      await this.upsert(r.sourcePath);
    }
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
  upsert(p: string, opts: ReadOptions = {}): Promise<void> {
    // One file is read once after the other: on Windows reading it is itself reported as a change, and two reads at
    // once would both find no track and both make one. The second sees the first one's track.
    const abs = path.resolve(p);
    const before = this.#reading.get(abs);
    const read = (before?.catch(() => {}) ?? Promise.resolve()).then(() => this.#reads.run(() => this.#upsert(abs, opts)));
    this.#reading.set(abs, read);
    return read.finally(() => { if (this.#reading.get(abs) === read) this.#reading.delete(abs); });
  }

  /**
   * A sound of a Foundry playlist becomes a track (its file in Foundry's Data folder on this computer, or one the
   * module downloaded). A track already made of that file stays as it is; one taken out of the library returns.
   * Returns the track's id (null: unreadable).
   */
  async adopt(file: string, foundry: FoundryOrigin): Promise<string | null> {
    const abs = path.resolve(file);
    await this.upsert(abs, { foundry });
    return this.repo.rowByPath(abs)?.id ?? null;
  }

  async #upsert(p: string, opts: ReadOptions) {
    const abs = path.resolve(p);
    let id = trackIdFor(abs);
    // Whether the console needs to hear about it: on every start each file is seen again, and an unchanged
    // file must not send a message (thousands of them froze the console for seconds).
    let changed = false;
    try {
      const st = await stat(abs);
      const mtimeMs = Math.round(st.mtimeMs);
      let existing = this.repo.rowByPath(abs);
      let note = existing ? undefined : this.#takenOut(abs, st.size, mtimeMs, false);
      if (!existing && !note) {
        const moved = this.#findMoved(st.size, mtimeMs);
        if (!moved) note = this.#takenOut(abs, st.size, mtimeMs, true);
        else {
          this.db.update(tracks).set({ sourcePath: abs, relDir: this.#relDir(abs), missing: false, updatedAt: new Date().toISOString() }).where(eq(tracks.id, moved.id)).run();
          existing = this.repo.row(moved.id);
          changed = true;
        }
      }
      // The game master took it out of the library: passed over until it is asked for again.
      if (note && !note.fileMissing && !opts.bringBack && !opts.foundry) return;
      if (existing) id = existing.id;
      // With the id it had, the pads that play it find it again.
      else if (note && !this.repo.row(note.trackId)) id = note.trackId;
      // A file renamed since then keeps the id made of its old name: another file under that name needs its own.
      else for (let n = 0; this.#idTaken(id); n++) id = trackIdFor(`${abs}|${st.size}|${mtimeMs}|${n}`);
      // A file of the library that a Foundry playlist also plays: remember where it is in Foundry.
      if (existing && opts.foundry && !existing.foundrySrc) {
        this.db.update(tracks).set({ foundrySrc: opts.foundry.src }).where(eq(tracks.id, id)).run();
        existing = this.repo.row(id);
        changed = true;
      }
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
        if (note) Object.assign(tagged, note.data.edits);
        const values = {
          sourcePath: abs,
          relDir: this.#relDir(abs, existing?.foundrySrc ?? opts.foundry?.src ?? note?.data.foundrySrc),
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
          // Short files are most likely sound effects that play once; a Foundry playlist's channel says more.
          const short = durationSec !== null && durationSec < 15;
          const kind: TrackKind = opts.foundry?.kind && opts.foundry.kind !== 'music' ? opts.foundry.kind : short ? 'sfx' : 'music';
          const origin = opts.foundry ? { foundrySrc: opts.foundry.src, playOriginal: opts.foundry.original } : {};
          const row = { id, ...values, title: values.title ?? path.basename(abs), kind, playback: kind === 'sfx' ? 'shot' : 'loop' } satisfies typeof tracks.$inferInsert;
          if (!note) this.db.insert(tracks).values({ ...row, ...origin }).run();
          else {
            // Back in the library, with the settings and the tags it had (those tags that still exist). Its places in
            // playlists are put back by TrackRemoval, for all the tracks brought back together.
            const { edits: _edits, tags: names, playlists: _lists, ...had } = note.data;
            this.db.transaction((tx) => {
              tx.insert(tracks).values({ ...row, ...had, ...origin }).run();
              const links = names.length ? tx.select({ tagId: tags.id }).from(tags).where(inArray(tags.name, names)).all() : [];
              if (links.length) tx.insert(trackTags).values(links.map((l) => ({ trackId: id, tagId: l.tagId }))).run();
              tx.delete(removedTracks).where(eq(removedTracks.pathKey, note.pathKey)).run();
            });
          }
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
    const sameSource = row.cachedFromSize === row.fileSize && row.cachedFromMtimeMs === row.mtimeMs;
    // A track played as it is has no copy: measured once for this very file is enough.
    const fresh = row.cacheStatus === 'ready' && sameSource && (playsOriginal(row) || existsSync(path.join(this.cfg.cacheDir, `${id}.ogg`)));
    if (fresh) return;
    if (row.cacheStatus === 'error' && sameSource) return;
    this.queueTranscode(id);
  }

  /**
   * Queue (re)transcoding of a track, e.g. after a source change or by request.
   * A Foundry sound played as it is gets measured instead: its loudness and waveform, no copy.
   */
  queueTranscode(id: string) {
    this.#queue.push(id, () => {
      const row = this.repo.row(id);
      return row && playsOriginal(row) ? this.#analyze(id) : this.#transcode(id);
    });
  }

  /**
   * Delete what Skald made of these tracks: the copies for Foundry, clips of its loops, waveforms, the cover taken out of
   * the file. The music file itself is never touched. A file in use stays: "Clean" in the settings finds it later.
   */
  async dropFiles(ids: readonly string[]) {
    const { cacheDir, dataDirAbs } = this.cfg;
    const gone = new Set(ids);
    const files = ids.flatMap((id) => [
      ...(cacheDir ? [path.join(cacheDir, `${id}.ogg`)] : []),
      ...[`peaks/${id}.json`, `peaks/${id}.hi.json`, `covers/${id}.jpg`, `covers/${id}.png`].map((f) => path.join(dataDirAbs, f)),
    ]);
    // Clips are named "<track id>[-src]-<from>-<to>.ogg".
    const loops = cacheDir ? path.join(cacheDir, 'loops') : '';
    if (loops && existsSync(loops)) for (const f of await readdir(loops)) if (gone.has(f.split('-')[0]!)) files.push(path.join(loops, f));
    // The parts layers repeat (layer-copies.ts) lie beside the copies: "<track id>-layer-….ogg".
    if (cacheDir && existsSync(cacheDir)) for (const f of await readdir(cacheDir)) if (f.includes('-layer-') && gone.has(f.split('-')[0]!)) files.push(path.join(cacheDir, f));
    const few = new Limiter(16);
    await Promise.all(files.map((f) => few.run(() => rm(f, { force: true })).catch(() => { /* in use */ })));
  }

  /** A Foundry sound played as it is: how loud it is (the correction to play it with) and its waveform. */
  async #analyze(id: string) {
    const row = this.repo.row(id);
    if (!row) return;
    this.db.update(tracks).set({ cacheStatus: 'processing', cacheError: null }).where(eq(tracks.id, id)).run();
    this.#emitTrack(id);
    try {
      this.#mustHaveSound(row.fileSize);
      const { lufs, gainDb } = await measureGain(row.sourcePath, this.cfg.transcode, this.#stopping.signal);
      const peaksPath = row.durationSec ? await this.#peaks(id, row.sourcePath, row.durationSec) : null;
      // Taken out of the library while it was being measured.
      if (!this.repo.row(id)) return await this.dropFiles([id]);
      this.db.update(tracks).set({
        cacheStatus: 'ready',
        cachePath: null,
        remoteSrc: null,
        peaksPath,
        loudnessLufs: lufs,
        normGainDb: gainDb,
        cachedFromSize: row.fileSize,
        cachedFromMtimeMs: row.mtimeMs,
        updatedAt: new Date().toISOString(),
      }).where(eq(tracks.id, id)).run();
    } catch (err) {
      // Interrupted, not failed: the row stays "processing" and the next start takes it up.
      if (this.#stopping.signal.aborted) throw err;
      this.db.update(tracks).set({
        cacheStatus: 'error',
        cacheError: this.#reason(err),
        cachedFromSize: row.fileSize,
        cachedFromMtimeMs: row.mtimeMs,
      }).where(eq(tracks.id, id)).run();
      throw err;
    } finally {
      this.#emitTrack(id);
      if (!this.#stopping.signal.aborted) this.onTranscoded?.(id);
    }
  }

  /** The waveform of the file a track sounds from; a detailed one made earlier from another file is dropped. */
  async #peaks(id: string, audio: string, durationSec: number): Promise<string> {
    const peaksPath = `peaks/${id}.json`;
    await computePeaks(audio, durationSec, path.join(this.cfg.dataDirAbs, peaksPath), undefined, undefined, this.#stopping.signal);
    await rm(path.join(this.cfg.dataDirAbs, 'peaks', `${id}.hi.json`), { force: true });
    return peaksPath;
  }

  async #transcode(id: string) {
    const row = this.repo.row(id);
    if (!row) return;
    const out = path.join(this.cfg.cacheDir, `${id}.ogg`);
    this.db.update(tracks).set({ cacheStatus: 'processing', cacheError: null }).where(eq(tracks.id, id)).run();
    this.#emitTrack(id);
    try {
      this.#mustHaveSound(row.fileSize);
      const lufs = await transcodeNormalized(row.sourcePath, out, this.cfg.transcode, this.#stopping.signal);
      const peaksPath = row.durationSec ? await this.#peaks(id, out, row.durationSec) : null;
      // Taken out of the library while its copy was being made.
      if (!this.repo.row(id)) return await this.dropFiles([id]);
      this.db.update(tracks).set({
        cacheStatus: 'ready',
        cachePath: out,
        // A new copy: an uploaded older one no longer matches.
        remoteSrc: null,
        peaksPath,
        loudnessLufs: lufs,
        normGainDb: 0,
        cachedFromSize: row.fileSize,
        cachedFromMtimeMs: row.mtimeMs,
        updatedAt: new Date().toISOString(),
      }).where(eq(tracks.id, id)).run();
    } catch (err) {
      // Interrupted, not failed: the row stays "processing" and the next start takes it up.
      if (this.#stopping.signal.aborted) throw err;
      this.db.update(tracks).set({
        cacheStatus: 'error',
        cacheError: this.#reason(err),
        cachedFromSize: row.fileSize,
        cachedFromMtimeMs: row.mtimeMs,
      }).where(eq(tracks.id, id)).run();
      throw err;
    } finally {
      this.#emitTrack(id);
      if (!this.#stopping.signal.aborted) this.onTranscoded?.(id);
    }
  }

  #mustHaveSound(size: number | null) {
    if (size === 0) throw new Error('Файл пустой (0 байт). В нём нет звука. Замените файл, и Skald сам подготовит трек. Вы можете также удалить трек из библиотеки.');
  }

  /** What to tell the game master: ffmpeg's own words about a broken file explain nothing. */
  #reason(err: unknown): string {
    if (err instanceof UnreadableAudio) return 'Файл повреждён или это не звук. Skald не может открыть его. Замените файл, и Skald сам подготовит трек. Вы можете также удалить трек из библиотеки.';
    return String((err as Error).message ?? err).slice(0, 500);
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
