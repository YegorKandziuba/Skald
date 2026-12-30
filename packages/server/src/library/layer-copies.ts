// The part an ambience layer repeats, for tracks over ten minutes.
//
// A shorter track is in memory in Foundry, and the module joins the part's end to its beginning itself. A longer one
// Foundry streams from its file, and a file can only be repeated whole. So the part is made into a file of its own,
// already joined end to start, and the layer plays that file. It is made as soon as the part is set (an hour takes
// about a minute); until then the whole file plays, as it would without the setting.
//
// The copy lies beside the track's own: "<track id>-layer-<from ms>-<to ms>-<source time>.ogg". Another part or another
// source file is another name, so neither Foundry nor a browser can play a stale one.
import { existsSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { layerArea, LONG_TRACK_SEC, type Track } from '@skald/shared';
import { cutLayer } from '../media/ffmpeg.ts';
import { JobQueue } from '../media/queue.ts';
import { audioFileOf, playsOriginal, type LibraryRepo, type TrackRow } from './repo.ts';

const NAME = /^([0-9a-z]+)-layer-(\d+)-(\d+)-[0-9a-z]+(?:-src)?$/i;

/** What a copy holds, by its path in Foundry: the track and where its part begins (seconds). Null: not such a copy. */
export function layerCopyOf(src: string): { trackId: string; start: number } | null {
  const m = NAME.exec(path.posix.basename(src.split('?')[0]!, '.ogg'));
  return m ? { trackId: m[1]!, start: Number(m[2]) / 1000 } : null;
}

/** The name of the copy a track needs now; null: it needs none (not a layer, no part set, or a track in memory). */
export function layerCopyName(row: TrackRow): string | null {
  const area = layerArea({ kind: row.kind, playback: row.playback, loopArea: row.loopArea ?? null, durationSec: row.durationSec });
  if (!area || (row.durationSec ?? 0) <= LONG_TRACK_SEC) return null;
  // A Foundry sound played as it is has a copy of its own loudness: not to be taken for the other kind.
  return `${row.id}-layer-${Math.round(area.start * 1000)}-${Math.round(area.end * 1000)}-${(row.cachedFromMtimeMs ?? 0).toString(36)}${playsOriginal(row) ? '-src' : ''}.ogg`;
}

/** Upload mode: Foundry must get the copy before it can play it. */
export interface CopyUploads {
  /** The path Foundry plays this file of the deck's folder by; null: it is not there. */
  held(name: string): string | null;
  ensureFile(rel: string, waitMs?: number): Promise<string>;
  readonly ready: boolean;
}

interface Deps {
  repo: LibraryRepo;
  cacheDir: string;
  cacheFolder: string;
  uploads: CopyUploads | null;
  /** Foundry plays this file now: it must stay. */
  inUse: (src: string) => boolean;
  /** The state of a track's copy changed: `ready` — layers that play may move over to it. */
  onChange: (trackId: string, ready: boolean) => void;
}

/** An hour of sound over a slow line. */
const UPLOAD_WAIT_MS = 15 * 60_000;

export class LayerCopies {
  #jobs = new JobQueue(1);
  #stopping = new AbortController();
  /** Copies that could not be made or uploaded: not tried again until the part or the file changes, or on a restart. */
  #failed = new Set<string>();

  constructor(private readonly d: Deps) {
    d.repo.loopCopy = (row) => this.#state(row);
  }

  /** What a layer of this track plays in Foundry instead of the whole file; null: no copy, or it is not ready. */
  src(trackId: string): string | null {
    const row = this.d.repo.row(trackId);
    const name = row ? layerCopyName(row) : null;
    return name ? this.#src(name) : null;
  }

  #src(name: string): string | null {
    if (!existsSync(path.join(this.d.cacheDir, name))) return null;
    return this.d.uploads ? this.d.uploads.held(name) : `${this.d.cacheFolder}/${name}`;
  }

  #state(row: TrackRow): Track['loopCopy'] {
    const name = layerCopyName(row);
    if (!name) return null;
    return this.#src(name) ? 'ready' : this.#failed.has(name) ? 'error' : 'making';
  }

  /** Make (and upload) the copies that are missing: of one track, or of all of them. */
  sync(trackId?: string) {
    if (!this.d.cacheDir) return;
    const one = trackId ? this.d.repo.row(trackId) : undefined;
    // Asked for this very track (its properties saved again): what failed before gets another try.
    const failed = one && layerCopyName(one);
    if (failed) this.#failed.delete(failed);
    for (const row of trackId ? (one ? [one] : []) : this.d.repo.withLoopArea()) {
      const name = layerCopyName(row);
      if (!name || row.cacheStatus !== 'ready' || this.#failed.has(name) || this.#src(name)) continue;
      // Made already, and Foundry is not there to take it: its next connection asks again.
      if (this.d.uploads && !this.d.uploads.ready && existsSync(path.join(this.d.cacheDir, name))) continue;
      this.#jobs.push(name, () => this.#make(row.id, name));
    }
  }

  /** Try the ones that failed once more (Foundry connected anew). */
  retry() {
    this.#failed.clear();
    this.sync();
  }

  async stop() {
    this.#stopping.abort();
    await this.#jobs.close();
  }

  async #make(id: string, name: string) {
    // Waited its turn: the part may be another one by now, or the track gone.
    const wanted = () => { const row = this.d.repo.row(id); return row && layerCopyName(row) === name ? row : null; };
    const row = wanted();
    const audio = row && audioFileOf(row);
    const area = row && layerArea({ ...row, loopArea: row.loopArea ?? null });
    if (!row || !area || !audio) return;
    try {
      const out = path.join(this.d.cacheDir, name);
      if (!existsSync(out)) {
        await this.#dropOld(id, name);
        await cutLayer(audio, out, area, row.durationSec!, this.#stopping.signal);
      }
      if (this.d.uploads?.ready && wanted()) await this.d.uploads.ensureFile(name, UPLOAD_WAIT_MS);
    } catch (err) {
      if (this.#stopping.signal.aborted) return;
      console.warn(`[layers] ${name}: ${(err as Error).message}`);
      this.#failed.add(name);
    }
    if (!this.#stopping.signal.aborted && wanted()) this.d.onChange(id, !!this.#src(name));
  }

  /** Copies of the parts this track repeated before: an hour of sound is some 70 MB each time the part is moved. */
  async #dropOld(id: string, but: string) {
    for (const f of await readdir(this.d.cacheDir)) {
      if (!f.startsWith(`${id}-layer-`) || f === but || this.d.inUse(this.d.uploads?.held(f) ?? `${this.d.cacheFolder}/${f}`)) continue;
      await rm(path.join(this.d.cacheDir, f), { force: true }).catch(() => { /* in use: "Clean" in the settings finds it */ });
    }
  }
}
