// The community's themes and languages: a folder each under <data>/themes and <data>/languages. Read on every ask
// (a few small files), checked with the problems put in words for the settings, installed from the console in one
// piece (a half-copied folder is never seen), and watched: a saved file reaches every console at once.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  ADDON_ID, BASE_THEMES, THEME_COLORS, pluralOrder,
  type AddonFile, type AddonFont, type AddonKind, type AddonList, type BaseTheme, type LanguageInfo, type LanguagePack, type ThemeColor, type ThemeInfo,
} from '@skald/shared';
import { ENGLISH } from './english.ts';
import { languageTemplate, themeTemplate } from './templates.ts';

export class AddonError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** Names the built-in ones keep. */
const TAKEN: Record<AddonKind, string[]> = { themes: ['classic', 'studio', 'fantasy', 'rift'], languages: ['ru', 'en'] };
const MANIFEST: Record<AddonKind, string> = { themes: 'theme.json', languages: 'language.json' };
const FONT_EXT = new Set(['.woff2', '.woff', '.ttf', '.otf']);
/** What a folder may hold: no scripts, no pages. */
export const ADDON_EXT = new Set(['.json', '.css', '.txt', '.md', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg', ...FONT_EXT]);
const MAX_FILE = 15 * 1024 * 1024;
const MAX_TOTAL = 40 * 1024 * 1024;
const MAX_FILES = 300;

const COLOR = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,24}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\([^;{}<>"'\\]{1,120}\))$/;
const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const placeholders = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join();

/** A path inside a folder, or null when it would lead out of it. */
export function inside(dir: string, rel: string): string | null {
  const clean = rel.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || clean.startsWith('/') || /^[a-zA-Z]:/.test(clean) || clean.split('/').some((p) => p === '..' || p === '')) return null;
  const full = path.resolve(dir, clean);
  return full.startsWith(path.resolve(dir) + path.sep) ? full : null;
}

function walk(dir: string, rel = ''): { rel: string; mtime: number }[] {
  const out: { rel: string; mtime: number }[] = [];
  for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r));
    else if (e.isFile()) out.push({ rel: r, mtime: statSync(path.join(dir, r)).mtimeMs });
  }
  return out;
}

function readJson(file: string): { value: Record<string, unknown> | null; problem: string | null } {
  if (!existsSync(file)) return { value: null, problem: `Нет файла ${path.basename(file)}` };
  try {
    const v = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) return { value: v as Record<string, unknown>, problem: null };
    return { value: null, problem: `${path.basename(file)}: внутри должен быть объект { … }` };
  } catch (err) {
    return { value: null, problem: `${path.basename(file)}: ошибка в записи JSON (${(err as Error).message})` };
  }
}

function authors(v: unknown): string[] {
  if (typeof v === 'string') return v.trim() ? [v.trim().slice(0, 80)] : [];
  return Array.isArray(v) ? v.map((a) => str(a, 80)).filter((a): a is string => !!a).slice(0, 12) : [];
}

function fonts(dir: string, v: unknown, needFamily: boolean, problems: string[]): AddonFont[] {
  if (!Array.isArray(v)) return [];
  const out: AddonFont[] = [];
  for (const f of v.slice(0, 24)) {
    const src = str((f as AddonFont | null)?.src, 200);
    const file = src ? inside(dir, src) : null;
    if (!src || !file || !FONT_EXT.has(path.extname(src).toLowerCase()) || !existsSync(file)) {
      problems.push(`Шрифт не найден: ${src ?? '?'}`);
      continue;
    }
    const family = str((f as AddonFont).family, 60);
    if (needFamily && !family) { problems.push(`У шрифта ${src} нет названия (family)`); continue; }
    const font: AddonFont = { src: src.replace(/\\/g, '/') };
    if (family) font.family = family.replace(/["\\;{}<>]/g, '');
    const weight = str((f as AddonFont).weight, 20);
    if (weight && /^[0-9 ]+$|^(normal|bold)$/.test(weight)) font.weight = weight;
    const style = str((f as AddonFont).style, 20);
    if (style === 'normal' || style === 'italic') font.style = style;
    const range = str((f as AddonFont).unicodeRange, 400);
    if (range && /^[uU+0-9a-fA-F?,\s-]+$/.test(range)) font.unicodeRange = range;
    out.push(font);
  }
  return out;
}

/** CSS that loads nothing from the internet: only files of its own folder and data: addresses. */
export function cssProblem(text: string): string | null {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, ''); // what comments say is not loaded
  if (/@import\b/i.test(css)) return 'theme.css: уберите @import. Все стили должны быть в одном файле';
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) {
    const u = m[2]!.trim();
    if (/^data:/i.test(u)) continue;
    if (u.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(u)) return `theme.css: уберите файлы из интернета (${u.slice(0, 60)}). Положите их в папку темы`;
  }
  return null;
}

export class AddonStore {
  readonly dirs: Record<AddonKind, string>;
  #watchers: FSWatcher[] = [];
  #timers = new Map<string, NodeJS.Timeout>();

  constructor(dataDir: string, private readonly onChange: (kind: AddonKind, id: string | null) => void = () => {}) {
    this.dirs = { themes: path.join(dataDir, 'themes'), languages: path.join(dataDir, 'languages') };
    for (const kind of ['themes', 'languages'] as const) {
      mkdirSync(this.dirs[kind], { recursive: true });
      const readme = path.join(this.dirs[kind], 'README.txt');
      if (!existsSync(readme)) writeFileSync(readme, kind === 'themes' ? THEMES_README : LANGUAGES_README);
    }
  }

  /** Watch the folders: a saved file reaches the consoles (and the Foundry module) at once. */
  watch() {
    for (const kind of ['themes', 'languages'] as const) {
      try {
        const w = watch(this.dirs[kind], { recursive: true }, (_e, name) => {
          const first = String(name ?? '').split(/[\\/]/)[0] ?? '';
          if (first.startsWith('.') || first === 'README.txt') return;
          const id = ADDON_ID.test(first) ? first : null;
          const key = `${kind}/${id}`;
          clearTimeout(this.#timers.get(key));
          this.#timers.set(key, setTimeout(() => { this.#timers.delete(key); this.onChange(kind, id); }, 250));
        });
        w.on('error', () => w.close());
        this.#watchers.push(w);
      } catch { /* no watching on this system: a change shows after the console reloads */ }
    }
  }

  close() {
    for (const w of this.#watchers) w.close();
    this.#watchers = [];
    for (const t of this.#timers.values()) clearTimeout(t);
    this.#timers.clear();
  }

  #ids(kind: AddonKind): string[] {
    return readdirSync(this.dirs[kind], { withFileTypes: true }).filter((e) => e.isDirectory() && ADDON_ID.test(e.name)).map((e) => e.name).sort();
  }

  list(): AddonList {
    return {
      dirs: this.dirs,
      themes: this.#ids('themes').map((id) => this.theme(id)).filter((t): t is ThemeInfo => !!t),
      languages: this.#ids('languages').map((id) => this.language(id)?.info).filter((l): l is LanguageInfo => !!l),
    };
  }

  /** The folder's path, or null when there is no such one. */
  folder(kind: AddonKind, id: string): string | null {
    if (!ADDON_ID.test(id)) return null;
    const dir = path.join(this.dirs[kind], id);
    return existsSync(dir) && statSync(dir).isDirectory() ? dir : null;
  }

  /** A theme by its folder's name (at: a folder elsewhere, for the check script). */
  theme(id: string, at?: string): ThemeInfo | null {
    const dir = at ?? this.folder('themes', id);
    if (!dir) return null;
    const problems: string[] = [];
    const { value: j, problem } = readJson(path.join(dir, 'theme.json'));
    if (problem) problems.push(problem);
    if (TAKEN.themes.includes(id)) problems.push(`Встроенная тема уже имеет название «${id}». Переименуйте папку`);
    const base = (BASE_THEMES as readonly string[]).includes(String(j?.base)) ? (j!.base as BaseTheme) : 'classic';
    if (j?.base !== undefined && base !== j.base) problems.push(`Неизвестная основа «${String(j.base)}»: взята classic`);
    const colors: Partial<Record<ThemeColor, string>> = {};
    const given = j?.colors && typeof j.colors === 'object' ? (j.colors as Record<string, unknown>) : {};
    for (const [k, v] of Object.entries(given)) {
      if (!(k in THEME_COLORS)) { problems.push(`Неизвестный цвет «${k}»`); continue; }
      const c = str(v, 140);
      if (c && COLOR.test(c)) colors[k as ThemeColor] = c;
      else problems.push(`Цвет ${k}: «${String(v)}» — не цвет`);
    }
    let css: string | null = null;
    const cssName = j?.css === undefined ? (existsSync(path.join(dir, 'theme.css')) ? 'theme.css' : null) : str(j.css, 120);
    if (cssName) {
      const file = inside(dir, cssName);
      if (!file || path.extname(cssName).toLowerCase() !== '.css' || !existsSync(file)) problems.push(`Нет файла ${cssName}`);
      else {
        const bad = cssProblem(readFileSync(file, 'utf8'));
        if (bad) problems.push(bad);
        else css = cssName.replace(/\\/g, '/');
      }
    }
    return {
      id, name: str(j?.name, 60) ?? id, authors: authors(j?.authors), version: str(j?.version, 20) ?? '',
      broken: !j || TAKEN.themes.includes(id), problems, stamp: this.#stamp(dir),
      base, hint: str(j?.hint, 160) ?? '', colors, fonts: fonts(dir, j?.fonts, true, problems), css,
    };
  }

  language(id: string, at?: string): LanguagePack | null {
    const dir = at ?? this.folder('languages', id);
    if (!dir) return null;
    const problems: string[] = [];
    const { value: j, problem } = readJson(path.join(dir, 'language.json'));
    if (problem) problems.push(problem);
    if (TAKEN.languages.includes(id)) problems.push(`Встроенные языки имеют коды ru и en. Переименуйте папку`);
    let locale = str(j?.locale, 35) ?? id;
    try { locale = Intl.getCanonicalLocales(locale)[0] ?? id; } catch {
      problems.push(`Код языка «${locale}» не распознан: формы чисел будут как в английском`);
      locale = 'en';
    }
    const { value: raw, problem: noStrings } = readJson(path.join(dir, 'strings.json'));
    if (noStrings) problems.push(noStrings);
    const strings: Record<string, string> = {};
    const order = pluralOrder(locale);
    let translated = 0;
    let unknown = 0;
    const badHoles: string[] = [];
    const badForms: string[] = [];
    for (const [key, value] of Object.entries(raw ?? {})) {
      if (typeof value !== 'string' || !value.trim()) continue;
      const english = ENGLISH[key];
      if (english === undefined) { unknown++; continue; }
      if (placeholders(key) !== placeholders(value)) { badHoles.push(key); continue; }
      // still the English of the template: not translated yet, so not wrong either
      if (key.includes('|') && english.includes('|') && value !== english && value.split('|').length !== order.length) badForms.push(key);
      strings[key] = value;
      if (value !== english || english === key) translated++;
    }
    const sample = (keys: string[]) => keys.slice(0, 3).map((k) => `«${k.length > 50 ? `${k.slice(0, 50)}…` : k}»`).join(', ');
    if (badHoles.length) problems.push(`Строк, где числа в фигурных скобках не совпадают с оригиналом: ${badHoles.length} (пока показаны на английском): ${sample(badHoles)}`);
    if (badForms.length) problems.push(`Строк с числом форм не как в языке (${order.join('|')}): ${badForms.length}: ${sample(badForms)}`);
    if (unknown) problems.push(`Строк, которых в этой версии Skald нет: ${unknown} (не мешают)`);
    const dir2 = j?.direction === 'rtl' ? 'rtl' : 'ltr';
    const info: LanguageInfo = {
      id, name: str(j?.name, 60) ?? id, authors: authors(j?.authors), version: str(j?.version, 20) ?? '',
      broken: !j || TAKEN.languages.includes(id), problems, stamp: this.#stamp(dir),
      locale, englishName: str(j?.englishName, 60) ?? '', dir: dir2, fonts: fonts(dir, j?.fonts, false, problems),
      translated, total: Object.keys(ENGLISH).length,
    };
    return { info, strings };
  }

  /** The community language for a code Foundry or a browser gives ("uk", "pt-BR"): exact first, then by the language alone. */
  languageFor(code: string): LanguagePack | null {
    const want = code.toLowerCase();
    const all = this.#ids('languages').map((id) => this.language(id)).filter((p): p is LanguagePack => !!p && !p.info.broken);
    return all.find((p) => p.info.id === want || p.info.locale.toLowerCase() === want)
      ?? all.find((p) => p.info.locale.toLowerCase().split('-')[0] === want.split('-')[0])
      ?? null;
  }

  #stamp(dir: string) {
    try { return Math.round(Math.max(0, ...walk(dir).map((f) => f.mtime))); } catch { return 0; }
  }

  #checkId(kind: AddonKind, id: string) {
    if (!ADDON_ID.test(id)) throw new AddonError('Название папки: латинские буквы, цифры и дефис, до 40 знаков');
    if (TAKEN[kind].includes(id)) throw new AddonError(kind === 'themes' ? `«${id}» — встроенная тема. Выберите другое название` : `«${id}» — встроенный язык. Выберите другой код`);
  }

  /** A new folder from the template. */
  create(kind: AddonKind, id: string, name: string): string {
    this.#checkId(kind, id);
    const dir = path.join(this.dirs[kind], id);
    if (existsSync(dir)) throw new AddonError(`Папка «${id}» уже есть`, 409);
    const files = kind === 'themes' ? themeTemplate(name) : languageTemplate(id, name);
    mkdirSync(dir, { recursive: true });
    for (const [rel, text] of Object.entries(files)) writeFileSync(path.join(dir, rel), text);
    return dir;
  }

  /** A folder sent from the console (a .zip or a folder the user chose), put in place in one step. */
  install(kind: AddonKind, id: string, files: AddonFile[], replace: boolean): void {
    this.#checkId(kind, id);
    if (!files.length || files.length > MAX_FILES) throw new AddonError(`В папке должно быть от 1 до ${MAX_FILES} файлов`);
    if (!files.some((f) => f.path === MANIFEST[kind])) throw new AddonError(kind === 'themes' ? 'Нет файла theme.json: это не тема Skald' : 'Нет файла language.json: это не перевод Skald');
    const target = path.join(this.dirs[kind], id);
    if (existsSync(target) && !replace) throw new AddonError(`«${id}» уже установлен`, 409);
    const tmp = path.join(this.dirs[kind], `.incoming-${id}-${randomBytes(4).toString('hex')}`);
    let total = 0;
    try {
      for (const f of files) {
        const ext = path.extname(f.path).toLowerCase();
        if (!ADDON_EXT.has(ext)) continue; // scripts and the like are left out, the rest goes on
        const full = inside(tmp, f.path);
        if (!full) throw new AddonError(`Недопустимое имя файла: ${f.path}`);
        const data = Buffer.from(f.data, 'base64');
        total += data.length;
        if (data.length > MAX_FILE || total > MAX_TOTAL) throw new AddonError('Слишком большие файлы: до 15 МБ каждый и 40 МБ всего');
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(full, data);
      }
      const old = existsSync(target) ? `${tmp}-old` : null;
      if (old) renameSync(target, old);
      renameSync(tmp, target);
      if (old) rmSync(old, { recursive: true, force: true });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  remove(kind: AddonKind, id: string) {
    const dir = this.folder(kind, id);
    if (!dir) throw new AddonError('Такой папки нет', 404);
    rmSync(dir, { recursive: true, force: true });
  }
}

const THEMES_README = `Themes for Skald / Темы для Skald

Each folder here is a theme: theme.json (name, base theme, colours) and theme.css (its own styles).
Install a theme from a .zip in Skald's settings, or put its folder here. A new one: Settings → Appearance →
Create a theme. Guide: https://github.com/YegorKandziuba/Skald/blob/main/docs/themes.md

Каждая папка здесь — тема. Установить: в настройках Skald из .zip, или положите папку сюда.
Своя тема: Настройки → Внешний вид → Создать тему.
`;

const LANGUAGES_README = `Languages for Skald / Языки для Skald

Each folder here is a translation: language.json (name, code, fonts) and strings.json (the texts).
Install one from a .zip in Skald's settings, or put its folder here. A new one: Settings → Language →
Create a translation. Guide: https://github.com/YegorKandziuba/Skald/blob/main/docs/languages.md

Каждая папка здесь — перевод. Установить: в настройках Skald из .zip, или положите папку сюда.
Свой перевод: Настройки → Язык → Создать перевод.
`;
