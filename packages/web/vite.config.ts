import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

// Development talks to the server started from this checkout (its port is in the repo config.json),
// so it does not clash with the installed app on the default port.
function devPort(): number {
  try { return JSON.parse(readFileSync(new URL('../../config.json', import.meta.url), 'utf8')).port ?? 30100; } catch { return 30100; }
}
const SERVER = `http://localhost:${devPort()}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': SERVER,
      '/media': SERVER,
      '/ws': { target: SERVER.replace('http', 'ws'), ws: true },
    },
  },
});
