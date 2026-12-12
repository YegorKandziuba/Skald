// Bottom panel for the selected track: listen on this device, set the start point, the type, the repeat,
// ducking and tags. Nothing here plays in Foundry.
import { useEffect, useState } from 'react';
import type { PadInput, Track, TrackKind, TrackPatch } from '@skald/shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { fmt, Icon, TagChip } from './ui.tsx';
import { PlaylistSelect } from './Playlists.tsx';
import { TrackInfo } from './TrackInfo.tsx';
import { tr } from './i18n.ts';

/** Add a tag (new or existing) to tracks, or take it off. Errors go to the toast. */
export async function tagTracks(ids: string[], change: { add?: string[]; remove?: string[] }) {
  try {
    await api.batch({ ids, addTags: change.add, removeTags: change.remove });
  } catch (e) {
    useStore.setState({ lastError: (e as Error).message });
  }
}

export function TagInput({ onAdd, placeholder = tr('+ тег'), exclude = [] }: { onAdd: (name: string) => void; placeholder?: string; exclude?: string[] }) {
  const tags = useStore((s) => s.tags);
  const [value, setValue] = useState('');
  const submit = () => {
    const name = value.trim();
    if (!name) return;
    onAdd(name);
    setValue('');
  };
  const listId = 'tag-suggestions';
  return (
    <>
      <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} list={listId} aria-label={tr('Добавить тег')}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
        className="w-28 min-w-0 rounded-full border border-dashed border-line bg-transparent px-2.5 py-0.5 text-xs text-ink outline-none placeholder:text-ink-3 focus:border-ink-3" />
      <datalist id={listId}>{tags.filter((t) => !exclude.includes(t.name)).map((t) => <option key={t.id} value={t.name} />)}</datalist>
    </>
  );
}

/** The pad that fits a track: music → track pad, ambience → layer, effect → sound. */
export function padInputFor(track: Track): PadInput {
  const label = track.title.slice(0, 60);
  return track.kind === 'music'
    ? { type: 'track', label, color: null, config: { trackId: track.id, mode: 'transition', preset: null } }
    : track.kind === 'ambience'
      ? { type: 'ambience_layer', label, color: null, config: { trackId: track.id, volume: 1 } }
      : { type: 'sfx', label, color: null, config: { trackId: track.id, duck: null } };
}

/** Put a track on the soundboard page that is open, as the pad that fits its type. */
export async function addToPad(track: Track) {
  const board = useStore.getState().board;
  const pages = board?.projects.flatMap((p) => p.pages) ?? [];
  let pref: string | null = null;
  try { pref = localStorage.getItem('skald.page'); } catch { /* no storage */ }
  const page = pages.find((g) => String(g.id) === pref) ?? pages[0];
  if (!page) return;
  const label = track.title.slice(0, 60);
  const pad: PadInput = track.kind === 'music'
    ? { type: 'track', label, color: null, config: { trackId: track.id, mode: 'transition', preset: null } }
    : track.kind === 'ambience'
      ? { type: 'ambience_layer', label, color: null, config: { trackId: track.id, volume: 1 } }
      : { type: 'sfx', label, color: null, config: { trackId: track.id, duck: null } };
  try {
    const created = await api.addPad(page.id, pad);
    useStore.setState({ notice: tr`«${label}» на странице «${page.name}», ячейка ${created.slot + 1}` });
  } catch (e) {
    useStore.setState({ lastError: (e as Error).message });
  }
}

export function TrackPanel({ audio, track, playing, onClose }: { audio: HTMLAudioElement; track: Track; playing: boolean; onClose: () => void }) {
  const tags = useStore((s) => s.tags);
  const [infoOpen, setInfoOpen] = useState(false);
  const [time, setTime] = useState(audio.currentTime);
  const [dur, setDur] = useState(track.durationSec ?? 0);
  useEffect(() => {
    const onTime = () => setTime(audio.currentTime);
    const onMeta = () => Number.isFinite(audio.duration) && setDur(audio.duration);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('seeked', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    return () => { audio.removeEventListener('timeupdate', onTime); audio.removeEventListener('seeked', onTime); audio.removeEventListener('loadedmetadata', onMeta); };
  }, [audio]);
  useEffect(() => { setDur(track.durationSec ?? 0); setTime(audio.currentTime); }, [track.id, track.durationSec, audio]);

  const patch = (p: TrackPatch) => void api.patchTrack(track.id, p).catch((e) => useStore.setState({ lastError: (e as Error).message }));
  const ready = track.cacheStatus === 'ready' && !track.missing;
  const pct = (v: number) => (dur ? `${(v / dur) * 100}%` : '0%');
  const sel = 'rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink';
  return (
    <div className="border-t border-line bg-panel px-4 py-3">
      <div className="mb-2 flex items-center gap-3">
        <button type="button" disabled={!ready} onClick={() => (playing ? audio.pause() : void audio.play())} aria-label={playing ? tr('Пауза') : tr('Прослушать у себя')}
          title={tr('Прослушать у себя (в Foundry не уходит)')} className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-bg disabled:opacity-30">
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => setInfoOpen(true)} className="block max-w-full truncate text-left text-sm font-medium hover:underline" title={tr('Свойства трека')}>{track.title}</button>
          <div className="truncate text-xs text-ink-3">{tr('Прослушивание у себя ·')} {fmt(time)} / {fmt(dur)}{track.cueStartSec > 0 ? tr` · старт ${fmt(track.cueStartSec)}` : ''}</div>
        </div>
        <button type="button" disabled={!ready} onClick={() => patch({ cueStartSec: Math.round(audio.currentTime * 10) / 10 })}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-panel-2 px-3 py-2 text-xs text-ink-2 hover:text-ink disabled:opacity-30" title={tr('Трек на деке будет начинаться с этой секунды')}>
          <Icon name="flag" className="size-3.5" /> <span className="hidden sm:inline">{tr('Старт с')}</span> {fmt(time)}
        </button>
        <button type="button" onClick={() => setInfoOpen(true)} className="hidden shrink-0 rounded-md border border-line bg-panel-2 px-3 py-2 text-xs text-ink-2 hover:text-ink sm:block">{tr('Свойства')}</button>
        <button type="button" onClick={() => void addToPad(track)} title={tr('Добавить пэд с этим треком на открытую страницу саундборда')}
          className="shrink-0 rounded-md border border-line bg-panel-2 px-3 py-2 text-xs text-ink-2 hover:text-ink">{tr('+ На пэд')}</button>
        <button type="button" onClick={onClose} aria-label={tr('Закрыть панель трека')} className="grid size-9 shrink-0 place-items-center rounded-md text-ink-3 hover:text-ink">
          <Icon name="close" />
        </button>
      </div>
      <div className="relative mb-2">
        <input type="range" min={0} max={dur || 1} step={0.1} value={Math.min(time, dur || 1)} disabled={!ready}
          onChange={(e) => { audio.currentTime = Number(e.target.value); setTime(audio.currentTime); }} aria-label={tr('Позиция')} className="w-full accent-[#4fb37a]" />
        {track.cueStartSec > 0 && <span className="pointer-events-none absolute -top-1 h-4 w-0.5 bg-warn" style={{ left: pct(track.cueStartSec) }} title={tr('Точка старта')} />}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
        <select value={track.kind} onChange={(e) => patch({ kind: e.target.value as TrackKind })} aria-label={tr('Тип трека')} className={sel}>
          <option value="music">{tr('Музыка (деки)')}</option>
          <option value="ambience">{tr('Эмбиент (слой)')}</option>
          <option value="sfx">{tr('Звук (эффект)')}</option>
        </select>
        <select value={track.playback} onChange={(e) => patch({ playback: e.target.value as Track['playback'] })} aria-label={tr('Повтор')} className={sel}>
          <option value="loop">{tr('По кругу')}</option>
          <option value="shot">{tr('Один раз')}</option>
        </select>
        {track.kind === 'sfx' && (
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={track.duck} onChange={(e) => patch({ duck: e.target.checked })} className="accent-[#d6a23c]" />
            {tr('приглушать музыку и эмбиент')}
          </label>
        )}
        {track.kind === 'music' && <PlaylistSelect trackIds={[track.id]} />}
        <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
        <Icon name="tag" className="size-3.5" />
        {track.tags.map((name) => <TagChip key={name} name={name} tags={tags} onRemove={() => void tagTracks([track.id], { remove: [name] })} />)}
        <TagInput exclude={track.tags} onAdd={(name) => void tagTracks([track.id], { add: [name] })} />
      </div>
      {infoOpen && <TrackInfo track={track} onClose={() => setInfoOpen(false)} />}
    </div>
  );
}
