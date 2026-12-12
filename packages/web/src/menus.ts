// What the right-click menus of the library offer, for one track, a selection or a whole folder.
import type { Track, TrackKind } from '@skald/shared';
import { api } from './api.ts';
import type { MenuEntry } from './ContextMenu.tsx';
import { addTracksToPlaylist } from './Playlists.tsx';
import { useStore } from './store.ts';
import { addToPad, tagTracks } from './TrackPanel.tsx';
import { KIND_LABEL } from './ui.tsx';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });

/** Tags, playlist and type: the part shared by track and folder menus. Ticks show what *all* the tracks have. */
function shared(ids: string[], newPlaylistName: string): MenuEntry[] {
  const { tracks, tags, playlists } = useStore.getState();
  const set = new Set(ids);
  const items = tracks.filter((t) => set.has(t.id));
  const all = (fn: (t: Track) => boolean) => items.length > 0 && items.every(fn);
  const entries: MenuEntry[] = [{ section: 'Теги' }];
  for (const tag of tags) {
    const on = all((t) => t.tags.includes(tag.name));
    entries.push({ label: tag.name, checked: on, onClick: () => void tagTracks(ids, on ? { remove: [tag.name] } : { add: [tag.name] }) });
  }
  entries.push({ input: 'Новый тег… (Enter)', onSubmit: (name) => void tagTracks(ids, { add: [name] }) });
  entries.push({ section: 'В плейлист' });
  for (const p of playlists) entries.push({ label: p.name, onClick: () => void addTracksToPlaylist(p.id, ids) });
  entries.push({
    label: `Новый плейлист «${newPlaylistName}»`,
    onClick: () => void api.createPlaylist(newPlaylistName, ids)
      .then((p) => useStore.setState({ notice: `Создан плейлист «${p.name}»: ${ids.length} тр.` })).catch(fail),
  });
  entries.push({ section: 'Тип' });
  for (const k of ['music', 'ambience', 'sfx'] as TrackKind[]) {
    entries.push({ label: KIND_LABEL[k], checked: all((t) => t.kind === k), onClick: () => void api.batch({ ids, kind: k }).catch(fail) });
  }
  return entries;
}

export interface TrackMenuActions {
  info: (t: Track) => void;
  preview: (t: Track) => void;
  select: (ids: string[]) => void;
}

/** Menu of one track, or of the whole selection when the track is part of it. */
export function trackMenu(t: Track, ids: string[], act: TrackMenuActions): () => MenuEntry[] {
  return () => {
    const { send, foundry } = useStore.getState();
    const single = ids.length === 1;
    const ready = t.cacheStatus === 'ready' && !t.missing && foundry.connected;
    const entries: MenuEntry[] = [];
    if (single) {
      entries.push({ label: 'Свойства…', onClick: () => act.info(t) });
      entries.push({ label: 'Прослушать у себя', onClick: () => act.preview(t), disabled: t.cacheStatus !== 'ready' });
      if (t.kind === 'music') {
        entries.push({ label: 'В деку A', onClick: () => send({ type: 'cmd.deck.load', deck: 'A', trackId: t.id }), disabled: !ready });
        entries.push({ label: 'В деку B', onClick: () => send({ type: 'cmd.deck.load', deck: 'B', trackId: t.id }), disabled: !ready });
        entries.push({ label: 'Запустить сразу (переходом)', onClick: () => send({ type: 'cmd.play', trackId: t.id }), disabled: !ready });
      } else {
        entries.push({ label: t.kind === 'ambience' ? 'Добавить слой' : 'Сыграть звук', onClick: () => send({ type: 'cmd.play', trackId: t.id }), disabled: !ready });
      }
    }
    entries.push({
      label: single ? 'На пэд (открытая страница)' : `На пэды: ${ids.length} шт.`,
      onClick: () => { const set = new Set(ids); for (const x of useStore.getState().tracks.filter((y) => set.has(y.id))) void addToPad(x); },
    });
    if (single) entries.push({ label: 'Выбрать несколько…', onClick: () => act.select(ids) });
    entries.push({ divider: true }, ...shared(ids, single ? t.title.slice(0, 60) : 'Новый плейлист'));
    return entries;
  };
}

/** Menu of a folder: everything inside it, however deep. */
export function folderMenu(name: string, ids: string[], open: () => void, select: (ids: string[]) => void): () => MenuEntry[] {
  return () => [
    { label: 'Открыть', onClick: open },
    { label: `Выбрать все треки (${ids.length})`, onClick: () => select(ids) },
    { divider: true },
    ...shared(ids, name.slice(0, 60)),
  ];
}
