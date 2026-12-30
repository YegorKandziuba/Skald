// The built-in themes: each has its styles, and the drawn pictures of the Rift come out whole and small.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { BASE_THEMES } from '@skald/shared';
import { riftArt } from '../../web/src/console/rifts.ts';

const web = new URL('../../web/src/', import.meta.url);

describe('built-in themes', () => {
  it('has styles, colours and a name for every one', () => {
    const list = readFileSync(new URL('theme.ts', web), 'utf8');
    for (const id of BASE_THEMES) {
      const css = readFileSync(new URL(`console/${id}.css`, web), 'utf8');
      assert.ok(css.includes(`[data-theme="${id}"]`), id);
      assert.ok(list.includes(`{ id: '${id}', label:`), `${id} is in the list`);
      // One brace too many or too few takes half the theme away without a word.
      const bare = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("[^"]*"\)/g, '');
      assert.equal(bare.split('{').length, bare.split('}').length, `${id}: braces`);
    }
  });

  it('does not shut a window in under the panels: nothing on a panel makes it a layer of its own', () => {
    // The cue editor opens inside its deck's panel, fixed over the page. These properties would keep it inside the panel.
    for (const file of [...BASE_THEMES.map((id) => `${id}.css`), 'console.css']) {
      const css = readFileSync(new URL(`console/${file}`, web), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!/\.st-(?:module|deck|rdeck|rtable)(?:\.[\w-]+)?$/.test(selector!.trim())) continue;
        assert.doesNotMatch(body!, /(?:^|[;\s])(?:isolation|transform|filter|contain|perspective|will-change|z-index)\s*:/, `${file}: ${selector!.trim()}`);
      }
    }
  });

  it('draws the stone and the cracks the same every time, without a broken number', () => {
    const css = riftArt();
    assert.equal(css, riftArt());
    assert.ok(css.length < 200_000, `${css.length} bytes`);
    assert.doesNotMatch(css, /NaN|undefined|Infinity/);
    // Everything the theme asks for is drawn.
    const asked = new Set([...readFileSync(new URL('console/rift.css', web), 'utf8').matchAll(/var\(--rf-([a-z0-9-]+)\)/g)].map((m) => m[1]!));
    const own = new Set([...readFileSync(new URL('console/rift.css', web), 'utf8').matchAll(/--rf-([a-z0-9-]+):/g)].map((m) => m[1]!));
    for (const name of asked) assert.ok(own.has(name) || css.includes(`--rf-${name}:`), `--rf-${name}`);
  });
});
