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
  const parts = (v: string) => v.replace(/^v/i, '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const a = parts(candidate);
  const b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}
