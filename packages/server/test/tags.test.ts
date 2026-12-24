// Tags: which tracks a choice lets through (wanted and unwanted tags, all of them or any), the categories tags are
// sorted into, and the pool pads that follow a tag when it is renamed or deleted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { tagRulesLabel, tagsFit, type PoolPadConfig, type TagRules } from '@skald/shared';
import { BoardRepo } from '../src/board/repo.ts';
import type { LibraryRepo } from '../src/library/repo.ts';
import { hsvToRgb, onDark, parseColor, rgbToHsv, toHex, toRgb } from '../../web/src/color.ts';
import { leadingEmoji, plainName, withEmoji } from '../../web/src/emojiName.ts';
import { indexEmoji, searchEmoji, type EmojiRow } from '../../web/src/emojiSearch.ts';
import { addTrack, playbackFor, tempDb, type TestDb } from './helpers.ts';

let t: TestDb;
let repo: LibraryRepo;
beforeEach(() => { t = tempDb(); ({ repo } = playbackFor(t.db)); });
afterEach(() => t.close());

describe('choosing tracks by tags', () => {
  const LIBRARY: Record<string, string[]> = {
    battle: ['Бой', 'Эпик'], song: ['Бой', 'Эпик', 'Песня'], tavern: ['Таверна', 'Веселье'], sad: ['Меланхолия'], bare: [],
  };
  const CASES: [string, TagRules, string[]][] = [
    ['nothing chosen: every track', { tags: [] }, ['bare', 'battle', 'sad', 'song', 'tavern']],
    ['strict is the default', { tags: ['Бой', 'Эпик'] }, ['battle', 'song']],
    ['strict needs every tag', { tags: ['Бой', 'Веселье'], match: 'all' }, []],
    ['loose needs one of them', { tags: ['Бой', 'Веселье'], match: 'any' }, ['battle', 'song', 'tavern']],
    ['an unwanted tag throws a track out of a strict choice', { tags: ['Бой'], not: ['Песня'] }, ['battle']],
    ['and out of a loose one', { tags: ['Бой', 'Таверна'], not: ['Песня'], match: 'any' }, ['battle', 'tavern']],
    ['one unwanted tag of several is enough', { tags: [], not: ['Песня', 'Меланхолия'] }, ['bare', 'battle', 'tavern']],
    ['a tag that does not exist', { tags: ['Нет такого'] }, []],
    ['an unwanted tag that does not exist changes nothing', { tags: ['Таверна'], not: ['Нет такого'] }, ['tavern']],
  ];

  it('gives the same tracks on the console and on the server', () => {
    for (const [id, tags] of Object.entries(LIBRARY)) {
      addTrack(t.db, { id });
      if (tags.length) repo.batch({ ids: [id], addTags: tags });
    }
    for (const [name, rules, want] of CASES) {
      assert.deepEqual(repo.list(rules).map((x) => x.id).sort(), want, `server: ${name}`);
      assert.deepEqual(Object.keys(LIBRARY).filter((id) => tagsFit(LIBRARY[id]!, rules)).sort(), want, `console: ${name}`);
    }
  });

  it('writes the choice in one line', () => {
    assert.equal(tagRulesLabel({ tags: ['Бой', 'Эпик'], not: ['Песня'] }), 'Бой + Эпик − Песня');
    assert.equal(tagRulesLabel({ tags: ['Бой', 'Босс'], match: 'any' }), 'Бой / Босс');
    assert.equal(tagRulesLabel({ tags: [], not: ['Песня', 'Рок'] }), '− Песня − Рок');
    assert.equal(tagRulesLabel({ tags: [] }), '');
  });
});

describe('names and colours typed by the user', () => {
  it('reads a colour as a code or as numbers, and refuses the rest', () => {
    for (const [text, want] of [
      ['#A1B2C3', '#a1b2c3'], ['a1b2c3', '#a1b2c3'], ['#abc', '#aabbcc'], [' 161, 178, 195 ', '#a1b2c3'], ['161 178 195', '#a1b2c3'],
      ['rgb(161, 178, 195)', '#a1b2c3'], ['256, 0, 0', null], ['#abcd', null], ['красный', null], ['', null], ['1,2', null],
    ] as const) assert.equal(parseColor(text), want, text);
  });

  it('keeps a colour through the palette, and lifts one too dark to be seen', () => {
    for (const hex of ['#6e9bd8', '#c0574c', '#4fb37a', '#ffffff', '#000000', '#808080', '#ff00aa']) assert.equal(toHex(hsvToRgb(rgbToHsv(toRgb(hex)))), hex);
    assert.equal(onDark('#6e9bd8'), '#6e9bd8');
    assert.equal(onDark('#000000'), '#808080');
  });

  it('sorts and finds by the words, not by the emoji; puts one emoji in front', () => {
    for (const name of ['⚔️ Бой', '🧑‍🚀 Бой', '🇺🇦 Бой', 'Бой 🔥', '👍🏽Бой', '1️⃣ Бой']) assert.equal(plainName(name), 'бой', name);
    assert.equal(plainName('🔥'), '🔥');
    assert.equal(plainName('1 акт'), '1 акт');
    assert.equal(leadingEmoji('🧑‍🚀 Космос'), '🧑‍🚀');
    assert.equal(leadingEmoji('Космос 🧑‍🚀'), '');
    assert.equal(withEmoji('⚔️ Бой', '🔥', 60), '🔥 Бой');
    assert.equal(withEmoji('⚔️ Бой', '', 60), 'Бой');
    assert.equal(withEmoji('', '🔥', 60), '🔥 ');
    assert.ok(withEmoji('я'.repeat(60), '🧑‍🚀', 60).length <= 60);
  });

  it('finds an emoji by a word in either language, and takes every one in the list for one emoji', () => {
    const rows = JSON.parse(readFileSync(new URL('../../web/src/emojiData.json', import.meta.url), 'utf8')) as EmojiRow[];
    const index = indexEmoji(rows);
    const find = (q: string) => searchEmoji(index, q).map((r) => r[0]);
    for (const [q, want] of [
      ['снежинка', '❄️'], ['Снежинки', '❄️'], ['санта', '🎅'], ['дед мороз', '🎅'], ['Santa', '🎅'], ['snow', '❄️'], ['елка', '🎄'], ['ёлка', '🎄'],
      ['вампир', '🧛'], ['босс', '👾'], ['таверна', '🍺'], ['погоня', '🏃'],
    ] as const) assert.ok(find(q).includes(want), q);
    for (const e of ['🎅', '🎄', '❄️', '🎆']) assert.ok(find('новый год').includes(e), e);
    assert.equal(find('снежинка')[0], '❄️');
    assert.ok(find('меч').indexOf('⚔️') < find('меч').indexOf('🕌'), 'the word itself before the words that begin with it');
    assert.deepEqual(find('  '), []);
    assert.deepEqual(find('ыыыы'), []);
    for (const [e] of rows) { assert.equal(leadingEmoji(`${e} Бой`), e); assert.equal(plainName(`${e} Бой`), 'бой', e); }
    // The ones offered first are from the list too, written the same way: a name for each, none twice in a group.
    const source = readFileSync(new URL('../../web/src/emoji.tsx', import.meta.url), 'utf8');
    const known = new Set(rows.map((r) => r[0]));
    const groups = [...source.matchAll(/split\('(\S+ [^']+)'\)/g)].map((m) => m[1]!.split(' '));
    assert.equal(groups.length, 7);
    for (const g of groups) { assert.deepEqual(g.filter((e) => !known.has(e)), []); assert.equal(new Set(g).size, g.length); }
  });
});

describe('tag categories', () => {
  const names = () => repo.listCategories().map((c) => c.name);

  it('keep the order the user gave them, a new one at the end', () => {
    const [a, b] = [repo.createCategory('Сцена', null), repo.createCategory('Настроение', '#112233')];
    assert.deepEqual(names(), ['Сцена', 'Настроение']);
    repo.orderCategories([b, a]);
    assert.deepEqual(names(), ['Настроение', 'Сцена']);
    repo.createCategory('Звучание', null);
    assert.deepEqual(names(), ['Настроение', 'Сцена', 'Звучание']);
  });

  it('deleting one leaves its tags, without a category', () => {
    const id = repo.createCategory('Сцена', null);
    const track = addTrack(t.db);
    repo.batch({ ids: [track], addTags: ['⚔️ Бой'] });
    repo.updateTag(repo.listTags()[0]!.id, { categoryId: id });
    assert.equal(repo.listTags()[0]!.categoryId, id);
    repo.deleteCategory(id);
    assert.deepEqual(repo.listTags().map((x) => [x.name, x.categoryId, x.count]), [['⚔️ Бой', null, 1]]);
    assert.deepEqual(repo.get(track)?.tags, ['⚔️ Бой']);
  });
});

describe('a pool pad and its tags', () => {
  it('follows a new name, drops a deleted unwanted tag and keeps a deleted wanted one', () => {
    const board = new BoardRepo(t.db);
    board.ensureDefault();
    const page = board.board().projects[0]!.pages[0]!.id;
    const config: PoolPadConfig = { tags: ['Бой', 'Эпик'], not: ['Песня'], match: 'any', kind: 'music', preset: null, repress: 'stop' };
    const pad = board.addPad(page, { type: 'tag_pool', label: 'Драка', color: null, config });
    const now = () => board.pad(pad.id)!.config as PoolPadConfig;

    assert.equal(board.followTag('Бой', '⚔️ Бой'), 1);
    assert.deepEqual(now(), { ...config, tags: ['⚔️ Бой', 'Эпик'] });
    assert.equal(board.followTag('Песня', 'Вокал'), 1);
    assert.deepEqual(now().not, ['Вокал']);
    assert.equal(board.followTag('Другой', 'Ещё'), 0);
    assert.equal(board.followTag('Эпик', null), 0, 'a wanted tag stays, or the pool would take in every track');
    assert.deepEqual(now().tags, ['⚔️ Бой', 'Эпик']);
    assert.equal(board.followTag('Вокал', null), 1);
    assert.equal(now().not, undefined);
  });
});
