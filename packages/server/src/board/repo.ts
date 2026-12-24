// Soundboard storage: projects → pages → pads, plus the portable JSON export and its import.
import path from 'node:path';
import { asc, eq } from 'drizzle-orm';
import type { Board, BoardExport, ImportResult, Pad, PadConfigFor, PadInput, PadType, Page, Project, TrackKind } from '@skald/shared';
import type { Db } from '../db/index.ts';
import { pads, pages, projects, tracks } from '../db/schema.ts';
import { PlaylistRepo } from '../playlists/repo.ts';
import { tr } from '../i18n.ts';

type PadRow = typeof pads.$inferSelect;

export const DEFAULT_COLS = 8;
export const DEFAULT_ROWS = 5;

/** A mistake the user can fix: the route answers 400 with this message. */
export class BoardError extends Error {}

const toPad = (r: PadRow): Pad => ({ id: r.id, pageId: r.pageId, slot: r.slot, type: r.type, label: r.label, color: r.color, config: r.config } as Pad);

/** Track ids a pad points at (to export their descriptions and re-link them on import). */
type PadLike = { [K in PadType]: { type: K; config: PadConfigFor[K] } }[PadType];

export function padTrackIds(p: PadLike): string[] {
  switch (p.type) {
    case 'track': case 'ambience_layer': case 'sfx': return [p.config.trackId];
    case 'ambience_scene': return p.config.layers.map((l) => l.trackId);
    case 'tag_pool': case 'playlist': return [];
  }
}

function mapPadTracks(p: PadInput, map: (id: string) => string): PadInput {
  switch (p.type) {
    case 'track': return { ...p, config: { ...p.config, trackId: map(p.config.trackId) } };
    case 'ambience_layer': return { ...p, config: { ...p.config, trackId: map(p.config.trackId) } };
    case 'sfx': return { ...p, config: { ...p.config, trackId: map(p.config.trackId) } };
    case 'ambience_scene': return { ...p, config: { ...p.config, layers: p.config.layers.map((l) => ({ ...l, trackId: map(l.trackId) })) } };
    case 'tag_pool': case 'playlist': return p;
  }
}

export class BoardRepo {
  constructor(private readonly db: Db) {}

  /** A fresh library gets one project with one page, so the board is never empty. */
  ensureDefault() {
    if (this.db.select({ id: projects.id }).from(projects).limit(1).get()) return;
    this.createProject(tr('Общее'));
  }

  board(): Board {
    const pageRows = this.db.select().from(pages).orderBy(asc(pages.sort), asc(pages.id)).all();
    const list: Project[] = this.db.select().from(projects).orderBy(asc(projects.sort), asc(projects.id)).all().map((p) => ({
      id: p.id, name: p.name, sort: p.sort,
      pages: pageRows.filter((g) => g.projectId === p.id).map((g): Page => ({ id: g.id, projectId: g.projectId, name: g.name, sort: g.sort, cols: g.cols, rows: g.rows })),
    }));
    return { projects: list, pads: this.db.select().from(pads).all().map(toPad) };
  }

  // ------------------------------------------------------------ projects and pages

  createProject(name: string, withPage = true): number {
    const sort = this.db.select({ id: projects.id }).from(projects).all().length;
    const id = Number(this.db.insert(projects).values({ name: name.trim() || tr('Проект'), sort }).run().lastInsertRowid);
    if (withPage) this.createPage(id, tr('Главная'));
    return id;
  }

  updateProject(id: number, p: { name?: string; sort?: number }) {
    this.db.update(projects).set(p).where(eq(projects.id, id)).run();
  }

  deleteProject(id: number) {
    if (this.db.select({ id: projects.id }).from(projects).all().length <= 1) throw new BoardError('Это последний проект: его нельзя удалить');
    this.db.delete(projects).where(eq(projects.id, id)).run();
  }

  createPage(projectId: number, name: string, cols = DEFAULT_COLS, rows = DEFAULT_ROWS): number {
    if (!this.db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).get()) throw new BoardError('Проект не найден');
    const sort = this.db.select({ id: pages.id }).from(pages).where(eq(pages.projectId, projectId)).all().length;
    return Number(this.db.insert(pages).values({ projectId, name: name.trim() || tr('Страница'), sort, cols, rows }).run().lastInsertRowid);
  }

  updatePage(id: number, p: { name?: string; cols?: number; rows?: number; sort?: number }) {
    const page = this.#page(id);
    const cols = p.cols ?? page.cols;
    const rows = p.rows ?? page.rows;
    const cut = this.padsOf(id).filter((x) => x.slot >= cols * rows);
    if (cut.length) throw new BoardError(`Сетка ${cols}×${rows} мала: ${cut.length} пэд(ов) окажутся за её краем. Сначала переместите их.`);
    this.db.update(pages).set({ ...p, cols, rows }).where(eq(pages.id, id)).run();
  }

  deletePage(id: number) {
    const page = this.#page(id);
    if (this.db.select({ id: pages.id }).from(pages).where(eq(pages.projectId, page.projectId)).all().length <= 1) {
      throw new BoardError('Это последняя страница проекта: удалите проект целиком или добавьте другую страницу');
    }
    this.db.delete(pages).where(eq(pages.id, id)).run();
  }

  #page(id: number) {
    const page = this.db.select().from(pages).where(eq(pages.id, id)).get();
    if (!page) throw new BoardError('Страница не найдена');
    return page;
  }

  // ------------------------------------------------------------ pads

  pad(id: number): Pad | null {
    const r = this.db.select().from(pads).where(eq(pads.id, id)).get();
    return r ? toPad(r) : null;
  }

  padsOf(pageId: number): Pad[] {
    return this.db.select().from(pads).where(eq(pads.pageId, pageId)).all().map(toPad);
  }

  /**
   * Tracks changed their type: the pads that play one of them take the matching look (a music pad, a sound pad, an
   * ambience layer pad), keeping their name, colour, place and where they play (a whisper only for sounds and ambience,
   * as music is not whispered). Returns how many pads changed.
   */
  followKinds(kinds: ReadonlyMap<string, TrackKind>): number {
    const want: Record<TrackKind, PadType> = { music: 'track', sfx: 'sfx', ambience: 'ambience_layer' };
    let changed = 0;
    for (const pad of this.db.select().from(pads).all().map(toPad)) {
      if (pad.type !== 'track' && pad.type !== 'sfx' && pad.type !== 'ambience_layer') continue;
      const kind = kinds.get(pad.config.trackId);
      if (!kind || want[kind] === pad.type) continue;
      const { trackId, where, repress, scenes } = pad.config;
      const room = where && 'room' in where ? where : undefined;
      const own = { ...(repress && { repress }), ...(scenes?.length && { scenes }) };
      const volume = pad.type === 'ambience_layer' ? pad.config.volume : 1;
      const next: Pick<PadInput, 'type' | 'config'> = kind === 'music' ? { type: 'track', config: { trackId, mode: 'transition', preset: null, ...(room && { where: room }), ...own } }
        : kind === 'sfx' ? { type: 'sfx', config: { trackId, duck: null, ...(where && { where }), ...own } }
        : { type: 'ambience_layer', config: { trackId, volume, ...(where && { where }), ...own } };
      this.db.update(pads).set(next).where(eq(pads.id, pad.id)).run();
      changed++;
    }
    return changed;
  }

  /**
   * A tag got a new name: pool pads keep choosing by it. A deleted tag (`to` is null) stops keeping tracks out of a
   * pool; as a wanted one it stays on the pad, where the editor shows it as gone: without it the pool would quietly
   * take in every track.
   */
  followTag(from: string, to: string | null): number {
    let changed = 0;
    for (const pad of this.db.select().from(pads).all().map(toPad)) {
      if (pad.type !== 'tag_pool') continue;
      const { tags, not = [], ...rest } = pad.config;
      if (to === null ? !not.includes(from) : !tags.includes(from) && !not.includes(from)) continue;
      const next = (list: string[]) => list.map((n) => (n === from ? to : n)).filter((n): n is string => n !== null);
      const out = next(not);
      this.db.update(pads).set({ config: { ...rest, tags: to === null ? tags : next(tags), ...(out.length && { not: out }) } }).where(eq(pads.id, pad.id)).run();
      changed++;
    }
    return changed;
  }

  /** Create or replace the pad in a cell. */
  putPad(pageId: number, slot: number, input: PadInput): Pad {
    const page = this.#page(pageId);
    if (slot < 0 || slot >= page.cols * page.rows) throw new BoardError('Такой ячейки нет на странице');
    const existing = this.padsOf(pageId).find((p) => p.slot === slot);
    const values = { type: input.type, label: input.label.trim() || tr('Пэд'), color: input.color, config: input.config };
    if (existing) {
      this.db.update(pads).set(values).where(eq(pads.id, existing.id)).run();
      return this.pad(existing.id)!;
    }
    const id = Number(this.db.insert(pads).values({ pageId, slot, ...values }).run().lastInsertRowid);
    return this.pad(id)!;
  }

  /** Put a pad in the first free cell of the page. */
  addPad(pageId: number, input: PadInput): Pad {
    const page = this.#page(pageId);
    const used = new Set(this.padsOf(pageId).map((p) => p.slot));
    for (let slot = 0; slot < page.cols * page.rows; slot++) if (!used.has(slot)) return this.putPad(pageId, slot, input);
    throw new BoardError(`На странице «${page.name}» нет свободных ячеек`);
  }

  /** Move a pad to another cell; a pad already there swaps places with it. */
  movePad(id: number, slot: number) {
    const pad = this.pad(id);
    if (!pad) throw new BoardError('Пэд не найден');
    const page = this.#page(pad.pageId);
    if (slot < 0 || slot >= page.cols * page.rows) throw new BoardError('Такой ячейки нет на странице');
    if (slot === pad.slot) return;
    const other = this.padsOf(pad.pageId).find((p) => p.slot === slot);
    this.db.transaction((tx) => {
      // The unique (page, slot) index forbids a direct swap: park one pad outside the grid first.
      if (other) tx.update(pads).set({ slot: -1 - other.id }).where(eq(pads.id, other.id)).run();
      tx.update(pads).set({ slot }).where(eq(pads.id, id)).run();
      if (other) tx.update(pads).set({ slot: pad.slot }).where(eq(pads.id, other.id)).run();
    });
  }

  deletePad(id: number) {
    this.db.delete(pads).where(eq(pads.id, id)).run();
  }

  // ------------------------------------------------------------ export and import

  export(projectIds?: number[]): BoardExport {
    const board = this.board();
    const chosen = board.projects.filter((p) => !projectIds?.length || projectIds.includes(p.id));
    const ids = new Set<string>();
    const out: BoardExport['projects'] = chosen.map((p) => ({
      name: p.name,
      pages: p.pages.map((g) => ({
        name: g.name, cols: g.cols, rows: g.rows,
        pads: board.pads.filter((x) => x.pageId === g.id).sort((a, b) => a.slot - b.slot).map((x) => {
          for (const id of padTrackIds(x)) ids.add(id);
          return { slot: x.slot, type: x.type, label: x.label, color: x.color, config: x.config } as PadInput & { slot: number };
        }),
      })),
    }));
    // Playlists the pads start travel with the board, with their tracks.
    const playlistIds = new Set(board.pads.filter((x) => chosen.some((p) => p.pages.some((g) => g.id === x.pageId)) && x.type === 'playlist').map((x) => (x.config as { playlistId: number }).playlistId));
    const lists = new PlaylistRepo(this.db).list().filter((p) => playlistIds.has(p.id));
    for (const p of lists) for (const id of p.trackIds) ids.add(id);
    const described: BoardExport['tracks'] = {};
    for (const t of this.db.select().from(tracks).all()) {
      if (ids.has(t.id)) described[t.id] = { title: t.title, artist: t.artist, album: t.album, relDir: t.relDir, file: path.basename(t.sourcePath) };
    }
    return {
      format: 'audio-deck-board', version: 1, exportedAt: new Date().toISOString(), projects: out, tracks: described,
      playlists: lists.map((p) => ({ id: p.id, name: p.name, mode: p.mode, shuffle: p.shuffle, repeat: p.repeat, preset: p.preset, transitionMs: p.transitionMs, trackIds: p.trackIds })),
    };
  }

  /** Add the exported projects as new ones. Tracks are found by id, then by folder and title, then by file name. */
  import(data: BoardExport): ImportResult {
    const all = this.db.select({ id: tracks.id, title: tracks.title, relDir: tracks.relDir, sourcePath: tracks.sourcePath, artist: tracks.artist }).from(tracks).all();
    const byId = new Set(all.map((t) => t.id));
    const low = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
    const resolved = new Map<string, string | null>();
    const resolve = (id: string): string | null => {
      if (resolved.has(id)) return resolved.get(id)!;
      let found: string | null = byId.has(id) ? id : null;
      const d = data.tracks?.[id];
      if (!found && d) {
        found = all.find((t) => low(t.title) === low(d.title) && low(t.relDir) === low(d.relDir))?.id
          ?? all.find((t) => low(path.basename(t.sourcePath)) === low(d.file))?.id
          ?? all.find((t) => low(t.title) === low(d.title) && (!d.artist || low(t.artist) === low(d.artist)))?.id
          ?? null;
      }
      resolved.set(id, found);
      return found;
    };
    const names = new Set(this.db.select({ name: projects.name }).from(projects).all().map((p) => p.name));
    const result: ImportResult = { projects: [], pads: 0, missingTracks: 0 };
    this.db.transaction(() => {
      // Playlists first, so playlist pads can point at their new ids.
      const lists = new PlaylistRepo(this.db);
      const playlistIdMap = new Map<number, number>();
      for (const p of data.playlists ?? []) {
        const created = lists.create(p.name, p.trackIds.map((id) => resolve(id)).filter((x): x is string => !!x));
        lists.update(created.id, { mode: p.mode, shuffle: p.shuffle, repeat: p.repeat, preset: p.preset, transitionMs: p.transitionMs });
        playlistIdMap.set(p.id, created.id);
      }
      const remapPlaylist = (pad: PadInput): PadInput => (pad.type === 'playlist'
        ? { ...pad, config: { playlistId: playlistIdMap.get(pad.config.playlistId) ?? pad.config.playlistId } }
        : pad);
      for (const p of data.projects) {
        let name = p.name || tr('Проект');
        if (names.has(name)) { let n = 2; while (names.has(`${name} (${n})`)) n++; name = `${name} (${n})`; }
        names.add(name);
        const projectId = this.createProject(name, false);
        for (const g of p.pages) {
          const cols = Math.min(12, Math.max(1, Math.round(g.cols || DEFAULT_COLS)));
          const rows = Math.min(20, Math.max(1, Math.round(g.rows || DEFAULT_ROWS)));
          const pageId = this.createPage(projectId, g.name, cols, rows);
          for (const x of g.pads) {
            if (x.slot < 0 || x.slot >= cols * rows) continue;
            let missing = false;
            const pad = remapPlaylist(mapPadTracks(x, (id) => { const r = resolve(id); if (!r) missing = true; return r ?? id; }));
            if (missing) result.missingTracks++;
            this.putPad(pageId, x.slot, pad);
            result.pads++;
          }
        }
        if (!p.pages.length) this.createPage(projectId, tr('Главная'));
        result.projects.push(name);
      }
    });
    return result;
  }
}
