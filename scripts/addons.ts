// Tools for those who make themes and translations for Skald.
//
//   npm run addons -- template [folder]   the starting folders, templates/theme and templates/language
//   npm run addons -- check <folder>      what Skald thinks of a theme or translation: problems, % translated
//   npm run addons -- zip <folder>        pack it as <name>.zip, ready to share (Settings → Install from .zip)
//
// The same checks run in the app: its settings show the problems under each installed theme and language.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADDON_ID } from '@skald/shared';
import { ADDON_EXT, AddonStore } from '../packages/server/src/addons/store.ts';
import { languageTemplate, themeTemplate } from '../packages/server/src/addons/templates.ts';
import { zip } from './zip.ts';

const [cmd, arg] = process.argv.slice(2);
const usage = () => {
  console.log('npm run addons -- template [folder] | check <folder> | zip <folder>');
  process.exit(1);
};

function kindOf(dir: string): 'themes' | 'languages' {
  if (existsSync(path.join(dir, 'theme.json'))) return 'themes';
  if (existsSync(path.join(dir, 'language.json'))) return 'languages';
  console.error(`${dir}: нет ни theme.json, ни language.json / neither theme.json nor language.json`);
  process.exit(1);
}

function files(dir: string, rel = ''): string[] {
  return readdirSync(path.join(dir, rel)).flatMap((name) => {
    if (name.startsWith('.')) return [];
    const r = rel ? `${rel}/${name}` : name;
    return statSync(path.join(dir, r)).isDirectory() ? files(dir, r) : [r];
  });
}

if (cmd === 'template') {
  const out = path.resolve(arg ?? 'templates');
  const write = (sub: string, content: Record<string, string>) => {
    const dir = path.join(out, sub);
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(content)) writeFileSync(path.join(dir, name), text);
    console.log(`${dir}: ${Object.keys(content).join(', ')}`);
  };
  write('theme', themeTemplate('My theme'));
  write('language', languageTemplate('xx', 'My language'));
} else if (cmd === 'check' && arg) {
  const dir = path.resolve(arg);
  const kind = kindOf(dir);
  const id = path.basename(dir).toLowerCase();
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'skald-check-'));
  const store = new AddonStore(tmp);
  let problems: string[];
  try {
    if (kind === 'themes') {
      const t = store.theme(id, dir)!;
      console.log(`Тема / theme: ${t.name} ${t.version} (${t.authors.join(', ') || '—'}), основа / base: ${t.base}`);
      console.log(`Цветов / colours: ${Object.keys(t.colors).length}, шрифтов / fonts: ${t.fonts.length}, CSS: ${t.css ?? '—'}`);
      problems = t.problems;
    } else {
      const { info } = store.language(id, dir)!;
      const pct = info.total ? Math.floor((info.translated / info.total) * 100) : 0;
      console.log(`Язык / language: ${info.name} (${info.englishName || '—'}), ${info.locale}, ${info.dir}`);
      console.log(`Переведено / translated: ${info.translated} / ${info.total} (${pct} %)`);
      problems = info.problems;
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (!ADDON_ID.test(id)) problems.push(`Название папки «${id}»: только латинские буквы, цифры и дефис / folder name: Latin letters, digits and dashes only`);
  console.log(problems.length ? `\nПроблемы / problems:\n  - ${problems.join('\n  - ')}` : '\nПроблем нет / no problems');
  process.exit(problems.length ? 2 : 0);
} else if (cmd === 'zip' && arg) {
  const dir = path.resolve(arg);
  kindOf(dir);
  const name = path.basename(dir);
  const entries = files(dir)
    .filter((f) => ADDON_EXT.has(path.extname(f).toLowerCase()))
    .map((f) => ({ name: `${name}/${f}`, data: readFileSync(path.join(dir, f)) }));
  const out = path.resolve(`${name}.zip`);
  writeFileSync(out, zip(entries));
  console.log(`${out}: ${entries.length} файлов / files`);
} else usage();
