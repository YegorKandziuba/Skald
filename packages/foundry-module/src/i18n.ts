// The module speaks the language Foundry is set to on this client: Russian for a Russian Foundry, English for
// any other. Setting names come from lang/*.json (Foundry translates them itself); the panel and messages use
// the Russian text as the key, like the console. What the module reports to the console stays in Russian:
// the console translates it into its own language.
// Foundry in another language: once the app is connected, the module asks it for a community translation of that
// code (a folder of the app); it then lies over the English, and what it lacks shows in English.
import { createI18n, EN_MESSAGES, langFromLocales, type Lang, type LanguagePack, type Overlay } from '@skald/shared';
import { EN } from './lang/en.ts';

/** The language Foundry is set to on this client ("de", "pt-BR"…). */
export const foundryLang = (): string => (game as { i18n?: { lang?: string } }).i18n?.lang ?? navigator.language;

export const lang = (): Lang => langFromLocales([foundryLang()]);

let overlay: Overlay | null = null;

/** The app's community translation for Foundry's language came (null: it has none). True when the words changed. */
export function takeLanguagePack(pack: LanguagePack | null): boolean {
  const next = pack && lang() !== 'ru' ? { locale: pack.info.locale, strings: pack.strings } : null;
  const changed = JSON.stringify(next) !== JSON.stringify(overlay);
  overlay = next;
  return changed;
}

/** Whether to ask the app for a translation: Foundry is in neither Russian nor English. */
export const wantsPack = () => !/^(ru|en)\b/i.test(foundryLang());

export const { tr, translate, plural } = createI18n(lang, { ...EN_MESSAGES, ...EN }, undefined, () => overlay);
