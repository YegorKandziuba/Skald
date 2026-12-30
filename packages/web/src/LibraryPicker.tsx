// The library in small, for windows that pick tracks: the playlist builder and the pad editor.
// Albums as tiles with their covers, tracks as rows or tiles; search, kind and tag narrow it down.
import { useMemo, useState, type MouseEvent } from 'react';
import type { Track, TrackKind } from '@skald/shared';
import { albumOf } from './albums.ts';
import { useMenu } from './ContextMenu.tsx';
import { dragTracks } from './dnd.ts';
import { kindEntries } from './kindMenu.ts';
import { useStore } from './store.ts';
import { looserHint, passesTags, TagFilter, tagFilterOn, useTagFilter } from './tags.tsx';
import { Cover, fmt, Icon, KIND_DOT, KIND_LABEL, Placeholder } from './ui.tsx';
import { trackMatches, usePref } from './util.ts';
import { plural, tr } from './i18n.ts';

/** Tracks drawn at once; "add all" takes the rest too. */
const DRAWN = 400;

export const word = (n: number) => plural(n, 'трек|трека|треков');
export const minutes = (list: Track[]) => Math.round(list.reduce((s, t) => s + (t.durationSec ?? 0), 0) / 60);

export interface Preview { previewId: string | null; previewing: boolean; onPreview: (t: Track) => void }

export function PreviewButton({ t, p, className }: { t: Track; p: Preview; className: string }) {
  const ready = t.cacheStatus === 'ready' && !t.missing;
  const on = p.previewId === t.id && p.previewing;
  return (
    <button type="button" disabled={!ready} onClick={() => p.onPreview(t)} aria-label={on ? tr('Пауза') : tr`Прослушать у себя: ${t.title}`}
      title={ready ? tr('Прослушать у себя (игроки не слышат)') : tr('Трек ещё не готов')} className={className}>
      <Icon name={on ? 'pause' : 'headphones'} className="size-3.5" />
    </button>
  );
}

export const iconBtn = 'grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-panel-2 hover:text-ink disabled:opacity-30';

interface Album { path: string; name: string; tracks: Track[]; cover?: Track }

function AddMark({ on, className = '' }: { on: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={`grid place-items-center rounded-full ${on ? 'bg-ok text-bg' : 'bg-bg/85 text-ink ring-1 ring-line'} ${className}`}>
      {on ? <Icon name="check" className="size-4" /> : <span className="-mt-px text-lg font-semibold leading-none">+</span>}
    </span>
  );
}

function AlbumTile({ a, on, words, onOpen, onAdd }: { a: Album; on: Set<string>; words: PickWords; onOpen: () => void; onAdd?: () => void }) {
  const have = a.tracks.filter((t) => on.has(t.id)).length;
  const all = have === a.tracks.length;
  return (
    <div className="relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-panel transition hover:border-ink-3">
      <button type="button" onClick={onOpen} draggable onDragStart={(e) => dragTracks(e, a.tracks.map((t) => t.id), a.name)} className="block text-left" title={a.path}>
        <span className="relative block">
          {a.cover ? <Cover t={a.cover} px={180} className="aspect-square w-full" /> : <Placeholder seed={a.name} label={a.name} className="aspect-square w-full" />}
          <span className="absolute left-2 top-2 grid size-6 place-items-center rounded-md bg-bg/75 text-ink-2"><Icon name="folder" className="size-3.5" /></span>
        </span>
        <span className="block p-2">
          <span className="line-clamp-2 text-sm font-medium leading-snug">{a.name}</span>
          <span className={`block text-xs ${have ? 'text-ok' : 'text-ink-3'}`}>
            {have ? words.have(have, a.tracks.length) : tr`${a.tracks.length} ${word(a.tracks.length)} · ${minutes(a.tracks)} мин`}
          </span>
        </span>
      </button>
      {onAdd && (
        <button type="button" disabled={all} onClick={onAdd} className="absolute right-2 top-2 disabled:cursor-default"
          aria-label={all ? tr`Весь альбом уже здесь: ${a.name}` : tr`Добавить весь альбом: ${a.name}`} title={all ? tr('Весь альбом уже здесь') : tr('Добавить весь альбом в конец')}>
          <AddMark on={all} className="size-8" />
        </button>
      )}
    </div>
  );
}

/** Right click on a track of the picker: its type can be changed right here (a long piece found among the music can
 *  be made a sound for a sound pad). */
const useKindMenu = (t: Track) => {
  const open = useMenu((s) => s.open);
  return (e: MouseEvent) => open(e, t.title, () => kindEntries([t.id]));
};

function PickRow({ t, on, showKind, onToggle, preview, words }: { t: Track; on: boolean; showKind: boolean; onToggle: () => void; preview?: Preview; words: PickWords }) {
  const menu = useKindMenu(t);
  return (
    <li draggable onDragStart={(e) => dragTracks(e, [t.id], t.title)} onContextMenu={menu} className={`flex min-w-0 items-center gap-2 border-b border-line px-2 py-1.5 ${on ? 'bg-ok/10' : 'hover:bg-panel-2/60'}`}>
      <button type="button" onClick={onToggle} aria-pressed={on} title={on ? words.off : words.on} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="relative shrink-0">
          <Cover t={t} px={40} className="size-10 rounded-md border border-line" />
          {showKind && <span className={`absolute -left-0.5 -top-0.5 size-2.5 rounded-full ring-2 ring-panel ${KIND_DOT[t.kind]}`} title={KIND_LABEL[t.kind]} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{t.title}</span>
          <span className="block truncate text-xs text-ink-3">{fmt(t.durationSec)} · {t.artist ?? t.album ?? tr('без исполнителя')}</span>
        </span>
        <AddMark on={on} className="size-7 shrink-0" />
      </button>
      {preview && <PreviewButton t={t} p={preview} className={iconBtn} />}
    </li>
  );
}

function PickTile({ t, on, showKind, onToggle, preview, words }: { t: Track; on: boolean; showKind: boolean; onToggle: () => void; preview?: Preview; words: PickWords }) {
  const menu = useKindMenu(t);
  return (
    <div draggable onDragStart={(e) => dragTracks(e, [t.id], t.title)} onContextMenu={menu}
      className={`relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-panel transition ${on ? 'border-ok/70 ring-1 ring-ok/40' : 'border-line hover:border-ink-3'}`}>
      <button type="button" onClick={onToggle} aria-pressed={on} title={on ? words.off : words.on} className="block text-left">
        <span className="relative block">
          <Cover t={t} px={180} className="aspect-square w-full" />
          <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-bg/90 to-transparent" />
          {showKind && <span className={`absolute bottom-2 left-2 size-2.5 rounded-full ring-2 ring-bg/70 ${KIND_DOT[t.kind]}`} title={KIND_LABEL[t.kind]} />}
          <span className="absolute bottom-1.5 right-2 text-xs tabular-nums text-ink-2">{fmt(t.durationSec)}</span>
          <AddMark on={on} className="absolute right-2 top-2 size-8" />
        </span>
        <span className="block p-2">
          <span className="line-clamp-2 text-sm font-medium leading-snug">{t.title}</span>
          <span className="block truncate text-xs text-ink-3">{t.artist ?? KIND_LABEL[t.kind]}</span>
        </span>
      </button>
      {preview && <PreviewButton t={t} p={preview} className="absolute left-2 top-2 grid size-8 place-items-center rounded-full bg-bg/75 text-ink-2 backdrop-blur hover:text-ink disabled:hidden" />}
    </div>
  );
}

/** What the picker says about the chosen tracks: on a track's button and on an album's tile. */
export interface PickWords { on: string; off: string; have: (n: number, total: number) => string; all: string }

export const PLAYLIST_WORDS: PickWords = {
  on: tr('Добавить в конец плейлиста'), off: tr('Убрать из плейлиста'), have: (n, total) => tr`${n} из ${total} в плейлисте`, all: tr('Всё уже в плейлисте'),
};

/**
 * The library in small, to pick from: albums as tiles with their covers, tracks as rows or tiles, search,
 * kind and tag. `on` are the tracks already taken; a click on a track calls `onToggle`. With `onAddAll`
 * an album (or what the search found) can be taken whole.
 */
export function LibraryPicker({ on, onToggle, onAddAll, preview, words, kind: startKind = 'music', viewKey = 'skald.builder.view' }: {
  on: Set<string>; onToggle: (t: Track) => void; onAddAll?: (list: Track[]) => void; preview?: Preview; words: PickWords;
  kind?: TrackKind | 'all'; viewKey?: string;
}) {
  const tracks = useStore((s) => s.tracks);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<TrackKind | 'all'>(startKind);
  const [tagFilter, setTagFilter] = useTagFilter();
  const [album, setAlbum] = useState('');
  const [view, setView] = usePref<'list' | 'grid'>(viewKey, 'list');
  const needle = q.trim().toLowerCase();
  const searching = needle !== '' || tagFilterOn(tagFilter);
  const pool = useMemo(() => tracks.filter((t) => (kind === 'all' || t.kind === kind) && passesTags(t.tags, tagFilter)), [tracks, kind, tagFilter]);
  const albums = useMemo(() => {
    const m = new Map<string, Album>();
    for (const t of pool) {
      if (!t.relDir) continue;
      const path = albumOf(t.relDir);
      const a = m.get(path) ?? { path, name: path.split('/').pop()!, tracks: [] };
      a.tracks.push(t);
      if (!a.cover && t.hasCover) a.cover = t;
      m.set(path, a);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [pool]);
  const found = useMemo(() => {
    if (searching) return needle ? pool.filter((t) => trackMatches(t, needle)) : pool;
    return pool.filter((t) => (album ? t.relDir !== '' && albumOf(t.relDir) === album : t.relDir === ''));
  }, [pool, searching, needle, album]);
  const shown = found.length > DRAWN ? found.slice(0, DRAWN) : found;
  const missing = found.filter((t) => !on.has(t.id));
  const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs ${on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`;
  const toolBtn = (on: boolean) => `grid size-9 shrink-0 place-items-center rounded-lg border transition ${on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`;
  const albumName = album.split('/').pop();
  const item = (t: Track) => {
    const props = { t, on: on.has(t.id), showKind: kind === 'all', onToggle: () => onToggle(t), preview, words };
    return view === 'grid' ? <PickTile key={t.id} {...props} /> : <PickRow key={t.id} {...props} />;
  };
  const grid = 'grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5';

  return (
    <div className="flex min-h-0 flex-col">
      <div className="space-y-2 px-3 pb-2 pt-3">
        <div className="flex items-center gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-ink-3 focus-within:border-ink-3">
            <Icon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Поиск: название, альбом, тег, жанр…')} aria-label={tr('Поиск треков')}
              className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
            {q && <button type="button" onClick={() => setQ('')} aria-label={tr('Очистить поиск')} className="text-ink-3 hover:text-ink"><Icon name="close" className="size-3.5" /></button>}
          </label>
          <button type="button" onClick={() => setView('list')} aria-pressed={view === 'list'} aria-label={tr('Строками')} title={tr('Треки строками')} className={toolBtn(view === 'list')}><Icon name="list" /></button>
          <button type="button" onClick={() => setView('grid')} aria-pressed={view === 'grid'} aria-label={tr('Плиткой')} title={tr('Треки плиткой')} className={toolBtn(view === 'grid')}><Icon name="grid" /></button>
        </div>
        <TagFilter value={tagFilter} onChange={setTagFilter} prefKey="skald.tags.picker" lead={(['music', 'ambience', 'sfx', 'all'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>{k === 'all' ? tr('Все типы') : KIND_LABEL[k]}</button>
        ))} />
        <div className="flex min-h-9 min-w-0 items-center gap-1.5 text-sm">
          {searching ? (
            <span className="text-xs text-ink-3">{tr('Найдено:')} {found.length}{found.length > shown.length && tr` · показаны первые ${shown.length}`}</span>
          ) : (
            <nav className="flex min-w-0 items-center gap-1" aria-label={tr('Альбомы')}>
              {album && <button type="button" onClick={() => setAlbum('')} aria-label={tr('Ко всем альбомам')} className="mr-1 grid size-7 shrink-0 place-items-center rounded-md border border-line text-ink-2 hover:text-ink"><Icon name="back" /></button>}
              <button type="button" onClick={() => setAlbum('')} className={album ? 'shrink-0 text-ink-3 hover:text-ink' : 'font-semibold text-ink'}>{tr('Все альбомы')}</button>
              {album && <><span className="text-ink-3">/</span><span className="truncate font-semibold" title={album}>{albumName}</span></>}
            </nav>
          )}
          {onAddAll && (searching || album) && shown.length > 0 && (
            <button type="button" disabled={!missing.length} onClick={() => onAddAll(missing)}
              className="ml-auto shrink-0 rounded-md border border-line bg-panel-2 px-2.5 py-1.5 text-xs font-semibold text-ink-2 hover:text-ink disabled:opacity-40">
              {missing.length ? `+ ${searching ? tr('Все найденные') : tr('Весь альбом')} (${missing.length})` : words.all}
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-3 py-3">
        {!searching && !album && albums.length > 0 && (
          <div className={`${grid} mb-3`}>
            {albums.map((a) => <AlbumTile key={a.path} a={a} on={on} words={words} onOpen={() => setAlbum(a.path)} onAdd={onAddAll ? () => onAddAll(a.tracks) : undefined} />)}
          </div>
        )}
        {shown.length > 0 && (view === 'grid'
          ? <div className={grid}>{shown.map(item)}</div>
          : <ul className="overflow-hidden rounded-xl border border-line bg-panel">{shown.map(item)}</ul>)}
        {!shown.length && (searching || album || !albums.length) && (
          <p className="px-2 py-10 text-center text-sm text-ink-3">
            {tracks.length === 0 ? tr('В библиотеке нет треков. Добавьте папку с музыкой в настройках.') : searching ? (!needle && looserHint(tagFilter)) || tr('Ничего не найдено. Выберите «Все типы» или впишите другое слово.') : tr('Здесь нет треков такого типа.')}
          </p>
        )}
      </div>
    </div>
  );
}

/** Tracks to look at, not to pick: what a pool or a playlist pad will play. */
export function TrackRows({ list, preview, empty }: { list: Track[]; preview?: Preview; empty: string }) {
  if (!list.length) return <p className="px-2 py-10 text-center text-sm text-ink-3">{empty}</p>;
  return (
    <ul className="overflow-hidden rounded-xl border border-line bg-panel">
      {list.length > DRAWN && <li className="border-b border-line px-3 py-1.5 text-xs text-ink-3">{tr`Показаны первые ${DRAWN} из ${list.length}`}</li>}
      {list.slice(0, DRAWN).map((t) => (
        <li key={t.id} className="flex min-w-0 items-center gap-3 border-b border-line px-2 py-1.5">
          <Cover t={t} px={40} className="size-10 shrink-0 rounded-md border border-line" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{t.title}</span>
            <span className="block truncate text-xs text-ink-3">{fmt(t.durationSec)} · {t.artist ?? t.album ?? tr('без исполнителя')}{t.cacheStatus !== 'ready' ? tr(' · ещё не готов') : ''}</span>
          </span>
          {preview && <PreviewButton t={t} p={preview} className={iconBtn} />}
        </li>
      ))}
    </ul>
  );
}
