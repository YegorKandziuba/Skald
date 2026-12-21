// Community themes and languages: the folders, their checks, installing and the files served to the consoles.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createI18n, EN_MESSAGES, pluralOrder } from '@skald/shared';
import { AddonStore, cssProblem, inside } from '../src/addons/store.ts';
import { ENGLISH } from '../src/addons/english.ts';
import { languageTemplate, themeTemplate } from '../src/addons/templates.ts';

let dir = '';
let store: AddonStore;
const b64 = (s: string) => Buffer.from(s).toString('base64');
const put = (rel: string, text: string) => {
  const file = path.join(dir, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'skald-addons-'));
  store = new AddonStore(dir);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('community themes and languages', () => {
  it('makes the folders with a note on what goes there, and starts a theme and a translation from the templates', () => {
    assert.ok(existsSync(path.join(dir, 'themes', 'README.txt')));
    assert.ok(existsSync(path.join(dir, 'languages', 'README.txt')));
    store.create('themes', 'night-tavern', 'Ночная таверна');
    store.create('languages', 'uk', 'Українська');
    const list = store.list();
    assert.deepEqual(list.themes.map((t) => [t.id, t.name, t.base, t.css, t.problems]), [['night-tavern', 'Ночная таверна', 'classic', 'theme.css', []]]);
    const uk = list.languages[0]!;
    assert.deepEqual([uk.id, uk.locale, uk.broken, uk.problems], ['uk', 'uk', false, []]);
    // The template is the English: nothing counts as translated yet but the texts that are the same in every language.
    assert.equal(uk.total, Object.keys(ENGLISH).length);
    assert.ok(uk.translated < uk.total / 20, `${uk.translated} of ${uk.total}`);
    assert.throws(() => store.create('themes', 'studio', 'x'), /встроенная тема/);
    assert.throws(() => store.create('languages', 'en', 'x'), /встроенный язык/);
    assert.throws(() => store.create('themes', 'night-tavern', 'x'), /уже есть/);
    assert.throws(() => store.create('themes', '../up', 'x'), /латинские буквы/);
  });

  it('checks a translation: the plural forms of its language, the gaps for values, texts the app no longer has', () => {
    const key = 'слой|слоя|слоёв';
    assert.ok(ENGLISH[key], 'the plural entry exists in the English');
    const hole = Object.keys(ENGLISH).find((k) => k.includes('{0}'))!;
    put('languages/uk/language.json', JSON.stringify({ name: 'Українська', englishName: 'Ukrainian', locale: 'uk', authors: 'Оксана' }));
    put('languages/uk/strings.json', JSON.stringify({
      'Готово': 'Готово',
      [key]: 'шар|шари|шарів|шару',
      [hole]: 'без значення',
      'Текст, которого нет': 'щось',
    }));
    const pack = store.language('uk')!;
    assert.deepEqual(pack.info.authors, ['Оксана']);
    assert.equal(pack.strings[hole], undefined, 'a translation that lost {0} is left out: the English shows');
    assert.equal(pack.strings[key], 'шар|шари|шарів|шару');
    assert.equal(pack.info.problems.length, 2, pack.info.problems.join('\n'));
    assert.match(pack.info.problems[0]!, /фигурных скобках.*1/);
    assert.match(pack.info.problems[1]!, /в этой версии Skald нет: 1/);
    // Ukrainian has one|few|many|other: three forms are one too few.
    assert.deepEqual(pluralOrder('uk'), ['one', 'few', 'many', 'other']);
    put('languages/uk/strings.json', JSON.stringify({ [key]: 'шар|шари|шарів' }));
    assert.match(store.language('uk')!.info.problems[0]!, /числом форм.*one\|few\|many\|other/);
    // In use: the language over the English, the right form for each number, the English where it has no text.
    const overlay = { locale: 'uk', strings: { [key]: 'шар|шари|шарів|шару' } };
    const { tr, plural } = createI18n(() => 'uk', { ...EN_MESSAGES, ...ENGLISH }, undefined, () => overlay);
    assert.deepEqual([1, 3, 5, 1.5].map((n) => plural(n, key)), ['шар', 'шари', 'шарів', 'шару']);
    assert.equal(tr('Не найдено'), 'Not found');
    // Foundry in "uk-UA" or "uk" finds it; a language the app does not have finds nothing.
    assert.equal(store.languageFor('uk-UA')?.info.id, 'uk');
    assert.equal(store.languageFor('de'), null);
  });

  it('checks a theme: known colours only, its own CSS without anything from the internet, fonts that are there', () => {
    put('themes/forest/theme.json', JSON.stringify({
      name: 'Лес', base: 'fantasy', colors: { bg: '#102010', deckA: 'oklch(70% 0.1 150)', panel: 'red; } body { x', glow: '#fff' },
      fonts: [{ family: 'Runa', src: 'fonts/runa.woff2' }, { family: 'Gone', src: 'fonts/gone.woff2' }, { src: '../../secret.woff2' }],
    }));
    put('themes/forest/fonts/runa.woff2', 'x');
    put('themes/forest/theme.css', 'body { background: url("images/moss.webp") }');
    let t = store.theme('forest')!;
    assert.equal(t.base, 'fantasy');
    assert.deepEqual(t.colors, { bg: '#102010', deckA: 'oklch(70% 0.1 150)' });
    assert.deepEqual(t.fonts.map((f) => f.family), ['Runa']);
    assert.equal(t.css, 'theme.css');
    assert.equal(t.problems.length, 4, t.problems.join('\n'));
    put('themes/forest/theme.css', 'body { background: url(https://tracker.example/p.gif) }');
    t = store.theme('forest')!;
    assert.equal(t.css, null, 'a theme that loads from the internet keeps its colours only');
    assert.ok(t.problems.some((p) => /из интернета/.test(p)), t.problems.join('\n'));
    assert.equal(cssProblem('@import "x.css";')?.includes('@import'), true);
    assert.equal(cssProblem('a { background: url(data:image/png;base64,AAAA) } b { background: url(img/a.png) }'), null);
    assert.equal(cssProblem('a { background: url(//evil.example/x) }')?.includes('интернета'), true);
  });

  it('installs a folder in one piece, refuses to overwrite unasked, leaves scripts out, never writes outside', () => {
    const files = [
      { path: 'theme.json', data: b64(JSON.stringify({ name: 'Дождь' })) },
      { path: 'theme.css', data: b64('body { color: red }') },
      { path: 'run.js', data: b64('alert(1)') },
    ];
    store.install('themes', 'rain', files, false);
    assert.deepEqual(store.theme('rain')!.problems, []);
    assert.ok(!existsSync(path.join(dir, 'themes', 'rain', 'run.js')), 'no scripts');
    assert.throws(() => store.install('themes', 'rain', files, false), /уже установлен/);
    store.install('themes', 'rain', [{ path: 'theme.json', data: b64(JSON.stringify({ name: 'Ливень' })) }], true);
    assert.equal(store.theme('rain')!.name, 'Ливень');
    assert.ok(!existsSync(path.join(dir, 'themes', 'rain', 'theme.css')), 'a new version replaces the old one whole');
    assert.throws(() => store.install('themes', 'evil', [{ path: 'theme.json', data: b64('{}') }, { path: '../../escape.css', data: b64('x') }], false), /Недопустимое имя/);
    assert.ok(!existsSync(path.join(dir, 'escape.css')));
    assert.ok(!existsSync(path.join(dir, 'themes', 'evil')), 'a refused install leaves nothing');
    assert.throws(() => store.install('languages', 'de', [{ path: 'strings.json', data: b64('{}') }], false), /не перевод/);
    assert.equal(inside(dir, 'C:/Windows/win.ini'), null);
    store.remove('themes', 'rain');
    assert.equal(store.theme('rain'), null);
    assert.equal(readFileSync(path.join(dir, 'themes', 'README.txt'), 'utf8').length > 0, true);
  });

  it('tells about a saved file at once', async () => {
    store.create('themes', 'live', 'Живая');
    const seen: string[] = [];
    store.close();
    store = new AddonStore(dir, (kind, id) => seen.push(`${kind}/${id}`));
    store.watch();
    await new Promise((r) => setTimeout(r, 100));
    writeFileSync(path.join(dir, 'themes', 'live', 'theme.css'), 'body { color: blue }');
    for (let i = 0; i < 40 && !seen.length; i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual([...new Set(seen)], ['themes/live']);
  });

  it('keeps the templates on GitHub the same as the ones the app makes', () => {
    const root = path.resolve(import.meta.dirname, '../../../templates');
    for (const [sub, files] of [['theme', themeTemplate('My theme')], ['language', languageTemplate('xx', 'My language')]] as const) {
      for (const [name, text] of Object.entries(files)) {
        assert.equal(readFileSync(path.join(root, sub, name), 'utf8'), text, `templates/${sub}/${name} is out of date: run npm run addons -- template`);
      }
    }
  });
});
