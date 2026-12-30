// A narrow track list next to playlists and pads: search, pick a type, drag tracks across; a right click gives the
// library's menu of the track.
import { useMemo, useState } from 'react';
import type { TrackKind } from '@skald/shared';
import { useMenu } from './ContextMenu.tsx';
import { dragTracks } from './dnd.ts';
import { trackMenu } from './menus.ts';
import { useStore } from './store.ts';
import { Cover, fmt, Icon, KIND_DOT, KIND_LABEL } from './ui.tsx';
import { passesTags, TagFilter, useTagFilter } from './tags.tsx';
import { tr } from './i18n.ts';
import { trackMatches } from './util.ts';

/** Tracks drawn at once. */
const DRAWN = 400;

export function MiniLibrary({ defaultKind = 'all', hint, onClose }: { defaultKind?: TrackKind | 'all'; hint?: string; onClose: () => void }) {
  const tracks = useStore((s) => s.tracks);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<TrackKind | 'all'>(defaultKind);
  const [tagFilter, setTagFilter] = useTagFilter();
  const openMenu = useMenu((s) => s.open);
  const needle = q.trim().toLowerCase();
  const found = useMemo(() => tracks.filter((t) => (kind === 'all' || t.kind === kind) && passesTags(t.tags, tagFilter) && (!needle || trackMatches(t, needle))),
    [tracks, kind, tagFilter, needle]);
  const list = found.slice(0, DRAWN);
  return (
    <aside className="pl-lib flex min-h-0 w-72 shrink-0 flex-col border-l border-line bg-panel/40" aria-label={tr('Треки для перетаскивания')}>
      <div className="flex items-center gap-2 px-3 pt-3">
        <h3 className="pl-libname flex-1 text-xs font-semibold uppercase tracking-wider text-ink-2">{tr('Треки')}</h3>
        <button type="button" onClick={onClose} aria-label={tr('Скрыть панель треков')} className="rounded-md p-1 text-ink-3 hover:text-ink"><Icon name="close" className="size-3.5" /></button>
      </div>
      <div className="space-y-2 p-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Поиск…')} aria-label={tr('Поиск трека')}
          className="pl-input w-full rounded-md border border-line bg-bg px-2.5 py-1.5 text-sm outline-none focus:border-ink-3" />
        <TagFilter value={tagFilter} onChange={setTagFilter} prefKey="skald.tags.mini" lead={(['all', 'music', 'ambience', 'sfx'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
            className={`rounded-full border px-2 py-0.5 text-xs ${kind === k ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3'}`}>{k === 'all' ? tr('Все') : KIND_LABEL[k]}</button>
        ))} />
        <p className="text-xs text-ink-3">{hint ?? tr('Перетащите трек в плейлист, на пэд или на деку.')}</p>
      </div>
      <ul className="pl-shelflist min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {list.map((t) => (
          <li key={t.id} draggable onDragStart={(e) => dragTracks(e, [t.id], t.title)} onContextMenu={(e) => openMenu(e, t.title, trackMenu(t, [t.id], {}))}
            className="pl-item flex cursor-grab items-center gap-2 rounded-md px-2 py-1.5 hover:bg-panel-2 active:cursor-grabbing" title={`${t.title} — ${t.relDir}`}>
            <span className="relative shrink-0">
              <Cover t={t} px={32} className="size-8 rounded border border-line" />
              <span className={`absolute -left-0.5 -top-0.5 size-2 rounded-full ring-2 ring-panel ${KIND_DOT[t.kind]}`} title={KIND_LABEL[t.kind]} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="pl-title block truncate text-sm">{t.title}</span>
              <span className="pl-sub block truncate text-xs text-ink-3">{t.artist ?? t.relDir}</span>
            </span>
            <span className="pl-time shrink-0 text-xs tabular-nums text-ink-3">{fmt(t.durationSec)}</span>
          </li>
        ))}
        {found.length > list.length && <li className="px-2 py-3 text-center text-xs text-ink-3">{tr`Показаны первые ${DRAWN} из ${found.length}`}</li>}
        {!list.length && <li className="px-2 py-4 text-center text-xs text-ink-3">{tr('Ничего не найдено.')}</li>}
      </ul>
    </aside>
  );
}
