import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

// Development talks to the server started from this checkout (its port is in the repo config.json),
// so it does not clash with the installed app on the default port.
function devPort(): number {
  try { return JSON.parse(readFileSync(new URL('../../config.json', import.meta.url), 'utf8')).port ?? 30100; } catch { return 30100; }
}
const SERVER = `http://localhost:${devPort()}`;

/**
 * Next to each script, style sheet and page of the build, a packed copy (.br, and .gz for older browsers): the
 * server sends it to a browser that can unpack it, about a quarter of the size — a phone over Wi-Fi opens the
 * console faster. Packed once here at the best level, so the server spends nothing on it.
 */
function precompress(): Plugin {
  let outDir = '';
  const PACK = /\.(js|mjs|css|html|svg|json|webmanifest|txt)$/;
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  return {
    name: 'skald-precompress',
    apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      for (const file of walk(outDir)) {
        if (!PACK.test(file) || statSync(file).size < 1024) continue;
        const data = readFileSync(file);
        writeFileSync(`${file}.br`, brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }));
        writeFileSync(`${file}.gz`, gzipSync(data, { level: 9 }));
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), precompress()],
  server: {
    port: 5173,
    proxy: {
      '/api': SERVER,
      '/media': SERVER,
      '/ws': { target: SERVER.replace('http', 'ws'), ws: true },
    },
  },
});
