// What the right-click menus of the library offer, for one track, a selection or a whole folder.
import type { Track, TrackKind } from '@skald/shared';
import { api } from './api.ts';
import type { MenuEntry } from './ContextMenu.tsx';
import { addTracksToPlaylist } from './Playlists.tsx';
import { useStore } from './store.ts';
import { addToPad, tagTracks } from './TrackPanel.tsx';
import { KIND_LABEL } from './ui.tsx';
import { onlyForEntries } from './players.ts';
import { plural, tr } from './i18n.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });

/** Tags, playlist and type: the part shared by track and folder menus. Ticks show what *all* the tracks have. */
function shared(ids: string[], newPlaylistName: string): MenuEntry[] {
  const { tracks, tags, playlists } = useStore.getState();
  const set = new Set(ids);
  const items = tracks.filter((t) => set.has(t.id));
  const all = (fn: (t: Track) => boolean) => items.length > 0 && items.every(fn);
  const entries: MenuEntry[] = [{ section: tr('Теги') }];
  for (const tag of tags) {
    const on = all((t) => t.tags.includes(tag.name));
    entries.push({ label: tag.name, checked: on, onClick: () => void tagTracks(ids, on ? { remove: [tag.name] } : { add: [tag.name] }) });
  }
  entries.push({ input: tr('Новый тег… (Enter)'), onSubmit: (name) => void tagTracks(ids, { add: [name] }) });
  entries.push({ section: tr('В плейлист') });
  for (const p of playlists) entries.push({ label: p.name, onClick: () => void addTracksToPlaylist(p.id, ids) });
  entries.push({
    label: tr`Новый плейлист «${newPlaylistName}»`,
    onClick: () => void api.createPlaylist(newPlaylistName, ids)
      .then((p) => useStore.setState({ notice: tr`Создан плейлист «${p.name}»: ${ids.length} ${plural(ids.length, 'трек|трека|треков')}` })).catch(fail),
  });
  entries.push({ section: tr('Тип') });
  for (const k of ['music', 'ambience', 'sfx'] as TrackKind[]) {
    entries.push({ label: KIND_LABEL[k], checked: all((t) => t.kind === k), onClick: () => void api.batch({ ids, kind: k }).catch(fail) });
  }
  entries.push(...playMethod(items));
  return entries;
}

/** Sounds taken from Foundry: a Skald copy, or Foundry's own file played as it is. */
function playMethod(items: Track[]): MenuEntry[] {
  const from = items.filter((t) => t.foundrySrc);
  if (!from.length) return [];
  const switchTo = (playOriginal: boolean) => {
    const ids = from.filter((t) => t.playOriginal !== playOriginal).map((t) => t.id);
    if (!ids.length) return;
    void api.batch({ ids, playOriginal })
      .then(() => useStore.setState({ notice: tr`Готовятся заново: ${ids.length} ${plural(ids.length, 'трек|трека|треков')} из Foundry` }))
      .catch(fail);
  };
  return [
    { section: from.length === items.length ? tr('Как играть в Foundry') : tr`Как играть в Foundry (из Foundry: ${from.length})` },
    { label: tr('Перекодировать в Skald'), checked: from.every((t) => !t.playOriginal), onClick: () => switchTo(false) },
    { label: tr('Играть файл Foundry как есть'), checked: from.every((t) => t.playOriginal), onClick: () => switchTo(true) },
  ];
}

/** "Только для": into a room (music becomes the room's music), or whispered to one player online. */
function onlyFor(t: Track, ready: boolean): MenuEntry[] {
  const { send } = useStore.getState();
  return onlyForEntries({
    music: t.kind === 'music', ready,
    roomLabel: (name) => (t.kind === 'music' ? tr`Музыкой в комнату «${name}»` : tr`В комнату «${name}»`),
    play: (where) => send({ type: 'cmd.play', trackId: t.id, ...where }),
  });
}

/** What the place the menu opens from can do; a menu leaves out what it cannot (the list beside the pads has no properties window). */
export interface TrackMenuActions {
  info?: (t: Track) => void;
  preview?: (t: Track) => void;
  select?: (ids: string[]) => void;
}

/** Menu of one track, or of the whole selection when the track is part of it. */
export function trackMenu(t: Track, ids: string[], act: TrackMenuActions): () => MenuEntry[] {
  return () => {
    const { send, foundry } = useStore.getState();
    const single = ids.length === 1;
    const ready = t.cacheStatus === 'ready' && !t.missing && foundry.connected;
    const entries: MenuEntry[] = [];
    if (single) {
      if (act.info) entries.push({ label: tr('Свойства…'), onClick: () => act.info!(t) });
      if (act.preview) entries.push({ label: tr('Прослушать у себя'), onClick: () => act.preview!(t), disabled: t.cacheStatus !== 'ready' });
      if (t.kind === 'music') {
        entries.push({ label: tr('В деку A'), onClick: () => send({ type: 'cmd.deck.load', deck: 'A', trackId: t.id }), disabled: !ready });
        entries.push({ label: tr('В деку B'), onClick: () => send({ type: 'cmd.deck.load', deck: 'B', trackId: t.id }), disabled: !ready });
        entries.push({ label: tr('Запустить сразу (переходом)'), onClick: () => send({ type: 'cmd.play', trackId: t.id }), disabled: !ready });
      } else {
        entries.push({ label: t.kind === 'ambience' ? tr('Добавить слой') : tr('Сыграть звук'), onClick: () => send({ type: 'cmd.play', trackId: t.id }), disabled: !ready });
      }
    }
    entries.push({
      label: single ? tr('На пэд (открытая страница)') : tr`На пэды: ${ids.length} шт.`,
      onClick: () => { const set = new Set(ids); for (const x of useStore.getState().tracks.filter((y) => set.has(y.id))) void addToPad(x); },
    });
    if (single && act.select) entries.push({ label: tr('Выбрать несколько…'), onClick: () => act.select!(ids) });
    if (single) entries.push(...onlyFor(t, ready));
    entries.push({ divider: true }, ...shared(ids, single ? t.title.slice(0, 60) : tr('Новый плейлист')));
    return entries;
  };
}

/** Menu of a folder: everything inside it, however deep. */
export function folderMenu(name: string, ids: string[], open: () => void, select: (ids: string[]) => void): () => MenuEntry[] {
  return () => [
    { label: tr('Открыть'), onClick: open },
    { label: tr`Выбрать все треки (${ids.length})`, onClick: () => select(ids) },
    { divider: true },
    ...shared(ids, name.slice(0, 60)),
  ];
}
