// The playlists by folder, in the column beside the editor: rows under folders that fold, or the folders as
// tiles that open into their list (like the library's folders). Folders go inside folders, three levels deep at
// most. A playlist or a folder moves by dragging it onto a folder (or onto the way back), or from its right-click menu.
import { Fragment, useMemo, useState, type DragEvent, type MouseEvent } from 'react';
import type { Playlist, Track } from '@skald/shared';
import { api } from './api.ts';
import { useMenu } from './ContextMenu.tsx';
import { carriesFolder, carriesPlaylist, carriesTracks, dragFolder, draggedFolder, dragPlaylist, droppedFolder, droppedPlaylist, droppedTracks, endFolderDrag } from './dnd.ts';
import { plural, tr } from './i18n.ts';
import { confirmDeleteFolder, playlistFolderMenu, playlistMenu, TOO_DEEP } from './playlistMenus.ts';
import { buildPlaylistTree, canMoveFolder, countUnder, pathLabel, pathOf, playlistsUnder, type FolderNode, type PlaylistTree } from './playlistTree.ts';
import { useStore } from './store.ts';
import { Equalizer, Icon, Mosaic } from './ui.tsx';
import { usePref } from './util.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const trackWord = (n: number) => plural(n, 'трек|трека|треков');
const playlistWord = (n: number) => plural(n, 'плейлист|плейлиста|плейлистов');

export function usePlaylistTree(): PlaylistTree {
  const playlists = useStore((s) => s.playlists);
  const folders = useStore((s) => s.playlistFolders);
  return useMemo(() => buildPlaylistTree(folders, playlists), [folders, playlists]);
}

/** Folders folded shut on this device. `reveal`: unfold these (the way to a folder just made). */
export function useClosedFolders(): [Set<number>, (id: number) => void, (ids: number[]) => void] {
  const [raw, setRaw] = usePref<string>('skald.playlistFoldersClosed', '');
  const closed = useMemo(() => new Set(raw.split(',').filter(Boolean).map(Number)), [raw]);
  const toggle = (id: number) => {
    const next = new Set(closed);
    if (next.has(id)) next.delete(id); else next.add(id);
    setRaw([...next].join(','));
  };
  const reveal = (ids: number[]) => {
    if (!ids.some((id) => closed.has(id))) return;
    setRaw([...closed].filter((id) => !ids.includes(id)).join(','));
  };
  return [closed, toggle, reveal];
}

export const moveToFolder = (id: number, folderId: number | null) => void api.updatePlaylist(id, { folderId }).catch(fail);
export const moveFolderTo = (id: number, parentId: number | null) => void api.movePlaylistFolder(id, parentId).catch(fail);

/** `<option>`s for a playlist picker: playlists in no folder first, then each folder as a group named by its path. */
export function PlaylistOptions({ withCount = false }: { withCount?: boolean }) {
  const tree = usePlaylistTree();
  const opt = (p: Playlist) => <option key={p.id} value={p.id}>{p.name}{withCount ? ` (${p.trackIds.length})` : ''}</option>;
  return (
    <>
      {tree.loose.map(opt)}
      {tree.flat.filter((n) => n.playlists.length).map((n) => <optgroup key={n.folder.id} label={pathLabel(n)}>{n.playlists.map(opt)}</optgroup>)}
    </>
  );
}

/** Drops into folder `target` (null: out of every folder): a playlist, or a folder that fits there. */
function useDropInto(tree: PlaylistTree, target: number | null) {
  const [over, setOver] = useState(false);
  const fits = (id: number | null) => id !== null && tree.byId.get(id)?.folder.parentId !== target && canMoveFolder(tree, id, target);
  const takes = (e: DragEvent) => carriesPlaylist(e) || (carriesFolder(e) && fits(draggedFolder()));
  return {
    over,
    drop: {
      onDragOver: (e: DragEvent) => { if (takes(e)) { e.preventDefault(); setOver(true); } },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false);
        const p = droppedPlaylist(e);
        if (p !== null) { e.preventDefault(); moveToFolder(p, target); return; }
        const f = droppedFolder(e);
        if (fits(f)) { e.preventDefault(); moveFolderTo(f!, target); }
        endFolderDrag();
      },
    },
  };
}

const folderTitle = (n: FolderNode) => `${n.folder.name} · ${countUnder(n)} ${playlistWord(countUnder(n))}`;

export interface ShelfProps {
  tree: PlaylistTree;
  /** The library, for the covers. */
  byId: Map<string, Track>;
  closed: Set<number>;
  toggle: (folderId: number) => void;
  /** The folder whose name is being typed (a new one starts like this). */
  renaming: number | null;
  setRenaming: (id: number | null) => void;
  openId: number | null;
  /** The playlist playing through the decks. */
  live: number | null;
  onOpen: (id: number) => void;
  onAddIn: (folderId: number) => void;
  onNewFolderIn: (folderId: number) => void;
  onDropTracks: (playlistId: number, trackIds: string[]) => void;
  onDelete: (p: Playlist) => void;
}

export function ShelfToolbar({ view, setView, folderId, folderFull, onCreated, onNewFolder, onImport }: {
  view: 'list' | 'grid';
  /** The opened folder: a playlist or a folder made here goes into it. */
  folderId: number | null;
  /** The opened folder is as deep as folders go. */
  folderFull: boolean;
  setView: (v: 'list' | 'grid') => void; onCreated: (id: number) => void; onNewFolder: () => void; onImport: () => void;
}) {
  const foundryOn = useStore((s) => s.foundry.connected);
  /** The name being typed; null: the button is shown. */
  const [name, setName] = useState<string | null>(null);
  const create = async () => {
    const typed = name?.trim();
    setName(null);
    try { const p = await api.createPlaylist(typed || tr('Новый плейлист'), [], folderId); onCreated(p.id); } catch (e) { fail(e); }
  };
  const tool = 'pl-btn inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs text-ink-2 hover:bg-ink/10 hover:text-ink disabled:opacity-40';
  const seg = (on: boolean) => `pl-btn grid size-8 place-items-center rounded-full ${on ? 'bg-ink/10 text-ink' : 'text-ink-3 hover:text-ink'}`;
  const input = name === null
    ? (
      <button type="button" onClick={() => setName('')} title={folderId === null ? undefined : tr('Новый плейлист в этой папке')}
        className="pl-new flex h-10 w-full items-center justify-center gap-2 rounded-full bg-ink/10 text-sm text-ink hover:bg-ink/15"><Icon name="plus" className="size-5" />{tr('Новый плейлист')}</button>
    )
    : (
      <div className="pl-search flex h-10 min-w-0 items-center gap-1 rounded-full bg-ink/10 pr-1 pl-4 outline-2 outline-ink-3">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={tr('Название плейлиста')} aria-label={tr('Название нового плейлиста')}
          onKeyDown={(e) => { if (e.key === 'Enter') void create(); if (e.key === 'Escape') { e.stopPropagation(); setName(null); } }} onBlur={() => { if (!name.trim()) setName(null); }}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3" />
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void create()} className="pl-play small grid size-8 shrink-0 place-items-center rounded-full bg-ink text-bg" aria-label={tr('Создать плейлист')} title={tr('Создать плейлист')}><Icon name="check" /></button>
      </div>
    );
  const tools = (
    <>
      <button type="button" disabled={!foundryOn} onClick={onImport} title={foundryOn ? tr('Перенести плейлисты из мира Foundry') : tr('Foundry не подключён')} className={`${tool} flex-1 justify-center`}>
        {tr('Из Foundry')}
      </button>
      <button type="button" onClick={onNewFolder} disabled={folderFull} aria-label={tr('Новая папка')} className={tool}
        title={folderFull ? TOO_DEEP() : folderId === null ? tr('Новая папка для плейлистов') : tr('Новая папка в этой папке')}>
        <Icon name="folder" className="size-3.5" /><Icon name="plus" className="size-3" />
      </button>
      <span className="flex gap-1">
        <button type="button" onClick={() => setView('list')} aria-pressed={view === 'list'} aria-label={tr('Строками')} title={tr('Строками')} className={seg(view === 'list')}><Icon name="list" /></button>
        <button type="button" onClick={() => setView('grid')} aria-pressed={view === 'grid'} aria-label={tr('Плиткой')} title={tr('Плиткой')} className={seg(view === 'grid')}><Icon name="grid" /></button>
      </span>
    </>
  );
  return <div className="space-y-2 p-3">{input}<div className="flex items-center gap-0.5">{tools}</div></div>;
}

/**
 * A folder's title: fold, rename, delete, add a playlist; a playlist or a folder dropped on it moves in, and in the
 * rows it can be dragged itself. Without a folder: the playlists in none. `page`: the title of an opened folder,
 * which does not fold and shows its buttons all the time.
 */
function FolderHeader({ node, props, page }: { node: FolderNode | null; props: ShelfProps; page?: boolean }) {
  const folder = node?.folder ?? null;
  const { over, drop } = useDropInto(props.tree, folder?.id ?? null);
  const count = node ? countUnder(node) : props.tree.loose.length;
  const closed = folder ? props.closed.has(folder.id) : false;
  const renaming = folder !== null && props.renaming === folder.id;
  const icon = 'grid size-7 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-panel-2 hover:text-ink';
  const save = (value: string) => {
    props.setRenaming(null);
    const name = value.trim();
    if (folder && name && name !== folder.name) void api.renamePlaylistFolder(folder.id, name).catch(fail);
  };
  const remove = () => { if (folder) confirmDeleteFolder(folder); };
  const openMenu = useMenu((s) => s.open);
  const menu = (e: MouseEvent) => {
    if (!node || renaming) return;
    openMenu(e, folderTitle(node), playlistFolderMenu(node.folder.id, {
      open: page ? undefined : { label: closed ? tr('Развернуть') : tr('Свернуть'), run: () => props.toggle(node.folder.id) },
      addIn: () => props.onAddIn(node.folder.id),
      newFolderIn: () => props.onNewFolderIn(node.folder.id),
    }));
  };
  return (
    <div onContextMenu={menu} {...drop} className={`pl-folderhead group flex min-w-0 items-center gap-1 rounded-lg px-1 ${over ? 'bg-ok/10 ring-2 ring-ok' : ''}`}>
      {!folder && <span className="flex-1 py-1.5 text-xs font-semibold text-ink-3">{tr('Без папки')}</span>}
      {folder && renaming && (
        <input autoFocus defaultValue={folder.name} maxLength={80} aria-label={tr('Название папки')}
          onFocus={(e) => e.target.select()} onBlur={(e) => save(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); props.setRenaming(null); } }}
          className="my-0.5 min-w-0 flex-1 rounded-md border border-ink-3 bg-bg px-2 py-1 text-sm outline-none" />
      )}
      {folder && !renaming && page && (
        <span onDoubleClick={() => props.setRenaming(folder.id)} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-sm font-semibold">
          <Icon name="folder" className="size-4 shrink-0 text-ink-3" />
          <span className="truncate" title={folder.name}>{folder.name}</span>
          <span className="shrink-0 font-normal text-ink-3">{count}</span>
        </span>
      )}
      {folder && !renaming && !page && (
        <button type="button" onClick={() => props.toggle(folder.id)} onDoubleClick={() => props.setRenaming(folder.id)} aria-expanded={!closed}
          draggable onDragStart={(e) => dragFolder(e, folder.id, folder.name)} onDragEnd={endFolderDrag} title={tr('Перетащите на другую папку, чтобы вложить')}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left text-xs font-semibold text-ink-2 hover:text-ink">
          <span className={`w-3 shrink-0 text-ink-3 transition ${closed ? '' : 'rotate-90'}`} aria-hidden="true">▸</span>
          <Icon name="folder" className="size-3.5 shrink-0 text-ink-3" />
          <span className="truncate">{folder.name}</span>
          <span className="shrink-0 font-normal text-ink-3">{count}</span>
        </button>
      )}
      {folder && !renaming && (
        <span className={`shrink-0 items-center ${page ? 'flex' : 'hidden group-hover:flex group-focus-within:flex pointer-coarse:flex'}`}>
          <button type="button" onClick={() => props.onAddIn(folder.id)} aria-label={tr`Новый плейлист в папке ${folder.name}`} title={tr('Новый плейлист в этой папке')} className={icon}><Icon name="plus" className="size-3.5" /></button>
          <button type="button" onClick={() => props.setRenaming(folder.id)} aria-label={tr`Переименовать папку ${folder.name}`} title={tr('Переименовать')} className={icon}><Icon name="edit" className="size-3.5" /></button>
          <button type="button" onClick={remove} aria-label={tr`Удалить папку ${folder.name}`} title={tr('Удалить папку (всё из неё останется)')} className={`${icon} hover:text-err`}><Icon name="close" className="size-3.5" /></button>
        </span>
      )}
    </div>
  );
}

/** A playlist in the column: its cover, what it holds, and a play button under the pointer. */
function PlaylistRow({ p, props }: { p: Playlist; props: ShelfProps }) {
  const [over, setOver] = useState(false);
  const openMenu = useMenu((s) => s.open);
  const send = useStore((s) => s.send);
  const foundryOn = useStore((s) => s.foundry.connected);
  const live = props.live === p.id;
  return (
    <li className={`group relative rounded-lg ${over ? 'ring-2 ring-ok' : ''}`}
      onContextMenu={(e) => openMenu(e, `${p.name} · ${p.trackIds.length} ${trackWord(p.trackIds.length)}`, playlistMenu(p.id, { open: () => props.onOpen(p.id), onDelete: props.onDelete }))}
      onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { if (!carriesTracks(e)) return; e.preventDefault(); setOver(false); const ids = droppedTracks(e); if (ids.length) props.onDropTracks(p.id, ids); }}>
      <button type="button" onClick={() => props.onOpen(p.id)} draggable onDragStart={(e) => dragPlaylist(e, p.id, p.name)} title={tr('Перетащите на папку, чтобы переложить, или на комнату, чтобы включить там')}
        aria-current={props.openId === p.id ? 'true' : undefined}
        className={`pl-item flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left ${props.openId === p.id ? 'bg-ink/10 text-ink' : 'text-ink-2 hover:bg-ink/5'}`}>
        <span className="pl-art relative size-9 shrink-0 overflow-hidden rounded-md">
          <Mosaic ids={p.trackIds} byId={props.byId} name={p.name} px={36} single />
          {live && <span className="absolute inset-0 grid place-items-center bg-black/60 text-ok"><Equalizer still /></span>}
        </span>
        <span className="min-w-0 flex-1 group-focus-within:pr-8 group-hover:pr-8">
          <span className={`pl-title block truncate text-sm ${live ? 'text-ok' : ''}`}>{p.name}</span>
          <span className="pl-sub block truncate text-xs font-normal text-ink-3">{p.trackIds.length} {trackWord(p.trackIds.length)}, {p.mode === 'auto' ? tr('автомикс') : tr('вручную')}</span>
        </span>
      </button>
      {!live && (
        <button type="button" disabled={!foundryOn || !p.trackIds.length} onClick={() => send({ type: 'cmd.queue.start', playlistId: p.id })} aria-label={tr`Играть плейлист ${p.name}`}
          title={!foundryOn ? tr('Foundry не подключён') : p.shuffle ? tr('Играть через деки вперемешку, начиная с любого трека') : tr('Играть через деки с первого трека')}
          className="pl-play small absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-full bg-ink text-bg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:hidden pointer-coarse:hidden"><Icon name="play" /></button>
      )}
    </li>
  );
}

/** A folder in the rows: its title, then (unless folded) the folders inside it and its playlists. */
function FolderBlock({ node, props }: { node: FolderNode; props: ShelfProps }) {
  const shut = props.closed.has(node.folder.id);
  return (
    <div className="mb-1">
      <FolderHeader node={node} props={props} />
      {!shut && (
        <div className="ml-2.5 border-l border-line/70 pl-1">
          {node.children.map((c) => <FolderBlock key={c.folder.id} node={c} props={props} />)}
          {node.playlists.length > 0 && <ul>{node.playlists.map((p) => <PlaylistRow key={p.id} p={p} props={props} />)}</ul>}
          {!node.children.length && !node.playlists.length && <p className="px-3 py-1.5 text-xs text-ink-3">{tr('Папка пуста. Перетащите сюда плейлист или нажмите «+»')}</p>}
        </div>
      )}
    </div>
  );
}

/** Rows: the column beside the editor. */
export function ShelfList(props: ShelfProps) {
  const { tree } = props;
  const total = tree.loose.length + tree.flat.reduce((n, f) => n + f.playlists.length, 0);
  const rows = (list: Playlist[]) => <ul>{list.map((p) => <PlaylistRow key={p.id} p={p} props={props} />)}</ul>;
  return (
    <div className="pl-shelflist min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      {tree.roots.map((n) => <FolderBlock key={n.folder.id} node={n} props={props} />)}
      {tree.roots.length > 0
        ? (
          <div className="mb-1">
            <FolderHeader node={null} props={props} />
            {rows(tree.loose)}
            {!tree.loose.length && <p className="px-3 py-1.5 text-xs text-ink-3">{tr('Перетащите сюда плейлист или папку, чтобы вынуть их из папок')}</p>}
          </div>
        )
        : rows(tree.loose)}
      {!total && <p className="px-2 py-6 text-center text-sm text-ink-3">{tr('Плейлистов нет. Нажмите «Новый плейлист». Вы можете также импортировать плейлисты из Foundry.')}</p>}
    </div>
  );
}

/** A folder as a tile: the covers of what is in it; a click opens it; a playlist or a folder dropped on it moves in. */
function FolderTile({ node, props, onOpen, onMenu }: { node: FolderNode; props: ShelfProps; onOpen: () => void; onMenu: (e: MouseEvent) => void }) {
  const { over, drop } = useDropInto(props.tree, node.folder.id);
  const lists = useMemo(() => [...playlistsUnder(node)], [node]);
  const ids = useMemo(() => lists.flatMap((p) => p.trackIds), [lists]);
  const live = props.live !== null && lists.some((p) => p.id === props.live);
  const subs = node.children.length;
  return (
    <button type="button" onClick={onOpen} onContextMenu={onMenu} aria-label={tr`Открыть папку ${node.folder.name}`} title={node.folder.name}
      draggable onDragStart={(e) => dragFolder(e, node.folder.id, node.folder.name)} onDragEnd={endFolderDrag} {...drop}
      className={`pl-tile flex min-w-0 flex-col overflow-hidden rounded-xl border bg-panel text-left transition ${live ? 'border-ok' : 'border-line hover:border-ink-3'} ${over ? 'ring-2 ring-ok' : ''}`}>
      <span className="relative block">
        <Mosaic ids={ids} byId={props.byId} name={node.folder.name} />
        <span className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-bg/75 text-ink-2"><Icon name="folder" className="size-3.5" /></span>
        {live && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-ok px-1.5 py-0.5 text-[11px] font-semibold text-bg">{tr('Играет')}</span>}
      </span>
      <span className="block p-2">
        <span className="line-clamp-2 block text-sm font-medium leading-snug">{node.folder.name}</span>
        <span className="block text-xs text-ink-3">
          {subs > 0 && <>{subs} {plural(subs, 'папка|папки|папок')} · </>}
          {lists.length} {playlistWord(lists.length)}
        </span>
      </span>
    </button>
  );
}

/** Folders as tiles, two to a row in the column. */
function FolderTiles({ nodes, props, setFolder }: { nodes: FolderNode[]; props: ShelfProps; setFolder: (id: number | null) => void }) {
  const openMenu = useMenu((s) => s.open);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
      {nodes.map((n) => (
        <FolderTile key={n.folder.id} node={n} props={props} onOpen={() => setFolder(n.folder.id)}
          onMenu={(e) => openMenu(e, folderTitle(n), playlistFolderMenu(n.folder.id, {
            open: { label: tr('Открыть'), run: () => setFolder(n.folder.id) },
            addIn: () => props.onAddIn(n.folder.id),
            newFolderIn: () => props.onNewFolderIn(n.folder.id),
          }))} />
      ))}
    </div>
  );
}

/** A step of the way to the opened folder: opens that folder; a playlist or a folder dropped on it moves there. */
function Crumb({ target, label, props, onOpen }: { target: number | null; label: string; props: ShelfProps; onOpen: () => void }) {
  const { over, drop } = useDropInto(props.tree, target);
  return (
    <button type="button" onClick={onOpen} {...drop} className={`max-w-32 truncate rounded px-1 py-0.5 hover:text-ink ${over ? 'bg-ok/10 text-ok ring-1 ring-ok' : ''}`}>{label}</button>
  );
}

/**
 * An opened folder: the way back (a playlist or a folder dropped on it goes one level up), the way from the top when
 * it is deeper than one level, its title, the folders inside it as tiles, then its playlists.
 */
function FolderPage({ node, props, setFolder }: { node: FolderNode; props: ShelfProps; setFolder: (id: number | null) => void }) {
  const parent = node.parent;
  const back = useDropInto(props.tree, parent?.folder.id ?? null);
  const trail = pathOf(node).slice(0, -1);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {trail.length > 0 && (
        <nav aria-label={tr('Путь к папке')} className="flex min-w-0 flex-wrap items-center px-2 pb-1 text-xs text-ink-3">
          <Crumb target={null} label={tr('Все папки')} props={props} onOpen={() => setFolder(null)} />
          {trail.map((n) => (
            <Fragment key={n.folder.id}>
              <span aria-hidden="true">›</span>
              <Crumb target={n.folder.id} label={n.folder.name} props={props} onOpen={() => setFolder(n.folder.id)} />
            </Fragment>
          ))}
        </nav>
      )}
      <div className="flex min-w-0 items-center gap-1 px-2">
        <button type="button" onClick={() => setFolder(parent?.folder.id ?? null)} {...back.drop}
          aria-label={parent ? tr`Назад в папку ${parent.folder.name}` : tr('Ко всем папкам')}
          title={tr('Назад. Чтобы переложить плейлист или папку на уровень выше, перетащите их сюда')}
          className={`grid size-8 shrink-0 place-items-center rounded-md border hover:text-ink ${back.over ? 'border-ok bg-ok/10 text-ok' : 'border-line text-ink-2'}`}><Icon name="back" /></button>
        <div className="min-w-0 flex-1"><FolderHeader node={node} props={props} page /></div>
      </div>
      <div className="pl-shelflist min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-1">
        {node.children.length > 0 && <div className="px-1 pb-2"><FolderTiles nodes={node.children} props={props} setFolder={setFolder} /></div>}
        <ul>{node.playlists.map((p) => <PlaylistRow key={p.id} p={p} props={props} />)}</ul>
        {!node.playlists.length && !node.children.length && <p className="px-2 py-4 text-xs text-ink-3">{tr('Папка пуста. Чтобы создать в ней плейлист, нажмите «+». Вы можете также перетащить плейлист на плитку папки.')}</p>}
      </div>
    </div>
  );
}

/** Tiles: the top folders as tiles, and the playlists in no folder under them; an opened folder in their place. */
export function ShelfTiles({ props, folderId, setFolder }: { props: ShelfProps; folderId: number | null; setFolder: (id: number | null) => void }) {
  const { tree } = props;
  const node = folderId === null ? undefined : tree.byId.get(folderId);
  if (node) return <FolderPage node={node} props={props} setFolder={setFolder} />;
  if (!tree.roots.length && !tree.loose.length) return <p className="px-4 py-6 text-center text-sm text-ink-3">{tr('Плейлистов нет. Нажмите «Новый плейлист». Вы можете также импортировать плейлисты из Foundry.')}</p>;
  return (
    <div className="pl-shelflist min-h-0 flex-1 overflow-y-auto px-3 pb-3">
      {tree.roots.length
        ? <FolderTiles nodes={tree.roots} props={props} setFolder={setFolder} />
        : <p className="rounded-lg border border-dashed border-line px-3 py-3 text-xs text-ink-3">{tr('Папок нет. Чтобы создать папку, нажмите кнопку с папкой вверху. Потом перетащите в неё плейлисты.')}</p>}
      {tree.loose.length > 0 && (
        <div className="-mx-1 mt-3">
          {tree.roots.length > 0 && <FolderHeader node={null} props={props} />}
          <ul>{tree.loose.map((p) => <PlaylistRow key={p.id} p={p} props={props} />)}</ul>
        </div>
      )}
    </div>
  );
}
