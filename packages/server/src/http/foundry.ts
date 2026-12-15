// Import of the Foundry world's playlists (the module reads them; see foundry/import.ts).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ImportError, type FoundryImport } from '../foundry/import.ts';
import type { Hub } from '../ws/hub.ts';

export function registerFoundryRoutes(app: FastifyInstance, foundryImport: FoundryImport, hub: Hub) {
  /** The world's playlists and which of their sounds the library has. */
  app.get('/api/foundry/playlists', async (_req, reply) => {
    try {
      return await foundryImport.preview();
    } catch (err) {
      if (err instanceof ImportError) return reply.code(409).send({ error: err.message });
      throw err;
    }
  });

  /** Make the chosen ones (Foundry ids) into the deck's playlists. */
  app.post('/api/foundry/playlists/import', async (req, reply) => {
    const b = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(1000) }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Не выбраны плейлисты' });
    try {
      const result = await foundryImport.import(b.data.ids);
      if (result.created.length) hub.broadcast({ type: 'playlists.changed' }, 'console');
      return result;
    } catch (err) {
      if (err instanceof ImportError) return reply.code(409).send({ error: err.message });
      throw err;
    }
  });
}
