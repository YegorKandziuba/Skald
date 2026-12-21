// Stages the desktop app for Electron: bundles main + server and preload with esbuild, copies the built
// web console, migrations, icon, better-sqlite3 (native, kept outside asar) and ffmpeg — both for the system
// it runs on (Windows or Linux): the native pieces are built per system, so each system builds its own app.
// Usage: node scripts/bundle.mjs   (then electron stage/app, or electron-builder)
import { build } from 'esbuild';
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const root = path.resolve(pkgDir, '../..');
const stage = path.join(pkgDir, 'stage');
const appDir = path.join(stage, 'app');
const require = createRequire(path.join(root, 'package.json'));
const version = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;

rmSync(stage, { recursive: true, force: true });
mkdirSync(appDir, { recursive: true });
mkdirSync(path.join(stage, 'resources'), { recursive: true });

// 1. The web console must be built first: the window shows it.
console.log('• сборка пульта');
execSync('npm run build -w @skald/web', { cwd: root, stdio: 'inherit' });
cpSync(path.join(root, 'packages/web/dist'), path.join(appDir, 'web'), { recursive: true });
cpSync(path.join(root, 'packages/server/drizzle'), path.join(appDir, 'drizzle'), { recursive: true });
cpSync(path.join(pkgDir, 'build/icon.png'), path.join(appDir, 'assets/icon.png'));
// The Foundry module of the same version: the console can put it into a Foundry on this computer.
// SKALD_MODULE_OUT always: without it the module build writes into the developer's own Foundry.
console.log('• сборка модуля Foundry');
const moduleOut = path.join(appDir, 'foundry-module');
execSync('npm run build -w @skald/foundry-module', { cwd: root, stdio: 'inherit', env: { ...process.env, SKALD_MODULE_OUT: moduleOut } });
rmSync(path.join(moduleOut, 'scripts', 'main.js.map'), { force: true });

// 2. better-sqlite3 is a native module: it stays a real folder (unpacked from asar) and is imported by path.
const sqliteDir = path.dirname(require.resolve('better-sqlite3/package.json'));
const prebuild = `prebuilds/${process.platform}-${process.arch}.node`;
if (!existsSync(path.join(sqliteDir, prebuild))) throw new Error(`better-sqlite3: нет готовой сборки для ${process.platform}-${process.arch}`);
for (const part of ['package.json', 'lib', prebuild]) {
  cpSync(path.join(sqliteDir, part), path.join(appDir, 'native/better-sqlite3', part), { recursive: true });
}
const sqliteImport = './native/better-sqlite3/lib/index.js';

// 3. ffmpeg from ffmpeg-static (it downloads the binary of the system npm install ran on).
const ffmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
cpSync(require('ffmpeg-static'), path.join(stage, 'resources', ffmpegName));
if (process.platform !== 'win32') chmodSync(path.join(stage, 'resources', ffmpegName), 0o755);

// 4. Bundle main (with the whole server) as ESM and the preload as CommonJS.
const redirectSqlite = {
  name: 'redirect-better-sqlite3',
  setup(b) {
    b.onResolve({ filter: /^better-sqlite3$/ }, () => ({ path: sqliteImport, external: true }));
  },
};
await build({
  entryPoints: [path.join(pkgDir, 'src/main.ts')],
  outfile: path.join(appDir, 'main.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external: ['electron', 'ffmpeg-static', 'bufferutil', 'utf-8-validate'],
  plugins: [redirectSqlite],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});
await build({
  entryPoints: [path.join(pkgDir, 'src/preload.ts')],
  outfile: path.join(appDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  logLevel: 'warning',
});

writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({
  name: 'skald',
  productName: 'Skald',
  version,
  description: 'Skald: Foundry Audio Deck',
  author: 'KandJX',
  homepage: 'https://github.com/YegorKandziuba/skald',
  // Linux: Electron names its windows after this (app_id / WM_CLASS), so the panel links them to skald.desktop.
  desktopName: 'skald.desktop',
  main: 'main.mjs',
}, null, 2));

if (!existsSync(path.join(appDir, 'main.mjs'))) throw new Error('main.mjs не собран');
if (JSON.parse(readFileSync(path.join(moduleOut, 'module.json'), 'utf8')).version !== version) throw new Error('версия модуля Foundry не совпадает с версией программы');
console.log(`• готово: ${appDir}`);
