// The starting folders for a theme or a language of one's own: «Новая тема» / «Новый перевод» in the settings,
// and `npm run addons -- template` for the templates folder on GitHub.
import type { AddonFont, BaseTheme, ThemeColor } from '@skald/shared';
import { ENGLISH } from './english.ts';

export const DOCS = {
  themes: 'https://github.com/YegorKandziuba/Skald/blob/main/docs/themes.md',
  languages: 'https://github.com/YegorKandziuba/Skald/blob/main/docs/languages.md',
};

/** The colours of the classic look: a theme starts from them. */
export const BASE_COLORS: Record<ThemeColor, string> = {
  bg: '#0b0f14', panel: '#151c24', panel2: '#1e2731', line: '#445366',
  ink: '#eef1f5', ink2: '#b9c3ce', ink3: '#8a96a5',
  music: '#a8423a', ambience: '#4b7a5a', sfx: '#b07f2c',
  deckA: '#6e9bd8', deckB: '#d49a5e',
  ok: '#4fb37a', warn: '#d6a23c', err: '#d0574d',
};

const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

export function themeTemplate(name: string, base: BaseTheme = 'classic'): Record<string, string> {
  return {
    'theme.json': json({
      name,
      authors: ['Your name'],
      version: '1.0.0',
      base,
      hint: 'One line about the theme: what it looks like.',
      colors: BASE_COLORS,
      fonts: [] as AddonFont[],
      css: 'theme.css',
    }),
    'theme.css': `/*
 * ${name}: the theme's own styles, over the base theme named in theme.json ("classic", "studio", "fantasy" or "rift").
 * Save the file and every open console shows the change at once.
 *
 * Start with "colors" in theme.json: they recolour the whole console. Here goes the rest. Start every rule
 * with [data-skin]: it then wins over the base theme's own rule for the same thing.
 *
 * Pictures and fonts: put them in this folder and point to them by a relative path, url("images/wood.webp").
 * Nothing from the internet: url("https://…") and @import are refused, and the theme then shows its colours only.
 *
 * Speed (the console stays smooth on a weak laptop and a phone):
 *   - animate only transform and opacity; never width, height, top/left, box-shadow, filter or background;
 *   - no endless animations on big areas; a glow is a separate layer whose opacity changes;
 *   - blur (backdrop-filter, filter: blur) only on small things that do not move.
 * The full guide, with the names of the console's parts: ${DOCS.themes}
 */

/* The page's background: a gradient instead of a flat colour. */
[data-skin] body {
  background: radial-gradient(circle at 50% 0%, #1b2430, var(--color-bg) 70%);
}

/* Rounder buttons and panels, for example: */
/* [data-skin] .rounded-lg { border-radius: 14px; } */
`,
    'README.txt': readme('theme', name),
  };
}

export function languageTemplate(id: string, name: string): Record<string, string> {
  return {
    'language.json': json({
      name,
      englishName: 'Language name in English',
      locale: id,
      direction: 'ltr',
      authors: ['Your name'],
      version: '1.0.0',
      fonts: [] as AddonFont[],
    }),
    // English as the start: translate each value, keep the keys. {0}, {1} are values put in by the app; "a|b" are
    // the forms of a word for different numbers, written in your language's order (see the guide).
    'strings.json': json(ENGLISH),
    'README.txt': readme('language', name),
  };
}

function readme(kind: 'theme' | 'language', name: string) {
  const url = kind === 'theme' ? DOCS.themes : DOCS.languages;
  return kind === 'theme'
    ? `${name}: a theme for Skald.

theme.json  the name, the base theme and the colours
theme.css   the theme's own styles (optional)
Pictures and fonts go in this folder too.

1. Change a file.
2. Save the file. The console shows the change immediately.
3. To share the theme, pack this folder into a .zip.
4. Send the .zip to the other GM. The GM installs it in the settings of Skald.

Full instructions: ${url}

Тема для Skald. theme.json содержит название, основу и цвета. theme.css содержит стили темы.

1. Измените файл.
2. Сохраните файл. Пульт сразу покажет изменения.
3. Чтобы поделиться темой, запакуйте папку в .zip.
4. Отправьте .zip другому мастеру. Он установит тему в настройках Skald.

Полная инструкция: ${url}
`
    : `${name}: a translation of Skald.

language.json  the language's name, code and fonts
strings.json   the texts

1. Translate the values in strings.json. Do not change the keys. The keys are the Russian texts of the app.
2. Save the file. The console shows the change immediately. A text without a translation shows in English.
3. To share the translation, pack this folder into a .zip.
4. Send the .zip to the other GM. The GM installs it in the settings of Skald.

Full instructions: ${url}

Перевод Skald. strings.json содержит тексты пульта.

1. Переведите значения в strings.json. Не меняйте ключи. Ключи — это русские тексты программы.
2. Сохраните файл. Пульт сразу покажет изменения. Текст без перевода остаётся на английском.
3. Чтобы поделиться переводом, запакуйте папку в .zip.
4. Отправьте .zip другому мастеру. Он установит перевод в настройках Skald.

Полная инструкция: ${url}
`;
}
