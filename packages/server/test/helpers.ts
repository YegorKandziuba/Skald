// Test helpers: a throw-away SQLite library with real migrations, tracks, and a hub that records what it sends.
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AudioCommand, MixSettings, ServerMessage } from '@skald/shared';
import { openDb, type Db } from '../src/db/index.ts';
import { tracks } from '../src/db/schema.ts';
import { LibraryRepo } from '../src/library/repo.ts';
import { PlaybackService } from '../src/playback/service.ts';
import { DEFAULT_MIX } from '../src/playback/settings.ts';
import type { Hub } from '../src/ws/hub.ts';

const MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');
export const CACHE = 'skald-cache';

export interface TestDb { db: Db; dir: string; close: () => void }

export function tempDb(): TestDb {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'skald-test-'));
  const { db, sqlite } = openDb(dir, MIGRATIONS);
  return { db, dir, close: () => { sqlite.close(); rmSync(dir, { recursive: true, force: true }); } };
}

let n = 0;
/** A track ready for Foundry (cached), unless told otherwise. */
export function addTrack(db: Db, p: { id?: string; title?: string; duration?: number; kind?: 'music' | 'ambience' | 'sfx'; ready?: boolean; relDir?: string } = {}) {
  const id = p.id ?? `t${String(++n).padStart(3, '0')}`;
  db.insert(tracks).values({
    id, sourcePath: `C:/music/${id}.flac`, relDir: p.relDir ?? 'Альбом', fileSize: 1000, mtimeMs: 1,
    title: p.title ?? `Трек ${id}`, durationSec: p.duration ?? 180, kind: p.kind ?? 'music',
    playback: (p.kind ?? 'music') === 'sfx' ? 'shot' : 'loop',
    cacheStatus: p.ready === false ? 'pending' : 'ready', cachePath: `C:/cache/${id}.ogg`,
  }).run();
  return id;
}

/** Records messages: `audio()` gives the flat list of commands Foundry got. */
export class FakeHub {
  sent: { msg: ServerMessage; to?: string }[] = [];
  broadcast(msg: ServerMessage, to?: string) { this.sent.push({ msg, to }); }
  audio(): AudioCommand[] {
    const out: AudioCommand[] = [];
    const flat = (c: AudioCommand) => { if (c.op === 'batch') c.cmds.forEach(flat); else out.push(c); };
    for (const { msg } of this.sent) if (msg.type === 'audio') flat(msg.cmd);
    return out;
  }
  ops() { return this.audio().map((c) => c.op); }
  clear() { this.sent = []; }
}

export function playbackFor(db: Db, settings: Partial<MixSettings> = {}) {
  const repo = new LibraryRepo(db, CACHE);
  const hub = new FakeHub();
  let saved: MixSettings = { ...DEFAULT_MIX, ...settings };
  const playback = new PlaybackService(repo, hub as unknown as Hub, { load: () => saved, save: (s) => { saved = s; } });
  return { repo, hub, playback };
}
