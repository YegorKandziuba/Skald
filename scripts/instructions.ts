// The checks of docs/instructions.md that a program can do: the writing rules after ASD-STE100 for the texts that tell
// a person what to do. Used by the tests; `npx tsx scripts/instructions.ts` prints what is wrong with the present texts.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export type Language = 'ru' | 'en';
export const MAX_WORDS = 20;
export const MAX_SENTENCES = 6;

/** What counts as one word: code, a text in quotation marks, a text in parentheses, a value put in by the program. */
const flat = (s: string) => s
  .replace(/`[^`]*`/g, 'Code').replace(/\*\*/g, '')
  .replace(/«[^«»]*»|“[^“”]*”|"[^"]*"/g, 'Label')
  .replace(/\([^()]*\)/g, 'Aside').replace(/\{\d+\}/g, 'Value')
  .replace(/https?:\/\/[^\s]*?(?=[.,:;)]*(?:\s|$))/g, 'Address');

/** A colon ends a sentence for the count, as in a vertical list. */
export const sentences = (s: string) => flat(s).split(/(?<=[.!?:…])\s+(?=[\p{Lu}\p{N}«“"])|(?<=:)\s+/u).map((x) => x.trim()).filter(Boolean);
export const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

const has = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => m[0]);
const word = (list: string) => new RegExp(`(?<![\\p{L}])(?:${list})(?![\\p{L}])`, 'giu');

const CONTRACTION = /\b\p{L}+[’'](?:t|re|ll|ve|m|d)\b|\b(?:it|that|there|what|who|here|let|he|she|where|how)[’']s\b/giu;
const NOT_EN = word('should|would|could|may|might|shall|please|just|simply|via|utili[sz]e|etc|e\\.g|i\\.e');
const NOT_RU = word('просто|пожалуйста|следует|необходимо|рекомендуется|желательно|является|являются|данный|посредством|осуществ\\p{L}*');
/** One action has one word: a button is clicked (нажать), whatever the device. */
const SAME_EN = word('tap|taps|tapping|tick|ticks|hit the|right click');
const SAME_RU = word('клик\\p{L}*|щёлк\\p{L}*|щелчок|щелчк\\p{L}*|тапн\\p{L}*|жмите|протяжк\\p{L}*|галочк\\p{L}*');
/** A verb in -ing is not permitted; these are nouns or names of things. */
const ING = new Set('setting settings warning string strings during nothing something anything everything morning evening king ring rings bring spring thing things rating missing remaining playing meaning beginning writing'.split(' '));
const COMMAND = /(?<![\p{L}])\p{L}+(?:йте|ите|ьте)(?:сь)?(?![\p{L}])/giu;
const NOT_COMMAND = /^(?:сайте|пульте|лимите|кредите)$/i;

/** What is wrong with one text, in words. `strict`: the guide, which obeys all the rules; the short texts of the windows obey fewer. */
export function faults(text: string, language: Language, strict = false): string[] {
  const out: string[] = [];
  const s = flat(text);
  const list = sentences(text);
  for (const x of list) if (words(x) > MAX_WORDS) out.push(`${words(x)} words: ${x}`);
  if (s.includes(';')) out.push('a semicolon');
  if (language === 'en') {
    for (const w of has(s, CONTRACTION)) out.push(`a contraction: ${w}`);
    for (const w of has(s, NOT_EN)) out.push(`not a word for instructions: ${w}`);
  } else for (const w of has(s, NOT_RU)) out.push(`not a word for instructions: ${w}`);
  if (!strict) return out;
  for (const w of has(s, language === 'en' ? SAME_EN : SAME_RU)) out.push(`another word for the same action: ${w}`);
  const whole = list.filter((x) => !x.endsWith(':') || words(x) > 3);
  if (whole.length > MAX_SENTENCES) out.push(`${whole.length} sentences`);
  if (language === 'en') for (const w of has(s, /\b\p{Ll}+ing\b/gu)) if (!ING.has(w)) out.push(`the -ing form: ${w}`);
  if (language === 'ru') for (const x of list) {
    const commands = has(x, COMMAND).filter((w) => !NOT_COMMAND.test(w));
    if (commands.length > 1) out.push(`${commands.length} instructions in a sentence: ${x}`);
  }
  return out;
}

export interface Piece { section: string; kind: 'title' | 'text' | 'bullet' | 'step' | 'note'; text: string; line: number }
/** The guide taken apart into what the reader sees as separate pieces. */
export function pieces(md: string): Piece[] {
  const out: Piece[] = [];
  let section = '';
  md.split(/\r?\n/).forEach((raw, i) => {
    const t = raw.trim();
    if (!t) return;
    const kind = t.startsWith('## ') ? 'title' : t.startsWith('- ') ? 'bullet' : /^\d+\. /.test(t) ? 'step' : t.startsWith('>') ? 'note' : 'text';
    const text = t.replace(/^(?:## |- |\d+\. |>\s?)/, '');
    if (kind === 'title') section = text;
    out.push({ section, kind, text, line: i + 1 });
  });
  return out;
}

/** The documents on GitHub that tell a person what to do. */
export const DOCUMENTS = ['README.md', 'docs/themes.md', 'docs/languages.md', 'docs/instructions.md'];
/**
 * A document taken apart: wrapped lines joined, the code, the pictures and the comments left out, a link read as its text,
 * a table cell by cell. Each piece is Russian if it has Cyrillic letters outside its code and names.
 */
export function documentPieces(md: string): { text: string; language: Language; line: number }[] {
  const out: { text: string; language: Language; line: number }[] = [];
  const add = (raw: string, line: number) => {
    const text = raw.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(?<![\w*])\*(?!\*)([^*]+)\*(?!\*)/g, '$1').trim();
    if (/\p{L}/u.test(text)) out.push({ text, line, language: /[а-яё]/i.test(flat(text)) ? 'ru' : 'en' });
  };
  let code = false, open: { text: string; line: number } | null = null;
  const close = () => { if (open) add(open.text, open.line); open = null; };
  md.split(/\r?\n/).forEach((raw, i) => {
    const t = raw.trim();
    if (t.startsWith('```')) { close(); code = !code; return; }
    if (code) return;
    if (!t || /^\|?[-| :]+\|?$/.test(t)) return close();
    if (t.startsWith('|')) { close(); for (const cell of t.split('|')) add(cell, i + 1); return; }
    const starts = /^(?:#+ |[-*] |\d+\. |> ?)/.exec(t);
    if (starts || !open) { close(); open = { text: t.slice(starts?.[0].length ?? 0), line: i + 1 }; } else open.text += ` ${t}`;
  });
  close();
  return out;
}

/** The pairs of a dictionary file, "Russian": "translation". */
export function pairs(file: string): [string, string][] {
  const read = (x: string) => (x[0] === '"' ? JSON.parse(x) as string : x.slice(1, -1).replace(/\\'/g, "'").replace(/\\n/g, '\n'));
  return [...readFileSync(file, 'utf8').matchAll(/^\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*:\s*\n?\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'),?\s*$/gm)].map((m) => [read(m[1]!), read(m[2]!)]);
}

const ROOT = new URL('../', import.meta.url);
export const DICTIONARIES = ['packages/web/src/lang/en.ts', 'packages/foundry-module/src/lang/en.ts', 'packages/shared/src/lang/en-messages.ts', 'packages/desktop/src/lang.ts'];
const at = (p: string) => decodeURIComponent(new URL(p, ROOT).pathname).replace(/^\/([A-Za-z]:)/, '$1');
export const guide = (language: Language) => readFileSync(at(`packages/shared/guide/${language}.md`), 'utf8');

/** Everything wrong with the present texts, a line for each fault. */
export function check(): string[] {
  const out: string[] = [];
  for (const language of ['ru', 'en'] as const) for (const p of pieces(guide(language))) for (const f of faults(p.text, language, true)) out.push(`guide/${language}.md:${p.line} ${f}`);
  for (const file of DICTIONARIES) for (const [ru, en] of pairs(at(file))) {
    for (const f of faults(ru, 'ru')) out.push(`${file} «${ru}»: ${f}`);
    for (const f of faults(en, 'en')) out.push(`${file} “${en}”: ${f}`);
  }
  for (const file of DOCUMENTS) for (const p of documentPieces(readFileSync(at(file), 'utf8'))) for (const f of faults(p.text, p.language, true)) out.push(`${file}:${p.line} ${f}`);
  const shape = (l: Language) => pieces(guide(l)).map((p) => p.kind);
  const [ru, en] = [shape('ru'), shape('en')];
  const i = ru.findIndex((k, n) => k !== en[n]);
  if (i >= 0 || ru.length !== en.length) out.push(`the guides differ in structure from piece ${i < 0 ? Math.min(ru.length, en.length) : i}: ${pieces(guide('ru'))[i]?.text.slice(0, 60)} | ${pieces(guide('en'))[i]?.text.slice(0, 60)}`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const list = check();
  console.log(list.join('\n') || 'No faults.');
  console.log(`${list.length} faults`);
  process.exitCode = list.length ? 1 : 0;
}
