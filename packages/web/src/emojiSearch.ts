// Looking for an emoji by a word in Russian or English. The list (emojiData.json) is made by scripts/emoji.mjs.

/** Emoji, section, the Emoji version it came with, its Russian and English names, more words in both languages. */
export type EmojiRow = readonly [emoji: string, group: number, version: number, ru: string, en: string, words: string];

const split = (s: string) => s.toLowerCase().replace(/ё/g, 'е').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

interface Indexed { row: EmojiRow; names: string[]; more: string[] }
export const indexEmoji = (rows: readonly EmojiRow[]): Indexed[] =>
  rows.map((row) => ({ row, names: split(`${row[3]} ${row[4]}`), more: split(row[5]) }));

/** How many letters the closest word goes on after the typed ones (Infinity: no word begins with them). */
const rest = (words: string[], typed: string) => words.reduce((least, w) => (w.startsWith(typed) ? Math.min(least, w.length - typed.length) : least), Infinity);

/** The emoji that have a word beginning with each typed one, the closest first ("меч": swords before a mosque, «мечеть»);
 *  a word of the name counts a little more. A longer form of a word ("снежинки") is found by its beginning. */
export function searchEmoji(index: readonly Indexed[], query: string): EmojiRow[] {
  const typed = split(query);
  if (!typed.length) return [];
  for (let cut = 0; cut <= 2; cut++) {
    const words = typed.map((w) => (w.length - cut >= 4 ? w.slice(0, w.length - cut) : w));
    const found = index
      .map(({ row, names, more }) => ({ row, far: words.reduce((sum, w) => sum + Math.min(rest(names, w), rest(more, w) + 0.5), 0) }))
      .filter((f) => f.far < Infinity);
    if (found.length) return found.sort((a, b) => a.far - b.far).map((f) => f.row);
  }
  return [];
}
