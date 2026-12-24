// REST API of the soundboard: projects, pages, pads, export and import.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { MAX_PAD_SCENES, type BoardExport, type PadInput } from '@skald/shared';
import { BoardError, type BoardRepo } from '../board/repo.ts';
import type { Hub } from '../ws/hub.ts';
import { askedLang, words } from '../i18n.ts';

const Preset = z.enum(['smooth', 'filter_wash', 'impact_cut']).nullable();
const Kind = z.enum(['music', 'ambience', 'sfx']);
const Id = z.string().min(1).max(64);
const Volume = z.number().min(0).max(2);
const Label = z.string().max(60);
const Color = z.string().max(20).nullable();
/** At the table (absent), in a room, or whispered to some players. */
/** Foundry scenes that start the pad. */
const Scenes = z.array(z.object({ id: z.string().min(1).max(64), name: z.string().max(200) })).max(MAX_PAD_SCENES).optional();
const Where = z.union([z.object({ room: Id }), z.object({ to: z.array(Id).min(1).max(32) })]).optional();
/** What pressing the pad again does; absent — the default for its kind. */
const Again = z.enum(['again', 'stop', 'ignore']).optional();

const TagNames = z.array(z.string().min(1).max(60)).max(60);

const PadBody = z.discriminatedUnion('type', [
  z.object({ type: z.literal('track'), label: Label, color: Color, config: z.object({ trackId: Id, mode: z.enum(['transition', 'cue']), preset: Preset, where: Where, repress: Again, scenes: Scenes }) }),
  z.object({ type: z.literal('tag_pool'), label: Label, color: Color, config: z.object({ tags: TagNames, not: TagNames.optional(), match: z.enum(['all', 'any']).optional(), kind: Kind, preset: Preset, where: Where, repress: Again, scenes: Scenes }) }),
  z.object({ type: z.literal('playlist'), label: Label, color: Color, config: z.object({ playlistId: z.number().int().min(1), where: z.object({ room: Id }).optional(), repress: Again, scenes: Scenes }) }),
  z.object({ type: z.literal('ambience_layer'), label: Label, color: Color, config: z.object({ trackId: Id, volume: Volume, where: Where, repress: Again, scenes: Scenes }) }),
  z.object({ type: z.literal('ambience_scene'), label: Label, color: Color, config: z.object({ layers: z.array(z.object({ trackId: Id, volume: Volume })).max(6), where: Where, repress: Again, scenes: Scenes }) }),
  z.object({ type: z.literal('sfx'), label: Label, color: Color, config: z.object({ trackId: Id, duck: z.boolean().nullable(), where: Where, repress: Again, scenes: Scenes }) }),
]);

const Name = z.object({ name: z.string().trim().min(1).max(60) });
const PagePatch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  cols: z.number().int().min(1).max(12).optional(),
  rows: z.number().int().min(1).max(20).optional(),
  sort: z.number().int().optional(),
});
const ProjectPatch = z.object({ name: z.string().trim().min(1).max(60).optional(), sort: z.number().int().optional() });

const ExportBody = z.object({
  format: z.literal('audio-deck-board'),
  version: z.literal(1),
  exportedAt: z.string().optional(),
  projects: z.array(z.object({
    name: z.string().max(60),
    pages: z.array(z.object({
      name: z.string().max(60),
      cols: z.number(),
      rows: z.number(),
      pads: z.array(z.intersection(PadBody, z.object({ slot: z.number().int() }))),
    })),
  })).max(100),
  tracks: z.record(z.string(), z.object({ title: z.string(), artist: z.string().nullable(), album: z.string().nullable(), relDir: z.string(), file: z.string() })).default({}),
  playlists: z.array(z.object({
    id: z.number().int(), name: z.string().max(80), mode: z.enum(['manual', 'auto']), shuffle: z.boolean(), repeat: z.boolean(),
    preset: z.enum(['smooth', 'filter_wash', 'impact_cut']).nullable(), transitionMs: z.number().int().min(500).max(20000), trackIds: z.array(z.string()),
  })).optional(),
});

export function registerBoardRoutes(app: FastifyInstance, board: BoardRepo, hub: Hub) {
  // To Foundry too: its pads window shows the new pads.
  const changed = () => hub.broadcast({ type: 'board.changed' });
  /** Run a change: a BoardError becomes a 400 with its message; anything else stays a server error. */
  const act = <T>(reply: FastifyReply, fn: () => T) => {
    try {
      const out = fn();
      changed();
      return out ?? { ok: true };
    } catch (err) {
      if (err instanceof BoardError) return reply.code(400).send({ error: err.message });
      throw err;
    }
  };
  const bad = (reply: FastifyReply, error: string) => reply.code(400).send({ error });
  const num = (v: string) => Number.parseInt(v, 10);

  app.get('/api/board', async () => board.board());

  app.post('/api/projects', async (req, reply) => {
    const b = Name.safeParse(req.body);
    if (!b.success) return bad(reply, 'Нужно название проекта');
    return act(reply, () => ({ id: board.createProject(b.data.name) }));
  });
  app.patch<{ Params: { id: string } }>('/api/projects/:id', async (req, reply) => {
    const b = ProjectPatch.safeParse(req.body);
    if (!b.success) return bad(reply, 'Неверное название проекта');
    return act(reply, () => board.updateProject(num(req.params.id), b.data));
  });
  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (req, reply) => act(reply, () => board.deleteProject(num(req.params.id))));

  app.post<{ Params: { id: string } }>('/api/projects/:id/pages', async (req, reply) => {
    const b = Name.safeParse(req.body);
    if (!b.success) return bad(reply, 'Нужно название страницы');
    return act(reply, () => ({ id: board.createPage(num(req.params.id), b.data.name) }));
  });
  app.patch<{ Params: { id: string } }>('/api/pages/:id', async (req, reply) => {
    const b = PagePatch.safeParse(req.body);
    if (!b.success) return bad(reply, 'Неверные размеры страницы: до 12 столбцов и 20 строк');
    return act(reply, () => board.updatePage(num(req.params.id), b.data));
  });
  app.delete<{ Params: { id: string } }>('/api/pages/:id', async (req, reply) => act(reply, () => board.deletePage(num(req.params.id))));

  app.put<{ Params: { id: string; slot: string } }>('/api/pages/:id/pads/:slot', async (req, reply) => {
    const b = PadBody.safeParse(req.body);
    if (!b.success) return bad(reply, 'Пэд заполнен не до конца: выберите трек или теги');
    return act(reply, () => board.putPad(num(req.params.id), num(req.params.slot), b.data as PadInput));
  });
  app.post<{ Params: { id: string } }>('/api/pages/:id/pads', async (req, reply) => {
    const b = PadBody.safeParse(req.body);
    if (!b.success) return bad(reply, 'Пэд заполнен не до конца: выберите трек или теги');
    return act(reply, () => board.addPad(num(req.params.id), b.data as PadInput));
  });
  app.patch<{ Params: { id: string } }>('/api/pads/:id', async (req, reply) => {
    const b = z.object({ slot: z.number().int().min(0) }).safeParse(req.body);
    if (!b.success) return bad(reply, 'Неверная ячейка');
    return act(reply, () => board.movePad(num(req.params.id), b.data.slot));
  });
  app.delete<{ Params: { id: string } }>('/api/pads/:id', async (req, reply) => act(reply, () => board.deletePad(num(req.params.id))));

  app.get('/api/export', async (req, reply) => {
    const q = req.query as { project?: string };
    const ids = q.project ? q.project.split(',').map(num).filter(Number.isFinite) : undefined;
    const data = board.export(ids);
    const name = data.projects.length === 1 ? data.projects[0]!.name : words(askedLang(req.query))('все-проекты');
    const safe = name.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
    reply.header('Content-Disposition', `attachment; filename="skald-pads.json"; filename*=UTF-8''${encodeURIComponent(`Skald — ${safe}.json`)}`);
    return data;
  });

  app.post('/api/import', { bodyLimit: 20 * 1024 * 1024 }, async (req, reply) => {
    const b = ExportBody.safeParse(req.body);
    if (!b.success) return bad(reply, 'Это не файл раскладки Skald (или он повреждён)');
    return act(reply, () => board.import(b.data as BoardExport));
  });
}
