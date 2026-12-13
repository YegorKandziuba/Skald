// Opens the SQLite database and applies Drizzle migrations.
import { existsSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.ts';

export function openDb(dataDirAbs: string, migrationsDir: string) {
  // Before the rename the database was audio-deck.sqlite: an existing one stays where it is.
  const legacy = path.join(dataDirAbs, 'audio-deck.sqlite');
  const sqlite = new Database(existsSync(legacy) ? legacy : path.join(dataDirAbs, 'skald.sqlite'));
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: migrationsDir });
  return { db, sqlite };
}

export type Db = ReturnType<typeof openDb>['db'];

/**
 * SQLite takes at most 32 766 values in one statement, so a longer list (a whole library, every track of a
 * vanished disk) goes in parts of this size.
 */
export const SQL_CHUNK = 10_000;

/** Parts of `size` items; for rows to insert, pick a size so that rows × columns stays under the limit. */
export function chunked<T>(list: readonly T[], size = SQL_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
export { schema };
