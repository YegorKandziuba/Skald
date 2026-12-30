// The "Type" part of right-click menus: music, ambience or sound. Shared by the library, playlists, pads and the
// pad editor's track list; the pads that play these tracks follow on the server (see BoardRepo.followKinds).
import type { Track, TrackKind } from '@skald/shared';
import { api } from './api.ts';
import type { MenuEntry } from './ContextMenu.tsx';
import { tr } from './i18n.ts';
import { useStore } from './store.ts';
import { KIND_LABEL } from './ui.tsx';

const KINDS: TrackKind[] = ['music', 'ambience', 'sfx'];

/** Why a sound or ambience in a playlist is passed over (a playlist plays on the decks). */
export const notMusicInPlaylist = () => tr('Плейлист играет только треки с типом «Музыка». Звуки и эмбиент он пропускает. Чтобы сменить тип, нажмите на трек правой кнопкой мыши.');

/** The type section for these tracks: a tick shows the type all of them have. */
export function kindEntries(ids: string[]): MenuEntry[] {
  const set = new Set(ids);
  const items = useStore.getState().tracks.filter((t: Track) => set.has(t.id));
  const all = (k: TrackKind) => items.length > 0 && items.every((t) => t.kind === k);
  return [
    { section: tr('Тип') },
    ...KINDS.map((k): MenuEntry => ({
      label: KIND_LABEL[k], checked: all(k),
      onClick: () => void api.batch({ ids, kind: k }).catch((e: unknown) => useStore.setState({ lastError: (e as Error).message })),
    })),
  ];
}
