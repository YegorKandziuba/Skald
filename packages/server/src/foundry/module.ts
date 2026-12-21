// The Foundry module the desktop app carries (always the app's own version) and putting it into a Foundry on this
// computer, its Data/modules/skald. Foundry loads a module's script when a world opens, so after an update a reload
// of the world is enough; a module put there for the first time shows up once Foundry restarts.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FoundryModuleInfo } from '@skald/shared';

export const MODULE_ID = 'skald';

function versionOf(dir: string): string | null {
  try {
    const v = (JSON.parse(readFileSync(path.join(dir, 'module.json'), 'utf8')) as { version?: unknown }).version;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

/** The module in this computer's Foundry next to the app's; null without a Foundry here or a module in the app. */
export function localModule(foundryData: string, moduleDir: string | undefined): FoundryModuleInfo | null {
  if (!foundryData || !moduleDir) return null;
  const bundled = versionOf(moduleDir);
  // Every Foundry Data folder has "modules": without it the path is not a Data folder.
  if (!bundled || !existsSync(path.join(foundryData, 'modules'))) return null;
  const dir = path.join(foundryData, 'modules', MODULE_ID);
  return { bundled, installed: versionOf(dir), dir };
}

/**
 * Writes the app's module into Data/modules/skald, each file under a temporary name first and then over the old one,
 * so a failure never leaves a half-written script. Nothing else in the folder is removed. Returns the version.
 */
export function installModule(foundryData: string, moduleDir: string): string {
  const target = localModule(foundryData, moduleDir);
  if (!target) throw new Error('Foundry на этом компьютере не найден: проверьте папку Data в настройках.');
  const files: string[] = [];
  const collect = (rel: string) => {
    for (const e of readdirSync(path.join(moduleDir, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) collect(r);
      else files.push(r);
    }
  };
  collect('');
  // module.json last: until it is written, Foundry still sees the old version whole.
  files.sort((a, b) => Number(a === 'module.json') - Number(b === 'module.json'));
  for (const rel of files) {
    const dst = path.join(target.dir, rel);
    mkdirSync(path.dirname(dst), { recursive: true });
    // Read and write rather than copy: the app's own files sit inside its archive (asar).
    writeFileSync(`${dst}.skald-new`, readFileSync(path.join(moduleDir, rel)));
    renameSync(`${dst}.skald-new`, dst);
  }
  return target.bundled;
}
