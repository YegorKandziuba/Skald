// Rooms survive restarts: who is in which room and where the game master listens live in the settings table
// under "rooms". What plays in a room does not: like the decks, it starts afresh.
import { eq } from 'drizzle-orm';
import { ROOM_MODES, type RoomMode } from '@skald/shared';
import type { Db } from '../db/index.ts';
import { settings } from '../db/schema.ts';

export interface StoredRoom { id: string; name: string; mode: RoomMode; players: string[]; volume?: number; scene?: string }
export interface StoredRooms { rooms: StoredRoom[]; monitor: string | null }

export interface RoomStore {
  load(): StoredRooms;
  save(r: StoredRooms): void;
}

export const MAX_ROOMS = 8;
export const ROOM_NAME_MAX = 40;
const ID_MAX = 64;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Keep only what makes sense: known modes, a player in one room at most, a monitor that points at a room. */
export function cleanRooms(raw: unknown): StoredRooms {
  const r = (raw ?? {}) as Partial<StoredRooms>;
  const seen = new Set<string>();
  const ids = new Set<string>();
  const rooms: StoredRoom[] = [];
  for (const x of Array.isArray(r.rooms) ? r.rooms : []) {
    const id = str(x?.id, 32);
    if (!id || ids.has(id) || rooms.length >= MAX_ROOMS) continue;
    ids.add(id);
    const players: string[] = [];
    for (const p of Array.isArray(x.players) ? x.players : []) {
      const u = str(p, ID_MAX);
      if (u && !seen.has(u)) { seen.add(u); players.push(u); }
    }
    const volume = typeof x.volume === 'number' && Number.isFinite(x.volume) ? Math.min(1, Math.max(0, x.volume)) : 1;
    const scene = str(x.scene, ID_MAX);
    rooms.push({ id, name: str(x.name, ROOM_NAME_MAX) || 'Комната', mode: ROOM_MODES.includes(x.mode) ? x.mode : 'replace', players, volume, ...(scene && { scene }) });
  }
  const monitor = typeof r.monitor === 'string' && ids.has(r.monitor) ? r.monitor : null;
  return { rooms, monitor };
}

export function loadRooms(db: Db): StoredRooms {
  return cleanRooms(db.select().from(settings).where(eq(settings.key, 'rooms')).get()?.value);
}

export function saveRooms(db: Db, r: StoredRooms) {
  db.insert(settings).values({ key: 'rooms', value: r }).onConflictDoUpdate({ target: settings.key, set: { value: r } }).run();
}

/** For tests and tools: rooms kept in memory only. */
export function memoryRooms(start: StoredRooms = { rooms: [], monitor: null }): RoomStore {
  let saved = start;
  return { load: () => cleanRooms(saved), save: (r) => { saved = structuredClone(r); } };
}
