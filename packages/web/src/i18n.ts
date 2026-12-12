// The console's language: chosen in the settings for each device (like the theme), at first taken from the
// system's language. The page reloads on a change, so every label, including the ones made once when a
// module loads, comes out in the new language. "?lang=en" in the address picks and remembers it too.
import { createElement, Fragment, type ReactNode } from 'react';
import { createI18n, EN_MESSAGES, langFromLocales, type Lang } from '@skald/shared';

const KEY = 'skald.lang';

function stored(): Lang {
  const asked = new URLSearchParams(location.search).get('lang');
  if (asked === 'ru' || asked === 'en') {
    try { localStorage.setItem(KEY, asked); } catch { /* private mode */ }
    return asked;
  }
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'ru' || v === 'en') return v;
  } catch { /* private mode */ }
  return langFromLocales(navigator.languages?.length ? navigator.languages : [navigator.language]);
}

export const lang: Lang = stored();
document.documentElement.lang = lang;
// The desktop app speaks the same language in its tray menu and dialogs (absent in older app versions).
void window.desktop?.setLang?.(lang);

const missing = new Set<string>();
// Only an English console downloads the English (a file of its own); it arrives before anything is drawn.
const EN = lang === 'en' ? (await import('./lang/en.ts')).EN : {};
const i18n = createI18n(() => lang, { ...EN_MESSAGES, ...EN }, import.meta.env.DEV
  ? (key) => { if (!missing.has(key)) { missing.add(key); console.warn('[i18n] no English for:', key); } }
  : undefined);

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
export const decimal = (v: number, digits: number) => (lang === 'ru' ? v.toFixed(digits).replace('.', ',') : v.toFixed(digits));

/** Like tr, for a sentence with markup in it: {0}, {1}… in the text become the given elements, in the order the
 *  language puts them. */
export function trx(text: string, ...parts: ReactNode[]): ReactNode {
  return tr(text).split(/(\{\d+\})/).map((piece, i) => {
    const at = /^\{(\d+)\}$/.exec(piece);
    return at ? createElement(Fragment, { key: i }, parts[Number(at[1])]) : piece;
  });
}
