// File names: Windows and macOS ignore letter case, Linux does not ("Track.mp3" and "track.mp3" are two files).
// Comparing and hashing paths goes through pathKey, so each system gets its own rule. On Windows it is the same
// lower-casing as before, so track ids made by earlier versions stay valid.

export const caseInsensitiveFs = process.platform === 'win32' || process.platform === 'darwin';

/** The form of a path used to compare it with others and to derive ids from it. */
export function pathKey(p: string, insensitive = caseInsensitiveFs): string {
  return insensitive ? p.toLowerCase() : p;
}
