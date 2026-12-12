// Soundboard: projects and pages of pads. On a wide screen the page is a fixed grid (empty cells keep their
// place for muscle memory); on a phone it is three big tiles per row. Edit mode adds, edits and moves pads.
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { BoardExport, Pad, Page, Project } from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { api } from './api.ts';
import { carriesTracks, droppedTracks } from './dnd.ts';
import { MiniLibrary } from './MiniLibrary.tsx';
import { padInputFor } from './TrackPanel.tsx';
import { PadEditor } from './PadEditor.tsx';
import { PAD_DEFAULT_COLOR, PAD_LABEL, padStatus, padSubtitle, padTracksMissing, type PadStatus } from './padState.ts';
import { useStore } from './store.ts';
import { Icon } from './ui.tsx';
import { useNow, usePref } from './util.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const note = (m: string) => useStore.setState({ notice: m });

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
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label="Закрыть"><Icon name="close" /></button>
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
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} maxLength={60} aria-label="Название"
        className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3" />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-md border border-line px-3 py-2 text-sm text-ink-2">Отмена</button>
        <button type="button" disabled={!name.trim()} onClick={go} className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-bg disabled:opacity-40">Сохранить</button>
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
      <p className="text-xs text-ink-3">Сколько ячеек в странице на широком экране. На телефоне пэды всегда идут по три в ряд.</p>
      <div className="flex items-center gap-2 text-sm">
        <input type="number" min={1} max={12} value={cols} onChange={(e) => setCols(Number(e.target.value))} aria-label="Столбцов" className={num} />
        <span className="text-ink-3">×</span>
        <input type="number" min={1} max={20} value={rows} onChange={(e) => setRows(Number(e.target.value))} aria-label="Строк" className={num} />
        <span className="text-xs text-ink-3">столбцов × строк</span>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-md border border-line px-3 py-2 text-sm text-ink-2">Отмена</button>
        <button type="button" onClick={() => api.updatePage(page.id, { cols, rows }).then(onDone).catch(fail)} className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-bg">Сохранить</button>
      </div>
    </div>
  );
}

function PadTile({ pad, status, subtitle, missing, editing, tall, onPress, onNext }: {
  pad: Pad; status: PadStatus; subtitle: string; missing: boolean; editing: boolean; tall: boolean; onPress: () => void; onNext: () => void;
}) {
  const color = pad.color ?? PAD_DEFAULT_COLOR[pad.type];
  const on = status === 'on';
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress(); } };
  return (
    <div role="button" tabIndex={0} onClick={onPress} onKeyDown={key} aria-pressed={on} title={`${PAD_LABEL[pad.type]}: ${pad.label}${editing ? ' — изменить' : ''}`}
      draggable={editing} onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(pad.id)); e.dataTransfer.effectAllowed = 'move'; }}
      style={{ borderColor: on ? color : `${color}88`, background: on ? `${color}66` : `${color}22`, boxShadow: on ? `0 0 0 2px ${color}, 0 0 18px ${color}55` : undefined }}
      className={`group relative flex min-w-0 cursor-pointer select-none flex-col justify-between overflow-hidden rounded-xl border p-2 text-left outline-none transition active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ok ${tall ? 'min-h-[92px]' : 'min-h-[72px]'} ${missing ? 'opacity-50' : ''} ${status === 'cued' ? 'border-dashed' : ''}`}>
      <span className={`flex min-w-0 items-center gap-1 text-xs uppercase tracking-wide text-ink-2/80 ${pad.type === 'tag_pool' && !editing ? 'pr-7' : ''}`}>
        {on && <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-ink" />}
        <span className="truncate">{status === 'cued' ? 'в деке' : PAD_LABEL[pad.type]}</span>
      </span>
      <span className="my-0.5 line-clamp-2 text-sm font-semibold leading-tight text-ink">{pad.label}</span>
      <span className="truncate text-xs text-ink-2/70">{missing ? 'трек не найден' : subtitle}</span>
      {pad.type === 'tag_pool' && !editing && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onNext(); }} aria-label={`Следующий трек: ${pad.label}`} title="Следующий трек из пула"
          className="absolute right-1 top-1 grid size-7 place-items-center rounded-md bg-bg/60 text-ink-2 hover:text-ink">
          <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true"><path fill="currentColor" d="M6 6l8.5 6L6 18zm9 0h2v12h-2z" /></svg>
        </button>
      )}
      {editing && <span className="absolute right-1.5 top-1.5 text-ink-3"><Icon name="flag" className="size-3" /></span>}
    </div>
  );
}

export function Soundboard() {
  const board = useStore((s) => s.board);
  const tracks = useStore((s) => s.tracks);
  const playback = useStore((s) => s.playback);
  const send = useStore((s) => s.send);
  const skew = useStore((s) => s.clockSkew);
  const foundryOn = useStore((s) => s.foundry.connected);
  const playlists = useStore((s) => s.playlists);
  const [pagePref, setPagePref] = usePref<string>('skald.page', '');
  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState<{ slot: number; pad: Pad | null } | null>(null);
  const [dialog, setDialog] = useState<'newProject' | 'renameProject' | 'newPage' | 'renamePage' | 'size' | null>(null);
  const [menu, setMenu] = useState(false);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [panel, setPanel] = usePref<'on' | 'off'>('skald.padPanel', 'off');
  const fileRef = useRef<HTMLInputElement>(null);
  const [gridRef, width] = useWidth();
  const now = useNow(500);

  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const allPages = board?.projects.flatMap((p) => p.pages) ?? [];
  const page = allPages.find((g) => String(g.id) === pagePref) ?? allPages[0] ?? null;
  const project: Project | null = board?.projects.find((p) => p.id === page?.projectId) ?? null;
  const pads = useMemo(() => (board?.pads ?? []).filter((p) => p.pageId === page?.id).sort((a, b) => a.slot - b.slot), [board, page?.id]);
  const poolSize = (pad: Pad) => (pad.type === 'tag_pool'
    ? tracks.filter((t) => t.kind === pad.config.kind && pad.config.tags.every((n) => t.tags.includes(n))).length
    : 0);
  const showPage = (id: number) => setPagePref(String(id));

  if (!board || !page || !project) return <p className="px-4 py-10 text-center text-sm text-ink-3">Загрузка саундборда…</p>;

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
          note(`Пэд «${pad.label}» теперь играет «${t.title}»`);
        } else if (pad.type === 'ambience_scene') {
          const layers = [...pad.config.layers, ...list.filter((x) => !pad.config.layers.some((l) => l.trackId === x.id)).map((x) => ({ trackId: x.id, volume: 1 }))].slice(0, 6);
          await api.putPad(page.id, slot, { type: 'ambience_scene', label: pad.label, color: pad.color, config: { layers } });
          note(`В сцене «${pad.label}» слоёв: ${layers.length}`);
        } else {
          fail(new Error('В этот пэд трек не перетащить: у пула теги, у плейлиста свои треки'));
        }
        return;
      }
      const free = Array.from({ length: cells }, (_, i) => i).filter((i) => i >= slot && !bySlot.has(i));
      for (const [k, t] of list.entries()) {
        const at = free[k];
        if (at === undefined) { fail(new Error('Не хватило свободных ячеек на странице')); break; }
        await api.putPad(page.id, at, padInputFor(t));
      }
    } catch (e) { fail(e); }
  };
  const importFile = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as BoardExport;
      const r = await api.importBoard(data);
      note(`Импортировано: ${r.projects.join(', ')} · пэдов ${r.pads}${r.missingTracks ? ` · не найдено треков: ${r.missingTracks}` : ''}`);
    } catch (e) {
      fail(e instanceof SyntaxError ? new Error('Файл не читается как JSON') : e);
    }
  };
  const menuItem = 'block w-full px-3 py-2 text-left text-sm text-ink-2 hover:bg-panel-2 hover:text-ink';
  const tab = (on: boolean) => `shrink-0 rounded-lg border px-3 py-1.5 text-xs transition ${on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-3">
        <select value={project.id} onChange={(e) => { const p = board.projects.find((x) => x.id === Number(e.target.value)); if (p?.pages[0]) showPage(p.pages[0].id); }}
          aria-label="Проект" className="max-w-[45%] rounded-lg border border-line bg-panel px-2 py-1.5 text-sm text-ink">
          {board.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="tablist" aria-label="Страницы">
          {project.pages.map((g) => (
            <button key={g.id} type="button" role="tab" aria-selected={g.id === page.id} onClick={() => showPage(g.id)} className={tab(g.id === page.id)}>{g.name}</button>
          ))}
          {editing && <button type="button" onClick={() => setDialog('newPage')} className={tab(false)}>+ Страница</button>}
        </div>
        <button type="button" onClick={() => setPanel(panel === 'on' ? 'off' : 'on')} aria-pressed={panel === 'on'} title="Показать список треков, чтобы перетаскивать их на пэды"
          className={`hidden h-8 rounded-lg border px-3 text-xs transition lg:block ${panel === 'on' ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>Треки ⇆</button>
        <button type="button" aria-pressed={editing} onClick={() => setEditing(!editing)} title="Добавлять, менять и перетаскивать пэды"
          className={`h-8 rounded-lg border px-3 text-xs transition ${editing ? 'border-warn/70 bg-warn/15 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>
          {editing ? 'Готово' : 'Изменить'}
        </button>
        <div className="relative">
          <button type="button" onClick={() => setMenu(!menu)} aria-label="Меню саундборда" aria-expanded={menu} className="grid size-8 place-items-center rounded-lg border border-line text-ink-3 hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true"><path fill="currentColor" d="M12 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4m0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4m0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4" /></svg>
          </button>
          {menu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
              <div className="absolute right-0 top-9 z-40 w-60 overflow-hidden rounded-lg border border-line bg-panel py-1 shadow-2xl" onClick={() => setMenu(false)}>
                <button type="button" className={menuItem} onClick={() => setDialog('newProject')}>Новый проект…</button>
                <button type="button" className={menuItem} onClick={() => setDialog('renameProject')}>Переименовать проект…</button>
                <button type="button" className={menuItem} onClick={() => { if (window.confirm(`Удалить проект «${project.name}» со всеми страницами и пэдами? Треки в библиотеке останутся.`)) api.deleteProject(project.id).catch(fail); }}>Удалить проект</button>
                <div className="my-1 border-t border-line" />
                <button type="button" className={menuItem} onClick={() => setDialog('newPage')}>Новая страница…</button>
                <button type="button" className={menuItem} onClick={() => setDialog('renamePage')}>Переименовать страницу…</button>
                <button type="button" className={menuItem} onClick={() => setDialog('size')}>Размер сетки ({page.cols}×{page.rows})…</button>
                <button type="button" className={menuItem} onClick={() => { if (window.confirm(`Удалить страницу «${page.name}» и её пэды?`)) api.deletePage(page.id).catch(fail); }}>Удалить страницу</button>
                <div className="my-1 border-t border-line" />
                <a className={menuItem} href={api.exportUrl(project.id)} download>Экспорт проекта в файл</a>
                <a className={menuItem} href={api.exportUrl()} download>Экспорт всех проектов</a>
                <button type="button" className={menuItem} onClick={() => fileRef.current?.click()}>Импорт из файла…</button>
              </div>
            </>
          )}
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
        </div>
      </div>

      {editing && <p className="mx-3 mb-2 text-xs text-ink-3">Режим правки: нажмите на пэд, чтобы изменить его, или на пустую ячейку, чтобы добавить. {compact ? 'Номер ячейки меняется в окне пэда.' : 'Пэды можно перетаскивать, в том числе на место другого: они поменяются местами.'}</p>}

      <div className="flex min-h-0 flex-1">
      <div ref={gridRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 pb-3">
        {!pads.length && !editing ? (
          <div onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setDropSlot(0); } }} onDragLeave={() => setDropSlot(null)} onDrop={(e) => drop(0, e)}
            className={`mx-auto mt-6 flex max-w-md flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center transition ${dropSlot === 0 ? 'border-ok bg-ok/10' : 'border-line bg-panel/40'}`}>
            <span className="grid size-14 place-items-center rounded-2xl border border-line bg-panel-2 text-ink-2"><Icon name="grid" className="size-7" /></span>
            <h3 className="font-display text-base font-semibold">Страница «{page.name}» пока пустая</h3>
            <p className="text-sm text-ink-3">Пэд — большая кнопка для живой игры: трек, случайный трек по тегу, плейлист или звук. Перетащите сюда трек из библиотеки или добавьте пэд вручную.</p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => setEditor({ slot: 0, pad: null })} className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-bg">Добавить пэд</button>
              <button type="button" onClick={() => setEditing(true)} className="rounded-lg border border-line bg-panel-2 px-4 py-2 text-sm text-ink-2 hover:text-ink">Расставить по сетке</button>
              {panel !== 'on' && <button type="button" onClick={() => setPanel('on')} className="hidden rounded-lg border border-line bg-panel-2 px-4 py-2 text-sm text-ink-2 hover:text-ink lg:inline-block">Библиотека рядом</button>}
            </div>
          </div>
        ) : (
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {slots.map((slot) => {
            const pad = bySlot.get(slot);
            const dropHere = !compact ? {
              onDragOver: (e: DragEvent) => { if (editing || carriesTracks(e)) { e.preventDefault(); setDropSlot(slot); } },
              onDragLeave: () => setDropSlot((s) => (s === slot ? null : s)),
              onDrop: (e: DragEvent) => drop(slot, e),
            } : {};
            if (pad) {
              return (
                <div key={slot} {...dropHere} className={`min-w-0 rounded-xl ${dropSlot === slot ? 'ring-2 ring-ok' : ''}`}>
                  <PadTile pad={pad} status={padStatus(pad, playback, byId, now + skew)} subtitle={padSubtitle(pad, byId, poolSize, playlists)} missing={padTracksMissing(pad, byId, playlists)}
                    editing={editing} tall={compact} onPress={() => press(pad)} onNext={() => press(pad, 'next')} />
                </div>
              );
            }
            return editing || dropSlot === slot ? (
              <button key={slot} type="button" {...dropHere} onClick={() => setEditor({ slot, pad: null })} aria-label={`Добавить пэд в ячейку ${slot + 1}`}
                className={`grid ${compact ? 'min-h-[92px]' : 'min-h-[72px]'} place-items-center rounded-xl border border-dashed text-ink-3 transition hover:border-ink-3 hover:text-ink ${dropSlot === slot ? 'border-ok text-ok' : 'border-line'}`}>
                <span className="text-lg leading-none">+</span>
              </button>
            ) : (
              <div key={slot} {...dropHere} aria-hidden="true" className="min-h-[72px] rounded-xl border border-line/40" />
            );
          })}
        </div>
        )}
      </div>

      {panel === 'on' && <div className="hidden min-h-0 lg:flex"><MiniLibrary onClose={() => setPanel('off')} /></div>}
      </div>

      {editor && <PadEditor pageId={page.id} slot={editor.slot} pad={editor.pad} cells={cells} onClose={() => setEditor(null)} />}
      {dialog === 'newProject' && <Modal title="Новый проект" onClose={() => setDialog(null)}><NameForm submit={async (n) => { await api.createProject(n); const b = await api.board(); useStore.setState({ board: b }); const p = b.projects.find((x) => x.name === n); if (p?.pages[0]) showPage(p.pages[0].id); }} onDone={() => setDialog(null)} /></Modal>}
      {dialog === 'renameProject' && <Modal title="Название проекта" onClose={() => setDialog(null)}><NameForm initial={project.name} submit={(n) => api.updateProject(project.id, { name: n })} onDone={() => setDialog(null)} /></Modal>}
      {dialog === 'newPage' && <Modal title="Новая страница" onClose={() => setDialog(null)}><NameForm submit={async (n) => { const r = await api.createPage(project.id, n); showPage(r.id); }} onDone={() => setDialog(null)} /></Modal>}
      {dialog === 'renamePage' && <Modal title="Название страницы" onClose={() => setDialog(null)}><NameForm initial={page.name} submit={(n) => api.updatePage(page.id, { name: n })} onDone={() => setDialog(null)} /></Modal>}
      {dialog === 'size' && <Modal title="Размер сетки" onClose={() => setDialog(null)}><SizeForm page={page} onDone={() => setDialog(null)} /></Modal>}
    </div>
  );
}
