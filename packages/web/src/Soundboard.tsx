// Soundboard: projects and pages of pads. On a wide screen the page is a fixed grid (empty cells keep their
// place for muscle memory); on a phone it is three big tiles per row. Edit mode adds, edits and moves pads.
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { BoardExport, Pad, PadWhere, Page, Project } from '@skald/shared';
import { useMenu } from './ContextMenu.tsx';
import { Dialog } from './Dialog.tsx';
import { api } from './api.ts';
import { carriesTracks, dragPad, droppedTracks } from './dnd.ts';
import { MiniLibrary } from './MiniLibrary.tsx';
import { padInputFor } from './TrackPanel.tsx';
import { PadEditor } from './PadEditor.tsx';
import type { Preview } from './LibraryPicker.tsx';
import { padMenu, padMenuTitle, pageMenu } from './padMenus.ts';
import { PAD_DEFAULT_COLOR, PAD_LABEL, padStatus, padSubtitle, padTracksMissing, type PadStatus } from './padState.ts';
import { useStore } from './store.ts';
import { Icon } from './ui.tsx';
import { useNow, usePref } from './util.ts';
import { LAYER_MAX, padSound, usePadVolume } from './padVolume.ts';
import { useStudio } from './theme.ts';
import { StudioPad } from './console/StudioPad.tsx';
import type { PlayingView } from '@skald/shared';
import { tr } from './i18n.ts';
import { nameOf, usePeople } from './players.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const note = (m: string) => useStore.setState({ notice: m });

/**
 * The page tabs: one row that scrolls sideways with a soft fade at the edge that has more, the open page
 * kept in view. In edit mode a «+» for a new page stays pinned after the row instead of scrolling away.
 */
function PageStrip({ pages, current, onShow, onAdd, onMenu, short, studio }: {
  pages: Page[]; current: number; onShow: (id: number) => void; onAdd: (() => void) | null; onMenu: (e: MouseEvent, page: Page) => void; short: boolean; studio: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = () => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [current, pages.length]);
  return (
    <div className="st-pages">
      <div ref={ref} onScroll={measure} role="tablist" aria-label={tr('Страницы')}
        className={`st-pages-scroll no-scrollbar ${edges.left ? 'fade-l' : ''} ${edges.right ? 'fade-r' : ''}`}>
        {pages.map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={g.id === current} onClick={() => onShow(g.id)} onContextMenu={(e) => onMenu(e, g)} className="st-btn st-mode">
            {studio && <span className="st-dot" />}{g.name}
          </button>
        ))}
      </div>
      {onAdd && (
        <button type="button" onClick={onAdd} className={`st-btn st-mode st-addpage ${short ? 'st-icon' : ''}`} aria-label={tr('Новая страница')} title={tr('Новая страница')}>
          {short ? <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" /></svg> : tr('+ Страница')}
        </button>
      )}
    </div>
  );
}

/** Width of an element; the callback ref picks it up whenever it appears. */
function useWidth() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width] as const;
}

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <Dialog onClose={onClose} dirty={false} label={title} panelClass="w-full max-w-sm rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-2">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
        </div>
        <div className="p-4">{children}</div>
    </Dialog>
  );
}

function NameForm({ initial = '', submit, onDone }: { initial?: string; submit: (name: string) => Promise<unknown>; onDone: () => void }) {
  const [name, setName] = useState(initial);
  const go = () => { if (name.trim()) submit(name.trim()).then(onDone).catch(fail); };
  return (
    <div className="space-y-3">
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} maxLength={60} aria-label={tr('Название')}
        className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3" />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-md border border-line px-3 py-2 text-sm text-ink-2">{tr('Отмена')}</button>
        <button type="button" disabled={!name.trim()} onClick={go} className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-bg disabled:opacity-40">{tr('Сохранить')}</button>
      </div>
    </div>
  );
}

function SizeForm({ page, onDone }: { page: Page; onDone: () => void }) {
  const [cols, setCols] = useState(page.cols);
  const [rows, setRows] = useState(page.rows);
  const num = 'w-20 rounded-md border border-line bg-bg px-3 py-2 text-sm';
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-3">{tr('Сколько ячеек в странице на широком экране. На телефоне пэды всегда идут по три в ряд.')}</p>
      <div className="flex items-center gap-2 text-sm">
        <input type="number" min={1} max={12} value={cols} onChange={(e) => setCols(Number(e.target.value))} aria-label={tr('Столбцов')} className={num} />
        <span className="text-ink-3">×</span>
        <input type="number" min={1} max={20} value={rows} onChange={(e) => setRows(Number(e.target.value))} aria-label={tr('Строк')} className={num} />
        <span className="text-xs text-ink-3">{tr('столбцов × строк')}</span>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-md border border-line px-3 py-2 text-sm text-ink-2">{tr('Отмена')}</button>
        <button type="button" onClick={() => api.updatePage(page.id, { cols, rows }).then(onDone).catch(fail)} className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-bg">{tr('Сохранить')}</button>
      </div>
    </div>
  );
}

function PadTile({ pad, status, subtitle, missing, editing, tall, sound, onPress, onNext, onMenu }: {
  pad: Pad; status: PadStatus; subtitle: string; missing: boolean; editing: boolean; tall: boolean; sound: PlayingView | null; onPress: () => void; onNext: () => void;
  onMenu: (e: MouseEvent) => void;
}) {
  const vol = usePadVolume(sound, !editing);
  const color = pad.color ?? PAD_DEFAULT_COLOR[pad.type];
  const on = status === 'on';
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress(); } };
  return (
    <div ref={vol.wheelRef} role="button" tabIndex={0} onClick={onPress} onContextMenu={onMenu} onKeyDown={key} aria-pressed={on} title={`${PAD_LABEL[pad.type]}: ${pad.label}${editing ? tr(' — изменить') : ''}${vol.value !== null ? tr('. Колёсико — громкость слоя') : ''}`}
      draggable onDragStart={(e) => { if (editing) { e.dataTransfer.setData('text/plain', String(pad.id)); e.dataTransfer.effectAllowed = 'move'; } else dragPad(e, pad.id, pad.label); }}
      style={{ borderColor: on ? color : `${color}88`, background: on ? `${color}66` : `${color}22`, boxShadow: on ? `0 0 0 2px ${color}, 0 0 18px ${color}55` : undefined }}
      className={`group relative flex min-w-0 cursor-pointer select-none flex-col justify-between overflow-hidden rounded-xl border p-2 text-left outline-none transition active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ok ${tall ? 'min-h-[92px]' : 'min-h-[72px]'} ${missing ? 'opacity-50' : ''} ${status === 'cued' ? 'border-dashed' : ''}`}>
      <span className={`flex min-w-0 items-center gap-1 text-xs uppercase tracking-wide text-ink-2/80 ${pad.type === 'tag_pool' && !editing ? 'pr-7' : ''}`}>
        {on && <span className="live-dot size-1.5 shrink-0 rounded-full bg-ink" />}
        <span className="truncate">{status === 'cued' ? tr('в деке') : PAD_LABEL[pad.type]}</span>
      </span>
      <span className="my-0.5 line-clamp-2 text-sm font-semibold leading-tight text-ink">{pad.label}</span>
      <span className="truncate text-xs text-ink-2/70">{missing ? tr('трек не найден') : subtitle}</span>
      {pad.type === 'tag_pool' && !editing && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onNext(); }} aria-label={tr`Следующий трек: ${pad.label}`} title={tr('Следующий трек из пула')}
          className="absolute right-1 top-1 grid size-7 place-items-center rounded-md bg-bg/60 text-ink-2 hover:text-ink">
          <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true"><path fill="currentColor" d="M6 6l8.5 6L6 18zm9 0h2v12h-2z" /></svg>
        </button>
      )}
      {editing && <span className="absolute right-1.5 top-1.5 text-ink-3"><Icon name="flag" className="size-3" /></span>}
      {vol.value !== null && (
        <span className="absolute inset-x-2 bottom-1 h-1 overflow-hidden rounded-full bg-bg/50" aria-hidden="true">
          <span className="block h-full rounded-full bg-ink/80" style={{ width: `${(vol.value / LAYER_MAX) * 100}%` }} />
        </span>
      )}
    </div>
  );
}

/** `preview`: listening to a track at the GM's own computer, for the pad editor's library. */
export function Soundboard({ preview }: { preview?: Preview }) {
  const board = useStore((s) => s.board);
  const tracks = useStore((s) => s.tracks);
  const playback = useStore((s) => s.playback);
  const send = useStore((s) => s.send);
  const skew = useStore((s) => s.clockSkew);
  const foundryOn = useStore((s) => s.foundry.connected);
  const playlists = useStore((s) => s.playlists);
  const people = usePeople();
  /** Where a pad plays when not at the table: the room's name, or "→ Илья". */
  const place = (w: PadWhere) => ('room' in w
    ? playback?.rooms.find((r) => r.id === w.room)?.name ?? tr('комната убрана')
    : `→ ${w.to.map((id) => nameOf(people, id)).join(', ')}`);
  const [pagePref, setPagePref] = usePref<string>('skald.page', '');
  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState<{ slot: number; pad: Pad | null } | null>(null);
  const [dialog, setDialog] = useState<'newProject' | 'renameProject' | 'newPage' | 'renamePage' | 'size' | null>(null);
  const [menu, setMenu] = useState(false);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [panel, setPanel] = usePref<'on' | 'off'>('skald.padPanel', 'off');
  const fileRef = useRef<HTMLInputElement>(null);
  const [gridRef, width] = useWidth();
  const [barRef, barWidth] = useWidth();
  // Which pad is "on" depends on the clock only while the crossfader moves (the live deck changes halfway);
  // otherwise a playback message redraws the grid, and the clock barely needs to tick.
  const xf = playback?.mix.xfade;
  const crossfading = !!xf && xf.ms > 0 && Date.now() + skew < xf.since + xf.ms + 500;
  const now = useNow(crossfading ? 250 : 5000);
  const studio = useStudio();

  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const allPages = board?.projects.flatMap((p) => p.pages) ?? [];
  const page = allPages.find((g) => String(g.id) === pagePref) ?? allPages[0] ?? null;
  const project: Project | null = board?.projects.find((p) => p.id === page?.projectId) ?? null;
  const pads = useMemo(() => (board?.pads ?? []).filter((p) => p.pageId === page?.id).sort((a, b) => a.slot - b.slot), [board, page?.id]);
  // How many tracks each pool pad draws from: counted when the library or the pads change, not on every redraw.
  const poolSizes = useMemo(() => new Map(pads.flatMap((pad) => (pad.type === 'tag_pool'
    ? [[pad.id, tracks.filter((t) => t.kind === pad.config.kind && pad.config.tags.every((n) => t.tags.includes(n))).length] as const]
    : []))), [pads, tracks]);
  const poolSize = (pad: Pad) => poolSizes.get(pad.id) ?? 0;
  const showPage = (id: number) => setPagePref(String(id));
  const openMenu = useMenu((s) => s.open);

  if (!board || !page || !project) return <p className="px-4 py-10 text-center text-sm text-ink-3">{tr('Загрузка саундборда…')}</p>;

  const compact = width > 0 && width < 560;
  const cells = page.cols * page.rows;
  const bySlot = new Map(pads.map((p) => [p.slot, p]));
  const slots = compact && !editing ? pads.map((p) => p.slot) : Array.from({ length: cells }, (_, i) => i);
  // The fixed grid keeps its columns while a pad stays at least ~88 px wide; on a narrower panel pads reflow
  // (in the same order, empty cells included) into as many columns as fit.
  const fits = width === 0 || (width - 8 * (page.cols - 1)) / page.cols >= 88;
  const cols = compact ? 3 : fits ? page.cols : Math.min(page.cols, Math.max(3, Math.floor((width + 8) / 110)));

  const press = (pad: Pad, action?: 'next') => {
    if (editing) return setEditor({ slot: pad.slot, pad });
    send({ type: 'cmd.pad', padId: pad.id, action });
  };
  const drop = (slot: number, e: DragEvent) => {
    e.preventDefault();
    setDropSlot(null);
    if (carriesTracks(e)) return void dropTracks(slot, droppedTracks(e));
    const id = Number(e.dataTransfer.getData('text/plain'));
    if (id) api.movePad(id, slot).catch(fail);
  };
  /**
   * Tracks dropped on a cell: an empty cell gets a new pad (several tracks fill the next empty cells);
   * a pad that plays one track takes the new one; a scene gets another layer.
   */
  const dropTracks = async (slot: number, ids: string[]) => {
    const list = ids.map((id) => byId.get(id)).filter((t): t is NonNullable<typeof t> => !!t);
    if (!list.length) return;
    const pad = bySlot.get(slot);
    try {
      if (pad) {
        const t = list[0]!;
        if (pad.type === 'track' || pad.type === 'ambience_layer' || pad.type === 'sfx') {
          await api.putPad(page.id, slot, { ...pad, config: { ...pad.config, trackId: t.id } } as never);
          note(tr`Пэд «${pad.label}» теперь играет «${t.title}»`);
        } else if (pad.type === 'ambience_scene') {
          const layers = [...pad.config.layers, ...list.filter((x) => !pad.config.layers.some((l) => l.trackId === x.id)).map((x) => ({ trackId: x.id, volume: 1 }))].slice(0, 6);
          await api.putPad(page.id, slot, { type: 'ambience_scene', label: pad.label, color: pad.color, config: { layers } });
          note(tr`В сцене «${pad.label}» слоёв: ${layers.length}`);
        } else {
          fail(new Error(tr('В этот пэд трек не перетащить: у пула теги, у плейлиста свои треки')));
        }
        return;
      }
      const free = Array.from({ length: cells }, (_, i) => i).filter((i) => i >= slot && !bySlot.has(i));
      for (const [k, t] of list.entries()) {
        const at = free[k];
        if (at === undefined) { fail(new Error(tr('Не хватило свободных ячеек на странице'))); break; }
        await api.putPad(page.id, at, padInputFor(t));
      }
    } catch (e) { fail(e); }
  };
  const importFile = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as BoardExport;
      const r = await api.importBoard(data);
      note(tr`Импортировано: ${r.projects.join(', ')} · пэдов ${r.pads}${r.missingTracks ? tr` · не найдено треков: ${r.missingTracks}` : ''}`);
    } catch (e) {
      fail(e instanceof SyntaxError ? new Error(tr('Файл не читается как JSON')) : e);
    }
  };
  const menuItem = 'block w-full px-3 py-2 text-left text-sm text-ink-2 hover:bg-panel-2 hover:text-ink';
  const onPadMenu = (pad: Pad) => (e: MouseEvent) => openMenu(e, padMenuTitle(pad), padMenu(pad.id, { edit: (p) => setEditor({ slot: p.slot, pad: p }), preview: preview?.onPreview }));
  const onCellMenu = (slot: number) => (e: MouseEvent) => openMenu(e, tr`Ячейка ${slot + 1}`, () => [{ label: tr('Добавить пэд сюда…'), onClick: () => setEditor({ slot, pad: null }) }]);
  const onPageMenu = (e: MouseEvent, g: Page) => openMenu(e, g.name, pageMenu(g.id, {
    show: () => showPage(g.id),
    size: () => { showPage(g.id); setDialog('size'); },
    newPage: () => setDialog('newPage'),
  }));
  // A narrow panel (a phone, or the pads beside the track list) puts the page tabs on a row of their own.
  const narrow = barWidth > 0 && barWidth < 640;
  const pageTabs = (
    <PageStrip pages={project.pages} current={page.id} onShow={showPage} studio={studio}
      onAdd={editing ? () => setDialog('newPage') : null} onMenu={onPageMenu} short={narrow} />
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={barRef} className="st-tabs st-pbar">
        <div className="st-pbar-row">
          <select value={project.id} onChange={(e) => { const p = board.projects.find((x) => x.id === Number(e.target.value)); if (p?.pages[0]) showPage(p.pages[0].id); }}
            aria-label={tr('Проект')} title={tr('Проект: набор страниц с пэдами')} className={`st-select ${narrow ? 'min-w-0 flex-1' : 'max-w-[40%]'}`}>
            {board.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {!narrow && pageTabs}
          <button type="button" onClick={() => setPanel(panel === 'on' ? 'off' : 'on')} aria-pressed={panel === 'on'} title={tr('Показать список треков, чтобы перетаскивать их на пэды')}
            className="st-btn st-desk"><span className="st-dot" />{tr('Треки ⇆')}</button>
          <button type="button" aria-pressed={editing} onClick={() => setEditing(!editing)} title={tr('Добавлять, менять и перетаскивать пэды')}
            style={{ ['--d' as string]: 'var(--color-warn)' }} className="st-btn st-editbtn">
            <span className="st-dot" />{editing ? tr('Готово') : tr('Изменить')}
          </button>
        <div className="relative">
          <button type="button" onClick={() => setMenu(!menu)} aria-label={tr('Меню саундборда')} aria-expanded={menu} className="st-btn st-icon">
            <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true"><path fill="currentColor" d="M12 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4m0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4m0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4" /></svg>
          </button>
          {menu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
              <div className="absolute right-0 top-9 z-40 w-60 overflow-hidden rounded-lg border border-line bg-panel py-1 shadow-2xl" onClick={() => setMenu(false)}>
                <button type="button" className={menuItem} onClick={() => setDialog('newProject')}>{tr('Новый проект…')}</button>
                <button type="button" className={menuItem} onClick={() => setDialog('renameProject')}>{tr('Переименовать проект…')}</button>
                <button type="button" className={menuItem} onClick={() => { if (window.confirm(tr`Удалить проект «${project.name}» со всеми страницами и пэдами? Треки в библиотеке останутся.`)) api.deleteProject(project.id).catch(fail); }}>{tr('Удалить проект')}</button>
                <div className="my-1 border-t border-line" />
                <button type="button" className={menuItem} onClick={() => setDialog('newPage')}>{tr('Новая страница…')}</button>
                <button type="button" className={menuItem} onClick={() => setDialog('renamePage')}>{tr('Переименовать страницу…')}</button>
                <button type="button" className={menuItem} onClick={() => setDialog('size')}>{tr`Размер сетки (${page.cols}×${page.rows})…`}</button>
                <button type="button" className={menuItem} onClick={() => { if (window.confirm(tr`Удалить страницу «${page.name}» и её пэды?`)) api.deletePage(page.id).catch(fail); }}>{tr('Удалить страницу')}</button>
                <div className="my-1 border-t border-line" />
                <a className={menuItem} href={api.exportUrl(project.id)} download>{tr('Экспорт проекта в файл')}</a>
                <a className={menuItem} href={api.exportUrl()} download>{tr('Экспорт всех проектов')}</a>
                <button type="button" className={menuItem} onClick={() => fileRef.current?.click()}>{tr('Импорт из файла…')}</button>
              </div>
            </>
          )}
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
        </div>
        </div>
        {narrow && pageTabs}
      </div>

      {editing && <p className="st-edithint">{tr('Режим правки: нажмите на пэд, чтобы изменить его, или на пустую ячейку, чтобы добавить.')} {compact ? tr('Номер ячейки меняется в окне пэда.') : tr('Пэды можно перетаскивать, в том числе на место другого: они поменяются местами.')}</p>}

      <div className="flex min-h-0 flex-1">
      <div ref={gridRef} className={`min-h-0 min-w-0 flex-1 overflow-y-auto ${studio ? 'px-5 pb-5 pt-2' : 'px-3 pb-3'}`}>
        {!pads.length && !editing ? (
          <div onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setDropSlot(0); } }} onDragLeave={() => setDropSlot(null)} onDrop={(e) => drop(0, e)}
            className={`mx-auto mt-6 flex max-w-md flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center transition ${dropSlot === 0 ? 'border-ok bg-ok/10' : 'border-line bg-panel/40'}`}>
            <span className="grid size-14 place-items-center rounded-2xl border border-line bg-panel-2 text-ink-2"><Icon name="grid" className="size-7" /></span>
            <h3 className="font-display text-base font-semibold">{tr`Страница «${page.name}» пока пустая`}</h3>
            <p className="text-sm text-ink-3">{tr('Пэд — большая кнопка для живой игры: трек, случайный трек по тегу, плейлист или звук. Перетащите сюда трек из библиотеки или добавьте пэд вручную.')}</p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => setEditor({ slot: 0, pad: null })} className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-bg">{tr('Добавить пэд')}</button>
              <button type="button" onClick={() => setEditing(true)} className="rounded-lg border border-line bg-panel-2 px-4 py-2 text-sm text-ink-2 hover:text-ink">{tr('Расставить по сетке')}</button>
              {panel !== 'on' && <button type="button" onClick={() => setPanel('on')} className="hidden rounded-lg border border-line bg-panel-2 px-4 py-2 text-sm text-ink-2 hover:text-ink lg:inline-block">{tr('Библиотека рядом')}</button>}
            </div>
          </div>
        ) : (
        <div className={`grid gap-2 ${studio ? 'st-padzone' : ''}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {slots.map((slot) => {
            const pad = bySlot.get(slot);
            const dropHere = !compact ? {
              onDragOver: (e: DragEvent) => { if (editing || carriesTracks(e)) { e.preventDefault(); setDropSlot(slot); } },
              onDragLeave: () => setDropSlot((s) => (s === slot ? null : s)),
              onDrop: (e: DragEvent) => drop(slot, e),
            } : {};
            if (pad && studio) {
              return (
                <div key={slot} {...dropHere} className={`st-cell ${dropSlot === slot ? 'drop' : ''}`}>
                  <StudioPad pad={pad} status={padStatus(pad, playback, byId, now + skew)} subtitle={padSubtitle(pad, byId, poolSize, playlists, place)} missing={padTracksMissing(pad, byId, playlists)}
                    editing={editing} sound={padSound(pad, playback)} onPress={() => press(pad)} onNext={() => press(pad, 'next')} onMenu={onPadMenu(pad)} />
                </div>
              );
            }
            if (!pad && studio) {
              return (
                <div key={slot} {...dropHere} onContextMenu={onCellMenu(slot)} className={`st-cell ${dropSlot === slot ? 'drop' : ''}`}>
                  {editing || dropSlot === slot
                    ? <button type="button" onClick={() => setEditor({ slot, pad: null })} aria-label={tr`Добавить пэд в ячейку ${slot + 1}`} className="st-pad add">+</button>
                    : <div className="st-pad blank" aria-hidden="true" />}
                </div>
              );
            }
            if (pad) {
              return (
                <div key={slot} {...dropHere} className={`min-w-0 rounded-xl ${dropSlot === slot ? 'ring-2 ring-ok' : ''}`}>
                  <PadTile pad={pad} status={padStatus(pad, playback, byId, now + skew)} subtitle={padSubtitle(pad, byId, poolSize, playlists, place)} missing={padTracksMissing(pad, byId, playlists)}
                    editing={editing} tall={compact} sound={padSound(pad, playback)} onPress={() => press(pad)} onNext={() => press(pad, 'next')} onMenu={onPadMenu(pad)} />
                </div>
              );
            }
            return editing || dropSlot === slot ? (
              <button key={slot} type="button" {...dropHere} onClick={() => setEditor({ slot, pad: null })} onContextMenu={onCellMenu(slot)} aria-label={tr`Добавить пэд в ячейку ${slot + 1}`}
                className={`grid ${compact ? 'min-h-[92px]' : 'min-h-[72px]'} place-items-center rounded-xl border border-dashed text-ink-3 transition hover:border-ink-3 hover:text-ink ${dropSlot === slot ? 'border-ok text-ok' : 'border-line'}`}>
                <span className="text-lg leading-none">+</span>
              </button>
            ) : (
              <div key={slot} {...dropHere} onContextMenu={onCellMenu(slot)} aria-hidden="true" className="min-h-[72px] rounded-xl border border-line/40" />
            );
          })}
        </div>
        )}
      </div>

      {panel === 'on' && <div className="hidden min-h-0 lg:flex"><MiniLibrary onClose={() => setPanel('off')} /></div>}
      </div>

      {editor && <PadEditor pageId={page.id} slot={editor.slot} pad={editor.pad} cells={cells} onClose={() => setEditor(null)} preview={preview} />}
      {dialog === 'newProject' && <Modal title={tr('Новый проект')} onClose={() => setDialog(null)}><NameForm submit={async (n) => { await api.createProject(n); const b = await api.board(); useStore.setState({ board: b }); const p = b.projects.find((x) => x.name === n); if (p?.pages[0]) showPage(p.pages[0].id); }} onDone={() => setDialog(null)} /></Modal>}
      {dialog === 'renameProject' && <Modal title={tr('Название проекта')} onClose={() => setDialog(null)}><NameForm initial={project.name} submit={(n) => api.updateProject(project.id, { name: n })} onDone={() => setDialog(null)} /></Modal>}
      {dialog === 'newPage' && <Modal title={tr('Новая страница')} onClose={() => setDialog(null)}><NameForm submit={async (n) => { const r = await api.createPage(project.id, n); showPage(r.id); }} onDone={() => setDialog(null)} /></Modal>}
      {dialog === 'renamePage' && <Modal title={tr('Название страницы')} onClose={() => setDialog(null)}><NameForm initial={page.name} submit={(n) => api.updatePage(page.id, { name: n })} onDone={() => setDialog(null)} /></Modal>}
      {dialog === 'size' && <Modal title={tr('Размер сетки')} onClose={() => setDialog(null)}><SizeForm page={page} onDone={() => setDialog(null)} /></Modal>}
    </div>
  );
}
