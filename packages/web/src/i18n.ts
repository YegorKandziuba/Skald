// The console's language: chosen in the settings for each device (like the theme), at first taken from the
// system's language. The page reloads on a change, so every label, including the ones made once when a
// module loads, comes out in the new language. "?lang=en" in the address picks and remembers it too.
// A community language (a folder of the app, see addons.ts) comes from the app before anything is drawn and lies
// over the English: what it lacks shows in English; if the app does not have it, the whole console is in English.
import { createElement, Fragment, type ReactNode } from 'react';
import { ADDON_ID, createI18n, EN_MESSAGES, langFromLocales, type Lang, type LanguagePack } from '@skald/shared';

const KEY = 'skald.lang';
const known = (v: string | null): v is Lang => !!v && (v === 'ru' || v === 'en' || ADDON_ID.test(v));

function stored(): Lang {
  const asked = new URLSearchParams(location.search).get('lang');
  if (known(asked)) {
    try { localStorage.setItem(KEY, asked); } catch { /* private mode */ }
    return asked;
  }
  try {
    const v = localStorage.getItem(KEY);
    if (known(v)) return v;
  } catch { /* private mode */ }
  return langFromLocales(navigator.languages?.length ? navigator.languages : [navigator.language]);
}

/** The language chosen on this device: "ru", "en" or the folder of a community language. */
export const lang: Lang = stored();

async function loadPack(id: string): Promise<LanguagePack | null> {
  try {
    const r = await fetch(`/api/addons/languages/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(4000) });
    return r.ok ? ((await r.json()) as LanguagePack) : null;
  } catch { return null; }
}

/** The community language in use (null: a built-in one, or the chosen one is gone and the console is in English). */
export const pack: LanguagePack | null = lang === 'ru' || lang === 'en' ? null : await loadPack(lang);
/** The language the texts are shown in. */
const shown: Lang = pack ? lang : lang === 'ru' ? 'ru' : 'en';
/** The language's code for the browser: numbers, plural forms, the page's lang attribute. */
export const locale = pack?.info.locale ?? shown;
document.documentElement.lang = locale;
document.documentElement.dir = pack?.info.dir ?? 'ltr';
// The desktop app speaks the same language in its tray menu and dialogs (absent in older app versions); it knows
// only the built-in ones, so a community language makes it speak English.
void window.desktop?.setLang?.(shown === 'ru' ? 'ru' : 'en');

const missing = new Set<string>();
// Only a console not in Russian downloads the English (a file of its own); it arrives before anything is drawn.
const EN = shown !== 'ru' ? (await import('./lang/en.ts')).EN : {};
const overlay = pack ? { locale: pack.info.locale, strings: pack.strings } : null;
const i18n = createI18n(() => shown, { ...EN_MESSAGES, ...EN }, import.meta.env.DEV && !pack
  ? (key) => { if (!missing.has(key)) { missing.add(key); console.warn('[i18n] no English for:', key); } }
  : undefined, () => overlay);

export const { tr, plural, translate } = i18n;

/** Switch the language on this device: the page reloads in it. */
export function setLang(next: Lang) {
  if (next === lang) return;
  try { localStorage.setItem(KEY, next); } catch { /* private mode: nothing to keep */ }
  const url = new URL(location.href);
  url.searchParams.delete('lang');
  location.replace(url);
}

/** A decimal number the way the language writes it (a comma in Russian). */
export const decimal = (v: number, digits: number) => (shown === 'ru' ? v.toFixed(digits).replace('.', ',')
  : pack ? new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false }).format(v)
  : v.toFixed(digits));

/** Like tr, for a sentence with markup in it: {0}, {1}… in the text become the given elements, in the order the
 *  language puts them. */
export function trx(text: string, ...parts: ReactNode[]): ReactNode {
  return tr(text).split(/(\{\d+\})/).map((piece, i) => {
    const at = /^\{(\d+)\}$/.exec(piece);
    return at ? createElement(Fragment, { key: i }, parts[Number(at[1])]) : piece;
  });
}
