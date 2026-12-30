// Themes and languages made by the community: folders next to the library ("themes", "languages"), put there by
// hand or from the console's settings (a .zip or a folder). The app reads them, checks them and serves them to every
// console; a change in a folder reaches the open consoles at once, so whoever makes one sees each edit live.

export type AddonKind = 'themes' | 'languages';
export const ADDON_KINDS: readonly AddonKind[] = ['themes', 'languages'];

/** A folder name: small Latin letters, digits and dashes ("uk", "pt-br", "night-tavern"). */
export const ADDON_ID = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** A font that comes with a theme or a language: a file in the folder. */
export interface AddonFont {
  /** The face's name in the theme's CSS (a language's fonts all go under one name and need none). */
  family?: string;
  /** The path inside the folder: "fonts/Name.woff2". */
  src: string;
  weight?: string;
  style?: string;
  /** Only these characters are drawn with it ("U+0400-04FF"); absent: all of them. */
  unicodeRange?: string;
}

/** The base themes a community theme is drawn over: the console's layout and controls come from them. */
export type BaseTheme = 'classic' | 'studio' | 'fantasy' | 'rift';
export const BASE_THEMES: readonly BaseTheme[] = ['classic', 'studio', 'fantasy', 'rift'];

/** The colours a theme may give in theme.json, and the CSS variables they set. */
export const THEME_COLORS = {
  bg: '--color-bg', panel: '--color-panel', panel2: '--color-panel-2', line: '--color-line',
  ink: '--color-ink', ink2: '--color-ink-2', ink3: '--color-ink-3',
  music: '--color-music', ambience: '--color-ambience', sfx: '--color-sfx',
  deckA: '--color-deck-a', deckB: '--color-deck-b',
  ok: '--color-ok', warn: '--color-warn', err: '--color-err',
} as const;
export type ThemeColor = keyof typeof THEME_COLORS;

interface AddonInfo {
  /** The folder's name. */
  id: string;
  name: string;
  authors: string[];
  version: string;
  /** The folder cannot be used (no readable theme.json / language.json, a taken name): listed, not offered. */
  broken: boolean;
  /** What is wrong in the folder, in the words of the console (shown under it in the settings). */
  problems: string[];
  /** Changes when a file of it changes: the console asks for its files anew. */
  stamp: number;
}

export interface ThemeInfo extends AddonInfo {
  base: BaseTheme;
  hint: string;
  colors: Partial<Record<ThemeColor, string>>;
  fonts: AddonFont[];
  /** The theme's own CSS file (absent, or refused for loading things from the internet: colours only). */
  css: string | null;
}

export interface LanguageInfo extends AddonInfo {
  /** The language's code for the browser (plural forms, numbers): "uk", "pt-BR". */
  locale: string;
  /** The name in English, under the name in the language itself. */
  englishName: string;
  dir: 'ltr' | 'rtl';
  fonts: AddonFont[];
  /** Texts translated, of all the app has. */
  translated: number;
  total: number;
}

export interface LanguagePack {
  info: LanguageInfo;
  /** The Russian text in the code → the translation. What is missing shows in English. */
  strings: Record<string, string>;
}

export interface AddonList {
  /** Where the folders are on the computer the app runs on. */
  dirs: Record<AddonKind, string>;
  themes: ThemeInfo[];
  languages: LanguageInfo[];
}

/** One file of an add-on being installed from the console. */
export interface AddonFile {
  path: string;
  /** The contents in base64. */
  data: string;
}

/** The plural categories of a language in the order their forms are written: "one|few|many" for Russian. */
export function pluralOrder(locale: string): Intl.LDMLPluralRule[] {
  const ORDER: Intl.LDMLPluralRule[] = ['zero', 'one', 'two', 'few', 'many', 'other'];
  let have: Intl.LDMLPluralRule[];
  try { have = new Intl.PluralRules(locale).resolvedOptions().pluralCategories; } catch { have = ['one', 'other']; }
  return ORDER.filter((c) => have.includes(c));
}
