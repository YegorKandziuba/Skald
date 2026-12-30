// The texts that tell a person what to do follow docs/instructions.md (the writing rules after ASD-STE100).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { check, faults, guide, pieces, sentences, words } from '../../../scripts/instructions.ts';

describe('instructions', () => {
  it('obey the writing rules in the guide, the console, the module, the server and the app', () => {
    assert.deepEqual(check(), []);
  });

  it('counts a label, a code, a remark and an address as one word each', () => {
    assert.equal(words(sentences('Нажмите «Поставить модуль» в настройках (раздел «Обновления» внизу).')[0]!), 5);
    assert.equal(words(sentences('Open `chrome://flags/#x` at https://vtt.example.com now.')[0]!), 5);
  });

  it('sees what the rules forbid', () => {
    assert.match(faults('Нажмите кнопку; выберите трек.', 'ru').join(), /semicolon/);
    assert.match(faults("Don't close the window.", 'en').join(), /contraction/);
    assert.match(faults('You should click the button.', 'en').join(), /should/);
    assert.match(faults('Нажмите кнопку и выберите трек.', 'ru', true).join(), /2 instructions/);
    assert.match(faults('Кликните по треку.', 'ru', true).join(), /another word/);
    assert.match(faults('While loading, the track does not play.', 'en', true).join(), /-ing/);
    assert.match(faults(`${'слово '.repeat(21)}конец.`, 'ru').join(), /22 words/);
  });

  it('starts a caution with its word, and keeps commands out of the other notes', () => {
    for (const [language, sign, command] of [['ru', '**ВНИМАНИЕ.**', /(?:^|[.] )\p{Lu}\p{Ll}+(?:йте|ите|ьте)\b/u], ['en', '**CAUTION.**', /(?:^|[.] )(?:Click|Select|Open|Do|Make|Enter|Close)\b/]] as const) {
      const notes = pieces(guide(language)).filter((p) => p.kind === 'note');
      assert.ok(notes.length > 3);
      for (const n of notes) if (!n.text.startsWith(sign)) assert.doesNotMatch(n.text, command, n.text);
    }
  });

  it('opens at the sections that the program points to', () => {
    for (const language of ['ru', 'en'] as const) {
      const titles = pieces(guide(language)).filter((p) => p.kind === 'title').map((p) => p.text);
      assert.ok(titles.some((t) => t.includes('http://')), 'Foundry over http://');
      assert.ok(titles.some((t) => /клавиш|shortcut/i.test(t)), 'the keys');
    }
  });
});
