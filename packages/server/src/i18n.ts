// The few words the server writes itself in its users' language: names of the first project and page and of
// downloaded files. Its error messages stay Russian: the console and the Foundry module translate them.
import { createI18n, langFromLocales, type Lang } from '@skald/shared';

const EN: Record<string, string> = {
  'Общее': 'General',
  'Главная': 'Main',
  'Проект': 'Project',
  'Страница': 'Page',
  'Пэд': 'Pad',
  'Плейлист': 'Playlist',
  'все-проекты': 'all-projects',
  'Skald — копия библиотеки {0}.json': 'Skald — library backup {0}.json',
};

/** The computer's language, for names made before anyone chose one (the first project, an empty name). */
export const systemLang: Lang = langFromLocales([Intl.DateTimeFormat().resolvedOptions().locale, process.env.LANG ?? '']);

/** The language a request asks for (`?lang=en`), else the computer's. */
export const askedLang = (query: unknown): Lang => {
  const v = (query as { lang?: unknown } | undefined)?.lang;
  return v === 'ru' || v === 'en' ? v : systemLang;
};

export const words = (lang: Lang) => createI18n(() => lang, EN).tr;
/** In the computer's language. */
export const tr = words(systemLang);
