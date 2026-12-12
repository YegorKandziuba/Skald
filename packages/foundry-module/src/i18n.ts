// The module speaks the language Foundry is set to on this client: Russian for a Russian Foundry, English for
// any other. Setting names come from lang/*.json (Foundry translates them itself); the panel and messages use
// the Russian text as the key, like the console. What the module reports to the console stays in Russian:
// the console translates it into its own language.
import { createI18n, EN_MESSAGES, langFromLocales, type Lang } from '@skald/shared';
import { EN } from './lang/en.ts';

export const lang = (): Lang => {
  const foundry = (game as { i18n?: { lang?: string } }).i18n?.lang;
  return langFromLocales(foundry ? [foundry] : [...navigator.languages]);
};

export const { tr, translate } = createI18n(lang, { ...EN_MESSAGES, ...EN });
