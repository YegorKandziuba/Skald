// npm run release: gathers one GitHub release into release-assets/v<version>/:
//   module.json — the manifest Foundry installs from and checks for updates (its download points at this release);
//   module.zip  — the module itself (module.json and scripts/main.js);
//   Skald-Setup-<version>.exe — the Windows installer (build it first: npm run dist);
//   notes.md    — this version's section of CHANGELOG.md, for the release text.
// Nothing is uploaded: the last lines say how to publish the release.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_URL } from '../packages/shared/src/project.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const manifestFile = 'packages/foundry-module/static/module.json';
const manifest = JSON.parse(read(manifestFile)) as Record<string, unknown> & { version: string };
const version = manifest.version;
const desktopVersion = (JSON.parse(read('packages/desktop/package.json')) as { version: string }).version;
const serverVersion = /VERSION = '([^']+)'/.exec(read('packages/server/src/app.ts'))?.[1];
if (desktopVersion !== version || serverVersion !== version) {
  throw new Error(`Версии не совпадают: модуль ${version}, программа ${desktopVersion}, сервер ${serverVersion}`);
}

// The manifest of this release: Foundry downloads this version's zip and checks "latest" for updates.
const released = {
  ...manifest,
  url: REPO_URL,
  manifest: `${REPO_URL}/releases/latest/download/module.json`,
  download: `${REPO_URL}/releases/download/v${version}/module.zip`,
};
writeFileSync(path.join(root, manifestFile), JSON.stringify(released, null, 2) + '\n');

const out = path.join(root, 'release-assets', `v${version}`);
const stage = path.join(out, 'module');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

execSync('npm run build -w @skald/foundry-module', { cwd: root, stdio: 'inherit', env: { ...process.env, SKALD_MODULE_OUT: stage } });
rmSync(path.join(stage, 'scripts', 'main.js.map'), { force: true });
writeFileSync(path.join(out, 'module.json'), JSON.stringify(released, null, 2) + '\n');
execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${stage}\\*' -DestinationPath '${path.join(out, 'module.zip')}' -Force"`, { stdio: 'inherit' });
rmSync(stage, { recursive: true, force: true });

const installer = path.join(root, 'packages', 'desktop', `release-${version}`, `Skald-Setup-${version}.exe`);
if (existsSync(installer)) copyFileSync(installer, path.join(out, path.basename(installer)));
else console.warn(`\nУстановщика ${path.basename(installer)} нет: сначала соберите его командой npm run dist.`);

const changelog = read('CHANGELOG.md');
const section = new RegExp(`^## ${version.replace(/\./g, '\\.')}\\s*$([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(changelog)?.[1]?.trim();
writeFileSync(path.join(out, 'notes.md'), (section ?? `Skald ${version}`) + '\n');

const rel = path.relative(root, out).split(path.sep).join('/');
console.log(`
Выпуск v${version} готов: ${rel}

Как опубликовать на GitHub: Releases → Draft a new release → тег v${version}, заголовок «Skald ${version}»,
текст из notes.md, файлы module.json, module.zip и Skald-Setup-${version}.exe.

То же через утилиту gh:
  gh release create v${version} ${rel}/module.json ${rel}/module.zip ${rel}/Skald-Setup-${version}.exe --title "Skald ${version}" --notes-file ${rel}/notes.md
`);
