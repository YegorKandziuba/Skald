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
export { schema };
