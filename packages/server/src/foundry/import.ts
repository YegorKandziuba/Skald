// Import of the Foundry world's playlists: the module reads them, the library is searched for their sounds,
// and the chosen ones become the deck's playlists. Nothing changes in Foundry.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { FoundryImportPlaylist, FoundryImportPreview, FoundryImportResult, FoundryImportSound, FoundryPlaylist, ImportMatch, PlaylistPatch } from '@skald/shared';
import type { Db } from '../db/index.ts';
import { tracks } from '../db/schema.ts';
import { pathKey } from '../library/paths.ts';
import type { PlaylistRepo } from '../playlists/repo.ts';
import type { Hub } from '../ws/hub.ts';

export class ImportError extends Error {}

/** How long the module may take to read the playlists. */
const ANSWER_MS = 10_000;

interface Row { id: string; sourcePath: string; title: string; missing: boolean }

/** A sound's path as a plain relative path: percent-codes decoded, a full address reduced to its path. */
export function plainPath(raw: string): string {
  let p = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) {
    try { p = new URL(p).pathname; } catch { /* keep as is */ }
  }
  try { p = decodeURIComponent(p); } catch { /* a lone % stays */ }
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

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
  readonly #byId = new Map<string, Row>();
  readonly #byFile = new Map<string, Row[]>();
  readonly #byStem = new Map<string, Row[]>();
  readonly #byTitle = new Map<string, Row[]>();

  constructor(rows: Row[], private readonly opts: { foundryData: string; cacheFolder: string }) {
    // Tracks that are on disk come first among equals.
    for (const r of [...rows].sort((a, b) => Number(a.missing) - Number(b.missing))) {
      this.#byPath.set(pathKey(path.resolve(r.sourcePath)), r);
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
  /** The library's folders: sounds already inside them are not suggested again. */
  sourceDirs: string[];
  /** How long to wait for the module (tests make it short). */
  answerMs?: number;
}

export class FoundryImport {
  readonly #waiting = new Map<string, { resolve: (list: FoundryPlaylist[]) => void; timer: NodeJS.Timeout }>();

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
    if (!client) return Promise.reject(new ImportError('Foundry не подключён: откройте мир под мастером.'));
    const world = client.foundry?.world ?? '';
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(requestId);
        reject(new ImportError('Модуль Skald в Foundry не ответил. Обновите модуль до последней версии и перезагрузите мир.'));
      }, this.deps.answerMs ?? ANSWER_MS);
      this.#waiting.set(requestId, { resolve: (list) => resolve({ world, list }), timer });
      this.deps.hub.send(client, { type: 'foundry.playlists.request', requestId });
    });
  }

  #library(): Library {
    const rows = this.deps.db.select({ id: tracks.id, sourcePath: tracks.sourcePath, title: tracks.title, missing: tracks.missing }).from(tracks).all();
    return new Library(rows, { foundryData: this.deps.foundryData, cacheFolder: this.deps.cacheFolder });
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
          return { name: s.name, path: s.path, trackId: hit?.row.id ?? null, how: hit?.how ?? null };
        });
        return { id: p.id, name: p.name, folder: p.folder, mode: p.mode, channel: p.channel, sounds, found: sounds.filter((s) => s.trackId).length, exists: names.has(p.name.trim().toLowerCase()) };
      });
  }

  /** Folders inside Foundry's Data that hold sounds the library lacks (Foundry on this computer). */
  #suggest(playlists: FoundryImportPlaylist[]): string[] {
    const data = this.deps.foundryData;
    if (!data) return [];
    const inLibrary = (abs: string) => this.deps.sourceDirs.some((d) => {
      const rel = path.relative(d, abs);
      return !rel.startsWith('..') && !path.isAbsolute(rel);
    });
    const groups = new Map<string, string[][]>();
    for (const s of playlists.flatMap((p) => p.sounds)) {
      if (s.trackId || /^[a-z][a-z0-9+.-]*:\/\//i.test(s.path.trim())) continue;
      const segs = plainPath(s.path).split('/').filter(Boolean);
      const dirs = segs.slice(0, -1);
      if (!dirs.length || dirs[0] === this.deps.cacheFolder || dirs.includes('..')) continue;
      const abs = path.join(data, ...segs);
      if (inLibrary(abs) || !existsSync(abs)) continue;
      // worlds/<world>/…, modules/<module>/…: one suggestion per world or module, otherwise per top folder.
      const key = ['worlds', 'modules', 'systems'].includes(dirs[0]!) && dirs.length > 1 ? dirs.slice(0, 2).join('/') : dirs[0]!;
      const list = groups.get(key);
      if (list) list.push(dirs); else groups.set(key, [dirs]);
    }
    return [...groups.values()].map((all) => {
      let common = all[0]!;
      for (const d of all) {
        let n = 0;
        while (n < common.length && n < d.length && common[n] === d[n]) n++;
        common = common.slice(0, n);
      }
      return path.join(data, ...common);
    }).sort();
  }

  async preview(): Promise<FoundryImportPreview> {
    const { world, list } = await this.#read();
    const playlists = this.#match(list);
    return { world, playlists, suggestDirs: this.#suggest(playlists) };
  }

  /** Make the chosen Foundry playlists (by id) into the deck's playlists. */
  async import(ids: string[]): Promise<FoundryImportResult> {
    const { list } = await this.#read();
    const chosen = new Set(ids);
    const source = new Map(list.map((p) => [p.id, p]));
    const created: FoundryImportResult['created'] = [];
    for (const p of this.#match(list.filter((x) => chosen.has(x.id)))) {
      const trackIds = [...new Set(p.sounds.flatMap((s) => (s.trackId ? [s.trackId] : [])))];
      if (!trackIds.length) continue;
      // Foundry's folders become folders inside folders (its fourth level joins the third: "C / D").
      const folderId = this.deps.playlists.folderPath(p.folder);
      const made = this.deps.playlists.create(p.name, trackIds, folderId);
      this.deps.playlists.update(made.id, settingsFor(source.get(p.id)!));
      created.push({ id: made.id, name: made.name, tracks: trackIds.length, missing: p.sounds.length - p.found });
    }
    return { created };
  }
}
