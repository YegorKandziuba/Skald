// Albums as the library shows them: a folder of tracks, where "Disc 1", "CD 2"… folders belong to their parent.

/** "Disc 1", "CD 2", "Диск 3"…: a part of an album rather than an album of its own. */
const DISC_RE = /^(disc|disk|cd|диск)[\s._-]*\d+\b/i;

/** The album a folder belongs to: a disc folder counts as its parent, so a two-disc album is one tile. */
export function albumOf(relDir: string) {
  const i = relDir.lastIndexOf('/');
  return i > 0 && DISC_RE.test(relDir.slice(i + 1)) ? relDir.slice(0, i) : relDir;
}
