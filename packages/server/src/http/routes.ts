// REST API of the library: tracks, tags, covers, peaks and scan control.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { LOOP_AREA_MIN_SEC, type ServerInfo, type Settings, type TrackKind } from '@skald/shared';
import { cacheDirFor, readStoredConfig, saveSettings, type AppConfig } from '../config.ts';
import { originOf } from './guard.ts';
import { pathKey } from '../library/paths.ts';
import { audioFileOf, playsOriginal, type LibraryRepo } from '../library/repo.ts';
import type { Scanner } from '../library/scanner.ts';
import type { TrackRemoval } from '../library/removal.ts';
import type { Hub } from '../ws/hub.ts';
import { computePeaks, makeThumbnail, seamPreview } from '../media/ffmpeg.ts';
import { Limiter } from '../media/queue.ts';

/** Thumbnails are made once per size and kept; concurrent requests share the work. */
const thumbs = new Map<string, Promise<void>>();
/** Thumbnails made at once: each is an FFmpeg process, and opening a big album asks for dozens. */
const thumbMaking = new Limiter(3);
/** Where thumbnails live: one per picture (see coverKey). Earlier versions kept one per track in covers/thumbs. */
export const THUMB_DIR = 'covers/small';

const coverKeys = new Map<string, string>();
/**
 * A picture's own name for its thumbnails: a hash of its content, worked out once per version of the file.
 * An album's tracks share their folder's cover, and identical covers inside the files are one picture too,
 * so the album gets one thumbnail instead of one per track. A replaced picture gets new ones.
 */
async function coverKey(file: string): Promise<string> {
  const st = await stat(file);
  const version = `${file}|${st.size}|${Math.round(st.mtimeMs)}`;
  let key = coverKeys.get(version);
  if (!key) {
    key = createHash('sha1').update(await readFile(file)).digest('hex').slice(0, 20);
    coverKeys.set(version, key);
  }
  return key;
}
const THUMB_SIZES = [96, 192, 320, 480];
/** What a browser is told it gets for each kind of audio file. */
const AUDIO_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.webm': 'audio/webm',
};

/**
 * The Foundry Data folder changed: carry the ready copies over instead of converting the whole library again.
 * Same disk: an instant move; another disk: copy, then remove the old folder.
 */
async function moveCache(from: string, to: string): Promise<number> {
  const count = readdirSync(from).length;
  if (!existsSync(to)) {
    try { renameSync(from, to); return count; } catch { /* another disk */ }
  }
  mkdirSync(to, { recursive: true });
  await cp(from, to, { recursive: true, force: false, errorOnExist: false });
  rmSync(from, { recursive: true, force: true });
  return count;
}

/** Detailed peaks (for zooming into a track) are made on first request and kept. */
const hiPeaks = new Map<string, Promise<void>>();

const Kind = z.enum(['music', 'ambience', 'sfx']);
const Playback = z.enum(['loop', 'shot']);

const Text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().optional();
/** The part an ambience layer repeats, to the hundredth of a second; null: the whole file. */
export const LoopAreaBody = z.object({ start: z.number().min(0), end: z.number().max(360_000) })
  .transform((a) => ({ start: Math.round(a.start * 100) / 100, end: Math.round(a.end * 100) / 100 }))
  .refine((a) => a.end - a.start >= LOOP_AREA_MIN_SEC).nullable();

const TrackPatchBody = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  artist: Text(300),
  album: Text(300),
  genre: Text(100),
  comment: Text(2000),
  trackNo: z.number().int().min(0).max(9999).nullable().optional(),
  year: z.number().int().min(0).max(9999).nullable().optional(),
  hotCues: z.array(z.number().min(0).max(36000).nullable()).max(4).optional(),
  cueNames: z.array(z.string().max(200).nullable()).max(4).optional(),
  kind: Kind.optional(),
  playback: Playback.optional(),
  cueStartSec: z.number().min(0).max(36000).optional(),
  loopArea: LoopAreaBody.optional(),
  gainOffsetDb: z.number().min(-24).max(24).optional(),
  duck: z.boolean().optional(),
  playOriginal: z.boolean().optional(),
});

const BatchBody = z.object({
  ids: z.array(z.string()).min(1).max(5000),
  kind: Kind.optional(),
  playback: Playback.optional(),
  gainOffsetDb: z.number().min(-24).max(24).optional(),
  duck: z.boolean().optional(),
  playOriginal: z.boolean().optional(),
  artist: Text(300),
  album: Text(300),
  genre: Text(100),
  year: z.number().int().min(0).max(9999).nullable().optional(),
  addTags: z.array(z.string().min(1).max(60)).optional(),
  removeTags: z.array(z.string()).optional(),
});

/** A whole library can be picked at once. */
const TrackIds = z.array(z.string().min(1).max(64)).min(1).max(100_000);
const RestoreBody = z.object({ keys: z.array(z.string().min(1).max(4000)).max(100_000).optional(), ids: TrackIds.optional() });
const MANY_IDS = { bodyLimit: 16 * 1024 * 1024 };

/** Tag colours are drawn with a see-through shade of themselves, so only #rrggbb will do. */
const TagColor = z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional();
const TagName = z.string().trim().min(1).max(60).optional();
const TagBody = z.object({ name: TagName, color: TagColor, categoryId: z.number().int().min(1).nullable().optional() });
const CategoryBody = z.object({ name: TagName, color: TagColor });
const OrderBody = z.object({ ids: z.array(z.number().int().min(1)).max(1000) });

const SettingsBody = z.object({
  sourceDirs: z.array(z.string().min(1).max(1000)).max(100),
  foundryDataPath: z.string().max(1000),
  delivery: z.enum(['local', 'upload']).default('local'),
  foundryUrl: z.string().max(500).default(''),
  port: z.number().int().min(1024).max(65535),
});

interface RouteDeps {
  repo: LibraryRepo;
  scanner: Scanner;
  removal: TrackRemoval;
  hub: Hub;
  info: () => ServerInfo;
  configFile: string;
  /** The running config: where the local copies are now. */
  cfg: AppConfig;
  onSettingsChanged?: () => void;
  /** Tracks changed their type (music, ambience, sound): the pads that play them follow. */
  onKindsChanged?: (kinds: ReadonlyMap<string, TrackKind>) => void;
  /** What a layer repeats may have changed for this track (null: for several). */
  onLoopAreas?: (trackId: string | null) => void;
  /** A tag got a new name, or went (`to` is null): the pads that choose by it follow. */
  onTagChanged?: (from: string, to: string | null) => void;
}

export function registerRoutes(app: FastifyInstance, deps: RouteDeps) {
  const { repo, scanner, removal, hub } = deps;
  const tellTags = () => hub.broadcast({ type: 'library.tags', ...repo.tagLists() }, 'console');

  app.get('/api/settings', async () => {
    const s = readStoredConfig(deps.configFile);
    return { sourceDirs: s.sourceDirs, foundryDataPath: s.foundryDataPath, delivery: s.delivery, foundryUrl: s.foundryUrl, port: s.port } satisfies Settings;
  });

  app.put('/api/settings', async (req, reply) => {
    const body = SettingsBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Неверные настройки' });
    const sourceDirs = [...new Set(body.data.sourceDirs.map((d) => path.resolve(d.trim())).filter(Boolean))];
    const missing = sourceDirs.filter((d) => !existsSync(d));
    if (missing.length) return reply.code(400).send({ error: `Папка не найдена: ${missing.join(', ')}` });
    const { delivery } = body.data;
    const foundryDataPath = body.data.foundryDataPath.trim() ? path.resolve(body.data.foundryDataPath.trim()) : '';
    if (delivery === 'local' && foundryDataPath && !existsSync(path.join(foundryDataPath, 'modules'))) {
      return reply.code(400).send({ error: 'Это не папка Data Foundry: в ней нет папки modules.' });
    }
    const foundryUrl = body.data.foundryUrl.trim();
    if (foundryUrl && !originOf(foundryUrl)) return reply.code(400).send({ error: 'Адрес Foundry не похож на адрес сайта. Пример правильного адреса: https://vtt.example.com' });
    const before = readStoredConfig(deps.configFile);
    // The ready copies follow a new Data folder or a change of mode, so nothing is converted again.
    let moved = 0;
    const from = deps.cfg.cacheDir;
    const to = cacheDirFor(delivery, foundryDataPath, deps.cfg.dataDirAbs, before.cacheFolder);
    if (from && to && pathKey(path.resolve(from)) !== pathKey(path.resolve(to)) && existsSync(from)) {
      try {
        moved = await moveCache(from, to);
        repo.rebaseCachePaths(to);
      } catch (err) {
        return reply.code(500).send({ error: `Не удалось перенести готовые треки: ${(err as Error).message}` });
      }
    }
    saveSettings(deps.configFile, { sourceDirs, foundryDataPath, delivery, foundryUrl, port: body.data.port });
    deps.onSettingsChanged?.();
    return { saved: true, restarting: !!deps.onSettingsChanged, moved };
  });

  app.get('/api/info', async () => ({ ...deps.info(), clients: hub.counts, scan: scanner.status }));

  const names = (list?: string) => list?.split(',').map((s) => s.trim()).filter(Boolean);
  app.get('/api/tracks', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    return repo.list({
      q: q.q,
      kind: Kind.safeParse(q.kind).success ? (q.kind as 'music') : undefined,
      dir: q.dir,
      tags: names(q.tags), not: names(q.not), match: q.match === 'any' ? 'any' : 'all',
    });
  });

  app.get('/api/dirs', async () => repo.dirs());

  app.get<{ Params: { id: string } }>('/api/tracks/:id', async (req, reply) => {
    const t = repo.get(req.params.id);
    return t ?? reply.code(404).send({ error: 'Трек не найден' });
  });

  app.patch<{ Params: { id: string } }>('/api/tracks/:id', async (req, reply) => {
    const body = TrackPatchBody.safeParse(req.body);
    if (!body.success) {
      const area = body.error.issues.some((i) => i.path[0] === 'loopArea');
      return reply.code(400).send({ error: area ? 'Отрезок слишком короткий. Минимум — одна секунда' : 'Неверные данные трека. Проверьте год и номер' });
    }
    const before = repo.row(req.params.id);
    const end = body.data.loopArea?.end;
    if (end !== undefined && before?.durationSec && end > before.durationSec + 0.01) return reply.code(400).send({ error: 'Отрезок выходит за конец трека' });
    const t = repo.patch(req.params.id, body.data);
    if (!t) return reply.code(404).send({ error: 'Трек не найден' });
    if (body.data.kind && before?.kind !== body.data.kind) deps.onKindsChanged?.(new Map([[t.id, t.kind]]));
    // A Foundry sound now plays another way: make its copy, or measure its loudness, anew.
    if (before && t.playOriginal !== playsOriginal(before)) scanner.queueTranscode(t.id);
    if (body.data.loopArea !== undefined || body.data.kind || body.data.playback) deps.onLoopAreas?.(t.id);
    const now = repo.get(t.id) ?? t;
    hub.broadcast({ type: 'library.track', track: now }, 'console');
    return now;
  });

  app.post('/api/tracks/batch', async (req, reply) => {
    const body = BatchBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.issues });
    const switching = repo.switching(body.data);
    const updated = repo.batch(body.data);
    if (body.data.kind) deps.onKindsChanged?.(new Map(updated.map((t) => [t.id, t.kind])));
    // Foundry sounds now played another way: make their copies, or measure their loudness, anew.
    for (const id of switching) scanner.queueTranscode(id);
    // Only what changed goes out: consoles patch their list instead of downloading the whole library.
    hub.broadcast({ type: 'library.tracks', tracks: updated }, 'console');
    tellTags();
    if (body.data.kind || body.data.playback) deps.onLoopAreas?.(null);
    return updated;
  });

  /** Take tracks out of the library: their files stay on the disk, the tracks that sound now stay in the library. */
  app.post('/api/tracks/remove', MANY_IDS, async (req, reply) => {
    const body = z.object({ ids: TrackIds }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Не выбраны треки' });
    return removal.remove(body.data.ids);
  });

  app.get('/api/tracks/removed', async () => removal.list());

  /** Bring removed tracks back: those chosen, or all when none are named. */
  app.post('/api/tracks/restore', MANY_IDS, async (req, reply) => {
    const body = RestoreBody.safeParse(req.body ?? {});
    if (!body.success) return reply.code(400).send({ error: 'Не выбраны треки' });
    return removal.restore(body.data);
  });

  /** Forget the edits of a track's details and read them from the file again. */
  app.post<{ Params: { id: string } }>('/api/tracks/:id/reset-meta', async (req, reply) => {
    const row = repo.row(req.params.id);
    if (!row) return reply.code(404).send({ error: 'Трек не найден' });
    repo.clearEdits(row.id);
    await scanner.upsert(row.sourcePath, { force: true });
    return repo.get(row.id);
  });

  app.post<{ Params: { id: string } }>('/api/tracks/:id/retranscode', async (req, reply) => {
    if (!repo.row(req.params.id)) return reply.code(404).send({ error: 'Трек не найден' });
    scanner.queueTranscode(req.params.id);
    return { queued: true };
  });

  app.get<{ Params: { id: string } }>('/api/tracks/:id/cover', async (req, reply) => {
    let file = scanner.dataFile(repo.row(req.params.id)?.coverPath ?? null);
    if (!file || !existsSync(file)) return reply.code(404).send();
    // ?s=: a thumbnail of about that size (the nearest kept size up), so covers stay sharp and light.
    const want = Number((req.query as { s?: string }).s);
    if (want > 0) {
      const size = THUMB_SIZES.find((x) => x >= want) ?? THUMB_SIZES[THUMB_SIZES.length - 1]!;
      const source = file;
      const thumb = scanner.dataFile(`${THUMB_DIR}/${await coverKey(source)}-${size}.jpg`)!;
      if (!existsSync(thumb)) {
        mkdirSync(path.dirname(thumb), { recursive: true });
        let job = thumbs.get(thumb);
        if (!job) {
          job = thumbMaking.run(async () => { if (!existsSync(thumb)) await makeThumbnail(source, thumb, size); }).finally(() => thumbs.delete(thumb));
          thumbs.set(thumb, job);
        }
        try { await job; } catch { /* fall back to the original */ }
      }
      if (existsSync(thumb)) file = thumb;
    }
    const ext = path.extname(file).toLowerCase();
    reply.header('Cache-Control', 'public, max-age=86400');
    reply.type(ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg');
    return reply.send(createReadStream(file));
  });

  /**
   * The source file of a Foundry sound played as it is, for listening in headphones (it has no Skald copy).
   * In parts on request (Range), so the player can jump around a long track.
   */
  app.get<{ Params: { id: string } }>('/api/tracks/:id/source', async (req, reply) => {
    const row = repo.row(req.params.id);
    if (!row || !playsOriginal(row) || !existsSync(row.sourcePath)) return reply.code(404).send({ error: 'Файл трека не найден' });
    const size = (await stat(row.sourcePath)).size;
    reply.header('Accept-Ranges', 'bytes').header('Cache-Control', 'no-cache').type(AUDIO_TYPES[path.extname(row.sourcePath).toLowerCase()] ?? 'application/octet-stream');
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      // "bytes=100-" from 100 on, "bytes=-500" the last 500 bytes.
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
      if (start >= size || start > end) return reply.code(416).header('Content-Range', `bytes */${size}`).send();
      reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`).header('Content-Length', end - start + 1);
      return reply.send(createReadStream(row.sourcePath, { start, end }));
    }
    reply.header('Content-Length', size);
    return reply.send(createReadStream(row.sourcePath));
  });

  /** How the end of a part flows into its beginning, for the game master's own ears: ?start=&end= in seconds. */
  app.get<{ Params: { id: string } }>('/api/tracks/:id/seam', async (req, reply) => {
    const row = repo.row(req.params.id);
    const audio = row ? audioFileOf(row) : null;
    if (!row?.durationSec || !audio || !existsSync(audio)) return reply.code(404).send({ error: 'Файл трека не найден' });
    const q = req.query as { start?: string; end?: string };
    const area = LoopAreaBody.safeParse({ start: Number(q.start), end: Number(q.end) });
    if (!area.success || !area.data || area.data.end > row.durationSec + 0.01) return reply.code(400).send({ error: 'Отрезок слишком короткий. Минимум — одна секунда' });
    reply.header('Cache-Control', 'no-store').type('audio/ogg');
    return reply.send(await seamPreview(audio, area.data, row.durationSec));
  });

  app.get<{ Params: { id: string } }>('/api/tracks/:id/peaks', async (req, reply) => {
    const row = repo.row(req.params.id);
    const audio = row ? audioFileOf(row) : null;
    if ((req.query as { hi?: string }).hi && row && audio && existsSync(audio) && row.durationSec) {
      const hiFile = scanner.dataFile(`peaks/${row.id}.hi.json`)!;
      if (!existsSync(hiFile)) {
        let job = hiPeaks.get(row.id);
        if (!job) { job = computePeaks(audio, row.durationSec, hiFile, 100, 400000).finally(() => hiPeaks.delete(row.id)); hiPeaks.set(row.id, job); }
        await job;
      }
      reply.type('application/json');
      return reply.send(await readFile(hiFile, 'utf8'));
    }
    const file = scanner.dataFile(row?.peaksPath ?? null);
    if (!file || !existsSync(file)) return reply.code(404).send();
    reply.type('application/json');
    return reply.send(await readFile(file, 'utf8'));
  });

  const sameName = (list: readonly { id: number; name: string }[], name: string, but?: number) =>
    list.some((x) => x.id !== but && x.name.toLowerCase() === name.toLowerCase());
  const hasCategory = (id: number) => repo.listCategories().some((c) => c.id === id);

  app.get('/api/tags', async () => repo.listTags());

  app.post('/api/tags', async (req, reply) => {
    const body = TagBody.safeParse(req.body);
    if (!body.success || !body.data.name) return reply.code(400).send({ error: 'Нужно имя тега' });
    const { name, color = null, categoryId = null } = body.data;
    if (sameName(repo.listTags(), name)) return reply.code(409).send({ error: `Тег «${name}» уже есть` });
    if (categoryId !== null && !hasCategory(categoryId)) return reply.code(404).send({ error: 'Категория не найдена' });
    const [id] = repo.ensureTags([name]);
    if (id !== undefined && (color !== null || categoryId !== null)) repo.updateTag(id, { color, categoryId });
    tellTags();
    return repo.listTags();
  });

  app.patch<{ Params: { id: string } }>('/api/tags/:id', async (req, reply) => {
    const body = TagBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Неверное имя или цвет тега' });
    const { name, categoryId } = body.data;
    const id = Number(req.params.id);
    const before = repo.listTags().find((t) => t.id === id);
    if (!before) return reply.code(404).send({ error: 'Тег не найден' });
    if (name && sameName(repo.listTags(), name, id)) return reply.code(409).send({ error: `Тег «${name}» уже есть` });
    if (categoryId && !hasCategory(categoryId)) return reply.code(404).send({ error: 'Категория не найдена' });
    if (Object.values(body.data).some((v) => v !== undefined)) repo.updateTag(id, body.data);
    // A new name shows on every track that has the tag; a new colour or category only in the tag lists.
    if (name && name !== before.name) {
      deps.onTagChanged?.(before.name, name);
      hub.broadcast({ type: 'library.changed' }, 'console');
    } else tellTags();
    return repo.listTags();
  });

  app.delete<{ Params: { id: string } }>('/api/tags/:id', async (req) => {
    const id = Number(req.params.id);
    const gone = repo.listTags().find((t) => t.id === id);
    repo.deleteTag(id);
    if (gone) deps.onTagChanged?.(gone.name, null);
    hub.broadcast({ type: 'library.changed' }, 'console');
    return repo.listTags();
  });

  app.get('/api/tag-categories', async () => repo.listCategories());

  app.post('/api/tag-categories', async (req, reply) => {
    const body = CategoryBody.safeParse(req.body);
    if (!body.success || !body.data.name) return reply.code(400).send({ error: 'Нужно название категории' });
    if (sameName(repo.listCategories(), body.data.name)) return reply.code(409).send({ error: `Категория «${body.data.name}» уже есть` });
    repo.createCategory(body.data.name, body.data.color ?? null);
    tellTags();
    return repo.listCategories();
  });

  app.patch<{ Params: { id: string } }>('/api/tag-categories/:id', async (req, reply) => {
    const body = CategoryBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Неверное название или цвет категории' });
    const id = Number(req.params.id);
    if (!hasCategory(id)) return reply.code(404).send({ error: 'Категория не найдена' });
    const { name } = body.data;
    if (name && sameName(repo.listCategories(), name, id)) return reply.code(409).send({ error: `Категория «${name}» уже есть` });
    if (Object.values(body.data).some((v) => v !== undefined)) repo.updateCategory(id, body.data);
    tellTags();
    return repo.listCategories();
  });

  app.put('/api/tag-categories/order', async (req, reply) => {
    const body = OrderBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Неверный порядок категорий' });
    repo.orderCategories(body.data.ids.filter(hasCategory));
    tellTags();
    return repo.listCategories();
  });

  app.delete<{ Params: { id: string } }>('/api/tag-categories/:id', async (req) => {
    repo.deleteCategory(Number(req.params.id));
    tellTags();
    return repo.listCategories();
  });

  app.get('/api/scan/status', async () => scanner.status);
}
