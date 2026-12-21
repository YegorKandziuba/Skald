// REST API of the community's themes and languages, and their files for the consoles.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { AddonError, inside, type AddonStore } from '../addons/store.ts';

const Kind = z.enum(['themes', 'languages']);
const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

const fail = (reply: FastifyReply, err: unknown) => {
  if (err instanceof AddonError) return reply.code(err.status).send({ error: err.message });
  throw err;
};

export function registerAddonRoutes(app: FastifyInstance, store: AddonStore) {
  app.get('/api/addons', async () => store.list());

  app.get<{ Params: { id: string } }>('/api/addons/languages/:id', async (req, reply) => {
    const pack = store.language(req.params.id);
    return pack && !pack.info.broken ? pack : reply.code(404).send({ error: 'Нет такого языка' });
  });

  app.get<{ Params: { id: string } }>('/api/addons/themes/:id', async (req, reply) => {
    const theme = store.theme(req.params.id);
    return theme && !theme.broken ? theme : reply.code(404).send({ error: 'Нет такой темы' });
  });

  app.post<{ Params: { kind: string } }>('/api/addons/:kind/new', async (req, reply) => {
    const kind = Kind.safeParse(req.params.kind);
    const body = z.object({ id: z.string().max(40), name: z.string().trim().min(1).max(60) }).safeParse(req.body);
    if (!kind.success || !body.success) return reply.code(400).send({ error: 'Неверный запрос' });
    try {
      return { id: body.data.id, dir: store.create(kind.data, body.data.id, body.data.name) };
    } catch (err) { return fail(reply, err); }
  });

  app.post<{ Params: { kind: string } }>('/api/addons/:kind/install', { bodyLimit: 60 * 1024 * 1024 }, async (req, reply) => {
    const kind = Kind.safeParse(req.params.kind);
    const body = z.object({
      id: z.string().max(40),
      replace: z.boolean().default(false),
      files: z.array(z.object({ path: z.string().min(1).max(300), data: z.string() })).max(400),
    }).safeParse(req.body);
    if (!kind.success || !body.success) return reply.code(400).send({ error: 'Неверный запрос' });
    try {
      store.install(kind.data, body.data.id, body.data.files, body.data.replace);
      return { id: body.data.id };
    } catch (err) { return fail(reply, err); }
  });

  app.delete<{ Params: { kind: string; id: string } }>('/api/addons/:kind/:id', async (req, reply) => {
    const kind = Kind.safeParse(req.params.kind);
    if (!kind.success) return reply.code(400).send({ error: 'Неверный запрос' });
    try {
      store.remove(kind.data, req.params.id);
      return { removed: true };
    } catch (err) { return fail(reply, err); }
  });

  // A theme's CSS, pictures and fonts, a language's fonts. Never run as a page: an SVG opened on its own gets no
  // scripts (sandbox), and nothing is taken for another type than its name says.
  app.get<{ Params: { kind: string; id: string; '*': string } }>('/addons/:kind/:id/*', async (req, reply) => {
    const kind = Kind.safeParse(req.params.kind);
    const dir = kind.success ? store.folder(kind.data, req.params.id) : null;
    const file = dir ? inside(dir, decodeURIComponent(req.params['*'])) : null;
    const type = file ? TYPES[path.extname(file).toLowerCase()] : undefined;
    if (!file || !type) return reply.code(404).send({ error: 'Не найдено' });
    try {
      const data = readFileSync(file);
      return reply
        .header('content-type', type)
        .header('x-content-type-options', 'nosniff')
        .header('content-security-policy', "sandbox; default-src 'none'; style-src 'self'; img-src 'self' data:; font-src 'self' data:")
        .header('cache-control', 'no-cache')
        .send(data);
    } catch {
      return reply.code(404).send({ error: 'Не найдено' });
    }
  });
}
