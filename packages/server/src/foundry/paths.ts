// Paths of Foundry's sounds as Foundry keeps them: relative to its Data folder (with %20 for spaces) or a full address.
import path from 'node:path';

/** A sound's path as a plain relative path: percent-codes decoded, a full address reduced to its path. */
export function plainPath(raw: string): string {
  let p = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) {
    try { p = new URL(p).pathname; } catch { /* keep as is */ }
  }
  try { p = decodeURIComponent(p); } catch { /* a lone % stays */ }
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

/** Folder of a sound taken in from Foundry, as the library shows it: "Foundry" and its folder in Foundry. */
export function foundryDir(src: string): string {
  const dir = path.posix.dirname(plainPath(src));
  return dir === '.' || !dir ? 'Foundry' : `Foundry/${dir}`;
}

/**
 * Where a downloaded sound is kept under `root`: its path in Foundry, made safe for any disk
 * (no "..", no characters Windows refuses, no names it reserves).
 */
export function downloadPath(root: string, src: string): string {
  const parts = plainPath(src).split('/').filter((s) => s && s !== '.' && s !== '..')
    .map((s) => s.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '_'))
    .map((s) => (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? `_${s}` : s));
  if (!parts.length) parts.push('sound');
  return path.join(root, ...parts);
}
