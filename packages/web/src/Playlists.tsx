// Playlists: make them, sort them into folders, order them, and play them through the decks.
// A playlist does not belong to one deck: it feeds both in turn, so each change of track is a real transition.
import { useMemo, useState, type CSSProperties } from 'react';
import { MiniLibrary } from './MiniLibrary.tsx';
import { PlaylistPage } from './PlaylistPage.tsx';
import { FoundryImportDialog } from './FoundryImport.tsx';
import { PlaylistOptions, ShelfList, ShelfTiles, ShelfToolbar, useClosedFolders, usePlaylistTree, type ShelfProps } from './PlaylistShelf.tsx';
import { holdsMoreFolders, pathOf } from './playlistTree.ts';
import { DECKS, type Playlist, type Track } from '@skald/shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { usePref } from './util.ts';
import { plural, tr } from './i18n.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const trackWord = (n: number) => plural(n, 'трек|трека|треков');

/** Add to a playlist from anywhere (library selection, track panel). `new` makes a playlist of the tracks. */
export async function addTracksToPlaylist(target: number | 'new', trackIds: string[]) {
  try {
    if (target === 'new') {
      const p = await api.createPlaylist(tr('Новый плейлист'), trackIds);
      useStore.setState({ notice: tr`Skald создал «${p.name}» (${trackIds.length} ${trackWord(trackIds.length)}). Вы можете переименовать его на вкладке «Плейлисты».` });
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

export function Playlists({ previewId, previewing, onPreview }: { previewId: string | null; previewing: boolean; onPreview: (t: Track) => void }) {
  const playlists = useStore((s) => s.playlists);
  const queue = useStore((s) => s.playback?.queue ?? null);
  /** The deck the playlist sounds on now: --live, for the themes that colour it by the deck (rift.css). */
  const liveOn = useStore((s) => {
    const now = s.playback?.queue?.active ? s.playback.queue.current?.trackId : null;
    return now ? DECKS.find((d) => s.playback!.decks[d].trackId === now && ['playing', 'paused'].includes(s.playback!.decks[d].status)) ?? null : null;
  });
  const [openPref, setOpenPref] = usePref<string>('skald.playlist', '');
  const [view, setView] = usePref<'list' | 'grid'>('skald.playlistView', 'list');
  /** Narrow screens: the column or the open playlist. */
  const [mobileList, setMobileList] = useState(true);
  /** Tiles: the folder opened in the column ('' for the tiles themselves). */
  const [folderPref, setFolderPref] = usePref<string>('skald.playlistFolderOpen', '');
  const folderId = folderPref ? Number(folderPref) : null;
  const [panel, setPanel] = usePref<'on' | 'off'>('skald.playlistPanel', 'off');
  const [importing, setImporting] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);
  const tree = usePlaylistTree();
  const tracks = useStore((s) => s.tracks);
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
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
    tree, byId, closed, toggle: toggleFolder, renaming, setRenaming, openId: open?.id ?? null,
    live: queue?.active ? queue.playlistId : null, onOpen: openPlaylist, onAddIn: (id) => void addIn(id), onNewFolderIn: (id) => void newFolder(id),
    onDropTracks: (id, ids) => void addTracksToPlaylist(id, ids), onDelete: remove,
  };
  const toolbar = (
    <ShelfToolbar view={view} setView={(v) => { setView(v); setMobileList(true); }} onCreated={openPlaylist}
      folderId={shown?.folder.id ?? null} folderFull={!holdsMoreFolders(shown)}
      onNewFolder={() => void newFolder(shown?.folder.id ?? null)} onImport={() => setImporting(true)} />
  );
  const editor = open && (
    <PlaylistPage key={open.id} playlist={open} previewId={previewId} previewing={previewing} onPreview={onPreview} onDelete={() => remove(open)}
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
    <div className="flex min-h-0 min-w-0 flex-1" style={liveOn ? { '--live': `var(--color-deck-${liveOn.toLowerCase()})` } as CSSProperties : undefined}>
      <aside className={`pl-shelf min-h-0 w-full flex-col border-line md:shrink-0 md:border-r ${view === 'grid' ? 'md:w-72' : 'md:w-60'} ${panel === 'on' ? 'md:flex lg:hidden 2xl:flex' : 'md:flex'} ${mobileList ? 'flex' : 'hidden'}`}>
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
