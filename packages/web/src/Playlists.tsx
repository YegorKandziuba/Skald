// Playlists: make them, order them, and play them through the decks.
// A playlist does not belong to one deck: it feeds both in turn, so each change of track is a real transition.
import { useMemo, useState, type DragEvent } from 'react';
import { Dialog } from './Dialog.tsx';
import { carriesTracks, droppedTracks } from './dnd.ts';
import { MiniLibrary } from './MiniLibrary.tsx';
import type { Playlist, PlaylistPatch, Track, TransitionPreset } from '@skald/shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { fmt, Icon, KIND_LABEL, TRANSITION_LABEL } from './ui.tsx';
import { usePref } from './util.ts';

const PRESET_LABEL = TRANSITION_LABEL;
const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const plural = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'трек' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'трека' : 'треков');

/** Add to a playlist from anywhere (library selection, track panel). `new` makes a playlist of the tracks. */
export async function addTracksToPlaylist(target: number | 'new', trackIds: string[]) {
  try {
    if (target === 'new') {
      const p = await api.createPlaylist('Новый плейлист', trackIds);
      useStore.setState({ notice: `Создан «${p.name}» (${trackIds.length} ${plural(trackIds.length)}). Переименовать можно на вкладке «Плейлисты».` });
    } else {
      const r = await api.addToPlaylist(target, trackIds);
      const name = useStore.getState().playlists.find((p) => p.id === target)?.name ?? 'плейлист';
      useStore.setState({ notice: r.added ? `В «${name}» добавлено: ${r.added} ${plural(r.added)}` : `Эти треки уже есть в «${name}»` });
    }
  } catch (e) { fail(e); }
}

/** A compact "+ to playlist" picker. */
export function PlaylistSelect({ trackIds, label = '+ В плейлист', disabled }: { trackIds: string[]; label?: string; disabled?: boolean }) {
  const playlists = useStore((s) => s.playlists);
  return (
    <select value="" disabled={disabled} aria-label="Добавить в плейлист"
      onChange={(e) => { const v = e.target.value; if (v) void addTracksToPlaylist(v === 'new' ? 'new' : Number(v), trackIds); }}
      className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink disabled:opacity-40">
      <option value="">{label}</option>
      {playlists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      <option value="new">Новый плейлист…</option>
    </select>
  );
}

function AddTracks({ playlist, onClose }: { playlist: Playlist; onClose: () => void }) {
  const tracks = useStore((s) => s.tracks);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const needle = q.trim().toLowerCase();
  const list = useMemo(() => tracks.filter((t) => (all || t.kind === 'music') && !playlist.trackIds.includes(t.id)
    && (!needle || `${t.title} ${t.artist ?? ''} ${t.album ?? ''} ${t.relDir} ${t.tags.join(' ')} ${t.genre ?? ''}`.toLowerCase().includes(needle))), [tracks, all, playlist.trackIds, needle]);
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Dialog onClose={onClose} dirty={picked.size > 0} label="Добавить треки" panelClass="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-2">Добавить в «{playlist.name}»</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label="Закрыть"><Icon name="close" /></button>
        </div>
        <div className="flex gap-2 px-4 py-3">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: название, альбом, папка, тег, жанр…" aria-label="Поиск треков"
            className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3" />
          <label className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-3"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> все типы</label>
        </div>
        <div className="flex items-center gap-2 px-4 pb-2 text-xs text-ink-3">
          <span>Найдено: {list.length}</span>
          <button type="button" onClick={() => setPicked(new Set(list.map((t) => t.id)))} className="underline-offset-2 hover:underline">отметить все</button>
          {picked.size > 0 && <button type="button" onClick={() => setPicked(new Set())} className="underline-offset-2 hover:underline">снять</button>}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto border-y border-line">
          {list.slice(0, 500).map((t) => (
            <li key={t.id}>
              <label className={`flex cursor-pointer items-center gap-3 px-4 py-2 text-sm ${picked.has(t.id) ? 'bg-ok/10' : 'hover:bg-panel-2'}`}>
                <input type="checkbox" checked={picked.has(t.id)} onChange={() => toggle(t.id)} className="accent-[#4fb37a]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{t.title}</span>
                  <span className="block truncate text-xs text-ink-3">{t.artist ?? '—'} · {t.relDir || 'корень'}</span>
                </span>
                <span className="shrink-0 text-xs text-ink-3">{all ? `${KIND_LABEL[t.kind]} · ` : ''}{fmt(t.durationSec)}</span>
              </label>
            </li>
          ))}
          {!list.length && <li className="px-4 py-6 text-center text-sm text-ink-3">Ничего не найдено{!all ? ' среди музыки' : ''}.</li>}
        </ul>
        <div className="flex justify-end gap-2 px-4 py-3">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 text-sm text-ink-2">Отмена</button>
          <button type="button" disabled={!picked.size} onClick={() => { void addTracksToPlaylist(playlist.id, [...picked]).then(onClose); }}
            className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40">Добавить {picked.size || ''}</button>
        </div>
    </Dialog>
  );
}

function Editor({ playlist, previewId, previewing, onPreview, onBack, onDelete, panel, onPanel }: {
  playlist: Playlist; previewId: string | null; previewing: boolean; onPreview: (t: Track) => void; onBack: () => void; onDelete: () => void;
  panel: boolean; onPanel: () => void;
}) {
  const tracks = useStore((s) => s.tracks);
  const queue = useStore((s) => s.playback?.queue ?? null);
  const send = useStore((s) => s.send);
  const foundryOn = useStore((s) => s.foundry.connected);
  const [adding, setAdding] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [dropEnd, setDropEnd] = useState(false);
  /** Tracks dragged in from the library: inserted before row `at` (or at the end). */
  const insert = (e: DragEvent, at?: number) => {
    e.preventDefault();
    setOver(null);
    setDropEnd(false);
    const ids = droppedTracks(e);
    if (ids.length) void addTracksToPlaylistAt(playlist.id, ids, at);
  };
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const items = playlist.trackIds.map((id) => byId.get(id)).filter((t): t is Track => !!t);
  const total = items.reduce((s, t) => s + (t.durationSec ?? 0), 0);
  const playing = queue && queue.playlistId === playlist.id ? queue : null;
  const patch = (p: PlaylistPatch) => void api.updatePlaylist(playlist.id, p).catch(fail);
  const setOrder = (ids: string[]) => void api.setPlaylistTracks(playlist.id, ids).catch(fail);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= playlist.trackIds.length || from === to) return;
    const ids = [...playlist.trackIds];
    const [x] = ids.splice(from, 1);
    ids.splice(to, 0, x!);
    setOrder(ids);
  };
  const seg = (on: boolean) => `rounded-lg border px-3 py-1.5 text-xs transition ${on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`;
  const iconBtn = 'grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-panel-2 hover:text-ink disabled:opacity-30';

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="space-y-3 border-b border-line px-3 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={onBack} aria-label="К списку плейлистов" className="grid size-8 shrink-0 place-items-center rounded-md border border-line text-ink-2 hover:text-ink md:hidden"><Icon name="back" /></button>
          <input key={playlist.id + playlist.name} defaultValue={playlist.name} aria-label="Название плейлиста" maxLength={80}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== playlist.name) patch({ name: v }); else e.target.value = playlist.name; }}
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-lg font-semibold outline-none hover:border-line focus:border-ink-3" />
          <button type="button" disabled={!items.length || !foundryOn} onClick={() => send({ type: 'cmd.queue.start', playlistId: playlist.id })}
            title={foundryOn ? 'Играть через деки с первого трека' : 'Foundry не подключён'}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-ink px-3 py-2 text-sm font-semibold text-bg disabled:opacity-35"><Icon name="play" /> Играть</button>
          <button type="button" onClick={onDelete} aria-label="Удалить плейлист" title="Удалить плейлист" className="grid size-9 shrink-0 place-items-center rounded-lg border border-line text-ink-3 hover:text-err"><Icon name="close" /></button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-ink-3">Режим</span>
          <button type="button" aria-pressed={playlist.mode === 'manual'} onClick={() => patch({ mode: 'manual' })} className={seg(playlist.mode === 'manual')}>Вручную</button>
          <button type="button" aria-pressed={playlist.mode === 'auto'} onClick={() => patch({ mode: 'auto' })} className={seg(playlist.mode === 'auto')}>Автомикс</button>
          <span className="mx-1 h-5 w-px bg-line" />
          <button type="button" aria-pressed={playlist.shuffle} onClick={() => patch({ shuffle: !playlist.shuffle })} className={seg(playlist.shuffle)} title="Играть в случайном порядке">Вперемешку</button>
          <button type="button" aria-pressed={playlist.repeat} onClick={() => patch({ repeat: !playlist.repeat })} className={seg(playlist.repeat)} title="После последнего трека начать сначала">По кругу</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-ink-3">Переход между треками</span>
          <select value={playlist.preset ?? ''} onChange={(e) => patch({ preset: (e.target.value || null) as TransitionPreset | null })} aria-label="Переход"
            className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
            <option value="">как выбрано на пульте</option>
            {(Object.keys(PRESET_LABEL) as TransitionPreset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
          </select>
          {playlist.preset !== 'impact_cut' && [2, 4, 6, 8, 12].map((sec) => (
            <button key={sec} type="button" aria-pressed={playlist.transitionMs === sec * 1000} onClick={() => patch({ transitionMs: sec * 1000 })} className={seg(playlist.transitionMs === sec * 1000)}>{sec} с</button>
          ))}
        </div>
        <p className="text-xs text-ink-3">
          {playlist.mode === 'manual'
            ? 'Вручную: трек звучит по кругу, пока сцена не сменится. Следующий уже ждёт на свободной деке: «Следующий» под деками (или обычная кнопка перехода) переводит на него.'
            : 'Автомикс: каждый трек играет один раз и перед концом сам переходит в следующий. Плейлист ведёт обе деки по очереди.'}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="mb-2 flex items-center justify-between gap-2 px-1 text-xs text-ink-3">
          <span>{items.length} {plural(items.length)} · {Math.round(total / 60)} мин{playing ? ` · играет ${playing.index + 1}-й` : ''}</span>
          <span className="flex gap-1.5">
            <button type="button" onClick={onPanel} aria-pressed={panel} title="Показать список треков, чтобы перетаскивать их сюда"
              className={`hidden rounded-md border px-3 py-1.5 lg:block ${panel ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-2 hover:text-ink'}`}>Треки ⇆</button>
            <button type="button" onClick={() => setAdding(true)} className="rounded-md border border-line px-3 py-1.5 text-ink-2 hover:text-ink">+ Добавить треки</button>
          </span>
        </div>
        <ol className="overflow-hidden rounded-xl border border-line bg-panel">
          {items.map((t, i) => {
            const now = playing?.current?.trackId === t.id;
            const nextUp = playing?.next?.trackId === t.id;
            return (
              <li key={t.id} draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
                onDragOver={(e: DragEvent) => { e.preventDefault(); setOver(i); }} onDragLeave={() => setOver((o) => (o === i ? null : o))}
                onDrop={(e) => { if (carriesTracks(e)) return insert(e, i); e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); setOver(null); }} onDragEnd={() => { setDrag(null); setOver(null); }}
                className={`flex min-w-0 items-center gap-2 border-b border-line px-2 py-1.5 ${now ? 'bg-ok/10' : ''} ${over === i && drag !== i ? 'border-t-2 border-t-ok' : ''}`}>
                <span className="w-6 shrink-0 cursor-grab text-center text-xs tabular-nums text-ink-3" title="Перетащите, чтобы поменять порядок">{now ? '▶' : i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{t.title}</span>
                  <span className="block truncate text-xs text-ink-3">{t.artist ?? '—'} · {fmt(t.durationSec)}{nextUp ? ' · далее' : ''}{t.cacheStatus !== 'ready' ? ' · ещё не готов' : ''}</span>
                </span>
                <button type="button" className={iconBtn} disabled={!foundryOn || t.cacheStatus !== 'ready'} onClick={() => send({ type: 'cmd.queue.start', playlistId: playlist.id, index: i })} aria-label={`Играть с трека ${t.title}`} title="Играть плейлист с этого трека"><Icon name="play" className="size-3.5" /></button>
                <button type="button" className={iconBtn} disabled={t.cacheStatus !== 'ready'} onClick={() => onPreview(t)} aria-label="Прослушать у себя" title="Прослушать у себя"><Icon name={previewId === t.id && previewing ? 'pause' : 'headphones'} className="size-3.5" /></button>
                <button type="button" className={iconBtn} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Выше">↑</button>
                <button type="button" className={iconBtn} disabled={i === items.length - 1} onClick={() => move(i, i + 1)} aria-label="Ниже">↓</button>
                <button type="button" className={iconBtn} onClick={() => setOrder(playlist.trackIds.filter((id) => id !== t.id))} aria-label={`Убрать ${t.title} из плейлиста`} title="Убрать из плейлиста"><Icon name="close" className="size-3.5" /></button>
              </li>
            );
          })}
          {!items.length && <li className="px-4 py-8 text-center text-sm text-ink-3">Плейлист пуст. «+ Добавить треки», перетащите треки сюда из панели «Треки», или в библиотеке выберите треки и «+ В плейлист».</li>}
        </ol>
        <div onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setDropEnd(true); } }} onDragLeave={() => setDropEnd(false)} onDrop={(e) => insert(e)}
          className={`mt-2 rounded-lg border border-dashed px-3 py-3 text-center text-xs ${dropEnd ? 'border-ok text-ok' : 'border-line text-ink-3'}`}>
          Перетащите треки сюда — они встанут в конец
        </div>
      </div>
      {adding && <AddTracks playlist={playlist} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Insert dragged tracks into a playlist at a place (or at the end). */
async function addTracksToPlaylistAt(id: number, trackIds: string[], position?: number) {
  try {
    const r = await api.addToPlaylist(id, trackIds, position);
    if (!r.added) useStore.setState({ notice: 'Эти треки уже есть в плейлисте' });
  } catch (e) { fail(e); }
}

export function Playlists({ previewId, previewing, onPreview }: { previewId: string | null; previewing: boolean; onPreview: (t: Track) => void }) {
  const playlists = useStore((s) => s.playlists);
  const queue = useStore((s) => s.playback?.queue ?? null);
  const [openPref, setOpenPref] = usePref<string>('skald.playlist', '');
  const [mobileList, setMobileList] = useState(true);
  const [newName, setNewName] = useState('');
  const [panel, setPanel] = usePref<'on' | 'off'>('skald.playlistPanel', 'off');
  const [dropOn, setDropOn] = useState<number | null>(null);
  const open = playlists.find((p) => String(p.id) === openPref) ?? playlists[0] ?? null;
  const create = async () => {
    const name = newName.trim() || 'Новый плейлист';
    try { const p = await api.createPlaylist(name); setNewName(''); setOpenPref(String(p.id)); setMobileList(false); } catch (e) { fail(e); }
  };
  const remove = (p: Playlist) => {
    if (window.confirm(`Удалить плейлист «${p.name}»? Треки в библиотеке останутся.`)) void api.deletePlaylist(p.id).catch(fail);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <aside className={`min-h-0 w-full flex-col border-line md:w-60 md:shrink-0 md:border-r ${panel === 'on' ? 'md:flex lg:hidden 2xl:flex' : 'md:flex'} ${mobileList ? 'flex' : 'hidden'}`}>
        <div className="flex gap-2 p-3">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} placeholder="Новый плейлист" aria-label="Название нового плейлиста"
            className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-1.5 text-sm outline-none focus:border-ink-3" />
          <button type="button" onClick={() => void create()} className="shrink-0 rounded-md bg-ink px-3 text-sm font-semibold text-bg" aria-label="Создать плейлист">+</button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {playlists.map((p) => {
            const live = queue?.playlistId === p.id && queue.active;
            return (
              <li key={p.id} className={`group flex items-center rounded-lg ${dropOn === p.id ? 'ring-2 ring-ok' : ''}`}
                onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setDropOn(p.id); } }} onDragLeave={() => setDropOn((d) => (d === p.id ? null : d))}
                onDrop={(e) => { e.preventDefault(); setDropOn(null); const ids = droppedTracks(e); if (ids.length) void addTracksToPlaylist(p.id, ids); }}>
                <button type="button" onClick={() => { setOpenPref(String(p.id)); setMobileList(false); }}
                  className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left ${open?.id === p.id ? 'bg-panel-2 text-ink' : 'text-ink-2 hover:bg-panel-2/60'}`}>
                  <span className={`grid size-7 shrink-0 place-items-center rounded-md ${live ? 'bg-ok/20 text-ok' : 'bg-panel-2 text-ink-3'}`}><Icon name={live ? 'play' : 'list'} className="size-3.5" /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{p.name}</span>
                    <span className="block text-xs text-ink-3">{p.trackIds.length} {plural(p.trackIds.length)} · {p.mode === 'auto' ? 'автомикс' : 'вручную'}</span>
                  </span>
                </button>
                <button type="button" onClick={() => remove(p)} aria-label={`Удалить плейлист ${p.name}`} className="ml-1 hidden size-7 place-items-center rounded-md text-ink-3 hover:text-err group-hover:grid">
                  <Icon name="close" className="size-3.5" />
                </button>
              </li>
            );
          })}
          {!playlists.length && <li className="px-2 py-6 text-center text-sm text-ink-3">Плейлистов пока нет. Впишите название и нажмите «+».</li>}
        </ul>
      </aside>
      <section className={`min-h-0 min-w-0 flex-1 md:flex ${mobileList ? 'hidden' : 'flex'}`}>
        {open
          ? <Editor key={open.id} playlist={open} previewId={previewId} previewing={previewing} onPreview={onPreview} onBack={() => setMobileList(true)} onDelete={() => remove(open)}
              panel={panel === 'on'} onPanel={() => setPanel(panel === 'on' ? 'off' : 'on')} />
          : <p className="m-auto p-6 text-sm text-ink-3">Создайте первый плейлист слева.</p>}
      </section>
      {panel === 'on' && open && <div className="hidden min-h-0 lg:flex"><MiniLibrary defaultKind="music" onClose={() => setPanel('off')} /></div>}
    </div>
  );
}
