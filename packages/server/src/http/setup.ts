// First-run help: where Foundry keeps its Data folder, whether the module is in it, and a likely music folder.
// Foundry writes its user data location to Config/options.json ("dataPath"); Data is the "Data" folder inside it.
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.ts';

/** Where Foundry's own options.json lives on Windows, Linux and macOS (for this user). */
export function foundryConfigFiles(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string[] {
  const roots = [
    env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'FoundryVTT') : null,
    path.join(home, 'AppData', 'Local', 'FoundryVTT'),
    path.join(home, '.local', 'share', 'FoundryVTT'),
    path.join(home, 'Library', 'Application Support', 'FoundryVTT'),
  ].filter((x): x is string => !!x);
  return [...new Set(roots.map((r) => path.join(r, 'Config', 'options.json')))];
}

const isData = (dir: string) => existsSync(path.join(dir, 'modules')) || existsSync(path.join(dir, 'worlds'));

/** The Foundry Data folder of this computer, from Foundry's own settings (or its default place). */
export function detectFoundryData(configFiles = foundryConfigFiles()): { path: string; from: string } | null {
  for (const file of configFiles) {
    try {
      const options = JSON.parse(readFileSync(file, 'utf8')) as { dataPath?: string };
      if (options.dataPath) {
        const data = path.join(options.dataPath, 'Data');
        if (isData(data)) return { path: data, from: file };
      }
    } catch { /* no such file, or not JSON */ }
  }
  // No settings file: Foundry's default user data place, next to where the file would be.
  for (const file of configFiles) {
    const data = path.join(path.dirname(path.dirname(file)), 'Data');
    if (isData(data)) return { path: data, from: 'default' };
  }
  return null;
}

/** Version of the Skald module installed in a Data folder, or null. */
export function moduleVersion(dataPath: string): string | null {
  try {
    return (JSON.parse(readFileSync(path.join(dataPath, 'modules', 'skald', 'module.json'), 'utf8')) as { version?: string }).version ?? null;
  } catch {
    return null;
  }
}

export function registerSetupRoutes(app: FastifyInstance, deps: { cfg: AppConfig }) {
  app.get('/api/setup/detect', async () => {
    const found = detectFoundryData();
    const dataPath = deps.cfg.foundryDataPath || found?.path || '';
    const music = [path.join(os.homedir(), 'Music'), path.join(os.homedir(), 'Музыка')].find((d) => existsSync(d)) ?? null;
    return {
      foundryData: found?.path ?? null,
      foundryDataFrom: found?.from ?? null,
      moduleVersion: dataPath ? moduleVersion(dataPath) : null,
      musicGuess: music,
    };
  });
}
