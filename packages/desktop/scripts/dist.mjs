// npm run dist: builds the app for the system it runs on into packages/desktop/release-<version>/
// (a new folder per version, so a running copy from an older build never blocks the build):
// Windows — the Skald-Setup installer; Linux — an AppImage and a .deb package.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const run = (cmd) => execSync(cmd, { cwd: pkgDir, stdio: 'inherit' });

run('node scripts/bundle.mjs');
if (process.platform === 'win32') {
  run(`npx electron-builder --config electron-builder.json -c.directories.output=release-${version} --win nsis --publish never`);
  console.log(`\nУстановщик: packages/desktop/release-${version}/Skald-Setup-${version}.exe`);
} else if (process.platform === 'linux') {
  run(`npx electron-builder --config electron-builder.json -c.directories.output=release-${version} --linux AppImage deb --publish never`);
  console.log(`\nСборки: packages/desktop/release-${version}/Skald-${version}.AppImage и skald_${version}_amd64.deb`);
} else {
  throw new Error(`Сборка для ${process.platform} пока не поддерживается`);
}
