// Taking tracks out of the library: asks first (what goes, what stays), then offers to take it back.
import type { Pad } from '@skald/shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { plural, tr } from './i18n.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const count = (n: number) => `${n} ${plural(n, 'трек|трека|треков')}`;

const plays = (p: Pad, gone: ReadonlySet<string>) => {
  if ('trackId' in p.config) return gone.has(p.config.trackId);
  return 'layers' in p.config && p.config.layers.some((l) => gone.has(l.trackId));
};

/** Say what came of bringing tracks back. */
export function restored(r: { restored: number; notFound: number }) {
  if (r.restored) useStore.setState({ notice: tr`Возвращено в библиотеку: ${count(r.restored)}${r.notFound ? tr`. Файлов не нашлось: ${r.notFound}` : ''}` });
  else useStore.setState({ lastError: tr('Файлов этих треков нет на диске: вернуть нечего') });
}

/** Ask, then remove these tracks from the library. Their files on the disk stay. */
export async function askRemoveTracks(ids: readonly string[]) {
  const { tracks, playlists, board } = useStore.getState();
  const gone = new Set(ids);
  const items = tracks.filter((t) => gone.has(t.id));
  if (!items.length) return;
  const one = items.length === 1 ? items[0]!.title : null;
  const lists = playlists.filter((p) => p.trackIds.some((id) => gone.has(id))).length;
  const pads = (board?.pads ?? []).filter((p) => plays(p, gone)).length;
  const text = [
    one !== null ? tr`Удалить «${one}» из библиотеки?` : tr`Удалить из библиотеки ${count(items.length)}?`,
    '',
    one !== null
      ? tr('Файл на диске останется. Skald забудет трек и удалит его копию для Foundry.')
      : tr('Файлы на диске останутся. Skald забудет эти треки и удалит их копии для Foundry.'),
    ...(lists && pads ? [tr`Это затронет плейлисты (${lists}) и пэды (${pads}).`]
      : lists ? [tr`Это затронет плейлисты (${lists}).`]
      : pads ? [tr`Это затронет пэды (${pads}).`] : []),
    '',
    tr('Чтобы вернуть треки, откройте в настройках «Библиотека» → «Удалённые треки».'),
  ].join('\n');
  if (!window.confirm(text)) return;
  try {
    const r = await api.removeTracks(items.map((t) => t.id));
    if (r.playing.length) {
      const names = r.playing.slice(0, 3).map((n) => `«${n}»`).join(', ') + (r.playing.length > 3 ? '…' : '');
      const still = tr`Остались в библиотеке, потому что играют сейчас: ${names}. Остановите их. Потом удалите снова.`;
      useStore.setState({ lastError: r.removed ? `${tr`Удалено из библиотеки: ${count(r.removed)}`}. ${still}` : still });
      return;
    }
    const notice = one !== null ? tr`«${one}» удалён из библиотеки` : tr`Удалено из библиотеки: ${count(r.removed)}`;
    // A track whose file is gone cannot be brought back by a button; it returns by itself once the file does.
    const back = items.filter((t) => !t.missing).map((t) => t.id);
    useStore.setState({ notice, undo: back.length ? { notice, label: tr('Вернуть'), run: () => void api.restoreTracks({ ids: back }).then(restored).catch(fail) } : null });
  } catch (e) { fail(e); }
}
