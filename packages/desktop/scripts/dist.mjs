// npm run dist: builds the Windows installer into packages/desktop/release-<version>/ (a new folder per version,
// so a running copy from an older win-unpacked never blocks the build).
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const run = (cmd) => execSync(cmd, { cwd: pkgDir, stdio: 'inherit' });

run('node scripts/bundle.mjs');
run(`npx electron-builder --config electron-builder.json -c.directories.output=release-${version} --win nsis`);
console.log(`\nУстановщик: packages/desktop/release-${version}/Skald-Setup-${version}.exe`);
