// The pads window in Foundry: it hangs from the "Пэды" button of the Skald panel (its top right corner at the button),
// over the sidebar, with a choice of project and page and the page's whole grid, empty cells too, as on the console. A press is the same as on the console (the app decides what pressing again does), so
// the game master can run a session from one screen. It stays open until closed: pads are pressed many times.
// A pad dragged onto another cell moves there, as on the console (a pad already there takes its place).
import { PAD_COLORS, padStatus, type FoundryPadPage, type Pad, type PadType } from '@skald/shared';
import type { Bridge } from './bridge.ts';
import { plural, tr } from './i18n.ts';

const PAGE_KEY = 'skald.pads.page';
/** No answer from the app this long after asking: it is older than the module. */
const ANSWER_MS = 2500;
/** The window keeps this far from the screen's edges. */
const MARGIN = 12;
/** Between the button and the window hanging from it. */
const GAP = 2;
/** What a pad of this window carries while dragged. */
const PAD_MIME = 'application/x-skald-pad';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const KIND: Record<PadType, () => string> = {
  track: () => tr('Трек'),
  tag_pool: () => tr('Пул'),
  playlist: () => tr('Плейлист'),
  ambience_layer: () => tr('Слой'),
  ambience_scene: () => tr('Сцена'),
  sfx: () => tr('Звук'),
};

function savedPage(): number | undefined {
  try { const n = Number(localStorage.getItem(PAGE_KEY)); return n > 0 ? n : undefined; } catch { return undefined; }
}

export class PadsWindow {
  readonly el = document.createElement('div');
  #open = false;
  #page: FoundryPadPage | null = null;
  #pools = new Map<number, Set<string>>();
  #anchor: HTMLElement | null = null;
  #waiting: number | undefined;
  #stale = false;
  /** The pad being dragged to another cell. */
  #dragging: number | null = null;
  #target: HTMLElement | null = null;

  constructor(private readonly bridge: Bridge, private readonly consoleUrl: () => string) {
    this.el.className = 'skald-pads';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', tr('Пэды Skald'));
    this.el.addEventListener('click', (e) => this.#onClick(e));
    this.el.addEventListener('change', (e) => {
      const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-pads-page]');
      if (sel) this.#ask(Number(sel.value));
    });
    // The tiles are not buttons, so that Firefox lets them be dragged: Enter and Space press them.
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tile = (e.target as HTMLElement).closest<HTMLElement>('[data-pad]');
      if (!tile) return;
      e.preventDefault();
      this.bridge.command({ type: 'cmd.pad', padId: Number(tile.dataset.pad) });
    });
    this.#dragAndDrop();
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.#open) this.close(); });
    window.addEventListener('resize', () => { if (this.#open) this.#place(); });
    // The sidebar scrolls: the window follows its button.
    document.addEventListener('scroll', () => { if (this.#open) this.#place(); }, { capture: true, passive: true });
    injectStyle();
  }

  get isOpen() { return this.#open; }

  toggle(anchor: HTMLElement) {
    if (this.#open) this.close();
    else this.open(anchor);
  }

  open(anchor: HTMLElement) {
    this.#anchor = anchor;
    this.#open = true;
    if (!this.el.isConnected) document.body.append(this.el);
    this.#draw();
    this.#place();
    // Slide out on the next frame, so the move from the start position plays.
    requestAnimationFrame(() => this.el.classList.add('open'));
    this.#ask(this.#page?.page.id ?? savedPage());
  }

  close() {
    this.#open = false;
    this.el.classList.remove('open');
    window.clearTimeout(this.#waiting);
    window.setTimeout(() => { if (!this.#open) this.el.remove(); }, 200);
    this.onToggle?.();
  }

  /** The panel's button shows whether the window is open. */
  onToggle: (() => void) | null = null;

  /** A page from the app. */
  show(page: FoundryPadPage) {
    window.clearTimeout(this.#waiting);
    this.#stale = false;
    this.#page = page;
    this.#pools = new Map(Object.entries(page.pools).map(([id, ids]) => [Number(id), new Set(ids)]));
    try { localStorage.setItem(PAGE_KEY, String(page.page.id)); } catch { /* private mode */ }
    if (this.#open) { this.#draw(); this.#place(); }
  }

  /** The pads changed on the console: ask again if the window is open. */
  boardChanged() {
    if (this.#open && this.#page) this.#ask(this.#page.page.id);
  }

  /** What plays changed: light the pads that play (the window is not rebuilt). */
  update() {
    if (!this.#open) return;
    if (!this.bridge.connected) { this.#draw(); return; }
    const page = this.#page;
    if (!page) return;
    const now = Date.now() + this.bridge.skew;
    for (const pad of page.pads) {
      const tile = this.el.querySelector<HTMLElement>(`[data-pad="${pad.id}"]`);
      if (!tile) continue;
      const st = padStatus(pad, this.bridge.view, now, (p, id) => !!this.#pools.get(p.id)?.has(id));
      tile.classList.toggle('on', st === 'on');
      tile.classList.toggle('cued', st === 'cued');
      tile.setAttribute('aria-pressed', String(st === 'on'));
    }
  }

  /** Pads move by dragging; Foundry does not see these drags (they stop at the window). */
  #dragAndDrop() {
    const cellOf = (e: DragEvent) => (this.#dragging === null ? null : (e.target as HTMLElement).closest<HTMLElement>('.sp-grid [data-slot]'));
    const mark = (cell: HTMLElement | null) => {
      if (cell === this.#target) return;
      this.#target?.classList.remove('drop');
      this.#target = cell;
      cell?.classList.add('drop');
    };
    this.el.addEventListener('dragstart', (e) => {
      const tile = (e.target as HTMLElement).closest<HTMLElement>('[data-pad]');
      if (!tile || !e.dataTransfer) return;
      e.stopPropagation();
      this.#dragging = Number(tile.dataset.pad);
      e.dataTransfer.setData(PAD_MIME, String(this.#dragging));
      e.dataTransfer.effectAllowed = 'move';
      tile.classList.add('dragging');
    });
    this.el.addEventListener('dragover', (e) => {
      const cell = cellOf(e);
      if (!cell) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      mark(cell);
    });
    this.el.addEventListener('dragleave', (e) => { if (!this.el.contains(e.relatedTarget as Node | null)) mark(null); });
    this.el.addEventListener('drop', (e) => {
      const cell = cellOf(e);
      mark(null);
      if (!cell || this.#dragging === null) return;
      e.preventDefault();
      e.stopPropagation();
      this.#move(this.#dragging, Number(cell.dataset.slot));
    });
    this.el.addEventListener('dragend', () => {
      this.#dragging = null;
      mark(null);
      this.el.querySelector('.sp-pad.dragging')?.classList.remove('dragging');
    });
  }

  /** At once on screen, then in the app: it answers with the board anew. */
  #move(id: number, slot: number) {
    const page = this.#page;
    const pad = page?.pads.find((p) => p.id === id);
    if (!page || !pad || pad.slot === slot) return;
    const other = page.pads.find((p) => p.slot === slot);
    if (other) other.slot = pad.slot;
    pad.slot = slot;
    this.#draw();
    this.bridge.command({ type: 'cmd.pad.move', padId: id, slot });
  }

  #ask(page?: number) {
    if (!this.bridge.connected) { this.#draw(); return; }
    this.bridge.requestPads(page);
    window.clearTimeout(this.#waiting);
    this.#waiting = window.setTimeout(() => { this.#stale = true; this.#draw(); }, ANSWER_MS);
  }

  #place() {
    // The panel is drawn anew now and then: its button then is a new element.
    if (!this.#anchor?.isConnected) this.#anchor = document.querySelector<HTMLElement>('.skald-panel .ad-pads');
    // Hanging from the button: the window's top right corner meets the button's bottom right one, and the window opens
    // down and to the left over the sidebar, as wide as the grid needs and the screen allows.
    const at = this.#anchor?.getBoundingClientRect();
    const shown = !!at && at.width > 0;
    const right = shown ? Math.max(MARGIN, window.innerWidth - at.right) : MARGIN;
    const top = shown ? at.bottom + GAP : 80;
    this.el.style.right = `${right}px`;
    this.el.style.top = `${top}px`;
    this.el.style.maxWidth = `${Math.max(280, window.innerWidth - right - MARGIN)}px`;
    this.el.style.maxHeight = `${Math.max(200, window.innerHeight - top - MARGIN)}px`;
  }

  #draw() {
    const head = (choice: string) => `
      <header>
        <i class="fa-solid fa-table-cells-large"></i>${choice}
        <button type="button" class="sp-icon" data-pads-act="console" data-tooltip="${tr('Открыть пульт')}" aria-label="${tr('Открыть пульт')}"><i class="fa-solid fa-arrow-up-right-from-square"></i></button>
        <button type="button" class="sp-icon" data-pads-act="close" data-tooltip="${tr('Закрыть (Esc)')}" aria-label="${tr('Закрыть')}"><i class="fa-solid fa-xmark"></i></button>
      </header>`;
    if (!this.bridge.connected) {
      this.el.innerHTML = `${head(`<strong>${tr('Пэды')}</strong>`)}<p class="sp-note">${tr('Пульт не подключён. Запустите приложение «Skald» на этом компьютере.')}</p>`;
      return;
    }
    const page = this.#page;
    if (!page) {
      this.el.innerHTML = `${head(`<strong>${tr('Пэды')}</strong>`)}<p class="sp-note">${this.#stale
        ? tr('Приложение «Skald» старше модуля: обновите его до 0.16.1 или новее, чтобы включать пэды отсюда.')
        : tr('Загружаю пэды…')}</p>`;
      return;
    }
    const choice = `<select data-pads-page aria-label="${tr('Страница пэдов')}">${page.projects.map((p) => `
      <optgroup label="${esc(p.name)}">${p.pages.map((g) => `<option value="${g.id}" ${g.id === page.page.id ? 'selected' : ''}>${esc(page.projects.length > 1 ? `${p.name} · ${g.name}` : g.name)}</option>`).join('')}</optgroup>`).join('')}
    </select>`;
    const bySlot = new Map(page.pads.map((p) => [p.slot, p]));
    const last = Math.max(-1, ...page.pads.map((p) => p.slot));
    const cols = Math.max(1, page.page.cols);
    // The whole grid of the page, as the console shows it: the pads stand where the game master put them.
    const cells = Math.max(cols * Math.max(1, page.page.rows), Math.ceil((last + 1) / cols) * cols);
    const grid = `<div class="sp-grid" style="--cols:${cols}">${Array.from({ length: cells }, (_, slot) => {
      const pad = bySlot.get(slot);
      return pad ? this.#tile(pad, page) : `<span class="sp-cell" data-slot="${slot}"></span>`;
    }).join('')}</div>${page.pads.length ? '' : `<p class="sp-note">${tr('На этой странице нет пэдов. Их добавляют на пульте: «Изменить» на вкладке «Пэды».')}</p>`}`;
    this.el.style.setProperty('--w', `${Math.min(cols, 8) * 96 + 20}px`);
    this.el.innerHTML = `${head(choice)}${grid}`;
    this.update();
  }

  #tile(pad: Pad, page: FoundryPadPage): string {
    const color = pad.color ?? PAD_COLORS[pad.type];
    const missing = page.missing.includes(pad.id);
    const sub = this.#sub(pad, page);
    return `<div role="button" tabindex="0" draggable="true" class="sp-pad ${missing ? 'lost' : ''}" data-pad="${pad.id}" data-slot="${pad.slot}" style="--pc:${esc(color)}" aria-pressed="false"
      data-tooltip="${esc(`${KIND[pad.type]()}: ${pad.label}${sub ? ` — ${sub}` : ''}${missing ? `. ${tr('Трек не найден в библиотеке')}` : ''}`)}">
      <small>${esc(KIND[pad.type]())}${pad.config.scenes?.length ? ` <i class="fa-solid fa-mountain-sun" data-tooltip="${esc(tr('Включается со сценой Foundry'))}"></i>` : ''}</small><b>${esc(pad.label)}</b><span>${esc(sub)}</span></div>`;
  }

  #sub(pad: Pad, page: FoundryPadPage): string {
    const title = (id: string) => page.titles[id] ?? tr('трек не найден');
    const where = 'where' in pad.config ? pad.config.where : undefined;
    const room = where && 'room' in where ? this.bridge.view?.rooms.find((r) => r.id === where.room)?.name : undefined;
    const place = where ? ('room' in where ? `${room ?? tr('комната')} · ` : `${tr('шёпот')} · `) : '';
    switch (pad.type) {
      case 'track': return place + title(pad.config.trackId);
      case 'tag_pool': return `${place}${pad.config.tags.join(' + ') || tr('без тегов')} · ${page.pools[pad.id]?.length ?? 0}`;
      case 'playlist': return place + (page.playlists[pad.config.playlistId] ?? tr('плейлист удалён'));
      case 'ambience_layer': case 'sfx': return place + title(pad.config.trackId);
      case 'ambience_scene': return `${place}${pad.config.layers.length} ${plural(pad.config.layers.length, 'слой|слоя|слоёв')}`;
    }
  }

  #onClick(e: MouseEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-pad], [data-pads-act]');
    if (!el) return;
    e.preventDefault();
    if (el.dataset.pad) { this.bridge.command({ type: 'cmd.pad', padId: Number(el.dataset.pad) }); return; }
    if (el.dataset.padsAct === 'close') this.close();
    if (el.dataset.padsAct === 'console') window.open(this.consoleUrl(), '_blank', 'noopener');
  }
}

function injectStyle() {
  if (document.getElementById('skald-pads-style')) return;
  const style = document.createElement('style');
  style.id = 'skald-pads-style';
  // Only transform and opacity move (the slide and the lit pads' glow is drawn once): smooth on any computer.
  style.textContent = `
.skald-pads { position: fixed; z-index: 100; transform-origin: top right; width: var(--w, 420px); min-width: 280px; max-height: calc(100vh - 16px); display: flex; flex-direction: column;
  border: 1px solid var(--color-border, rgba(255,255,255,.18)); border-radius: 8px; background: rgba(18,16,20,.96); color: #eee; box-shadow: 0 10px 30px rgba(0,0,0,.6);
  font-size: 13px; opacity: 0; transform: translateY(-10px) scale(.98); transition: opacity .16s ease, transform .22s ease; pointer-events: none; }
.skald-pads.open { opacity: 1; transform: none; pointer-events: auto; }
@media (prefers-reduced-motion: reduce) { .skald-pads { transition: none; } }
.skald-pads header { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,.1); }
.skald-pads header strong { flex: 1; }
.skald-pads header select { flex: 1; min-width: 0; height: 26px; }
.skald-pads .sp-icon { flex: 0 0 24px; width: 24px; height: 24px; min-height: 0; padding: 0; margin: 0; display: grid; place-items: center; font-size: 11px; }
.skald-pads .sp-note { margin: 0; padding: 10px; font-size: 12px; opacity: .85; }
.skald-pads .sp-grid { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: 6px; padding: 8px; overflow-y: auto; }
.skald-pads .sp-cell { min-height: 64px; border-radius: 6px; border: 1px dashed rgba(255,255,255,.07); }
.skald-pads .sp-pad { position: relative; min-height: 64px; margin: 0; padding: 5px 6px; cursor: pointer; user-select: none; outline: none; display: flex; flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 1px;
  text-align: left; line-height: 1.2; color: #f2f2f2; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--pc) 55%, transparent);
  background: linear-gradient(180deg, color-mix(in srgb, var(--pc) 30%, #1c1a1f), color-mix(in srgb, var(--pc) 14%, #141216)); overflow: hidden; }
.skald-pads .sp-pad::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity .2s;
  box-shadow: inset 0 0 0 2px var(--pc), inset 0 0 16px color-mix(in srgb, var(--pc) 70%, transparent); }
.skald-pads .sp-pad.on::after { opacity: 1; }
.skald-pads .sp-pad.cued::after { opacity: .45; }
.skald-pads .sp-pad:hover { filter: brightness(1.12); }
.skald-pads .sp-pad:active { transform: scale(.97); }
.skald-pads .sp-pad.lost { opacity: .5; }
.skald-pads .sp-pad:focus-visible { box-shadow: 0 0 0 2px #e0ae4a; }
.skald-pads .sp-pad.dragging { opacity: .35; }
.skald-pads .sp-cell.drop, .skald-pads .sp-pad.drop { box-shadow: inset 0 0 0 2px #6fcf8f; border-color: #6fcf8f; }
.skald-pads .sp-pad small { font-size: 9px; letter-spacing: .06em; text-transform: uppercase; opacity: .7; color: color-mix(in srgb, var(--pc) 45%, #fff); }
.skald-pads .sp-pad b { font-size: 12px; font-weight: 700; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.skald-pads .sp-pad span { margin-top: auto; max-width: 100%; font-size: 10px; opacity: .7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.skald-panel .ad-actions button.ad-pads[aria-expanded="true"] { background: linear-gradient(180deg, #c58f2e, #a6741f); border-color: #e0ae4a; box-shadow: inset 0 2px 5px rgba(0,0,0,.45); }
`;
  document.head.append(style);
}
