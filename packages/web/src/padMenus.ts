// What the right-click menus of the pads screen offer: a pad, an empty cell and a page tab.
import type { Pad, PadInput, Page, Track } from '@skald/shared';
import { api } from './api.ts';
import type { MenuEntry } from './ContextMenu.tsx';
import { tr } from './i18n.ts';
import { kindEntries } from './kindMenu.ts';
import { PAD_LABEL, padStatus } from './padState.ts';
import { showPlaylist } from './playlistMenus.ts';
import { onlyForEntries } from './players.ts';
import { useStore } from './store.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const note = (m: string) => useStore.setState({ notice: m });

const inputOf = (pad: Pad) => ({ type: pad.type, label: pad.label, color: pad.color, config: pad.config }) as PadInput;

/** The track a pad plays, for the pads that play one. */
function trackOf(pad: Pad): string | null {
  switch (pad.type) {
    case 'track': case 'ambience_layer': case 'sfx': return pad.config.trackId;
    default: return null;
  }
}

async function copyTo(pad: Pad, page: Page, move: boolean) {
  try {
    const made = await api.addPad(page.id, inputOf(pad));
    if (move) await api.deletePad(pad.id);
    note(move ? tr`Пэд «${pad.label}» перенесён на страницу «${page.name}», ячейка ${made.slot + 1}` : tr`Копия пэда «${pad.label}»: ячейка ${made.slot + 1}`);
  } catch (e) { fail(e); }
}

export function confirmDeletePad(pad: Pad) {
  if (window.confirm(tr`Убрать пэд «${pad.label}»? Треки в библиотеке останутся.`)) void api.deletePad(pad.id).catch(fail);
}

/** A pad: press it, edit, listen to its track, open its playlist, rename, copy, move to another page, delete. */
export function padMenu(padId: number, act: { edit: (pad: Pad) => void; preview?: (t: Track) => void }): () => MenuEntry[] {
  return () => {
    const { board, tracks, playlists, playback, clockSkew, send } = useStore.getState();
    const pad = board?.pads.find((p) => p.id === padId);
    const page = board?.projects.flatMap((p) => p.pages).find((g) => g.id === pad?.pageId);
    const project = board?.projects.find((p) => p.id === page?.projectId);
    if (!pad || !page || !project) return [{ section: tr('Пэда больше нет') }];
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const on = padStatus(pad, playback, byId, Date.now() + clockSkew) === 'on';
    const toggles = pad.type === 'ambience_layer' || (pad.type === 'sfx' && byId.get(pad.config.trackId)?.playback === 'loop');
    const id = trackOf(pad);
    const track = id ? byId.get(id) : undefined;
    const entries: MenuEntry[] = [
      { label: on && toggles ? tr('Выключить') : tr('Запустить'), onClick: () => send({ type: 'cmd.pad', padId: pad.id }) },
    ];
    if (pad.type === 'tag_pool') entries.push({ label: tr('Следующий трек из пула'), onClick: () => send({ type: 'cmd.pad', padId: pad.id, action: 'next' }) });
    entries.push({ label: tr('Изменить…'), onClick: () => act.edit(pad) });
    if (track && act.preview) entries.push({ label: tr('Прослушать у себя'), disabled: track.cacheStatus !== 'ready', onClick: () => act.preview!(track) });
    // Changing the track's type changes the pad too: a music pad becomes a sound pad, and so on.
    if (track && (pad.type === 'track' || pad.type === 'sfx' || pad.type === 'ambience_layer')) entries.push(...kindEntries([track.id]));
    if (pad.type === 'playlist') {
      const p = playlists.find((x) => x.id === pad.config.playlistId);
      entries.push({ label: tr('Открыть плейлист'), disabled: !p, onClick: () => { if (p) showPlaylist(p); } });
    }
    // Played somewhere else this once: the pad itself keeps where it plays.
    const music = pad.type === 'playlist' || (pad.type === 'tag_pool' && pad.config.kind === 'music') || (pad.type === 'track' && byId.get(pad.config.trackId)?.kind === 'music')
      || pad.type === 'ambience_scene';
    entries.push(...onlyForEntries({
      music, ready: true, roomLabel: (name) => tr`Сыграть в комнате «${name}»`,
      play: (where) => send({ type: 'cmd.pad', padId: pad.id, where }),
    }));
    entries.push(
      { section: tr('Название') },
      { input: tr('Название пэда (Enter — сохранить)'), initial: pad.label, onSubmit: (label) => void api.putPad(page.id, pad.slot, { ...inputOf(pad), label: label.slice(0, 60) }).catch(fail) },
      { divider: true },
      { label: tr('Дублировать'), hint: tr('Копия встанет в первую свободную ячейку этой страницы'), onClick: () => void copyTo(pad, page, false) },
    );
    const others = project.pages.filter((g) => g.id !== page.id);
    if (others.length) {
      entries.push({ section: tr('Перенести на страницу') });
      for (const g of others) entries.push({ label: g.name, onClick: () => void copyTo(pad, g, true) });
    }
    entries.push({ divider: true }, { label: tr('Убрать пэд…'), danger: true, onClick: () => confirmDeletePad(pad) });
    return entries;
  };
}

export const padMenuTitle = (pad: Pad) => `${pad.label} · ${PAD_LABEL[pad.type]}`;

/** A page tab: open, rename, grid size, a new page, delete. */
export function pageMenu(pageId: number, act: { show: () => void; size: () => void; newPage: () => void }): () => MenuEntry[] {
  return () => {
    const board = useStore.getState().board;
    const page = board?.projects.flatMap((p) => p.pages).find((g) => g.id === pageId);
    const project = board?.projects.find((p) => p.id === page?.projectId);
    if (!page || !project) return [{ section: tr('Страницы больше нет') }];
    const last = project.pages.length < 2;
    return [
      { label: tr('Открыть'), onClick: act.show },
      { section: tr('Название') },
      { input: tr('Название страницы (Enter — сохранить)'), initial: page.name, onSubmit: (name) => void api.updatePage(page.id, { name: name.slice(0, 60) }).catch(fail) },
      { divider: true },
      { label: tr`Размер сетки (${page.cols}×${page.rows})…`, onClick: act.size },
      { label: tr('Новая страница…'), onClick: act.newPage },
      {
        label: tr('Удалить страницу…'), danger: true, disabled: last, hint: last ? tr('Это последняя страница проекта') : undefined,
        onClick: () => { if (window.confirm(tr`Удалить страницу «${page.name}» и её пэды?`)) void api.deletePage(page.id).catch(fail); },
      },
    ];
  };
}
