// Languages. The Russian text stays in the code as it is and is itself the key: a dictionary gives the
// English for it. A missing entry falls back to the Russian, so nothing is ever blank.
//
//   tr('Готово')                    → "Done"
//   tr`Подходит треков: ${n}`       → the key is "Подходит треков: {0}", the value is filled back in
//   plural(n, 'трек|трека|треков')  → the right form for n; the dictionary keeps "track|tracks"
//   translate(text)                 → for finished text from elsewhere (the server): exact entries first,
//                                     then entries with {0}… as patterns
//
// A language made by the community (a folder of the app, see addons.ts) lies over the English: what it lacks
// shows in English. Its plural entries list the forms of its own language ("one|few|many|other" for Ukrainian).
import { pluralOrder } from './addons.ts';

/** "ru" and "en" are built in; any other is the folder of a community language ("uk", "pt-br"). */
export type Lang = 'ru' | 'en' | (string & {});

/** The choice in the settings; each language is named in itself. */
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'ru', label: 'Русский' },
  { id: 'en', label: 'English' },
];

export type Dict = Record<string, string>;

/** The language to start with when none was chosen: Russian for a Russian-speaking system, English otherwise. */
export function langFromLocales(locales: readonly string[]): Lang {
  return locales.some((l) => /^(ru|uk|be|kk)\b/i.test(l)) ? 'ru' : 'en';
}

const fill = (s: string, values: readonly unknown[]) => s.replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < values.length ? String(values[Number(i)]) : m));

export interface I18n {
  /** The text in the current language. As a tag on a template, the values are put back in their places. */
  tr: (text: string | TemplateStringsArray, ...values: unknown[]) => string;
  /** The form of the word for `n`: `forms` are the Russian one|few|many, the English entry is one|other. */
  plural: (n: number, forms: string) => string;
  /** Text that arrives finished (from the server): exact entries, then entries with {0}… taken as patterns. */
  translate: (text: string) => string;
  lang: () => Lang;
}

/** A community language over the English: its code for the plural rules and its texts. */
export interface Overlay { locale: string; strings: Dict }

export function createI18n(getLang: () => Lang, dict: Dict, onMissing?: (key: string) => void, overlay: () => Overlay | null = () => null): I18n {
  const look = (key: string) => {
    if (getLang() === 'ru') return key;
    const own = overlay()?.strings[key];
    if (own) return own;
    const v = dict[key];
    if (v === undefined) { onMissing?.(key); return key; }
    return v;
  };
  const tr: I18n['tr'] = (text, ...values) => {
    if (typeof text === 'string') return fill(look(text), values);
    const key = text.reduce((acc, part, i) => (i === 0 ? part : `${acc}{${i - 1}}${part}`), '');
    return fill(look(key), values);
  };
  const ru = new Intl.PluralRules('ru');
  const en = new Intl.PluralRules('en');
  const plural: I18n['plural'] = (n, forms) => {
    if (getLang() === 'ru') {
      const [one = '', few = one, many = few] = forms.split('|');
      const r = ru.select(n);
      return r === 'one' ? one : r === 'few' ? few : many;
    }
    const o = overlay();
    const own = o?.strings[forms];
    if (o && own) {
      const list = own.split('|');
      const at = pluralOrder(o.locale).indexOf(new Intl.PluralRules(o.locale).select(n));
      return list[Math.min(Math.max(at, 0), list.length - 1)] ?? '';
    }
    const [one = '', other = one] = look(forms).split('|');
    return en.select(n) === 'one' ? one : other;
  };
  let patterns: [RegExp, string][] | null = null;
  let patternsFor: Overlay | null = null;
  const translate: I18n['translate'] = (text) => {
    if (getLang() === 'ru' || !text) return text;
    const o = overlay();
    if (o?.strings[text]) return o.strings[text];
    if (dict[text] !== undefined) return dict[text];
    if (patternsFor !== o) { patterns = null; patternsFor = o; }
    patterns ??= Object.entries({ ...dict, ...Object.fromEntries(Object.entries(o?.strings ?? {}).filter(([, v]) => v)) }).filter(([k]) => /\{\d+\}/.test(k)).map(([k, v]) => {
      const src = k.split(/(\{\d+\})/).map((p) => (/^\{\d+\}$/.test(p) ? '([\\s\\S]+?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
      return [new RegExp(`^${src}$`), v];
    });
    for (const [re, v] of patterns) {
      const m = re.exec(text);
      // what fills the gaps may be a known message too (a reason inside a reason)
      if (m) return fill(v, m.slice(1).map((part) => translate(part)));
    }
    return text;
  };
  return { tr, plural, translate, lang: getLang };
}
