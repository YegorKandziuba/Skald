// Command-line entry of the Companion server (development): config.json at the repository root.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ServerRunner, VERSION } from './app.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const runner = new ServerRunner(
  {
    configFile: path.join(ROOT_DIR, 'config.json'),
    baseDir: ROOT_DIR,
    migrationsDir: path.join(ROOT_DIR, 'packages/server/drizzle'),
    webDist: path.join(ROOT_DIR, 'packages/web/dist'),
    verbose: process.env.SKALD_VERBOSE === '1',
  },
  (s) => console.log(`Перезапущен с новыми настройками: ${s.lanUrls.join(', ')}`),
);

runner
  .start()
  .then((s) => {
    console.log(`Skald ${VERSION}: ${s.lanUrls.join(', ')}`);
    if (s.cfg.problems.length) console.log(`Нужна настройка:\n  ${s.cfg.problems.join('\n  ')}`);
    else console.log(`Кэш для Foundry: ${s.cfg.cacheDir}`);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

const shutdown = async () => {
  await runner.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
