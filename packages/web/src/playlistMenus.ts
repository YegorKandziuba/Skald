// What the right-click menus of the playlists screen offer: a playlist, a folder of playlists, a track in a playlist.
import { PLAYLIST_FOLDER_DEPTH, type Playlist, type PlaylistFolder, type PlaylistPatch, type Track } from '@skald/shared';
import { api } from './api.ts';
import type { MenuEntry } from './ContextMenu.tsx';
import { tr } from './i18n.ts';
import { openPadPage } from './padPage.ts';
import { kindEntries, notMusicInPlaylist } from './kindMenu.ts';
import { buildPlaylistTree, canMoveFolder, isWithin } from './playlistTree.ts';
import { roomsSupported } from './players.ts';
import { useStore } from './store.ts';
import { setPref } from './util.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const note = (m: string) => useStore.setState({ notice: m });

/** Open a playlist on the playlists screen, from anywhere (its folder too, when the folders are tiles). */
export function showPlaylist(p: Playlist) {
  setPref('skald.playlist', String(p.id));
  setPref('skald.playlistFolderOpen', p.folderId === null ? '' : String(p.folderId));
  setPref('skald.screen', 'playlists');
}

export const TOO_DEEP = () => tr('Глубже трёх уровней папки не вкладываются');

export function confirmDeleteFolder(f: PlaylistFolder) {
  if (!window.confirm(tr`Удалить папку «${f.name}»? Плейлисты и папки из неё останутся. Они перейдут на уровень выше.`)) return;
  // Tiles: if this folder was open, its parent opens instead.
  if (localStorage.getItem('skald.playlistFolderOpen') === String(f.id)) setPref('skald.playlistFolderOpen', f.parentId === null ? '' : String(f.parentId));
  void api.deletePlaylistFolder(f.id).catch(fail);
}

async function duplicate(p: Playlist) {
  try {
    const copy = await api.createPlaylist(tr`${p.name} (копия)`.slice(0, 80), p.trackIds, p.folderId);
    await api.updatePlaylist(copy.id, { mode: p.mode, shuffle: p.shuffle, repeat: p.repeat, preset: p.preset, transitionMs: p.transitionMs });
    note(tr`Создана копия: «${copy.name}»`);
  } catch (e) { fail(e); }
}

async function toPad(p: Playlist) {
  const page = openPadPage();
  if (!page) return;
  const label = p.name.slice(0, 60);
  try {
    const pad = await api.addPad(page.id, { type: 'playlist', label, color: null, config: { playlistId: p.id } });
    note(tr`«${label}» на странице «${page.name}», ячейка ${pad.slot + 1}`);
  } catch (e) { fail(e); }
}

/** A playlist: open, play, rename, its mode and folder, copy, onto a pad, delete. */
export function playlistMenu(id: number, act: { open?: () => void; onDelete: (p: Playlist) => void }): () => MenuEntry[] {
  return () => {
    const { playlists, playlistFolders, playback, foundry, send } = useStore.getState();
    const p = playlists.find((x) => x.id === id);
    const tree = buildPlaylistTree(playlistFolders, playlists);
    if (!p) return [{ section: tr('Плейлиста больше нет') }];
    const patch = (x: PlaylistPatch) => void api.updatePlaylist(p.id, x).catch(fail);
    const live = !!playback?.queue?.active && playback.queue.playlistId === p.id;
    const from = p.shuffle ? tr('Играть через деки вперемешку, начиная с любого трека') : tr('Играть через деки с первого трека');
    return [
      ...(act.open ? [{ label: tr('Открыть'), onClick: act.open }] : []),
      { label: live ? tr('Начать заново') : tr('Играть через деки'), hint: foundry.connected ? from : tr('Foundry не подключён'), disabled: !foundry.connected || !p.trackIds.length, onClick: () => send({ type: 'cmd.queue.start', playlistId: p.id }) },
      ...(live ? [{ label: tr('Отпустить деки'), hint: tr('Плейлист отпускает деки. Музыка играет дальше'), onClick: () => send({ type: 'cmd.queue.stop' }) }] : []),
      ...(playback?.rooms ?? []).map((r): MenuEntry => ({
        label: r.queue?.playlistId === p.id ? tr`Играет в комнате «${r.name}»` : tr`Играть в комнате «${r.name}»`,
        checked: r.queue?.playlistId === p.id,
        hint: roomsSupported(foundry) ? tr('Музыка комнаты: только её игроки') : tr('Обновите модуль Skald в Foundry. Старый модуль играет это всем игрокам'),
        disabled: !foundry.connected || !p.trackIds.length || !roomsSupported(foundry),
        onClick: () => send({ type: 'cmd.room.playlist', room: r.id, playlistId: p.id }),
      })),
      { section: tr('Название') },
      { input: tr('Название плейлиста (Enter — сохранить)'), initial: p.name, onSubmit: (name) => patch({ name }) },
      { section: tr('Режим') },
      { label: tr('Вручную'), checked: p.mode === 'manual', onClick: () => patch({ mode: 'manual' }) },
      { label: tr('Автомикс'), checked: p.mode === 'auto', onClick: () => patch({ mode: 'auto' }) },
      { label: tr('Вперемешку'), checked: p.shuffle, onClick: () => patch({ shuffle: !p.shuffle }) },
      { label: tr('По кругу'), checked: p.repeat, onClick: () => patch({ repeat: !p.repeat }) },
      { section: tr('Папка') },
      { label: tr('Без папки'), checked: p.folderId === null, onClick: () => patch({ folderId: null }) },
      ...tree.flat.map((n): MenuEntry => ({ label: n.folder.name, indent: n.depth - 1, checked: p.folderId === n.folder.id, onClick: () => patch({ folderId: n.folder.id }) })),
      { divider: true },
      { label: tr('Дублировать'), onClick: () => void duplicate(p) },
      { label: tr('На пэд (открытая страница)'), onClick: () => void toPad(p) },
      { label: tr('Удалить плейлист…'), danger: true, onClick: () => act.onDelete(p) },
    ];
  };
}

/** A folder of playlists: open (or fold), a playlist or a folder in it, rename, where it lies, delete. */
export function playlistFolderMenu(folderId: number, act: { open?: { label: string; run: () => void }; addIn: () => void; newFolderIn: () => void }): () => MenuEntry[] {
  return () => {
    const { playlists, playlistFolders } = useStore.getState();
    const tree = buildPlaylistTree(playlistFolders, playlists);
    const node = tree.byId.get(folderId);
    if (!node) return [{ section: tr('Папки больше нет') }];
    const f = node.folder;
    const full = node.depth >= PLAYLIST_FOLDER_DEPTH;
    const move = (parentId: number | null) => { if (parentId !== f.parentId) void api.movePlaylistFolder(f.id, parentId).catch(fail); };
    return [
      ...(act.open ? [{ label: act.open.label, onClick: act.open.run }] : []),
      { label: tr('Новый плейлист в этой папке'), onClick: act.addIn },
      { label: tr('Новая папка в этой папке'), disabled: full, hint: full ? TOO_DEEP() : undefined, onClick: act.newFolderIn },
      { section: tr('Название') },
      { input: tr('Название папки (Enter — сохранить)'), initial: f.name, onSubmit: (name) => void api.renamePlaylistFolder(f.id, name).catch(fail) },
      { section: tr('Положить в') },
      { label: tr('Верхний уровень'), checked: f.parentId === null, onClick: () => move(null) },
      // Not into itself or the folders inside it; too deep ones are shown greyed out.
      ...tree.flat.filter((n) => !isWithin(n, f.id)).map((n): MenuEntry => {
        const here = f.parentId === n.folder.id;
        const fits = here || canMoveFolder(tree, f.id, n.folder.id);
        return { label: n.folder.name, indent: n.depth - 1, checked: here, disabled: !fits, hint: fits ? undefined : TOO_DEEP(), onClick: () => move(n.folder.id) };
      }),
      { divider: true },
      { label: tr('Удалить папку (всё из неё останется)'), danger: true, onClick: () => confirmDeleteFolder(f) },
    ];
  };
}

/**
 * A track in the open playlist: play from it, listen, move it, take it out. `index`: its place among the rows shown
 * (what the play button of the row sends).
 */
export function playlistTrackMenu(playlistId: number, trackId: string, index: number, preview: (t: Track) => void): () => MenuEntry[] {
  return () => {
    const { playlists, tracks, foundry, send } = useStore.getState();
    const p = playlists.find((x) => x.id === playlistId);
    const t = tracks.find((x) => x.id === trackId);
    const at = p ? p.trackIds.indexOf(trackId) : -1;
    if (!p || !t || at < 0) return [{ section: tr('Этого трека в плейлисте больше нет') }];
    const ready = t.cacheStatus === 'ready' && t.kind === 'music';
    const last = p.trackIds.length - 1;
    const put = (to: number) => {
      const ids = p.trackIds.filter((x) => x !== trackId);
      ids.splice(to, 0, trackId);
      void api.setPlaylistTracks(p.id, ids).catch(fail);
    };
    return [
      { label: tr('Играть плейлист с этого трека'), disabled: !foundry.connected || !ready, hint: t.kind !== 'music' ? notMusicInPlaylist() : undefined, onClick: () => send({ type: 'cmd.queue.start', playlistId: p.id, index }) },
      ...(useStore.getState().playback?.rooms ?? []).map((r): MenuEntry => ({
        label: tr`С этого трека в комнате «${r.name}»`, disabled: !foundry.connected || !ready || !roomsSupported(foundry),
        onClick: () => send({ type: 'cmd.room.playlist', room: r.id, playlistId: p.id, index }),
      })),
      { label: tr('Прослушать у себя'), disabled: t.cacheStatus !== 'ready', onClick: () => preview(t) },
      ...kindEntries([t.id]),
      { section: tr('Порядок') },
      { label: tr('В начало'), disabled: at === 0, onClick: () => put(0) },
      { label: tr('Выше'), disabled: at === 0, onClick: () => put(at - 1) },
      { label: tr('Ниже'), disabled: at === last, onClick: () => put(at + 1) },
      { label: tr('В конец'), disabled: at === last, onClick: () => put(last) },
      { divider: true },
      { label: tr('Убрать из плейлиста'), danger: true, onClick: () => void api.setPlaylistTracks(p.id, p.trackIds.filter((x) => x !== trackId)).catch(fail) },
    ];
  };
}
