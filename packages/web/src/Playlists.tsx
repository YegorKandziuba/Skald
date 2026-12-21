// Playlists: make them, sort them into folders, order them, and play them through the decks.
// A playlist does not belong to one deck: it feeds both in turn, so each change of track is a real transition.
import { useMemo, useState, type DragEvent } from 'react';
import { carriesTracks, droppedTracks } from './dnd.ts';
import { MiniLibrary } from './MiniLibrary.tsx';
import { PlaylistBuilder } from './PlaylistBuilder.tsx';
import { useMenu } from './ContextMenu.tsx';
import { playlistTrackMenu } from './playlistMenus.ts';
import { FoundryImportDialog } from './FoundryImport.tsx';
import { PlaylistOptions, ShelfList, ShelfTiles, ShelfToolbar, useClosedFolders, usePlaylistTree, type ShelfProps } from './PlaylistShelf.tsx';
import { holdsMoreFolders, optionLabel, pathOf } from './playlistTree.ts';
import type { Playlist, PlaylistPatch, Track, TransitionPreset } from '@skald/shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { fmt, Icon, KIND_LABEL, TRANSITION_LABEL } from './ui.tsx';
import { notMusicInPlaylist } from './kindMenu.ts';
import { usePref } from './util.ts';
import { plural, tr } from './i18n.ts';

const PRESET_LABEL = TRANSITION_LABEL;
const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const trackWord = (n: number) => plural(n, 'трек|трека|треков');

/** Add to a playlist from anywhere (library selection, track panel). `new` makes a playlist of the tracks. */
export async function addTracksToPlaylist(target: number | 'new', trackIds: string[]) {
  try {
    if (target === 'new') {
      const p = await api.createPlaylist(tr('Новый плейлист'), trackIds);
      useStore.setState({ notice: tr`Создан «${p.name}» (${trackIds.length} ${trackWord(trackIds.length)}). Переименовать можно на вкладке «Плейлисты».` });
    } else {
      const r = await api.addToPlaylist(target, trackIds);
      const name = useStore.getState().playlists.find((p) => p.id === target)?.name ?? tr('плейлист');
      useStore.setState({ notice: r.added ? tr`В «${name}» добавлено: ${r.added} ${trackWord(r.added)}` : tr`Эти треки уже есть в «${name}»` });
    }
  } catch (e) { fail(e); }
}

/** A compact "+ to playlist" picker. */
export function PlaylistSelect({ trackIds, label = tr('+ В плейлист'), disabled }: { trackIds: string[]; label?: string; disabled?: boolean }) {
  return (
    <select value="" disabled={disabled} aria-label={tr('Добавить в плейлист')}
      onChange={(e) => { const v = e.target.value; if (v) void addTracksToPlaylist(v === 'new' ? 'new' : Number(v), trackIds); }}
      className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink disabled:opacity-40">
      <option value="">{label}</option>
      <PlaylistOptions />
      <option value="new">{tr('Новый плейлист…')}</option>
    </select>
  );
}

function Editor({ playlist, previewId, previewing, onPreview, onBack, onDelete, panel, onPanel }: {
  playlist: Playlist; previewId: string | null; previewing: boolean; onPreview: (t: Track) => void; onBack: () => void; onDelete: () => void;
  panel: boolean; onPanel: () => void;
}) {
  const tracks = useStore((s) => s.tracks);
  const tree = usePlaylistTree();
  const queue = useStore((s) => s.playback?.queue ?? null);
  const send = useStore((s) => s.send);
  const foundryOn = useStore((s) => s.foundry.connected);
  const [adding, setAdding] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [dropEnd, setDropEnd] = useState(false);
  const openMenu = useMenu((s) => s.open);
  /** Tracks dragged in from the library: inserted before row `at` (or at the end). */
  const insert = (e: DragEvent, at?: number) => {
    e.preventDefault();
    setOver(null);
    setDropEnd(false);
    const ids = droppedTracks(e);
    if (ids.length) void addTracksToPlaylistAt(playlist.id, ids, at);
  };
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const items = playlist.trackIds.map((id) => byId.get(id)).filter((t): t is Track => !!t);
  const total = items.reduce((s, t) => s + (t.durationSec ?? 0), 0);
  const playing = queue && queue.playlistId === playlist.id ? queue : null;
  const patch = (p: PlaylistPatch) => void api.updatePlaylist(playlist.id, p).catch(fail);
  const setOrder = (ids: string[]) => void api.setPlaylistTracks(playlist.id, ids).catch(fail);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= playlist.trackIds.length || from === to) return;
    const ids = [...playlist.trackIds];
    const [x] = ids.splice(from, 1);
    ids.splice(to, 0, x!);
    setOrder(ids);
  };
  const seg = (on: boolean) => `rounded-lg border px-3 py-1.5 text-xs transition ${on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`;
  const iconBtn = 'grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-panel-2 hover:text-ink disabled:opacity-30';

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="space-y-3 border-b border-line px-3 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={onBack} aria-label={tr('К списку плейлистов')} title={tr('К списку плейлистов')} className="grid size-8 shrink-0 place-items-center rounded-md border border-line text-ink-2 hover:text-ink md:hidden"><Icon name="back" /></button>
          <input key={playlist.id + playlist.name} defaultValue={playlist.name} aria-label={tr('Название плейлиста')} maxLength={80}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== playlist.name) patch({ name: v }); else e.target.value = playlist.name; }}
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-lg font-semibold outline-none hover:border-line focus:border-ink-3" />
          <button type="button" disabled={!items.length || !foundryOn} onClick={() => send({ type: 'cmd.queue.start', playlistId: playlist.id })}
            title={foundryOn ? tr('Играть через деки с первого трека') : tr('Foundry не подключён')}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-ink px-3 py-2 text-sm font-semibold text-bg disabled:opacity-35"><Icon name="play" /> {tr('Играть')}</button>
          <button type="button" onClick={onDelete} aria-label={tr('Удалить плейлист')} title={tr('Удалить плейлист')} className="grid size-9 shrink-0 place-items-center rounded-lg border border-line text-ink-3 hover:text-err"><Icon name="close" /></button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-ink-3">{tr('Режим')}</span>
          <button type="button" aria-pressed={playlist.mode === 'manual'} onClick={() => patch({ mode: 'manual' })} className={seg(playlist.mode === 'manual')}>{tr('Вручную')}</button>
          <button type="button" aria-pressed={playlist.mode === 'auto'} onClick={() => patch({ mode: 'auto' })} className={seg(playlist.mode === 'auto')}>{tr('Автомикс')}</button>
          <span className="mx-1 h-5 w-px bg-line" />
          <button type="button" aria-pressed={playlist.shuffle} onClick={() => patch({ shuffle: !playlist.shuffle })} className={seg(playlist.shuffle)} title={tr('Играть в случайном порядке')}>{tr('Вперемешку')}</button>
          <button type="button" aria-pressed={playlist.repeat} onClick={() => patch({ repeat: !playlist.repeat })} className={seg(playlist.repeat)} title={tr('После последнего трека начать сначала')}>{tr('По кругу')}</button>
          <span className="mx-1 h-5 w-px bg-line" />
          <label className="inline-flex min-w-0 items-center gap-1.5 text-xs text-ink-3">
            <Icon name="folder" className="size-3.5 shrink-0" />
            <select value={playlist.folderId ?? ''} onChange={(e) => patch({ folderId: e.target.value ? Number(e.target.value) : null })} aria-label={tr('Папка')}
              className="max-w-44 rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
              <option value="">{tr('без папки')}</option>
              {tree.flat.map((n) => <option key={n.folder.id} value={n.folder.id}>{optionLabel(n)}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-ink-3">{tr('Переход между треками')}</span>
          <select value={playlist.preset ?? ''} onChange={(e) => patch({ preset: (e.target.value || null) as TransitionPreset | null })} aria-label={tr('Переход')}
            className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
            <option value="">{tr('как выбрано на пульте')}</option>
            {(Object.keys(PRESET_LABEL) as TransitionPreset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
          </select>
          {playlist.preset !== 'impact_cut' && [2, 4, 6, 8, 12].map((sec) => (
            <button key={sec} type="button" aria-pressed={playlist.transitionMs === sec * 1000} onClick={() => patch({ transitionMs: sec * 1000 })} className={seg(playlist.transitionMs === sec * 1000)}>{sec} {tr('с')}</button>
          ))}
        </div>
        <p className="text-xs text-ink-3">
          {playlist.mode === 'manual'
            ? tr('Вручную: трек звучит по кругу, пока сцена не сменится. Следующий уже ждёт на свободной деке: «Следующий» под деками (или обычная кнопка перехода) переводит на него.')
            : tr('Автомикс: каждый трек играет один раз и перед концом сам переходит в следующий. Плейлист ведёт обе деки по очереди.')}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="mb-2 flex items-center justify-between gap-2 px-1 text-xs text-ink-3">
          <span>{items.length} {trackWord(items.length)} · {Math.round(total / 60)} {tr('мин')}{playing ? tr` · играет ${playing.index + 1}-й` : ''}</span>
          <span className="flex gap-1.5">
            <button type="button" onClick={onPanel} aria-pressed={panel} title={tr('Показать список треков, чтобы перетаскивать их сюда')}
              className={`hidden rounded-md border px-3 py-1.5 lg:block ${panel ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-2 hover:text-ink'}`}>{tr('Треки ⇆')}</button>
            <button type="button" onClick={() => setAdding(true)} title={tr('Окно сборки: плейлист слева, библиотека справа')} className="rounded-md border border-line px-3 py-1.5 text-ink-2 hover:text-ink">{tr('+ Добавить треки')}</button>
          </span>
        </div>
        <ol className="overflow-hidden rounded-xl border border-line bg-panel">
          {items.map((t, i) => {
            const now = playing?.current?.trackId === t.id;
            const nextUp = playing?.next?.trackId === t.id;
            const music = t.kind === 'music';
            return (
              <li key={t.id} draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
                onDragOver={(e: DragEvent) => { e.preventDefault(); setOver(i); }} onDragLeave={() => setOver((o) => (o === i ? null : o))}
                onDrop={(e) => { if (carriesTracks(e)) return insert(e, i); e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); setOver(null); }} onDragEnd={() => { setDrag(null); setOver(null); }}
                onContextMenu={(e) => openMenu(e, t.title, playlistTrackMenu(playlist.id, t.id, i, onPreview))}
                className={`flex min-w-0 items-center gap-2 border-b border-line px-2 py-1.5 ${now ? 'bg-ok/10' : ''} ${over === i && drag !== i ? 'border-t-2 border-t-ok' : ''}`}>
                <span className="w-6 shrink-0 cursor-grab text-center text-xs tabular-nums text-ink-3" title={tr('Перетащите, чтобы поменять порядок')}>{now ? '▶' : i + 1}</span>
                <span className={`min-w-0 flex-1 ${music ? '' : 'opacity-50'}`} title={music ? undefined : notMusicInPlaylist()}>
                  <span className="block truncate text-sm">{t.title}</span>
                  <span className="block truncate text-xs text-ink-3">{music ? (t.artist ?? '—') : tr`${KIND_LABEL[t.kind]}, пропускается`} · {fmt(t.durationSec)}{nextUp ? tr(' · далее') : ''}{t.cacheStatus !== 'ready' ? tr(' · ещё не готов') : ''}</span>
                </span>
                <button type="button" className={iconBtn} disabled={!foundryOn || t.cacheStatus !== 'ready' || !music} onClick={() => send({ type: 'cmd.queue.start', playlistId: playlist.id, index: i })} aria-label={tr`Играть с трека ${t.title}`} title={tr('Играть плейлист с этого трека')}><Icon name="play" className="size-3.5" /></button>
                <button type="button" className={iconBtn} disabled={t.cacheStatus !== 'ready'} onClick={() => onPreview(t)} aria-label={tr('Прослушать у себя')} title={tr('Прослушать у себя')}><Icon name={previewId === t.id && previewing ? 'pause' : 'headphones'} className="size-3.5" /></button>
                <button type="button" className={iconBtn} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={tr('Выше')}>↑</button>
                <button type="button" className={iconBtn} disabled={i === items.length - 1} onClick={() => move(i, i + 1)} aria-label={tr('Ниже')}>↓</button>
                <button type="button" className={iconBtn} onClick={() => setOrder(playlist.trackIds.filter((id) => id !== t.id))} aria-label={tr`Убрать ${t.title} из плейлиста`} title={tr('Убрать из плейлиста')}><Icon name="close" className="size-3.5" /></button>
              </li>
            );
          })}
          {!items.length && <li className="px-4 py-8 text-center text-sm text-ink-3">{tr('Плейлист пуст. Нажмите «+ Добавить треки»: откроется библиотека с альбомами, треки добавляются одним нажатием.')}</li>}
        </ol>
        <div onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setDropEnd(true); } }} onDragLeave={() => setDropEnd(false)} onDrop={(e) => insert(e)}
          className={`mt-2 rounded-lg border border-dashed px-3 py-3 text-center text-xs ${dropEnd ? 'border-ok text-ok' : 'border-line text-ink-3'}`}>
          {tr('Перетащите треки сюда — они встанут в конец')}
        </div>
      </div>
      {adding && <PlaylistBuilder playlistId={playlist.id} previewId={previewId} previewing={previewing} onPreview={onPreview} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Insert dragged tracks into a playlist at a place (or at the end). */
async function addTracksToPlaylistAt(id: number, trackIds: string[], position?: number) {
  try {
    const r = await api.addToPlaylist(id, trackIds, position);
    if (!r.added) useStore.setState({ notice: tr('Эти треки уже есть в плейлисте') });
  } catch (e) { fail(e); }
}

export function Playlists({ previewId, previewing, onPreview }: { previewId: string | null; previewing: boolean; onPreview: (t: Track) => void }) {
  const playlists = useStore((s) => s.playlists);
  const queue = useStore((s) => s.playback?.queue ?? null);
  const [openPref, setOpenPref] = usePref<string>('skald.playlist', '');
  const [view, setView] = usePref<'list' | 'grid'>('skald.playlistView', 'list');
  /** Narrow screens: the column or the editor. */
  const [mobileList, setMobileList] = useState(true);
  /** Tiles: the folder opened in the column ('' for the tiles themselves). */
  const [folderPref, setFolderPref] = usePref<string>('skald.playlistFolderOpen', '');
  const folderId = folderPref ? Number(folderPref) : null;
  const [panel, setPanel] = usePref<'on' | 'off'>('skald.playlistPanel', 'off');
  const [importing, setImporting] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);
  const tree = usePlaylistTree();
  const [closed, toggleFolder, revealFolders] = useClosedFolders();
  /** Tiles: the opened folder, if it is still there. */
  const shown = view === 'grid' && folderId !== null ? tree.byId.get(folderId) ?? null : null;
  const open = playlists.find((p) => String(p.id) === openPref) ?? playlists[0] ?? null;
  const openPlaylist = (id: number) => { setOpenPref(String(id)); setMobileList(false); };
  const remove = (p: Playlist) => {
    if (window.confirm(tr`Удалить плейлист «${p.name}»? Треки в библиотеке останутся.`)) void api.deletePlaylist(p.id).catch(fail);
  };
  /** Rows: unfold the way down to this folder. */
  const reveal = (folderId: number) => {
    const node = tree.byId.get(folderId);
    revealFolders(node ? pathOf(node).map((n) => n.folder.id) : [folderId]);
  };
  /** A folder at the top or inside `parentId`; it opens (tiles) or shows (rows), its name ready to type. */
  const newFolder = async (parentId: number | null) => {
    try {
      const f = await api.createPlaylistFolder(tr('Новая папка'), parentId);
      if (view === 'grid') setFolderPref(String(f.id));
      else if (parentId !== null) reveal(parentId);
      setRenaming(f.id);
    } catch (e) { fail(e); }
  };
  const addIn = async (folderId: number) => {
    try {
      const p = await api.createPlaylist(tr('Новый плейлист'), [], folderId);
      if (view === 'grid') setFolderPref(String(folderId)); else reveal(folderId);
      openPlaylist(p.id);
    } catch (e) { fail(e); }
  };
  const shelfProps: ShelfProps = {
    tree, closed, toggle: toggleFolder, renaming, setRenaming, openId: open?.id ?? null,
    live: queue?.active ? queue.playlistId : null, onOpen: openPlaylist, onAddIn: (id) => void addIn(id), onNewFolderIn: (id) => void newFolder(id),
    onDropTracks: (id, ids) => void addTracksToPlaylist(id, ids), onDelete: remove,
  };
  const toolbar = (
    <ShelfToolbar view={view} setView={(v) => { setView(v); setMobileList(true); }} onCreated={openPlaylist}
      folderId={shown?.folder.id ?? null} folderFull={!holdsMoreFolders(shown)}
      onNewFolder={() => void newFolder(shown?.folder.id ?? null)} onImport={() => setImporting(true)} />
  );
  const editor = open && (
    <Editor key={open.id} playlist={open} previewId={previewId} previewing={previewing} onPreview={onPreview} onDelete={() => remove(open)}
      onBack={() => setMobileList(true)}
      panel={panel === 'on'} onPanel={() => setPanel(panel === 'on' ? 'off' : 'on')} />
  );
  const library = panel === 'on' && open && <div className="hidden min-h-0 lg:flex"><MiniLibrary defaultKind="music" onClose={() => setPanel('off')} /></div>;
  const importDialog = importing && (
    <FoundryImportDialog onClose={() => setImporting(false)} onDone={(r) => {
      setImporting(false);
      // Tiles: back to all folders, where the imported ones now are.
      setFolderPref('');
      const tracks = r.created.reduce((n, p) => n + p.tracks, 0);
      const taken = [r.added ? tr`Взято из Foundry звуков: ${r.added}.` : '', r.failed.length ? tr`Не удалось взять: ${r.failed.length}.` : ''].filter(Boolean).join(' ');
      useStore.setState({ notice: [r.created.length ? tr`Импортировано плейлистов: ${r.created.length}, треков в них: ${tracks}` : tr('Ничего не импортировано: в выбранных плейлистах не нашлось треков'), taken].filter(Boolean).join('. ') });
      if (r.created[0]) openPlaylist(r.created[0].id);
    }} />
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <aside className={`min-h-0 w-full flex-col border-line md:shrink-0 md:border-r ${view === 'grid' ? 'md:w-72' : 'md:w-60'} ${panel === 'on' ? 'md:flex lg:hidden 2xl:flex' : 'md:flex'} ${mobileList ? 'flex' : 'hidden'}`}>
        {toolbar}
        {view === 'grid'
          ? <ShelfTiles props={shelfProps} folderId={folderId} setFolder={(id) => setFolderPref(id === null ? '' : String(id))} />
          : <ShelfList {...shelfProps} />}
      </aside>
      <section className={`min-h-0 min-w-0 flex-1 md:flex ${mobileList ? 'hidden' : 'flex'}`}>
        {editor || <p className="m-auto p-6 text-sm text-ink-3">{tr('Создайте первый плейлист слева.')}</p>}
      </section>
      {library}
      {importDialog}
    </div>
  );
}
