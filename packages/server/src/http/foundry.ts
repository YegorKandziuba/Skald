// Import of the Foundry world's playlists (the module reads them; see foundry/import.ts).
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IMPORT_METHODS, type ImportMethod } from '@skald/shared';
import { ImportError, MAX_SOUND_BYTES, type FoundryImport } from '../foundry/import.ts';
import { installModule, localModule } from '../foundry/module.ts';
import type { Hub } from '../ws/hub.ts';

const ImportBody = z.object({
  ids: z.array(z.string().min(1).max(64)).min(1).max(1000),
  method: z.enum(IMPORT_METHODS as [ImportMethod, ...ImportMethod[]]).default('skip'),
});

/**
 * The desktop app with Foundry on the same computer: put the app's module into Foundry's Data/modules/skald.
 * `foundryData` is empty when Foundry is elsewhere (upload mode); `moduleDir` is absent outside the desktop app.
 */
export function registerModuleRoutes(app: FastifyInstance, foundryData: string, moduleDir: string | undefined) {
  app.post('/api/foundry/module/install', async (_req, reply) => {
    if (!moduleDir || !localModule(foundryData, moduleDir)) {
      return reply.code(409).send({ error: 'Модуль можно поставить только в Foundry на этом же компьютере: укажите папку Data в настройках.' });
    }
    try {
      const version = installModule(foundryData, moduleDir);
      app.log.warn(`Модуль Skald ${version} записан в ${localModule(foundryData, moduleDir)?.dir}`);
      return { version };
    } catch (err) {
      return reply.code(500).send({ error: `Не удалось записать модуль: ${(err as Error).message}` });
    }
  });
}

export async function registerFoundryRoutes(app: FastifyInstance, foundryImport: FoundryImport, hub: Hub) {
  /** The world's playlists and which of their sounds the library has. */
  app.get('/api/foundry/playlists', async (_req, reply) => {
    try {
      return await foundryImport.preview();
    } catch (err) {
      if (err instanceof ImportError) return reply.code(409).send({ error: err.message });
      throw err;
    }
  });

  /**
   * Make the chosen ones (Foundry ids) into the deck's playlists, first taking in the sounds the library lacks as
   * `method` says. Answers when all is done (downloads may take minutes; the consoles see how far it got).
   */
  app.post('/api/foundry/playlists/import', async (req, reply) => {
    const b = ImportBody.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Не выбраны плейлисты' });
    try {
      const result = await foundryImport.import(b.data.ids, b.data.method);
      if (result.created.length) hub.broadcast({ type: 'playlists.changed' }, 'console');
      return result;
    } catch (err) {
      if (err instanceof ImportError) return reply.code(409).send({ error: err.message });
      throw err;
    }
  });

  // A sound the module downloaded from Foundry, sent as it is (any type, any size up to the limit): only the one
  // an import is waiting for, under the token it was given.
  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', (_req, payload, done) => done(null, payload));
    scope.post<{ Params: { token: string; key: string } }>('/api/foundry/sounds/:token/:key', async (req, reply) => {
      const { token, key } = req.params;
      const file = foundryImport.target(token, key);
      if (!file) return reply.code(404).send({ error: 'Этот звук сейчас не ждут' });
      const declared = Number(req.headers['content-length']);
      if (declared > MAX_SOUND_BYTES) {
        foundryImport.arrived(token, key, 'Файл больше 1 ГБ');
        return reply.code(413).send({ error: 'Файл больше 1 ГБ' });
      }
      const part = `${file}.part`;
      let bytes = 0;
      const limit = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          bytes += chunk.length;
          if (bytes > MAX_SOUND_BYTES) cb(new Error('Файл больше 1 ГБ'));
          // Still coming: the download is alive (a big file may take a while).
          else { foundryImport.target(token, key); cb(null, chunk); }
        },
      });
      try {
        await mkdir(path.dirname(file), { recursive: true });
        // Sent with no type at all, no parser ran: the request itself is the file.
        await pipeline((req.body as Readable | undefined) ?? req.raw, limit, createWriteStream(part));
        if (!bytes) throw new Error('Пустой файл');
        await rename(part, file);
      } catch (err) {
        await rm(part, { force: true });
        const error = String((err as Error)?.message ?? err);
        foundryImport.arrived(token, key, error);
        return reply.code(400).send({ error });
      }
      foundryImport.arrived(token, key);
      return { ok: true };
    });
  });
}
