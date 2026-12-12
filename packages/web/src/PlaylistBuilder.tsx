// Building a playlist in one window: what is in it on the left, a small library on the right
// (albums as tiles, tracks as rows or tiles, with their covers). Changes apply at once, there is no "Save":
// a click on a track adds it at the end or takes it out, a drag puts a track or a whole album where it lands.
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { Track } from '@skald/shared';
import { api } from './api.ts';
import { Dialog } from './Dialog.tsx';
import { carriesTracks, dragTracks, droppedTracks } from './dnd.ts';
import { iconBtn, LibraryPicker, minutes, PLAYLIST_WORDS, PreviewButton, word, type Preview } from './LibraryPicker.tsx';
import { useStore } from './store.ts';
import { Cover, fmt, Icon } from './ui.tsx';
import { tr } from './i18n.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });

/** `ids` placed before position `at` of `cur` (the end when absent); those already in the list move there. */
function placeAt(cur: string[], ids: string[], at?: number) {
  const moving = new Set(ids);
  const before = at ?? cur.length;
  const shift = cur.slice(0, before).filter((id) => moving.has(id)).length;
  const rest = cur.filter((id) => !moving.has(id));
  const pos = Math.min(rest.length, before - shift);
  return [...rest.slice(0, pos), ...new Set(ids), ...rest.slice(pos)];
}

/**
 * The playlist's order as this window last set it. Each change is written whole and the writes go one after
 * another, so quick clicks never undo each other; the server's copy is taken back once nothing is on the way.
 */
function useOrder(playlistId: number) {
  const remote = useStore((s) => s.playlists.find((p) => p.id === playlistId)?.trackIds);
  const [order, setOrder] = useState<string[]>(remote ?? []);
  const latest = useRef(order);
  const pending = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (remote && pending.current === 0) { latest.current = remote; setOrder(remote); }
  }, [remote]);
  const update = (change: (cur: string[]) => string[]) => {
    const next = change(latest.current);
    if (next.length === latest.current.length && next.every((id, i) => id === latest.current[i])) return;
    latest.current = next;
    setOrder(next);
    pending.current++;
    chain.current = chain.current
      .then(() => api.setPlaylistTracks(playlistId, next))
      .catch(fail)
      .finally(() => { pending.current--; });
  };
  return [order, update] as const;
}

/** The left side: the playlist itself, in order. */
function InList({ order, byId, update, preview }: {
  order: string[]; byId: Map<string, Track>; update: (change: (cur: string[]) => string[]) => void; preview: Preview;
}) {
  const [over, setOver] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const count = useRef(order.length);
  const items = order.map((id) => byId.get(id)).filter((t): t is Track => !!t);
  // A track added at the end scrolls into view, so a click on the right always shows where it went.
  useEffect(() => {
    const el = listRef.current;
    if (el && order.length > count.current) el.lastElementChild?.scrollIntoView({ block: 'nearest' });
    count.current = order.length;
  }, [order.length]);
  /** Dropped tracks go before the row they land on (`before`), or at the end. */
  const drop = (e: DragEvent, before?: string) => {
    e.preventDefault();
    setOver(null);
    const ids = droppedTracks(e);
    if (ids.length) update((cur) => placeAt(cur, ids, before === undefined ? undefined : cur.indexOf(before)));
  };
  const move = (id: string, step: -1 | 1) => update((cur) => {
    const i = cur.indexOf(id);
    const to = i + step;
    return i < 0 || to < 0 || to >= cur.length ? cur : placeAt(cur, [id], step > 0 ? to + 1 : to);
  });
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-baseline justify-between gap-2 px-3 pb-2 pt-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-2">{tr('В плейлисте')}</h3>
        <span className="text-xs text-ink-3">{items.length} {word(items.length)} · {minutes(items)} {tr('мин')}</span>
      </div>
      <ol ref={listRef} className="min-h-0 flex-1 overflow-y-auto border-y border-line">
        {items.map((t, i) => (
          <li key={t.id} draggable onDragStart={(e) => dragTracks(e, [t.id], t.title)}
            onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setOver(i); } }} onDragLeave={() => setOver((o) => (o === i ? null : o))} onDrop={(e) => drop(e, t.id)}
            className={`group flex min-w-0 items-center gap-2 border-b border-line py-1.5 pl-1 pr-2 ${over === i ? 'shadow-[inset_0_2px_0_var(--color-ok)]' : ''}`}>
            <span className="w-6 shrink-0 cursor-grab text-center text-xs tabular-nums text-ink-3" title={tr('Перетащите, чтобы поменять порядок')}>{i + 1}</span>
            <Cover t={t} px={36} className="size-9 shrink-0 rounded-md border border-line" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{t.title}</span>
              <span className="block truncate text-xs text-ink-3">{fmt(t.durationSec)} · {t.artist ?? t.album ?? '—'}{t.cacheStatus !== 'ready' ? tr(' · ещё не готов') : ''}</span>
            </span>
            <PreviewButton t={t} p={preview} className={iconBtn} />
            <button type="button" className={`${iconBtn} hidden sm:grid`} disabled={i === 0} onClick={() => move(t.id, -1)} aria-label={tr`Выше: ${t.title}`}>↑</button>
            <button type="button" className={`${iconBtn} hidden sm:grid`} disabled={i === items.length - 1} onClick={() => move(t.id, 1)} aria-label={tr`Ниже: ${t.title}`}>↓</button>
            <button type="button" className={`${iconBtn} hover:text-err`} onClick={() => update((cur) => cur.filter((id) => id !== t.id))} aria-label={tr`Убрать из плейлиста: ${t.title}`} title={tr('Убрать из плейлиста')}>
              <Icon name="close" className="size-3.5" />
            </button>
          </li>
        ))}
        {!items.length && (
          <li className="px-4 py-10 text-center text-sm text-ink-3">
            {tr('Плейлист пуст. Нажмите на трек в библиотеке справа или перетащите сюда трек или целый альбом.')}
          </li>
        )}
      </ol>
      <div onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setOver(-1); } }} onDragLeave={() => setOver((o) => (o === -1 ? null : o))} onDrop={(e) => drop(e)}
        className={`m-2 rounded-lg border border-dashed px-3 py-2.5 text-center text-xs ${over === -1 ? 'border-ok text-ok' : 'border-line text-ink-3'}`}>
        {tr('Отпустите здесь — встанут в конец')}
      </div>
    </div>
  );
}

export function PlaylistBuilder({ playlistId, onClose, ...preview }: { playlistId: number; onClose: () => void } & Preview) {
  const name = useStore((s) => s.playlists.find((p) => p.id === playlistId)?.name);
  const tracks = useStore((s) => s.tracks);
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const [order, update] = useOrder(playlistId);
  const inList = useMemo(() => new Set(order), [order]);
  // Phones show one side at a time.
  const [side, setSide] = useState<'list' | 'library'>('library');
  // The playlist was deleted (here or on another screen): nothing left to build.
  useEffect(() => { if (name === undefined) onClose(); }, [name, onClose]);
  const tab = (on: boolean) => `flex-1 rounded-md px-3 py-1.5 text-sm ${on ? 'bg-panel-2 font-semibold text-ink' : 'text-ink-3'}`;

  return (
    <Dialog onClose={onClose} label={tr`Сборка плейлиста ${name ?? ''}`}
      panelClass="flex h-[min(900px,100%)] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold uppercase tracking-wider text-ink-2">{tr`Сборка плейлиста «${name}»`}</h2>
        <span className="hidden text-xs text-ink-3 lg:block">{tr('Нажмите на трек — он встанет в конец. Перетащите — встанет, куда отпустите.')}</span>
        <button type="button" onClick={onClose} className="shrink-0 rounded-md bg-ink px-4 py-1.5 text-sm font-semibold text-bg">{tr('Готово')}</button>
      </div>
      <div className="flex gap-1 border-b border-line p-1.5 md:hidden" role="tablist" aria-label={tr('Что показывать')}>
        <button type="button" role="tab" aria-selected={side === 'list'} onClick={() => setSide('list')} className={tab(side === 'list')}>{tr`В плейлисте · ${order.length}`}</button>
        <button type="button" role="tab" aria-selected={side === 'library'} onClick={() => setSide('library')} className={tab(side === 'library')}>{tr('Библиотека')}</button>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(300px,5fr)_minmax(0,7fr)]">
        <div className={`min-h-0 flex-col md:flex md:border-r md:border-line ${side === 'list' ? 'flex' : 'hidden'}`}>
          <InList order={order} byId={byId} update={update} preview={preview} />
        </div>
        <div className={`min-h-0 flex-col md:flex ${side === 'library' ? 'flex' : 'hidden'}`}>
          <LibraryPicker on={inList} words={PLAYLIST_WORDS} preview={preview}
            onToggle={(t) => update((cur) => (cur.includes(t.id) ? cur.filter((x) => x !== t.id) : [...cur, t.id]))}
            onAddAll={(list) => update((cur) => [...cur, ...list.map((t) => t.id).filter((id) => !cur.includes(id))])} />
        </div>
      </div>
    </Dialog>
  );
}
