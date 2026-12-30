// Upload mode: Foundry runs elsewhere (a server, The Forge), so the module in the game master's Foundry uploads
// the web-ready copies into it. This keeps the list of what still has to go, feeds the module a few files at a
// time (tracks used by playlists and pads first), and records where Foundry put each one.
//
// The module first reports what Foundry already holds (foundry.storage): files that are there count as
// uploaded, files that vanished are uploaded again. Loop clips of long tracks go the same way, on demand.
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Track, UploadItem, UploadStatus } from '@skald/shared';
import { playsOriginal, type LibraryRepo } from '../library/repo.ts';
import type { Client, Hub } from '../ws/hub.ts';

/** Files the module works on at once; more are sent as these finish. */
const IN_FLIGHT = 3;
/** A file the module has not reported on for this long is sent again. */
const STALE_MS = 10 * 60_000;
/** A track that failed this many times waits for the next connection. */
const MAX_FAILS = 3;
const CLIP_WAIT_MS = 60_000;

export interface UploadDeps {
  repo: LibraryRepo;
  hub: Hub;
  /** The folder name in Foundry's storage (and of the local copies). */
  folder: string;
  /** Absolute folder of the local copies. */
  cacheDir: string;
  /** Track ids used by playlists and pads: they go first. */
  priority: () => Set<string>;
}

export class UploadService {
  #client: Client | null = null;
  /** Foundry has said what it holds: uploads may start. */
  #known = false;
  #inFlight = new Map<string, number>();
  #fails = new Map<string, number>();
  /** Files of the deck's folder Foundry is known to hold: name → the path it plays them by. */
  #held = new Map<string, string>();
  #waiters = new Map<string, { resolve: (path: string) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }>();

  constructor(private readonly d: UploadDeps) {}

  // ------------------------------------------------------------ the module's link

  /** A Foundry module connected: ask it what it already holds. */
  hello(client: Client) {
    this.#client = client;
    this.#known = false;
    this.#inFlight.clear();
    this.d.hub.send(client, { type: 'upload.config', folder: this.d.folder });
    this.#emit();
  }

  /** The module went away: nothing is in flight any more. */
  gone(client: Client) {
    if (client !== this.#client) return;
    this.#client = null;
    this.#known = false;
    this.#inFlight.clear();
    for (const [key, w] of this.#waiters) { clearTimeout(w.timer); w.reject(new Error('Foundry отключился')); this.#waiters.delete(key); }
    this.#emit();
  }

  /** What Foundry holds in the deck's folder: file name → the path it plays that file by. */
  storage(client: Client, files: Record<string, string>) {
    this.#client = client;
    this.#known = true;
    this.#fails.clear();
    this.#held = new Map(Object.entries(files));
    const changed: Track[] = [];
    for (const t of this.d.repo.list()) {
      const row = this.d.repo.row(t.id);
      // A Foundry sound played as it is is there already: Foundry plays its own file.
      if (!row || row.cacheStatus !== 'ready' || playsOriginal(row)) continue;
      const there = files[`${t.id}.ogg`] ?? null;
      if (there !== row.remoteSrc) {
        this.d.repo.setRemoteSrc(t.id, there);
        const fresh = this.d.repo.get(t.id);
        if (fresh) changed.push(fresh);
      }
    }
    if (changed.length) this.d.hub.broadcast({ type: 'library.tracks', tracks: changed }, 'console');
    this.pump();
  }

  uploaded(key: string, remotePath: string) {
    this.#inFlight.delete(key);
    const waiter = this.#waiters.get(key);
    if (waiter) { clearTimeout(waiter.timer); this.#waiters.delete(key); waiter.resolve(remotePath); }
    if (key.startsWith('f:')) this.#held.set(key.slice(2), remotePath);
    if (key.startsWith('t:')) {
      const id = key.slice(2);
      this.#fails.delete(id);
      this.d.repo.setRemoteSrc(id, remotePath);
      const t = this.d.repo.get(id);
      if (t) this.d.hub.broadcast({ type: 'library.track', track: t }, 'console');
    }
    this.pump();
  }

  failed(key: string, error: string) {
    this.#inFlight.delete(key);
    const waiter = this.#waiters.get(key);
    if (waiter) { clearTimeout(waiter.timer); this.#waiters.delete(key); waiter.reject(new Error(error)); }
    if (key.startsWith('t:')) {
      const id = key.slice(2);
      this.#fails.set(id, (this.#fails.get(id) ?? 0) + 1);
      console.warn(`[upload] ${id}: ${error}`);
    }
    this.pump();
  }

  // ------------------------------------------------------------ work

  /** A track got a new web-ready copy (or anything changed): send more work if there is room. */
  pump() {
    const client = this.#client;
    if (!client || !this.#known) { this.#emit(); return; }
    const now = Date.now();
    for (const [key, at] of this.#inFlight) if (now - at > STALE_MS) this.#inFlight.delete(key);
    const room = IN_FLIGHT - [...this.#inFlight.keys()].filter((k) => k.startsWith('t:')).length;
    if (room > 0) {
      const items = this.#waiting().filter((t) => !this.#inFlight.has(`t:${t.id}`)).slice(0, room).map((t) => this.#item(t.id)).filter((x): x is UploadItem => !!x);
      if (items.length) {
        for (const it of items) this.#inFlight.set(it.key, now);
        this.d.hub.send(client, { type: 'upload.request', items });
      }
    }
    this.#emit();
  }

  /** The path Foundry plays a file of the deck's folder by; null: it is not known to be there. */
  held(name: string): string | null {
    return this.#held.get(name) ?? null;
  }

  /**
   * A loop clip of a long track must be in Foundry before the loop starts: upload it now and wait.
   * `rel` is its path inside the local copies' folder, e.g. "loops/<name>.ogg".
   */
  ensureFile(rel: string, waitMs = CLIP_WAIT_MS): Promise<string> {
    const client = this.#client;
    if (!client || !this.#known) return Promise.reject(new Error('Foundry не подключён'));
    const key = `f:${rel}`;
    const file = path.join(this.d.cacheDir, rel);
    if (!existsSync(file)) return Promise.reject(new Error('файл не найден'));
    const existing = this.#waiters.get(key);
    if (existing) clearTimeout(existing.timer);
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => { this.#waiters.delete(key); this.#inFlight.delete(key); reject(new Error('Foundry не успел принять файл')); }, waitMs);
      this.#waiters.set(key, { resolve, reject, timer });
      const parts = rel.split('/');
      const name = parts.pop()!;
      this.#inFlight.set(key, Date.now());
      this.d.hub.send(client, {
        type: 'upload.request',
        items: [{ key, url: `/media/${rel}`, dir: [this.d.folder, ...parts].join('/'), name, size: statSync(file).size }],
      });
    });
  }

  /** Foundry is there and has said what it holds: files can be sent to it. */
  get ready() {
    return !!this.#client && this.#known;
  }

  get status(): UploadStatus {
    const waiting = this.#waiting();
    return {
      pending: waiting.length,
      active: [...this.#inFlight.keys()].filter((k) => k.startsWith('t:')).length,
      failed: [...this.#fails.values()].filter((n) => n >= MAX_FAILS).length,
      ready: this.ready,
    };
  }

  /** Tracks whose copy is ready here but not in Foundry: playlist and pad tracks first, then by title. */
  #waiting(): Track[] {
    const first = this.d.priority();
    return this.d.repo.list()
      .filter((t) => t.cacheStatus === 'uploading' && !t.missing && (this.#fails.get(t.id) ?? 0) < MAX_FAILS)
      .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || a.title.localeCompare(b.title, 'ru'));
  }

  #item(id: string): UploadItem | null {
    const file = path.join(this.d.cacheDir, `${id}.ogg`);
    if (!existsSync(file)) return null;
    return { key: `t:${id}`, url: `/media/${id}.ogg`, dir: this.d.folder, name: `${id}.ogg`, size: statSync(file).size };
  }

  #lastStatus = '';
  #emit() {
    const status = this.status;
    const s = JSON.stringify(status);
    if (s === this.#lastStatus) return;
    this.#lastStatus = s;
    this.d.hub.broadcast({ type: 'upload.status', status }, 'all');
  }
}
