// Import of the Foundry world's playlists: the module reads them, the library is searched for their sounds,
// and the chosen ones become the deck's playlists. Nothing changes in Foundry.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type {
  FoundryImportPlaylist, FoundryImportPreview, FoundryImportProgress, FoundryImportResult, FoundryImportSound, FoundryPlaylist, ImportMatch,
  ImportMethod, PlaylistPatch, TrackKind,
} from '@skald/shared';
import type { Db } from '../db/index.ts';
import { tracks } from '../db/schema.ts';
import { pathKey } from '../library/paths.ts';
import type { FoundryOrigin } from '../library/scanner.ts';
import type { PlaylistRepo } from '../playlists/repo.ts';
import type { Client, Hub } from '../ws/hub.ts';
import { downloadPath, plainPath } from './paths.ts';

export { plainPath };

export class ImportError extends Error {}

/** How long the module may take to read the playlists. */
const ANSWER_MS = 10_000;

interface Row { id: string; sourcePath: string; title: string; missing: boolean; foundrySrc: string | null }


/** Letters and digits only, in lower case: "Audiomachine - Longing (Epic)" and "audiomachine_longing_epic" agree. */
export function loose(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const stem = (file: string) => file.replace(/\.[^.]+$/, '');

/** How many folder names the two paths share, counted back from the file. */
function sharedTail(a: string[], b: string[]): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n]!.toLowerCase() === b[b.length - 1 - n]!.toLowerCase()) n++;
  return n;
}

class Library {
  readonly #byPath = new Map<string, Row>();
  readonly #bySrc = new Map<string, Row>();
  readonly #byId = new Map<string, Row>();
  readonly #byFile = new Map<string, Row[]>();
  readonly #byStem = new Map<string, Row[]>();
  readonly #byTitle = new Map<string, Row[]>();

  constructor(rows: Row[], private readonly opts: { foundryData: string; cacheFolder: string }) {
    // Tracks that are on disk come first among equals.
    for (const r of [...rows].sort((a, b) => Number(a.missing) - Number(b.missing))) {
      this.#byPath.set(pathKey(path.resolve(r.sourcePath)), r);
      if (r.foundrySrc && !this.#bySrc.has(r.foundrySrc)) this.#bySrc.set(r.foundrySrc, r);
      this.#byId.set(r.id, r);
      const file = path.basename(r.sourcePath);
      push(this.#byFile, file.toLowerCase(), r);
      push(this.#byStem, loose(stem(file)), r);
      if (r.title) push(this.#byTitle, loose(r.title), r);
    }
  }

  find(name: string, rawPath: string): { row: Row; how: ImportMatch } | null {
    const rel = plainPath(rawPath);
    const segs = rel.split('/').filter(Boolean);
    const file = segs.at(-1) ?? '';
    const dirs = segs.slice(0, -1);
    const { foundryData, cacheFolder } = this.opts;
    // A sound taken in from Foundry by an earlier import.
    const taken = this.#bySrc.get(rawPath.trim());
    if (taken) return { row: taken, how: 'path' };
    // Foundry on this computer: the very file, or one of the deck's own copies (named by track id).
    if (foundryData && rel) {
      const exact = this.#byPath.get(pathKey(path.resolve(foundryData, rel)));
      if (exact) return { row: exact, how: 'path' };
    }
    if (dirs.at(-1) === cacheFolder || dirs.includes(cacheFolder)) {
      const own = this.#byId.get(stem(file));
      if (own) return { row: own, how: 'path' };
    }
    const best = (list: Row[] | undefined) => {
      if (!list?.length) return null;
      if (list.length === 1) return list[0]!;
      let top = list[0]!, score = -1;
      for (const r of list) {
        const s = sharedTail(dirs, path.dirname(r.sourcePath).split(/[\\/]/));
        if (s > score) { top = r; score = s; }
      }
      return top;
    };
    const byFile = file ? best(this.#byFile.get(file.toLowerCase())) : null;
    if (byFile) return { row: byFile, how: 'file' };
    const byStem = file ? best(this.#byStem.get(loose(stem(file)))) : null;
    if (byStem) return { row: byStem, how: 'name' };
    // Only an unambiguous title: "Theme" or "Battle" could be anything.
    const titled = this.#byTitle.get(loose(name));
    if (titled?.length === 1) return { row: titled[0]!, how: 'title' };
    return null;
  }
}

function push<T>(m: Map<string, T[]>, k: string, v: T) {
  if (!k) return;
  const list = m.get(k);
  if (list) list.push(v); else m.set(k, [v]);
}

/** The deck's playlist settings for a Foundry playlist. */
export function settingsFor(p: FoundryPlaylist): PlaylistPatch {
  const looping = p.sounds.filter((s) => s.repeat).length;
  return {
    // Sounds that repeat play until the game master moves on: that is the deck's manual mode.
    mode: looping * 2 > p.sounds.length ? 'manual' : 'auto',
    shuffle: p.mode === 1,
    ...(p.fade && p.fade > 0 ? { transitionMs: Math.max(500, Math.min(20_000, Math.round(p.fade))) } : {}),
  };
}

export interface ImportDeps {
  db: Db;
  hub: Hub;
  playlists: PlaylistRepo;
  /** Foundry's Data folder when Foundry runs on this computer ('' otherwise). */
  foundryData: string;
  cacheFolder: string;
  /** Where sounds downloaded from Foundry are kept (they are the source of their tracks). */
  downloadDir: string;
  /** Makes a file into a track of the library (the scanner); null when the file is not a readable sound. */
  adopt: (file: string, origin: FoundryOrigin) => Promise<string | null>;
  /** How long to wait for the module (tests make it short). */
  answerMs?: number;
  /** How long a download through the module may go without any news before it is given up. */
  idleMs?: number;
}

/** A sound the library lacks, to be taken in once (several playlists may play it). */
interface Want { name: string; src: string; from: 'data' | 'module'; kind: TrackKind }

/** A download through the module: each sound arrives as a file (POST) or fails. */
interface Download {
  token: string;
  client: Client;
  items: Map<string, { want: Want; file: string; settle: (error: string | null) => void }>;
  acked: boolean;
  idle: NodeJS.Timeout | null;
}

/** Most a downloaded sound may weigh. */
export const MAX_SOUND_BYTES = 1024 ** 3;
const IDLE_MS = 10 * 60_000;

const isAddress = (p: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(p.trim());
const kindOf = (channel: string): TrackKind => (channel === 'environment' ? 'ambience' : channel === 'interface' ? 'sfx' : 'music');


export class FoundryImport {
  readonly #waiting = new Map<string, { resolve: (list: FoundryPlaylist[]) => void; timer: NodeJS.Timeout }>();
  #busy = false;
  #download: Download | null = null;

  constructor(private readonly deps: ImportDeps) {}

  /** The module's answer to a request. */
  receive(requestId: string, playlists: FoundryPlaylist[]) {
    const w = this.#waiting.get(requestId);
    if (!w) return;
    clearTimeout(w.timer);
    this.#waiting.delete(requestId);
    w.resolve(playlists);
  }

  #read(): Promise<{ world: string; list: FoundryPlaylist[] }> {
    const client = this.deps.hub.foundryClient;
    if (!client) return Promise.reject(new ImportError('Foundry не подключён. Откройте мир под мастером.'));
    const world = client.foundry?.world ?? '';
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(requestId);
        reject(new ImportError('Модуль Skald в Foundry не ответил. Обновите модуль до последней версии. Потом перезагрузите мир.'));
      }, this.deps.answerMs ?? ANSWER_MS);
      this.#waiting.set(requestId, { resolve: (list) => resolve({ world, list }), timer });
      this.deps.hub.send(client, { type: 'foundry.playlists.request', requestId });
    });
  }

  #library(): Library {
    const rows = this.deps.db.select({ id: tracks.id, sourcePath: tracks.sourcePath, title: tracks.title, missing: tracks.missing, foundrySrc: tracks.foundrySrc }).from(tracks).all();
    return new Library(rows, { foundryData: this.deps.foundryData, cacheFolder: this.deps.cacheFolder });
  }

  /** The very file in Foundry's Data folder on this computer, if it is there. */
  #dataFile(src: string): string | null {
    const data = this.deps.foundryData;
    if (!data || isAddress(src)) return null;
    const abs = path.resolve(data, plainPath(src));
    const rel = path.relative(path.resolve(data), abs);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) && existsSync(abs) ? abs : null;
  }

  #match(list: FoundryPlaylist[]): FoundryImportPlaylist[] {
    const lib = this.#library();
    const names = new Set(this.deps.playlists.list().map((p) => p.name.trim().toLowerCase()));
    const order = (p: FoundryPlaylist) => [...p.folder.map((f) => f.toLowerCase()), ''].join('\u0000');
    return [...list]
      // As Foundry's sidebar shows them: folders first, then the playlists in no folder.
      .sort((a, b) => Number(!a.folder.length) - Number(!b.folder.length) || order(a).localeCompare(order(b)) || a.sort - b.sort || a.name.localeCompare(b.name))
      .map((p) => {
        const sounds: FoundryImportSound[] = p.sounds.map((s) => {
          const hit = lib.find(s.name, s.path);
          const from = hit || !s.path.trim() ? null : this.#dataFile(s.path) ? 'data' : 'module';
          return { name: s.name, path: s.path, trackId: hit?.row.id ?? null, how: hit?.how ?? null, from };
        });
        return { id: p.id, name: p.name, folder: p.folder, mode: p.mode, channel: p.channel, sounds, found: sounds.filter((s) => s.trackId).length, exists: names.has(p.name.trim().toLowerCase()) };
      });
  }

  async preview(): Promise<FoundryImportPreview> {
    const { world, list } = await this.#read();
    return { world, playlists: this.#match(list) };
  }

  /**
   * Make the chosen Foundry playlists (by id) into the deck's playlists. The sounds the library lacks are taken in
   * first as `method` says (each once): read in place from Foundry's Data folder on this computer, or downloaded
   * through the module.
   */
  async import(ids: string[], method: ImportMethod = 'skip'): Promise<FoundryImportResult> {
    if (this.#busy) throw new ImportError('Импорт из Foundry уже идёт: дождитесь его конца.');
    this.#busy = true;
    try {
      const { list } = await this.#read();
      const wanted = new Set(ids);
      const chosen = list.filter((x) => wanted.has(x.id));
      let matched = this.#match(chosen);
      let added = 0;
      const failed: FoundryImportResult['failed'] = [];
      if (method !== 'skip') {
        const wants = new Map<string, Want>();
        for (const p of matched) {
          for (const s of p.sounds) {
            const src = s.path.trim();
            if (!s.trackId && s.from && !wants.has(src)) wants.set(src, { name: s.name, src, from: s.from, kind: kindOf(p.channel) });
          }
        }
        if (wants.size) {
          const taken = await this.#takeIn([...wants.values()], method === 'original');
          added = taken.added;
          failed.push(...taken.failed);
          // The library has them now: the playlists find them like any other track.
          matched = this.#match(chosen);
        }
      }
      const source = new Map(chosen.map((p) => [p.id, p]));
      const created: FoundryImportResult['created'] = [];
      for (const p of matched) {
        const trackIds = [...new Set(p.sounds.flatMap((s) => (s.trackId ? [s.trackId] : [])))];
        if (!trackIds.length) continue;
        // Foundry's folders become folders inside folders (its fourth level joins the third: "C / D").
        const folderId = this.deps.playlists.folderPath(p.folder);
        const made = this.deps.playlists.create(p.name, trackIds, folderId);
        this.deps.playlists.update(made.id, settingsFor(source.get(p.id)!));
        created.push({ id: made.id, name: made.name, tracks: trackIds.length, missing: p.sounds.length - p.found });
      }
      return { created, added, failed };
    } finally {
      this.#busy = false;
    }
  }

  #progress(progress: FoundryImportProgress | null) {
    this.deps.hub.broadcast({ type: 'foundry.import.progress', progress }, 'console');
  }

  /** Each sound becomes a track: from Foundry's Data folder at once, the rest downloaded through the module. */
  async #takeIn(wants: Want[], original: boolean): Promise<{ added: number; failed: FoundryImportResult['failed'] }> {
    const failed: FoundryImportResult['failed'] = [];
    let added = 0;
    let done = 0;
    const report = (current: string | null) => this.#progress({ total: wants.length, done, failed: failed.length, current });
    const fail = (w: Want, error: string) => failed.push({ name: w.name, path: w.src, error });
    const take = async (w: Want, file: string) => {
      const id = await this.deps.adopt(file, { src: w.src, original, kind: w.kind });
      if (id) added++; else fail(w, 'Файл не читается как звук');
    };
    try {
      for (const w of wants.filter((x) => x.from === 'data')) {
        report(w.name);
        const file = this.#dataFile(w.src);
        if (file) await take(w, file); else fail(w, 'Файла больше нет в папке Data');
        done++;
      }
      const remote = wants.filter((x) => x.from === 'module');
      if (remote.length) {
        report(remote[0]!.name);
        await this.#fetch(remote, async (w, file, error) => {
          if (file) await take(w, file); else fail(w, error ?? 'не скачался');
          done++;
          report(w.name);
        });
      }
    } finally {
      this.#progress(null);
    }
    return { added, failed };
  }

  /**
   * Ask the module to download the sounds from Foundry and send each one here; `each` gets the saved file, or
   * the reason it did not come. Resolves once every sound has arrived or failed.
   */
  #fetch(wants: Want[], each: (w: Want, file: string | null, error: string | null) => Promise<void>): Promise<void> {
    const client = this.deps.hub.foundryClient;
    if (!client) return Promise.all(wants.map((w) => each(w, null, 'Foundry не подключён'))).then(() => undefined);
    const token = randomUUID();
    const d: Download = { token, client, items: new Map(), acked: false, idle: null };
    const jobs = wants.map((want, i) => new Promise<void>((resolve) => {
      const key = String(i);
      const file = downloadPath(this.deps.downloadDir, want.src);
      let settled = false;
      d.items.set(key, {
        want, file,
        settle: (error) => {
          if (settled) return;
          settled = true;
          d.items.delete(key);
          this.#touch(d);
          void each(want, error ? null : file, error).catch((err) => console.error('[foundry import]', err)).finally(resolve);
        },
      });
    }));
    this.#download = d;
    this.#touch(d, this.deps.answerMs ?? ANSWER_MS);
    this.deps.hub.send(client, { type: 'foundry.sounds.fetch', token, items: wants.map((w, i) => ({ key: String(i), src: w.src })) });
    return Promise.all(jobs).then(() => {
      if (d.idle) clearTimeout(d.idle);
      if (this.#download === d) this.#download = null;
    });
  }

  /** Something happened in a download: the time it may stay silent starts again. */
  #touch(d: Download, ms = this.deps.idleMs ?? IDLE_MS) {
    if (d.idle) clearTimeout(d.idle);
    if (!d.items.size) return;
    d.idle = setTimeout(() => this.#failAll(d, d.acked
      ? 'Foundry перестал присылать звуки'
      : 'Модуль Skald в Foundry не умеет скачивать звуки. Обновите модуль до последней версии и перезагрузите мир.'), ms);
  }

  #failAll(d: Download, error: string) {
    for (const it of [...d.items.values()]) it.settle(error);
  }

  /** The module took the download on. */
  ack(token: string) {
    const d = this.#download;
    if (d?.token !== token) return;
    d.acked = true;
    this.#touch(d);
  }

  /** The module could not download or send a sound. */
  failed(token: string, key: string, error: string) {
    const d = this.#download;
    if (d?.token === token) d.items.get(key)?.settle(error || 'не скачался');
  }

  /** Foundry went away in the middle of a download. */
  gone(client: Client) {
    const d = this.#download;
    if (d?.client === client) this.#failAll(d, 'Foundry отключился');
  }

  /** Where a sound the module is sending goes (null: nobody waits for it). */
  target(token: string, key: string): string | null {
    const d = this.#download;
    if (d?.token !== token) return null;
    const it = d.items.get(key);
    if (it) this.#touch(d);
    return it?.file ?? null;
  }

  /** A sound arrived (saved at its target) or could not be saved. */
  arrived(token: string, key: string, error: string | null = null) {
    const d = this.#download;
    if (d?.token === token) d.items.get(key)?.settle(error);
  }
}
