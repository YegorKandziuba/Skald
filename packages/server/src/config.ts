// Companion server configuration: a JSON file (config.json in the repo for development,
// %APPDATA%\Skald\config.json in the desktop app). A missing or incomplete file is not fatal:
// the server then starts in setup mode and the console asks for the folders.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const TranscodeSchema = z.object({
  concurrency: z.number().int().min(1).max(8).default(2),
  bitrateKbps: z.number().int().min(32).max(320).default(128),
  targetLufs: z.number().default(-14),
  truePeakDb: z.number().default(-1.5),
  lra: z.number().default(11),
});

const ConfigSchema = z.object({
  port: z.number().int().min(1024).max(65535).default(30100),
  host: z.string().default('0.0.0.0'),
  sourceDirs: z.array(z.string()).default([]),
  foundryDataPath: z.string().default(''),
  /** local: tracks go straight into the Data folder; upload: the module uploads them into Foundry. */
  delivery: z.enum(['local', 'upload']).default('local'),
  /** Upload mode: where the game master opens Foundry (its pages may talk to the deck). */
  foundryUrl: z.string().default(''),
  // New installs: skald-cache. Older configs keep their folder (audio-deck-cache), so nothing is converted again.
  cacheFolder: z.string().default('skald-cache'),
  dataDir: z.string().default('.data'),
  transcode: TranscodeSchema.default({ concurrency: 2, bitrateKbps: 128, targetLufs: -14, truePeakDb: -1.5, lra: 11 }),
});

export type StoredConfig = z.infer<typeof ConfigSchema>;

export type AppConfig = StoredConfig & {
  /** Absolute folder of the web-ready .ogg files: inside Foundry Data, or (upload mode) in the app's own data. */
  cacheDir: string;
  /** Absolute folder for the database, covers and peaks. */
  dataDirAbs: string;
  /** What still has to be set before the library can work; empty when everything is in place. */
  problems: string[];
};

export function readStoredConfig(file: string): StoredConfig {
  const raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  return ConfigSchema.parse(raw);
}

/** Load the config file; relative paths resolve against `baseDir`. Creates the data folders. */
export function loadConfig(file: string, baseDir: string): AppConfig {
  const stored = readStoredConfig(file);
  const abs = (p: string) => (p ? path.resolve(baseDir, p) : '');
  const foundryDataPath = abs(stored.foundryDataPath);
  const sourceDirs = stored.sourceDirs.map(abs);
  const problems: string[] = [];
  if (stored.delivery === 'local') {
    if (!foundryDataPath) problems.push('Не указана папка Data Foundry.');
    else if (!existsSync(foundryDataPath)) problems.push(`Папка Data Foundry не найдена: ${foundryDataPath}`);
  }
  if (!sourceDirs.length) problems.push('Не добавлено ни одной папки с музыкой.');
  for (const d of sourceDirs) if (!existsSync(d)) problems.push(`Папка с музыкой не найдена: ${d}`);
  const cfg: AppConfig = {
    ...stored,
    sourceDirs,
    foundryDataPath,
    cacheDir: cacheDirFor(stored.delivery, foundryDataPath, abs(stored.dataDir), stored.cacheFolder),
    dataDirAbs: abs(stored.dataDir),
    problems,
  };
  const dirs = [cfg.dataDirAbs, path.join(cfg.dataDirAbs, 'covers'), path.join(cfg.dataDirAbs, 'peaks')];
  if (cfg.cacheDir && (stored.delivery === 'upload' || existsSync(foundryDataPath))) dirs.push(cfg.cacheDir);
  for (const dir of dirs) mkdirSync(dir, { recursive: true });
  return cfg;
}

/** Where the web-ready copies live: Foundry's Data folder, or the app's own data folder in upload mode. */
export function cacheDirFor(delivery: 'local' | 'upload', foundryDataPath: string, dataDirAbs: string, cacheFolder: string): string {
  if (delivery === 'upload') return path.join(dataDirAbs, 'foundry-upload', cacheFolder);
  return foundryDataPath ? path.join(foundryDataPath, cacheFolder) : '';
}

/** Merge user-editable settings into the config file. */
export function saveSettings(file: string, patch: Partial<Pick<StoredConfig, 'sourceDirs' | 'foundryDataPath' | 'delivery' | 'foundryUrl' | 'port'>>) {
  const next = ConfigSchema.parse({ ...readStoredConfig(file), ...patch });
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}
