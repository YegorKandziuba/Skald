// Builds the module. Where to:
// - SKALD_MODULE_OUT (the release script uses it): that folder;
// - otherwise, with a root config.json (development): straight into Foundry's Data/modules/skald;
// - otherwise (a fresh clone): packages/foundry-module/dist/skald.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

function targetDir(): string {
  if (process.env.SKALD_MODULE_OUT) return path.resolve(process.env.SKALD_MODULE_OUT);
  const configFile = path.resolve(here, '../../config.json');
  if (existsSync(configFile)) {
    const config = JSON.parse(readFileSync(configFile, 'utf8')) as { foundryDataPath?: string };
    if (config.foundryDataPath) return path.resolve(here, '../..', config.foundryDataPath, 'modules', 'skald');
  }
  return path.join(here, 'dist', 'skald');
}
const moduleDir = targetDir();

function copyManifest(): Plugin {
  return {
    name: 'copy-module-manifest',
    closeBundle() {
      mkdirSync(moduleDir, { recursive: true });
      copyFileSync(path.join(here, 'static/module.json'), path.join(moduleDir, 'module.json'));
      // The language files with the setting names (Foundry translates those itself).
      mkdirSync(path.join(moduleDir, 'lang'), { recursive: true });
      for (const f of readdirSync(path.join(here, 'static/lang'))) copyFileSync(path.join(here, 'static/lang', f), path.join(moduleDir, 'lang', f));
    },
  };
}

export default defineConfig({
  plugins: [copyManifest()],
  build: {
    outDir: path.join(moduleDir, 'scripts'),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
    minify: false,
    lib: { entry: path.join(here, 'src/main.ts'), formats: ['es'], fileName: () => 'main.js' },
  },
});
