// The project's name and home: used by the console (update check, links), the Foundry module and the release script.
export const PROJECT = {
  name: 'Skald',
  title: 'Skald: Foundry Audio Deck',
  /** GitHub "owner/name" of the repository. */
  repo: 'YegorKandziuba/skald',
} as const;

export const REPO_URL = `https://github.com/${PROJECT.repo}`;

/** "0.13.0" < "0.13.1" < "0.14.0": numeric comparison of dotted versions (a leading "v" is ignored). */
export function newerVersion(candidate: string, current: string): boolean {
  // "0.16.1-test.1" is a test build before 0.16.1: older than 0.16.1, newer than 0.16.0.
  const split = (v: string) => {
    const [core = '', pre = ''] = v.trim().replace(/^v/i, '').split(/-(.*)/s);
    return { core: core.split('.').map((x) => Number.parseInt(x, 10) || 0), pre };
  };
  const a = split(candidate);
  const b = split(current);
  for (let i = 0; i < Math.max(a.core.length, b.core.length); i++) {
    const d = (a.core[i] ?? 0) - (b.core[i] ?? 0);
    if (d) return d > 0;
  }
  if (!a.pre || !b.pre) return !a.pre && !!b.pre;
  const pa = a.pre.split('.');
  const pb = b.pre.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined || y === undefined) return y === undefined && x !== undefined;
    if (x === y) continue;
    const nx = /^\d+$/.test(x) ? Number(x) : NaN;
    const ny = /^\d+$/.test(y) ? Number(y) : NaN;
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) return nx > ny;
    return x > y;
  }
  return false;
}

/**
 * Updating the desktop app in place (the console shows it; the app does the work).
 * - silent: an installed copy updates quietly and starts again;
 * - installer: a copy run from an unpacked folder starts the ordinary installer, which puts Skald among the programs;
 * - password: a .deb package: the system asks for the password to install it;
 * - none: no updating in place (development, an unpacked Linux build): the release page is the way.
 */
export type AppUpdateHow = 'silent' | 'installer' | 'password' | 'none';

export type AppUpdatePhase =
  | { phase: 'idle' }
  | { phase: 'checking' }
  /** Nothing newer than this version is out. */
  | { phase: 'latest' }
  | { phase: 'available'; version: string }
  | { phase: 'downloading'; version: string; percent: number }
  /** Downloaded and checked: installs on restart. */
  | { phase: 'ready'; version: string }
  | { phase: 'error'; message: string; version?: string };

export type AppUpdate = AppUpdatePhase & { current: string; how: AppUpdateHow };
