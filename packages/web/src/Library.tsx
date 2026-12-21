// Library browser: folders as tiles you walk into, tracks as tiles or rows, search, type and tag filters,
// and a select mode to tag or retype many tracks at once.
import { useDeferredValue, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { albumOf } from './albums.ts';
import { Dialog } from './Dialog.tsx';
import { useMenu } from './ContextMenu.tsx';
import { dragTracks } from './dnd.ts';
import { folderMenu, retryTracks, trackMenu } from './menus.ts';
import { TrackInfo } from './TrackInfo.tsx';
import type { DeckId, Track, TrackKind } from '@skald/shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { TagInput, tagTracks } from './TrackPanel.tsx';
import { PlaylistSelect } from './Playlists.tsx';
import { trackMatches, usePref } from './util.ts';
import { Cover, fmt, Icon, KIND_CLASS, KIND_DOT, KIND_LABEL, Placeholder, TAG_COLORS, TagChip, tagStyle } from './ui.tsx';
import { plural, tr } from './i18n.ts';

type View = 'grid' | 'list';

interface Folder { path: string; name: string; tracks: Track[]; discs?: number }

/** Folders one level below `path` ('' is the top), each with every track inside it, however deep. */
function childFolders(tracks: Track[], path: string): Folder[] {
  const map = new Map<string, Folder>();
  for (const t of tracks) {
    let rest: string;
    if (path === '') rest = t.relDir;
    else if (t.relDir.startsWith(`${path}/`)) rest = t.relDir.slice(path.length + 1);
    else continue;
    const seg = rest.split('/')[0];
    if (!seg) continue;
    const full = path ? `${path}/${seg}` : seg;
    const f = map.get(full) ?? { path: full, name: seg, tracks: [] };
    f.tracks.push(t);
    map.set(full, f);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

const tracksWord = (n: number) => `${n} ${plural(n, 'трек|трека|треков')}`;

const actionBtn = 'shrink-0 rounded-lg border border-line bg-panel-2 text-xs font-semibold text-ink-2 transition hover:border-ink-3 hover:text-ink disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-ok';

/** Music: load onto deck A or B, or play now through the current transition. Ambience: add a layer. Effects: fire. */
function TrackActions({ t, compact }: { t: Track; compact?: boolean }) {
  const send = useStore((s) => s.send);
  const foundryOn = useStore((s) => s.foundry.connected);
  const ready = t.cacheStatus === 'ready' && !t.missing;
  const disabled = !ready || !foundryOn;
  const why = !ready ? tr('Трек ещё не готов') : !foundryOn ? tr('Foundry не подключён') : undefined;
  const h = compact ? 'h-8' : 'py-2.5';
  if (t.kind === 'music') {
    const load = (deck: DeckId) => send({ type: 'cmd.deck.load', deck, trackId: t.id });
    return (
      <div className={`flex gap-1 ${compact ? 'w-full' : 'shrink-0'}`}>
        {(['A', 'B'] as const).map((d) => (
          <button key={d} type="button" disabled={disabled} onClick={() => load(d)} title={why ?? tr`Загрузить в деку ${d}`} aria-label={tr`В деку ${d}`}
            className={`${actionBtn} ${h} ${compact ? 'flex-1' : 'w-9'} ${d === 'A' ? 'text-deck-a!' : 'text-deck-b!'}`}>{d}</button>
        ))}
        <button type="button" disabled={disabled} onClick={() => send({ type: 'cmd.play', trackId: t.id })} title={why ?? tr('Запустить сразу: переходом с текущей музыки')}
          className={`${actionBtn} ${h} ${compact ? 'flex-[2]' : 'px-3'}`}>{tr('Сразу')}</button>
      </div>
    );
  }
  const label = t.kind === 'ambience' ? tr('+ Слой') : tr('Звук');
  const hint = t.kind === 'ambience' ? tr('Добавить слой эмбиента (до 6)') : tr('Сыграть звук для всех');
  return <button type="button" disabled={disabled} onClick={() => send({ type: 'cmd.play', trackId: t.id })} title={why ?? hint} className={`${actionBtn} ${h} ${compact ? 'w-full' : 'px-3'}`}>{label}</button>;
}

function StatusBadge({ t }: { t: Track }) {
  if (t.missing) return <span className="text-xs text-err">{tr('файл пропал')}</span>;
  const map = { ready: ['text-ok', tr('готов')], processing: ['text-warn', tr('конвертируется…')], uploading: ['text-warn', tr('загружается в Foundry')], pending: ['text-ink-3', tr('в очереди')], error: ['text-err', tr('ошибка')] } as const;
  const [cls, text] = map[t.cacheStatus];
  if (t.cacheStatus === 'error') {
    return (
      <button type="button" onClick={(e) => { e.stopPropagation(); retryTracks([t.id]); }}
        title={tr`Не удалось подготовить трек: ${t.cacheError ?? '?'}\nНажмите, чтобы попробовать ещё раз.`}
        className="rounded text-xs text-err underline decoration-dotted underline-offset-2 hover:text-ink">{tr('ошибка, повторить')}</button>
    );
  }
  return <span className={`text-xs ${cls}`}>{text}</span>;
}

interface ItemProps {
  t: Track;
  active: boolean;
  previewing: boolean;
  selecting: boolean;
  picked: boolean;
  onOpen: () => void;
  onPreview: () => void;
  onMenu: (e: MouseEvent) => void;
  /** Tracks a drag carries: the whole selection when this track is part of it. */
  dragIds: () => string[];
}

function PickBox({ picked }: { picked: boolean }) {
  return (
    <span className={`grid size-5 place-items-center rounded border ${picked ? 'border-ok bg-ok text-bg' : 'border-ink-3 bg-bg/70'}`}>
      {picked && <Icon name="check" className="size-3.5" />}
    </span>
  );
}

function TrackRow({ t, active, previewing, selecting, picked, onOpen, onPreview, onMenu, dragIds }: ItemProps) {
  const tags = useStore((s) => s.tags);
  const ready = t.cacheStatus === 'ready' && !t.missing;
  return (
    <li onContextMenu={onMenu} draggable onDragStart={(e) => dragTracks(e, dragIds(), t.title)}
      className={`flex min-w-0 items-center gap-3 border-b border-line px-3 py-2 ${active ? 'bg-panel-2' : ''} ${picked ? 'bg-ok/10' : ''}`}>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={selecting ? tr`Выбрать: ${t.title}` : tr`Открыть: ${t.title}`}>
        {selecting && <PickBox picked={picked} />}
        <Cover t={t} px={44} className="size-11 shrink-0 rounded-md border border-line" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{t.title}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-ink-3">
            <span className="shrink-0">{fmt(t.durationSec)}</span>
            <span className="truncate">· {t.artist ?? tr('без исполнителя')}{t.cueStartSec > 0 ? tr` · старт ${fmt(t.cueStartSec)}` : ''}</span>
          </span>
          {t.tags.length > 0 && (
            <span className="mt-1 hidden min-w-0 flex-wrap gap-1 sm:flex">{t.tags.slice(0, 4).map((n) => <TagChip key={n} name={n} tags={tags} small />)}{t.tags.length > 4 && <span className="text-xs text-ink-3">+{t.tags.length - 4}</span>}</span>
          )}
        </span>
      </button>
      <span className={`hidden shrink-0 rounded border px-2 py-0.5 text-xs md:inline ${KIND_CLASS[t.kind]}`}>{KIND_LABEL[t.kind]}</span>
      <div className="hidden w-24 shrink-0 text-right xl:block"><StatusBadge t={t} /></div>
      {!selecting && <TrackActions t={t} />}
      {!selecting && (
        <button type="button" disabled={!ready} onClick={onPreview} aria-label={previewing ? tr('Пауза') : tr('Прослушать у себя')} title={ready ? tr('Прослушать у себя (в Foundry не уходит)') : tr('Трек ещё не готов')}
          className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-panel-2 text-ink-2 transition hover:border-ink-3 hover:text-ink disabled:opacity-30">
          <Icon name={previewing ? 'pause' : 'headphones'} />
        </button>
      )}
    </li>
  );
}

function TrackTile({ t, active, previewing, selecting, picked, onOpen, onPreview, onMenu, dragIds }: ItemProps) {
  const ready = t.cacheStatus === 'ready' && !t.missing;
  return (
    <div onContextMenu={onMenu} draggable onDragStart={(e) => dragTracks(e, dragIds(), t.title)}
      className={`relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-panel transition ${active ? 'border-ink-3' : 'border-line'} ${picked ? 'ring-2 ring-ok' : ''}`}>
      <button type="button" onClick={onOpen} className="relative block text-left" aria-label={selecting ? tr`Выбрать: ${t.title}` : tr`Открыть: ${t.title}`}>
        <Cover t={t} px={240} className="aspect-square w-full" />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-bg/90 to-transparent" />
        <span className={`absolute left-2 top-2 size-2.5 rounded-full ring-2 ring-bg/70 ${KIND_DOT[t.kind]}`} title={KIND_LABEL[t.kind]} />
        <span className="absolute bottom-1.5 right-2 text-xs tabular-nums text-ink-2">{fmt(t.durationSec)}</span>
        {selecting && <span className="absolute right-2 top-2"><PickBox picked={picked} /></span>}
        {!ready && <span className="absolute bottom-1.5 left-2"><StatusBadge t={t} /></span>}
      </button>
      {!selecting && (
        <button type="button" disabled={!ready} onClick={onPreview} aria-label={previewing ? tr('Пауза') : tr('Прослушать у себя')} title={tr('Прослушать у себя')}
          className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-bg/75 text-ink-2 backdrop-blur hover:text-ink disabled:hidden">
          <Icon name={previewing ? 'pause' : 'headphones'} className="size-3.5" />
        </button>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
        <div className="min-w-0">
          <div className="line-clamp-2 text-sm font-medium leading-snug" title={t.title}>{t.title}</div>
          <div className="truncate text-xs text-ink-3">{t.artist ?? KIND_LABEL[t.kind]}</div>
        </div>
        {!selecting && <div className="mt-auto"><TrackActions t={t} compact /></div>}
      </div>
    </div>
  );
}

function FolderTile({ f, onOpen, hint, onMenu }: { f: Folder; onOpen: () => void; hint?: string; onMenu: (e: MouseEvent) => void }) {
  const covered = f.tracks.find((t) => t.hasCover);
  const minutes = Math.round(f.tracks.reduce((s, t) => s + (t.durationSec ?? 0), 0) / 60);
  return (
    <button type="button" onClick={onOpen} onContextMenu={onMenu} draggable onDragStart={(e) => dragTracks(e, f.tracks.map((t) => t.id), f.name)}
      className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-panel text-left transition hover:border-ink-3" title={f.path}>
      <span className="relative block">
        {covered ? <Cover t={covered} px={240} className="aspect-square w-full" /> : <Placeholder seed={f.name} label={f.name} className="aspect-square w-full" />}
        {(f.discs ?? 0) > 1 && <span className="absolute bottom-2 right-2 rounded-md bg-bg/80 px-1.5 py-0.5 text-xs text-ink-2">{f.discs} {plural(f.discs!, 'диск|диска|дисков')}</span>}
        <span className="absolute left-2 top-2 grid size-7 place-items-center rounded-md bg-bg/75 text-ink-2"><Icon name="folder" className="size-4" /></span>
      </span>
      <span className="p-2">
        <span className="line-clamp-2 block text-sm font-medium leading-snug">{f.name}</span>
        {hint && <span className="block truncate text-xs text-ink-3" title={hint}>{hint}</span>}
        <span className="block text-xs text-ink-3">{tracksWord(f.tracks.length)}{minutes ? tr` · ${minutes} мин` : ''}</span>
      </span>
    </button>
  );
}

function TagManager({ onClose }: { onClose: () => void }) {
  const tags = useStore((s) => s.tags);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(TAG_COLORS[0]!);
  const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
  const create = () => {
    const n = name.trim();
    if (!n) return;
    api.createTag(n, color).then(() => setName('')).catch(fail);
  };
  return (
    <Dialog onClose={onClose} dirty={false} labelledBy="tags-title" panelClass="max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 id="tags-title" className="text-sm font-semibold uppercase tracking-wider text-ink-2">{tr('Теги')}</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
        </div>
        <div className="space-y-2 px-4 py-3">
          <p className="text-xs text-ink-3">{tr('Теги помогают искать треки: «Битва», «Город», «Таверна». Назначить тег можно в панели трека или сразу нескольким трекам через «Выбрать».')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} placeholder={tr('Новый тег')} aria-label={tr('Имя нового тега')}
              className="min-w-0 flex-1 basis-full rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3 sm:basis-auto" />
            <div className="flex gap-1" role="radiogroup" aria-label={tr('Цвет')}>
              {TAG_COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={tr`Цвет ${c}`} onClick={() => setColor(c)}
                  className={`size-6 rounded-full border-2 ${color === c ? 'border-ink' : 'border-transparent'}`} style={{ background: c }} />
              ))}
            </div>
            <button type="button" onClick={create} disabled={!name.trim()} className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-bg disabled:opacity-40">{tr('Создать')}</button>
          </div>
        </div>
        <ul className="divide-y divide-line border-t border-line">
          {tags.map((t) => (
            <li key={t.id} className="flex items-center gap-2 px-4 py-2">
              <button type="button" aria-label={tr('Сменить цвет')} title={tr('Сменить цвет')} className="size-5 shrink-0 rounded-full border border-line"
                style={{ background: t.color ?? 'transparent' }}
                onClick={() => { const i = TAG_COLORS.indexOf(t.color ?? ''); api.updateTag(t.id, { color: TAG_COLORS[(i + 1) % TAG_COLORS.length] }).catch(fail); }} />
              <input defaultValue={t.name} aria-label={tr`Имя тега ${t.name}`}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.name) api.updateTag(t.id, { name: v }).catch((err) => { e.target.value = t.name; fail(err); }); else e.target.value = t.name; }}
                className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm outline-none hover:border-line focus:border-ink-3" />
              <span className="shrink-0 text-xs text-ink-3">{tracksWord(t.count)}</span>
              <button type="button" className="shrink-0 rounded-md px-2 py-1 text-xs text-ink-3 hover:text-err"
                onClick={() => { if (window.confirm(tr`Удалить тег «${t.name}»? Он снимется с ${tracksWord(t.count)}. Сами треки останутся.`)) api.deleteTag(t.id).catch(fail); }}>
                {tr('Удалить')}
              </button>
            </li>
          ))}
          {!tags.length && <li className="px-4 py-4 text-sm text-ink-3">{tr('Тегов пока нет.')}</li>}
        </ul>
    </Dialog>
  );
}

/** Actions for the tracks picked in select mode. */
function BatchBar({ ids, visible, onPickAll, onDone }: { ids: string[]; visible: number; onPickAll: () => void; onDone: () => void }) {
  const tracks = useStore((s) => s.tracks);
  const present = useMemo(() => {
    const set = new Set(ids);
    return [...new Set(tracks.filter((t) => set.has(t.id)).flatMap((t) => t.tags))].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [tracks, ids]);
  const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
  const sel = 'rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink disabled:opacity-40';
  const none = ids.length === 0;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line bg-panel px-3 py-2.5 text-xs text-ink-2">
      <span className="font-semibold text-ink">{tr('Выбрано:')} {ids.length}</span>
      <button type="button" onClick={onPickAll} className="rounded-md border border-line px-2 py-1.5 hover:text-ink">{tr`Все на экране (${visible})`}</button>
      <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
      {!none && <TagInput placeholder={tr('+ тег выбранным')} onAdd={(n) => void tagTracks(ids, { add: [n] })} />}
      <select disabled={none || !present.length} value="" onChange={(e) => e.target.value && void tagTracks(ids, { remove: [e.target.value] })} aria-label={tr('Снять тег')} className={sel}>
        <option value="">{tr('− снять тег')}</option>
        {present.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <PlaylistSelect trackIds={ids} disabled={none} label={tr('+ в плейлист')} />
      <select disabled={none} value="" onChange={(e) => e.target.value && api.batch({ ids, kind: e.target.value as TrackKind }).catch(fail)} aria-label={tr('Тип')} className={sel}>
        <option value="">{tr('Тип…')}</option>
        <option value="music">{tr('Музыка')}</option>
        <option value="ambience">{tr('Эмбиент')}</option>
        <option value="sfx">{tr('Звук')}</option>
      </select>
      <select disabled={none} value="" onChange={(e) => e.target.value && api.batch({ ids, playback: e.target.value as Track['playback'] }).catch(fail)} aria-label={tr('Повтор')} className={sel}>
        <option value="">{tr('Повтор…')}</option>
        <option value="loop">{tr('По кругу')}</option>
        <option value="shot">{tr('Один раз')}</option>
      </select>
      <button type="button" onClick={onDone} className="ml-auto rounded-md bg-ink px-3 py-1.5 font-semibold text-bg">{tr('Готово')}</button>
    </div>
  );
}

/** Rows drawn at first; more on request. Drawing thousands at once kept the console busy for seconds. */
const PAGE = 300;

export function Library({ previewId, previewing, onOpen, onPreview }: {
  previewId: string | null;
  previewing: boolean;
  onOpen: (t: Track) => void;
  onPreview: (t: Track) => void;
}) {
  const tracks = useStore((s) => s.tracks);
  const tags = useStore((s) => s.tags);
  // Search results and loose tracks keep one view; inside an album rows read best, so it has its own (rows by default).
  const [topView, setTopView] = usePref<View>('skald.view', 'list');
  const [albumView, setAlbumView] = usePref<View>('skald.view.album', 'list');
  const [folder, setFolder] = usePref<string>('skald.folder', '');
  const [folderMode, setFolderMode] = usePref<'tree' | 'flat'>('skald.folderMode', 'flat');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<TrackKind | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [tagsOpen, setTagsOpen] = useState(false);
  const [infoId, setInfoId] = useState<string | null>(null);
  const openMenu = useMenu((s) => s.open);
  const infoTrack = infoId ? tracks.find((t) => t.id === infoId) ?? null : null;
  const selectIds = (ids: string[]) => { setSelecting(true); setPicked(new Set(ids)); };

  // A filter tag that was deleted or renamed stops filtering.
  useEffect(() => { setTagFilter((f) => f.filter((n) => tags.some((t) => t.name === n))); }, [tags]);

  const filtered = useMemo(
    () => tracks.filter((t) => (kind === 'all' || t.kind === kind) && tagFilter.every((n) => t.tags.includes(n))),
    [tracks, kind, tagFilter],
  );
  // The box answers at once; the list follows when React has a moment, so typing never waits for it.
  const needle = useDeferredValue(q).trim().toLowerCase();
  const searching = !!needle || tagFilter.length > 0;
  // The open folder may have gone (its source folder was removed): fall back to the top.
  const folderExists = folder === '' || tracks.some((t) => t.relDir === folder || t.relDir.startsWith(`${folder}/`));
  const at = folderExists ? folder : '';
  const inAlbum = !searching && at !== '';
  const view = inAlbum ? albumView : topView;
  const setView = inAlbum ? setAlbumView : setTopView;
  // "Albums": every folder that holds tracks, side by side, however deep it sits; "Folders": the tree.
  const subfolders = useMemo(() => {
    if (searching) return [];
    if (folderMode === 'tree') return childFolders(filtered, at);
    if (at !== '') return [];
    const m = new Map<string, Folder>();
    const dirs = new Map<string, Set<string>>();
    for (const t of filtered) {
      if (!t.relDir) continue;
      const key = albumOf(t.relDir);
      const f = m.get(key) ?? { path: key, name: key.split('/').pop()!, tracks: [] };
      f.tracks.push(t);
      m.set(key, f);
      dirs.set(key, (dirs.get(key) ?? new Set()).add(t.relDir));
    }
    for (const f of m.values()) f.discs = dirs.get(f.path)!.size;
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [searching, folderMode, filtered, at]);
  const shown = useMemo(() => {
    const list = searching
      ? filtered.filter((t) => !needle || trackMatches(t, needle))
      : filtered.filter((t) => (folderMode === 'flat' && at ? albumOf(t.relDir) : t.relDir) === at);
    return list;
  }, [searching, filtered, needle, at, folderMode]);
  // The first PAGE tracks of what is shown, and more each time the button is pressed; another search, folder or
  // filter starts again from the first page.
  const pageKey = `${searching}|${needle}|${at}|${folderMode}|${kind}|${tagFilter.join('\n')}`;
  const [more, setMore] = useState({ key: '', n: PAGE });
  const limit = more.key === pageKey ? more.n : PAGE;
  const drawn = useMemo(() => (shown.length > limit ? shown.slice(0, limit) : shown), [shown, limit]);
  // Search: grouped by folder. A many-disc album: grouped by disc, the album's own loose tracks first.
  const groups = useMemo(() => {
    const m = new Map<string, Track[]>();
    for (const t of drawn) {
      const g = m.get(t.relDir);
      if (g) g.push(t); else m.set(t.relDir, [t]);
    }
    if (!searching && m.size < 2) return [['', drawn] as const];
    return [...m.entries()].sort(([a], [b]) => (a === at ? -1 : b === at ? 1 : a.localeCompare(b, 'ru', { numeric: true })));
  }, [searching, drawn, at]);
  const groupTitle = (dir: string) => (searching ? dir : dir === at ? tr('Без диска') : dir.slice(at.length + 1));
  const crumbs = at ? (folderMode === 'flat' ? [at] : at.split('/')) : [];

  const open = (t: Track) => {
    if (!selecting) return onOpen(t);
    setPicked((p) => { const n = new Set(p); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; });
  };
  const item = (t: Track) => {
    const props: ItemProps = {
      t, active: t.id === previewId, previewing: t.id === previewId && previewing, selecting, picked: picked.has(t.id),
      onOpen: () => open(t), onPreview: () => onPreview(t),
      dragIds: () => (selecting && picked.has(t.id) ? [...picked] : [t.id]),
      onMenu: (e) => {
        const ids = selecting && picked.has(t.id) ? [...picked] : [t.id];
        openMenu(e, ids.length > 1 ? tr`Выбрано треков: ${ids.length}` : t.title, trackMenu(t, ids, { info: (x) => setInfoId(x.id), preview: onPreview, select: selectIds }));
      },
    };
    return view === 'grid' ? <TrackTile key={t.id} {...props} /> : <TrackRow key={t.id} {...props} />;
  };
  const gridCls = 'grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3';
  const toolBtn = (on: boolean) => `grid size-9 shrink-0 place-items-center rounded-lg border transition ${on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="space-y-2 px-3 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-[12rem] flex-1 items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-ink-3 focus-within:border-ink-3">
            <Icon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Поиск по названию, альбому, папке, тегу…  ( / )')} aria-label={tr('Поиск')} data-library-search
              className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
            {q && <button type="button" onClick={() => setQ('')} aria-label={tr('Очистить поиск')} className="text-ink-3 hover:text-ink"><Icon name="close" className="size-3.5" /></button>}
          </label>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setView('list')} aria-pressed={view === 'list'} aria-label={tr('Строками')} title={tr('Строками')} className={toolBtn(view === 'list')}><Icon name="list" /></button>
            <button type="button" onClick={() => setView('grid')} aria-pressed={view === 'grid'} aria-label={tr('Плиткой')} title={tr('Плиткой')} className={toolBtn(view === 'grid')}><Icon name="grid" /></button>
            <button type="button" onClick={() => { setSelecting(!selecting); setPicked(new Set()); }} aria-pressed={selecting} title={tr('Выбрать несколько треков: теги и тип сразу всем')}
              className={`h-9 rounded-lg border px-3 text-xs transition ${selecting ? 'border-ok/70 bg-ok/15 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>{tr('Выбрать')}</button>
            <button type="button" onClick={() => setTagsOpen(true)} title={tr('Создать, переименовать, удалить теги')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-xs text-ink-3 hover:text-ink-2"><Icon name="tag" className="size-3.5" />{tr('Теги')}</button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tr('Фильтр')}>
          {(['all', 'music', 'ambience', 'sfx'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
              className={`rounded-full border px-3 py-1 text-xs ${kind === k ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>
              {k === 'all' ? tr('Все') : KIND_LABEL[k]}
            </button>
          ))}
          {tags.length > 0 && <span className="mx-1 h-5 w-px bg-line" />}
          {tags.map((t) => {
            const on = tagFilter.includes(t.name);
            return (
              <button key={t.id} type="button" aria-pressed={on} onClick={() => setTagFilter(on ? tagFilter.filter((n) => n !== t.name) : [...tagFilter, t.name])}
                style={on ? tagStyle(t.color ?? '#a9b3be') : undefined}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${on ? 'text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>
                {!on && t.color && <span className="size-1.5 rounded-full" style={{ background: t.color }} />}
                {t.name}<span className="text-xs opacity-60">{t.count}</span>
              </button>
            );
          })}
          {tagFilter.length > 0 && <button type="button" onClick={() => setTagFilter([])} className="px-1.5 text-xs text-ink-3 underline-offset-2 hover:underline">{tr('сбросить')}</button>}
        </div>
      </div>

      <section className="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 pb-3">
        {searching ? (
          <p className="mb-2 px-1 text-xs text-ink-3">{tr('Найдено:')} {tracksWord(shown.length)}{tagFilter.length ? tr` с тегами ${tagFilter.map((n) => `«${n}»`).join(' + ')}` : ''}</p>
        ) : (
          <nav className="mb-2 flex min-w-0 flex-wrap items-center gap-1 px-1 text-sm" aria-label={tr('Папки')}>
            {at && <button type="button" onClick={() => setFolder(folderMode === 'flat' ? '' : crumbs.slice(0, -1).join('/'))} aria-label={tr('Назад')} className="mr-1 grid size-7 place-items-center rounded-md border border-line text-ink-2 hover:text-ink"><Icon name="back" /></button>}
            <button type="button" onClick={() => setFolder('')} className={`${at ? 'text-ink-3 hover:text-ink' : 'font-semibold text-ink'}`}>{folderMode === 'flat' ? tr('Все альбомы') : tr('Все папки')}</button>
            {crumbs.map((c, i) => (
              <span key={i} className="flex min-w-0 items-center gap-1">
                <span className="text-ink-3">/</span>
                <button type="button" onClick={() => setFolder(folderMode === 'flat' ? at : crumbs.slice(0, i + 1).join('/'))} className={`truncate ${i === crumbs.length - 1 ? 'font-semibold text-ink' : 'text-ink-3 hover:text-ink'}`}>{c}</button>
              </span>
            ))}
            <span className="ml-auto flex gap-1 text-xs" role="group" aria-label={tr('Как показывать папки')}>
              {([['flat', tr('Альбомами')], ['tree', tr('Деревом')]] as const).map(([m, l]) => (
                <button key={m} type="button" aria-pressed={folderMode === m} onClick={() => { setFolderMode(m); setFolder(''); }}
                  className={`rounded-md border px-2 py-1 ${folderMode === m ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>{l}</button>
              ))}
            </span>
          </nav>
        )}

        {subfolders.length > 0 && <div className={`${gridCls} mb-4`}>{subfolders.map((f) => <FolderTile key={f.path} f={f} onOpen={() => setFolder(f.path)}
          onMenu={(e) => openMenu(e, `${f.name} · ${tracksWord(f.tracks.length)}`, folderMenu(f.name, f.tracks.map((t) => t.id), () => setFolder(f.path), selectIds))} hint={folderMode === 'flat' && f.path.includes('/') ? f.path.split('/').slice(0, -1).join(' / ') : undefined} />)}</div>}

        {shown.length > 0 && groups.map(([dir, items]) => (
          <div key={dir} className="mb-3 min-w-0">
            {dir && groups.length > 1 || searching ? <h3 className="mb-1.5 truncate px-1 text-xs font-semibold uppercase tracking-wider text-ink-2">{groupTitle(dir)}</h3> : null}
            {view === 'grid'
              ? <div className={gridCls}>{items.map(item)}</div>
              : <ul className="overflow-hidden rounded-xl border border-line bg-panel">{items.map(item)}</ul>}
          </div>
        ))}
        {shown.length > drawn.length && (
          <div className="flex justify-center py-2">
            <button type="button" onClick={() => setMore({ key: pageKey, n: limit + PAGE })}
              className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2 hover:border-ink-3 hover:text-ink">
              {tr`Показать ещё (показано ${drawn.length} из ${shown.length})`}
            </button>
          </div>
        )}

        {!shown.length && !subfolders.length && (
          <p className="px-2 py-10 text-center text-sm text-ink-3">
            {tracks.length === 0 ? tr('Треков нет. Добавьте папку с музыкой в настройках (шестерёнка вверху).') : searching ? tr('Ничего не найдено.') : tr('В этой папке нет треков такого типа.')}
          </p>
        )}
      </section>

      {selecting && (
        <BatchBar ids={[...picked]} visible={shown.length} onPickAll={() => setPicked(new Set(shown.map((t) => t.id)))} onDone={() => { setSelecting(false); setPicked(new Set()); }} />
      )}
      {tagsOpen && <TagManager onClose={() => setTagsOpen(false)} />}
      {infoTrack && <TrackInfo track={infoTrack} onClose={() => setInfoId(null)} />}
    </div>
  );
}
