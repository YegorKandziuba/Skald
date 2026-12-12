// Languages: the Russian text in the code is the key, a dictionary gives the English. These tests check the
// mechanism and that every text the console, the Foundry module and the desktop app show has an English entry,
// so a new label without a translation fails here instead of showing up in Russian.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createI18n, EN_MESSAGES, langFromLocales, type Lang } from '@skald/shared';
import { EN as WEB } from '../../web/src/lang/en.ts';
import { EN as MODULE } from '../../foundry-module/src/lang/en.ts';
import { EN as DESKTOP } from '../../desktop/src/lang.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

describe('i18n', () => {
  const dict = {
    'Готово': 'Done',
    'Подходит треков: {0}': 'Matching tracks: {0}',
    'трек|трека|треков': 'track|tracks',
    'Дека {0} пуста: загрузите в неё трек': 'Deck {0} is empty: load a track onto it',
    'не удалось запустить {0}: {1}': 'couldn’t start {0}: {1}',
    'файл не загрузился: {0}': 'the file failed to load: {0}',
  };
  let lang: Lang = 'en';
  const missing: string[] = [];
  const { tr, plural, translate } = createI18n(() => lang, dict, (k) => missing.push(k));

  it('gives the English, fills values back in and falls back to the Russian', () => {
    lang = 'en';
    assert.equal(tr('Готово'), 'Done');
    const n = 7;
    assert.equal(tr`Подходит треков: ${n}`, 'Matching tracks: 7');
    assert.equal(tr('Нет такого'), 'Нет такого');
    assert.deepEqual(missing, ['Нет такого']);
    lang = 'ru';
    assert.equal(tr`Подходит треков: ${n}`, 'Подходит треков: 7');
  });

  it('picks the plural form for each language', () => {
    lang = 'ru';
    assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25, 111].map((n) => plural(n, 'трек|трека|треков')), ['трек', 'трека', 'треков', 'треков', 'треков', 'трек', 'трека', 'треков', 'треков']);
    lang = 'en';
    assert.deepEqual([0, 1, 2, 21].map((n) => plural(n, 'трек|трека|треков')), ['tracks', 'track', 'tracks', 'tracks']);
  });

  it('translates finished messages from the server, the values in them included', () => {
    lang = 'en';
    assert.equal(translate('Дека B пуста: загрузите в неё трек'), 'Deck B is empty: load a track onto it');
    assert.equal(translate('не удалось запустить x.ogg: файл не загрузился: /a/x.ogg'), 'couldn’t start x.ogg: the file failed to load: /a/x.ogg');
    assert.equal(translate('Что-то новое'), 'Что-то новое');
    lang = 'ru';
    assert.equal(translate('Дека B пуста: загрузите в неё трек'), 'Дека B пуста: загрузите в неё трек');
  });

  it('starts in Russian on a Russian-speaking system and in English elsewhere', () => {
    assert.equal(langFromLocales(['ru-RU']), 'ru');
    assert.equal(langFromLocales(['uk']), 'ru');
    assert.equal(langFromLocales(['en-US', 'de']), 'en');
    assert.equal(langFromLocales([]), 'en');
  });
});

// ---------------------------------------------------------------- the dictionaries are complete

/** Every key the sources use: tr('…'), trx('…'), tr`…`, plural(n, '…'). */
function keysOf(files: string[]): Map<string, string> {
  const require = createRequire(path.join(root, 'package.json'));
  const { parseSync } = require('rolldown/experimental') as { parseSync: (file: string, src: string, o: { lang: string }) => { program: unknown } };
  const keys = new Map<string, string>();
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    const at = (pos: number) => `${path.basename(file)}:${src.slice(0, pos).split('\n').length}`;
    const visit = (n: any): void => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(visit); return; }
      if (n.type === 'CallExpression' && n.callee?.type === 'Identifier') {
        const [a0, a1] = n.arguments;
        if ((n.callee.name === 'tr' || n.callee.name === 'trx') && a0?.type === 'Literal' && typeof a0.value === 'string') keys.set(a0.value, at(n.start));
        if (n.callee.name === 'plural' && a1?.type === 'Literal' && typeof a1.value === 'string') keys.set(a1.value, at(n.start));
      }
      if (n.type === 'TaggedTemplateExpression' && n.tag?.type === 'Identifier' && n.tag.name === 'tr') {
        const parts: string[] = n.quasi.quasis.map((q: any) => q.value.cooked ?? q.value.raw);
        keys.set(parts.reduce((acc, p, i) => (i === 0 ? p : `${acc}{${i - 1}}${p}`), ''), at(n.start));
      }
      for (const k of Object.keys(n)) if (k !== 'start' && k !== 'end' && typeof n[k] === 'object') visit(n[k]);
    };
    visit(parseSync(file, src, { lang: file.endsWith('.tsx') ? 'tsx' : 'ts' }).program);
  }
  return keys;
}

const sources = (dir: string): string[] => readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && /\.tsx?$/.test(e.name) && !e.parentPath.includes(`${path.sep}lang`))
  .map((e) => path.join(e.parentPath, e.name));

const placeholders = (s: string) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join();

function checkComplete(name: string, used: Map<string, string>, dict: Record<string, string>) {
  const missing = [...used].filter(([k]) => dict[k] === undefined).map(([k, at]) => `${at}  ${k}`);
  assert.deepEqual(missing, [], `${name}: no English for`);
  const broken = Object.entries(dict).filter(([k, v]) => placeholders(k) !== placeholders(v) || k.includes('|') !== v.includes('|') || /[А-Яа-яЁё]/.test(v.replace(/«[^»]*»|“[^”]*”/g, '')));
  assert.deepEqual(broken, [], `${name}: entries whose values do not match their keys`);
}

describe('dictionaries', () => {
  it('the console has English for all its texts', () => {
    checkComplete('console', keysOf(sources('packages/web/src')), { ...EN_MESSAGES, ...WEB });
  });
  it('the Foundry module has English for its panel and messages', () => {
    checkComplete('module', keysOf(sources('packages/foundry-module/src')), { ...EN_MESSAGES, ...MODULE });
    const langs = ['en', 'ru'].map((l) => JSON.parse(readFileSync(path.join(root, `packages/foundry-module/static/lang/${l}.json`), 'utf8')) as { SKALD: Record<string, string> });
    assert.deepEqual(Object.keys(langs[0]!.SKALD).sort(), Object.keys(langs[1]!.SKALD).sort());
  });
  it('the desktop app has English for its tray menu and dialogs', () => {
    checkComplete('desktop', keysOf([path.join(root, 'packages/desktop/src/main.ts')]), DESKTOP);
  });
  it('the server’s messages have English', () => {
    checkComplete('server', new Map(), EN_MESSAGES);
  });
});
