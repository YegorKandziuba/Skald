// Names with emoji in them: the emoji in front, and the words alone, for sorting and search.
const ONE = String.raw`(?:\p{Regional_Indicator}{2}|\u{1F3F4}[\u{E0020}-\u{E007F}]+|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)`;
const LEADING = new RegExp(`^${ONE}\\s*`, 'u');
const ANY = new RegExp(ONE, 'gu');

/** The emoji a name begins with, or ''. */
export const leadingEmoji = (name: string) => LEADING.exec(name)?.[0].trim() ?? '';

/** The name with this emoji in front, instead of the one it had ('' takes it away), no longer than a name may be. */
export function withEmoji(name: string, emoji: string, max: number) {
  const letters = [...name.replace(LEADING, '')];
  while (emoji.length + 1 + letters.join('').length > max) letters.pop();
  // The space stays after a lone emoji: the words are typed next.
  return `${emoji} ${letters.join('')}`.trimStart();
}

/** The words of a name, small, without emoji: "⚔️ Бой" is found and sorted as "бой" (a name of emoji only stays). */
export const plainName = (name: string) => (name.replace(ANY, '').replace(/\s+/g, ' ').trim() || name.trim()).toLowerCase();
