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
import { Cover, Icon, Placeholder } from './ui.tsx';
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
  const [name, setName] = useState('');
  const create = async () => {
    try { const p = await api.createPlaylist(name.trim() || tr('Новый плейлист'), [], folderId); setName(''); onCreated(p.id); } catch (e) { fail(e); }
  };
  const tool = 'inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-xs text-ink-2 hover:text-ink disabled:opacity-40';
  const seg = (on: boolean) => `grid size-8 place-items-center rounded-md border ${on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink'}`;
  const input = (
    <div className="flex min-w-0 gap-2">
      <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} placeholder={folderId === null ? tr('Новый плейлист') : tr('Новый плейлист в этой папке')} aria-label={tr('Название нового плейлиста')}
        className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-1.5 text-sm outline-none focus:border-ink-3" />
      <button type="button" onClick={() => void create()} className="shrink-0 rounded-md bg-ink px-3 text-sm font-semibold text-bg" aria-label={tr('Создать плейлист')}>+</button>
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
  return <div className="space-y-2 p-3">{input}<div className="flex items-center gap-1.5">{tools}</div></div>;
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
    <div onContextMenu={menu} {...drop} className={`group flex min-w-0 items-center gap-1 rounded-lg px-1 ${over ? 'bg-ok/10 ring-2 ring-ok' : ''}`}>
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

function PlaylistRow({ p, props }: { p: Playlist; props: ShelfProps }) {
  const [over, setOver] = useState(false);
  const openMenu = useMenu((s) => s.open);
  const live = props.live === p.id;
  return (
    <li className={`group flex items-center rounded-lg ${over ? 'ring-2 ring-ok' : ''}`}
      onContextMenu={(e) => openMenu(e, `${p.name} · ${p.trackIds.length} ${trackWord(p.trackIds.length)}`, playlistMenu(p.id, { open: () => props.onOpen(p.id), onDelete: props.onDelete }))}
      onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { if (!carriesTracks(e)) return; e.preventDefault(); setOver(false); const ids = droppedTracks(e); if (ids.length) props.onDropTracks(p.id, ids); }}>
      <button type="button" onClick={() => props.onOpen(p.id)} draggable onDragStart={(e) => dragPlaylist(e, p.id, p.name)} title={tr('Перетащите на папку, чтобы переложить, или на комнату, чтобы включить там')}
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left ${props.openId === p.id ? 'bg-panel-2 text-ink' : 'text-ink-2 hover:bg-panel-2/60'}`}>
        <span className={`grid size-7 shrink-0 place-items-center rounded-md ${live ? 'bg-ok/20 text-ok' : 'bg-panel-2 text-ink-3'}`}><Icon name={live ? 'play' : 'list'} className="size-3.5" /></span>
        <span className="min-w-0">
          <span className="block truncate text-sm">{p.name}</span>
          <span className="block text-xs text-ink-3">{p.trackIds.length} {trackWord(p.trackIds.length)} · {p.mode === 'auto' ? tr('автомикс') : tr('вручную')}</span>
        </span>
      </button>
      <button type="button" onClick={() => props.onDelete(p)} aria-label={tr`Удалить плейлист ${p.name}`} className="ml-1 hidden size-7 place-items-center rounded-md text-ink-3 hover:text-err group-hover:grid">
        <Icon name="close" className="size-3.5" />
      </button>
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
          {!node.children.length && !node.playlists.length && <p className="px-3 py-1.5 text-xs text-ink-3">{tr('Пусто: перетащите сюда плейлист или нажмите «+»')}</p>}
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
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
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
      {!total && <p className="px-2 py-6 text-center text-sm text-ink-3">{tr('Плейлистов пока нет. Впишите название и нажмите «+» или импортируйте их из Foundry.')}</p>}
    </div>
  );
}

/** Up to four covers of different albums: a 2×2 mosaic, one big cover, or the name's colour. */
function Mosaic({ ids, byId, name }: { ids: Iterable<string>; byId: Map<string, Track>; name: string }) {
  const covers: Track[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const t = byId.get(id);
    if (!t?.hasCover) continue;
    const album = t.album || t.relDir;
    if (seen.has(album)) continue;
    seen.add(album);
    covers.push(t);
    if (covers.length === 4) break;
  }
  if (covers.length === 4) return <span className="grid aspect-square w-full grid-cols-2 grid-rows-2">{covers.map((t) => <Cover key={t.id} t={t} px={96} className="size-full min-h-0" />)}</span>;
  if (covers[0]) return <Cover t={covers[0]} px={180} className="aspect-square w-full" />;
  return <Placeholder seed={name} label={name} className="aspect-square w-full" />;
}

/** A folder as a tile: the covers of what is in it; a click opens it; a playlist or a folder dropped on it moves in. */
function FolderTile({ node, props, byId, onOpen, onMenu }: {
  node: FolderNode; props: ShelfProps; byId: Map<string, Track>; onOpen: () => void; onMenu: (e: MouseEvent) => void;
}) {
  const { over, drop } = useDropInto(props.tree, node.folder.id);
  const lists = [...playlistsUnder(node)];
  const live = props.live !== null && lists.some((p) => p.id === props.live);
  const subs = node.children.length;
  return (
    <button type="button" onClick={onOpen} onContextMenu={onMenu} aria-label={tr`Открыть папку ${node.folder.name}`} title={node.folder.name}
      draggable onDragStart={(e) => dragFolder(e, node.folder.id, node.folder.name)} onDragEnd={endFolderDrag} {...drop}
      className={`flex min-w-0 flex-col overflow-hidden rounded-xl border bg-panel text-left transition ${live ? 'border-ok' : 'border-line hover:border-ink-3'} ${over ? 'ring-2 ring-ok' : ''}`}>
      <span className="relative block">
        <Mosaic ids={(function* () { for (const p of lists) yield* p.trackIds; })()} byId={byId} name={node.folder.name} />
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
  const tracks = useStore((s) => s.tracks);
  const openMenu = useMenu((s) => s.open);
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
      {nodes.map((n) => (
        <FolderTile key={n.folder.id} node={n} props={props} byId={byId} onOpen={() => setFolder(n.folder.id)}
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
          title={tr('Назад. Перетащите сюда плейлист или папку, чтобы переложить их на уровень выше')}
          className={`grid size-8 shrink-0 place-items-center rounded-md border hover:text-ink ${back.over ? 'border-ok bg-ok/10 text-ok' : 'border-line text-ink-2'}`}><Icon name="back" /></button>
        <div className="min-w-0 flex-1"><FolderHeader node={node} props={props} page /></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-1">
        {node.children.length > 0 && <div className="px-1 pb-2"><FolderTiles nodes={node.children} props={props} setFolder={setFolder} /></div>}
        <ul>{node.playlists.map((p) => <PlaylistRow key={p.id} p={p} props={props} />)}</ul>
        {!node.playlists.length && !node.children.length && <p className="px-2 py-4 text-xs text-ink-3">{tr('В папке пока пусто. Нажмите «+», чтобы создать здесь плейлист, или перетащите готовый на плитку папки.')}</p>}
      </div>
    </div>
  );
}

/** Tiles: the top folders as tiles, and the playlists in no folder under them; an opened folder in their place. */
export function ShelfTiles({ props, folderId, setFolder }: { props: ShelfProps; folderId: number | null; setFolder: (id: number | null) => void }) {
  const { tree } = props;
  const node = folderId === null ? undefined : tree.byId.get(folderId);
  if (node) return <FolderPage node={node} props={props} setFolder={setFolder} />;
  if (!tree.roots.length && !tree.loose.length) return <p className="px-4 py-6 text-center text-sm text-ink-3">{tr('Плейлистов пока нет. Впишите название и нажмите «+» или импортируйте их из Foundry.')}</p>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
      {tree.roots.length
        ? <FolderTiles nodes={tree.roots} props={props} setFolder={setFolder} />
        : <p className="rounded-lg border border-dashed border-line px-3 py-3 text-xs text-ink-3">{tr('Папок пока нет. Создайте первую кнопкой с папкой вверху и перетащите в неё плейлисты.')}</p>}
      {tree.loose.length > 0 && (
        <div className="-mx-1 mt-3">
          {tree.roots.length > 0 && <FolderHeader node={null} props={props} />}
          <ul>{tree.loose.map((p) => <PlaylistRow key={p.id} p={p} props={props} />)}</ul>
        </div>
      )}
    </div>
  );
}
