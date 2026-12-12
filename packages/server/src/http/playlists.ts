// REST API of playlists.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { QueueService } from '../playlists/queue.ts';
import { PlaylistError, type PlaylistRepo } from '../playlists/repo.ts';
import type { Hub } from '../ws/hub.ts';

const Ids = z.array(z.string().min(1).max(64)).max(5000);
const Patch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  mode: z.enum(['manual', 'auto']).optional(),
  shuffle: z.boolean().optional(),
  repeat: z.boolean().optional(),
  preset: z.enum(['smooth', 'filter_wash', 'impact_cut']).nullable().optional(),
  transitionMs: z.number().int().min(500).max(20000).optional(),
});

export function registerPlaylistRoutes(app: FastifyInstance, playlists: PlaylistRepo, queue: QueueService, hub: Hub) {
  const changed = (id?: number) => {
    hub.broadcast({ type: 'playlists.changed' }, 'console');
    if (id !== undefined) queue.refresh(id);
  };
  const act = <T>(reply: FastifyReply, id: number | undefined, fn: () => T) => {
    try {
      const out = fn();
      changed(id);
      return out ?? { ok: true };
    } catch (err) {
      if (err instanceof PlaylistError) return reply.code(400).send({ error: err.message });
      throw err;
    }
  };
  const num = (v: string) => Number.parseInt(v, 10);

  app.get('/api/playlists', async () => playlists.list());

  app.post('/api/playlists', async (req, reply) => {
    const b = z.object({ name: z.string().trim().min(1).max(80), trackIds: Ids.optional() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Нужно название плейлиста' });
    return act(reply, undefined, () => playlists.create(b.data.name, b.data.trackIds));
  });

  app.patch<{ Params: { id: string } }>('/api/playlists/:id', async (req, reply) => {
    const b = Patch.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Неверные настройки плейлиста' });
    const id = num(req.params.id);
    return act(reply, id, () => playlists.update(id, b.data));
  });

  /** Replace the order (reorder or remove). */
  app.put<{ Params: { id: string } }>('/api/playlists/:id/tracks', async (req, reply) => {
    const b = z.object({ trackIds: Ids }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Неверный список треков' });
    const id = num(req.params.id);
    return act(reply, id, () => playlists.setTracks(id, b.data.trackIds));
  });

  /** Add tracks (at the end, or at `position`). */
  app.post<{ Params: { id: string } }>('/api/playlists/:id/tracks', async (req, reply) => {
    const b = z.object({ trackIds: Ids.min(1), position: z.number().int().min(0).optional() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Не выбраны треки' });
    const id = num(req.params.id);
    return act(reply, id, () => ({ added: playlists.addTracks(id, b.data.trackIds, b.data.position) }));
  });

  app.delete<{ Params: { id: string } }>('/api/playlists/:id', async (req, reply) => {
    const id = num(req.params.id);
    return act(reply, id, () => playlists.delete(id));
  });
}
