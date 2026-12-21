// Pad editor: what the pad plays, its name and colour, and where it sits on the page. Like the playlist
// builder it is two sides: the pad on the left, the library on the right (a click on a track puts it on
// the pad, or adds it to a scene as a layer). For a pool or a playlist the right side shows what will play.
import { useMemo, useState } from 'react';
import {
  dbToGain, PAD_TYPES, playGainDb,
  type LayerPadConfig, type Pad, type PadConfigFor, type PadInput, type PadType, type PadWhere, type PoolPadConfig, type ScenePadConfig,
  type SfxPadConfig, type Track, type TrackKind, type TrackPadConfig, type TransitionPreset,
} from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { api } from './api.ts';
import { iconBtn, LibraryPicker, PreviewButton, TrackRows, type PickWords, type Preview } from './LibraryPicker.tsx';
import { PAD_DEFAULT_COLOR, PAD_HINT, PAD_LABEL } from './padState.ts';
import { PlaylistOptions } from './PlaylistShelf.tsx';
import { useStore } from './store.ts';
import { Cover, fmt, Icon, KIND_LABEL, TAG_COLORS, tagStyle, TRANSITION_LABEL } from './ui.tsx';
import { tr } from './i18n.ts';
import { usePeople } from './players.ts';

const PRESET_LABEL = TRANSITION_LABEL;

/** Pads that can play in a room; layers and sounds can also be whispered to one player. */


/** Where the pad plays: at the table, in a room, or whispered to a player (rooms are made on the "Игроки" tab). */
/** Where a pad plays: at the table, in a room, or (sounds and layers, not music) whispered to a player. */
function WhereSelect({ type, whisper, value, onChange }: { type: PadType; whisper: boolean; value: PadWhere | undefined; onChange: (w: PadWhere | undefined) => void }) {
  const rooms = useStore((s) => s.playback?.rooms) ?? [];
  const list = usePeople();
  const players = whisper ? list : [];
  if (!value && !rooms.length && !players.length) return null;
  const key = !value ? '' : 'room' in value ? `room:${value.room}` : `to:${value.to.join(',')}`;
  const known = !value || ('room' in value ? rooms.some((r) => r.id === value.room) : value.to.length === 1 && players.some((p) => p.id === value.to[0]));
  return (
    <label className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
      {tr('Где звучит')}
      <select value={key} onChange={(e) => {
        const v = e.target.value;
        onChange(!v ? undefined : v.startsWith('room:') ? { room: v.slice(5) } : { to: v.slice(3).split(',') });
      }} className="min-w-0 rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
        <option value="">{type === 'track' || type === 'playlist' || (type === 'tag_pool' && !whisper) ? tr('за общим столом, через деки') : tr('за общим столом')}</option>
        {rooms.length > 0 && <optgroup label={tr('В комнате')}>{rooms.map((r) => <option key={r.id} value={`room:${r.id}`}>{r.name}</option>)}</optgroup>}
        {players.length > 0 && <optgroup label={tr('Шёпотом игроку')}>{players.map((p) => <option key={p.id} value={`to:${p.id}`}>{p.name}</option>)}</optgroup>}
        {!known && <option value={key}>{value && 'room' in value ? tr('комната убрана') : tr('игроки не найдены')}</option>}
      </select>
      {value && 'room' in value && type === 'track' && <span>{tr('— трек станет музыкой комнаты')}</span>}
      {value && 'room' in value && type === 'playlist' && <span>{tr('— плейлист станет музыкой комнаты')}</span>}
    </label>
  );
}

type Drafts = { [K in PadType]: PadConfigFor[K] };

function initialDrafts(pad: Pad | null): Drafts {
  const d: Drafts = {
    track: { trackId: '', mode: 'transition', preset: null },
    tag_pool: { tags: [], kind: 'music', preset: null },
    playlist: { playlistId: 0 },
    ambience_layer: { trackId: '', volume: 1 },
    ambience_scene: { layers: [] },
    sfx: { trackId: '', duck: null },
  };
  if (pad) (d as Record<PadType, unknown>)[pad.type] = structuredClone(pad.config);
  return d;
}

const MAX_SCENE_LAYERS = 6;
/** Which tracks the library opens on, per pad type. */
const PICK_KIND: Partial<Record<PadType, TrackKind>> = { track: 'music', ambience_layer: 'ambience', ambience_scene: 'ambience', sfx: 'sfx' };
const ONE_WORDS: PickWords = { on: tr('Поставить этот трек на пэд'), off: tr('Этот трек уже на пэде'), have: () => tr('трек пэда отсюда'), all: '' };
const SCENE_WORDS: PickWords = { on: tr('Добавить слоем в сцену'), off: tr('Убрать слой из сцены'), have: (n) => tr`в сцене: ${n}`, all: '' };

/** The track the pad plays, with its cover; on a phone a button leads to the library to pick another. */
function Chosen({ t, id, kind, preview, onFind }: { t?: Track; id: string; kind: TrackKind; preview?: Preview; onFind: () => void }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-bg/40 p-2">
      {t
        ? <Cover t={t} px={56} className="size-14 shrink-0 rounded-lg border border-line" />
        : <span className="grid size-14 shrink-0 place-items-center rounded-lg border border-dashed border-line text-ink-3"><Icon name="note" className="size-5" /></span>}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm font-semibold ${t ? 'text-ink' : id ? 'text-err' : 'text-ink-2'}`}>{t ? t.title : id ? tr('Трек не найден в библиотеке') : tr('Трек не выбран')}</span>
        <span className="block truncate text-xs text-ink-3">
          {t ? `${fmt(t.durationSec)} · ${t.album ?? t.artist ?? KIND_LABEL[t.kind]}` : <>{kind === 'music' ? tr('Выберите трек в библиотеке') : kind === 'ambience' ? tr('Выберите эмбиент в библиотеке') : tr('Выберите звук в библиотеке')}<span className="hidden md:inline"> {tr('справа')}</span></>}
        </span>
      </span>
      {t && preview && <PreviewButton t={t} p={preview} className={iconBtn} />}
      <button type="button" onClick={onFind} className="shrink-0 rounded-md border border-line px-3 py-1.5 text-xs text-ink-2 hover:text-ink md:hidden">{t ? tr('Другой') : tr('Выбрать')}</button>
    </div>
  );
}

function PresetSelect({ value, onChange }: { value: TransitionPreset | null; onChange: (v: TransitionPreset | null) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-ink-3">
      {tr('Переход')}
      <select value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as TransitionPreset | null)} className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
        <option value="">{tr('как выбрано на пульте')}</option>
        {(Object.keys(PRESET_LABEL) as TransitionPreset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
      </select>
    </label>
  );
}

function Volume({ value, onChange, label = tr('Громкость') }: { value: number; onChange: (v: number) => void; label?: string }) {
  return (
    <label className="flex items-center gap-2 text-xs text-ink-3">
      <span className="w-20 shrink-0">{label}</span>
      <input type="range" min={0} max={1.5} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-[#4b7a5a]" aria-label={label} />
      <span className="w-10 text-right tabular-nums">{Math.round(value * 100)}%</span>
    </label>
  );
}

export function PadEditor({ pageId, slot, pad, cells, onClose, preview }: {
  pageId: number; slot: number; pad: Pad | null; cells: number; onClose: () => void; preview?: Preview;
}) {
  const tracks = useStore((s) => s.tracks);
  const tags = useStore((s) => s.tags);
  const playlists = useStore((s) => s.playlists);
  const playback = useStore((s) => s.playback);
  const [type, setType] = useState<PadType>(pad?.type ?? 'track');
  const [drafts, setDrafts] = useState<Drafts>(() => initialDrafts(pad));
  const [label, setLabel] = useState(pad?.label ?? '');
  const [color, setColor] = useState<string | null>(pad?.color ?? null);
  const [cell, setCell] = useState(slot + 1);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Phones show one side at a time.
  const [side, setSide] = useState<'pad' | 'more'>('pad');
  const [initial] = useState(() => JSON.stringify({ type, drafts, label, color, cell }));
  const dirty = JSON.stringify({ type, drafts, label, color, cell }) !== initial;

  const set = <K extends PadType>(k: K, v: Partial<PadConfigFor[K]>) => setDrafts((d) => ({ ...d, [k]: { ...d[k], ...v } }));
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  /** A track for a one-track pad; the name follows the track unless it was typed by hand. */
  const pickTrack = (k: 'track' | 'ambience_layer' | 'sfx', t: Track) => {
    const before = byId.get(drafts[k].trackId)?.title.slice(0, 60);
    set(k, { trackId: t.id });
    if (!label.trim() || label === before) setLabel(t.title.slice(0, 60));
    setError(null);
    setSide('pad');
  };
  const pool = drafts.tag_pool;
  const poolCount = tracks.filter((t) => t.kind === pool.kind && pool.tags.every((n) => t.tags.includes(n)) && t.cacheStatus === 'ready').length;
  const scene = drafts.ambience_scene;
  const ambienceTracks = tracks.filter((t) => t.kind === 'ambience');
  const toggleLayer = (t: Track) => {
    if (scene.layers.some((l) => l.trackId === t.id)) return set('ambience_scene', { layers: scene.layers.filter((l) => l.trackId !== t.id) });
    if (scene.layers.length >= MAX_SCENE_LAYERS) return setError(tr`В сцене не больше ${MAX_SCENE_LAYERS} слоёв: уберите один, чтобы добавить другой`);
    set('ambience_scene', { layers: [...scene.layers, { trackId: t.id, volume: 1 }] });
    setError(null);
  };
  const one = type === 'track' || type === 'ambience_layer' || type === 'sfx' ? type : null;
  const picked = useMemo(() => new Set(one ? [drafts[one].trackId] : type === 'ambience_scene' ? scene.layers.map((l) => l.trackId) : []), [one, type, drafts, scene.layers]);
  const poolList = useMemo(() => tracks.filter((t) => t.kind === pool.kind && pool.tags.length > 0 && pool.tags.every((n) => t.tags.includes(n))), [tracks, pool.kind, pool.tags]);
  const list = playlists.find((p) => p.id === drafts.playlist.playlistId);
  const listTracks = (list?.trackIds ?? []).map((id) => byId.get(id)).filter((t): t is Track => !!t);
  const moreLabel = type === 'tag_pool' ? tr`Треки пула · ${poolList.length}` : type === 'playlist' ? tr('Треки плейлиста') : tr('Библиотека');

  const autoLabel = () => {
    switch (type) {
      case 'track': return byId.get(drafts.track.trackId)?.title;
      case 'ambience_layer': return byId.get(drafts.ambience_layer.trackId)?.title;
      case 'sfx': return byId.get(drafts.sfx.trackId)?.title;
      case 'tag_pool': return pool.tags.join(' + ');
      case 'playlist': return playlists.find((p) => p.id === drafts.playlist.playlistId)?.name;
      case 'ambience_scene': return tr('Сцена');
    }
  };

  const save = async () => {
    setError(null);
    const config = drafts[type];
    if ('trackId' in config && !config.trackId) return setError(tr('Выберите трек'));
    if (type === 'tag_pool' && !pool.tags.length) return setError(tr('Выберите хотя бы один тег'));
    if (type === 'playlist' && !playlists.some((p) => p.id === drafts.playlist.playlistId)) return setError(tr('Выберите плейлист'));
    if (type === 'ambience_scene' && !scene.layers.length) return setError(tr('Добавьте в сцену хотя бы один слой'));
    const input = { type, label: (label.trim() || autoLabel() || PAD_LABEL[type]).slice(0, 60), color, config } as PadInput;
    const target = Math.min(cells, Math.max(1, Math.round(cell))) - 1;
    setSaving(true);
    try {
      if (pad && target !== pad.slot) await api.movePad(pad.id, target);
      await api.putPad(pageId, pad ? target : slot, input);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!pad || !window.confirm(tr`Убрать пэд «${pad.label}»? Треки в библиотеке останутся.`)) return;
    try { await api.deletePad(pad.id); onClose(); } catch (e) { setError((e as Error).message); }
  };

  /** Fill the scene from the ambience layers playing right now. */
  const fromCurrent = () => {
    const layers = (playback?.playing ?? []).filter((p) => p.bus === 'environment' && !p.deck).map((p) => {
      const t = byId.get(p.trackId);
      return { trackId: p.trackId, volume: Math.round((p.volume / dbToGain(t ? playGainDb(t) : 0)) * 100) / 100 };
    });
    if (!layers.length) return setError(tr('Сейчас эмбиент не играет: включите слои и нажмите ещё раз'));
    set('ambience_scene', { layers: layers.slice(0, 6) });
    setError(null);
  };

  const field = 'rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3';
  const tab = (on: boolean) => `flex-1 truncate rounded-md px-3 py-1.5 text-sm ${on ? 'bg-panel-2 font-semibold text-ink' : 'text-ink-3'}`;
  return (
    <Dialog onClose={onClose} dirty={dirty} labelledBy="pad-title" panelClass="flex h-[min(860px,100%)] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <h2 id="pad-title" className="min-w-0 flex-1 truncate text-sm font-semibold uppercase tracking-wider text-ink-2">{pad ? tr`Пэд «${pad.label}» · ячейка ${slot + 1}` : tr`Новый пэд · ячейка ${slot + 1}`}</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
        </div>
        <div className="flex gap-1 border-b border-line p-1.5 md:hidden" role="tablist" aria-label={tr('Что показывать')}>
          <button type="button" role="tab" aria-selected={side === 'pad'} onClick={() => setSide('pad')} className={tab(side === 'pad')}>{tr('Пэд')}</button>
          <button type="button" role="tab" aria-selected={side === 'more'} onClick={() => setSide('more')} className={tab(side === 'more')}>{moreLabel}</button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(340px,5fr)_minmax(0,7fr)]">
        <div className={`min-h-0 space-y-4 overflow-y-auto px-4 py-4 md:block md:border-r md:border-line ${side === 'pad' ? 'block' : 'hidden'}`}>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={tr('Тип пэда')}>
            {PAD_TYPES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => setType(t)} title={PAD_HINT[t]}
                className={`rounded-lg border px-2 py-2 text-xs transition ${type === t ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>
                <span className="mx-auto mb-1 block size-2 rounded-full" style={{ background: PAD_DEFAULT_COLOR[t] }} />{PAD_LABEL[t]}
              </button>
            ))}
          </div>
          <p className="-mt-2 text-xs text-ink-3">{PAD_HINT[type]}</p>

          {type === 'track' && (
            <div className="space-y-3">
              <Chosen t={byId.get(drafts.track.trackId)} id={drafts.track.trackId} kind="music" preview={preview} onFind={() => setSide('more')} />
              {!drafts.track.where && <div className="flex flex-wrap gap-2 text-xs" role="radiogroup" aria-label={tr('Что делает пэд')}>
                {([['transition', tr('Запустить переходом')], ['cue', tr('Только загрузить в свободную деку')]] as const).map(([m, l]) => (
                  <button key={m} type="button" role="radio" aria-checked={drafts.track.mode === m} onClick={() => set('track', { mode: m } as Partial<TrackPadConfig>)}
                    className={`rounded-lg border px-3 py-1.5 ${drafts.track.mode === m ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3'}`}>{l}</button>
                ))}
              </div>}
              {!drafts.track.where && drafts.track.mode === 'transition' && <PresetSelect value={drafts.track.preset} onChange={(v) => set('track', { preset: v })} />}
            </div>
          )}

          {type === 'tag_pool' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5" aria-label={tr('Теги пула')}>
                {tags.map((t) => {
                  const on = pool.tags.includes(t.name);
                  return (
                    <button key={t.id} type="button" aria-pressed={on} onClick={() => set('tag_pool', { tags: on ? pool.tags.filter((n) => n !== t.name) : [...pool.tags, t.name] } as Partial<PoolPadConfig>)}
                      style={on ? tagStyle(t.color ?? '#a9b3be') : undefined} className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'text-ink' : 'border-line text-ink-3'}`}>{t.name}</button>
                  );
                })}
                {!tags.length && <p className="text-xs text-ink-3">{tr('Тегов пока нет: создайте их в библиотеке («Теги»).')}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-ink-3">
                  {tr('Тип')}
                  <select value={pool.kind} onChange={(e) => set('tag_pool', { kind: e.target.value as TrackKind })} className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
                    {(['music', 'ambience', 'sfx'] as const).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </select>
                </label>
                {pool.kind === 'music' && <PresetSelect value={pool.preset} onChange={(v) => set('tag_pool', { preset: v })} />}
              </div>
              <p className={`text-xs ${poolCount ? 'text-ink-3' : 'text-warn'}`}>{tr`Подходит треков: ${poolCount}. Нажатие играет случайный из них, повторное — следующий.`}</p>
            </div>
          )}

          {type === 'playlist' && (
            <div className="space-y-2">
              <select value={drafts.playlist.playlistId || ''} onChange={(e) => { const id = Number(e.target.value); set('playlist', { playlistId: id }); const p = playlists.find((x) => x.id === id); if (p && !label.trim()) setLabel(p.name.slice(0, 60)); }}
                aria-label={tr('Плейлист')} className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm text-ink">
                <option value="">{tr('— выберите плейлист —')}</option>
                <PlaylistOptions withCount />
              </select>
              {!playlists.length && <p className="text-xs text-warn">{tr('Плейлистов пока нет: создайте их на вкладке «Плейлисты».')}</p>}
            </div>
          )}

          {type === 'ambience_layer' && (
            <div className="space-y-3">
              <Chosen t={byId.get(drafts.ambience_layer.trackId)} id={drafts.ambience_layer.trackId} kind="ambience" preview={preview} onFind={() => setSide('more')} />
              <Volume value={drafts.ambience_layer.volume} onChange={(v) => set('ambience_layer', { volume: v } as Partial<LayerPadConfig>)} />
            </div>
          )}

          {type === 'ambience_scene' && (
            <div className="space-y-2">
              <div className="flex items-baseline justify-between text-xs text-ink-3"><span>{tr('Слои сцены')}</span><span>{scene.layers.length} {tr('из')} {MAX_SCENE_LAYERS}</span></div>
              {scene.layers.map((l, i) => {
                const t = byId.get(l.trackId);
                return (
                  <div key={l.trackId || i} className="space-y-1.5 rounded-lg border border-line p-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {t ? <Cover t={t} px={32} className="size-8 shrink-0 rounded-md border border-line" /> : <span className="size-8 shrink-0 rounded-md border border-dashed border-line" />}
                      <span className={`min-w-0 flex-1 truncate text-sm ${t ? 'text-ink' : 'text-err'}`}>{t?.title ?? tr('Трек не найден в библиотеке')}</span>
                      {t && preview && <PreviewButton t={t} p={preview} className={iconBtn} />}
                      <button type="button" onClick={() => set('ambience_scene', { layers: scene.layers.filter((_, j) => j !== i) })} aria-label={tr`Убрать слой: ${t?.title ?? ''}`} title={tr('Убрать слой')} className={`${iconBtn} hover:text-err`}><Icon name="close" className="size-3.5" /></button>
                    </div>
                    <Volume value={l.volume} onChange={(v) => set('ambience_scene', { layers: scene.layers.map((x, j) => (j === i ? { ...x, volume: v } : x)) } as Partial<ScenePadConfig>)} />
                  </div>
                );
              })}
              {!scene.layers.length && (
                <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-ink-3">
                  {tr('Нажмите на эмбиент в библиотеке')}<span className="hidden md:inline"> {tr('справа')}</span> {tr('— он станет слоем сцены.')}
                  <button type="button" onClick={() => setSide('more')} className="mt-2 block w-full text-ink-2 underline md:hidden">{tr('Открыть библиотеку')}</button>
                </p>
              )}
              <button type="button" onClick={fromCurrent} className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-2 hover:text-ink">{tr('Взять то, что играет сейчас')}</button>
              {!ambienceTracks.length && <p className="text-xs text-warn">{tr('В библиотеке нет треков типа «Эмбиент»: отметьте нужные треки как эмбиент.')}</p>}
            </div>
          )}

          {type === 'sfx' && (
            <div className="space-y-3">
              <Chosen t={byId.get(drafts.sfx.trackId)} id={drafts.sfx.trackId} kind="sfx" preview={preview} onFind={() => setSide('more')} />
              <label className="flex items-center gap-2 text-xs text-ink-3">
                {tr('Приглушать музыку и эмбиент')}
                <select value={drafts.sfx.duck === null ? '' : drafts.sfx.duck ? 'yes' : 'no'} onChange={(e) => set('sfx', { duck: e.target.value === '' ? null : e.target.value === 'yes' } as Partial<SfxPadConfig>)}
                  className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
                  <option value="">{tr('как у трека')}</option>
                  <option value="yes">{tr('да')}</option>
                  <option value="no">{tr('нет')}</option>
                </select>
              </label>
            </div>
          )}

          <WhereSelect type={type} whisper={type === 'ambience_layer' || type === 'sfx' || (type === 'tag_pool' && drafts.tag_pool.kind !== 'music')}
            value={drafts[type].where} onChange={(w) => set(type, { where: w } as Partial<Drafts[typeof type]>)} />

          <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[1fr_auto]">
            <label className="block text-xs text-ink-3">
              {tr('Надпись')}
              <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder={autoLabel() ?? PAD_LABEL[type]} className={`${field} mt-1 w-full`} />
            </label>
            {pad && (
              <label className="block text-xs text-ink-3">
                {tr`Ячейка (1–${cells})`}
                <input type="number" min={1} max={cells} value={cell} onChange={(e) => setCell(Number(e.target.value))} className={`${field} mt-1 w-24`} />
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={tr('Цвет пэда')}>
            <button type="button" role="radio" aria-checked={color === null} onClick={() => setColor(null)}
              className={`h-7 rounded-full border px-2.5 text-xs ${color === null ? 'border-ink text-ink' : 'border-line text-ink-3'}`}>{tr('по типу')}</button>
            {TAG_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={tr`Цвет ${c}`} onClick={() => setColor(c)}
                className={`size-7 rounded-full border-2 ${color === c ? 'border-ink' : 'border-transparent'}`} style={{ background: c }} />
            ))}
          </div>
        </div>
        <div className={`min-h-0 flex-col md:flex ${side === 'more' ? 'flex' : 'hidden'}`}>
          {(one || type === 'ambience_scene') && (
            <LibraryPicker key={type} kind={PICK_KIND[type]} on={picked} preview={preview} words={one ? ONE_WORDS : SCENE_WORDS}
              onToggle={(t) => (one ? pickTrack(one, t) : toggleLayer(t))} />
          )}
          {type === 'tag_pool' && (
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
              <p className="mb-2 px-1 text-xs text-ink-3">
                {pool.tags.length ? tr`Пэд играет случайный из этих треков (${KIND_LABEL[pool.kind].toLowerCase()} с тегами ${pool.tags.join(' + ')}).` : tr('Выберите теги слева: здесь появятся треки, из которых пэд берёт случайный.')}
              </p>
              <TrackRows list={poolList} preview={preview} empty={pool.tags.length ? tr('Таких треков нет: попробуйте другие теги или тип.') : ''} />
            </div>
          )}
          {type === 'playlist' && (
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
              <p className="mb-2 px-1 text-xs text-ink-3">{list ? tr`Плейлист «${list.name}» по порядку.` : tr('Выберите плейлист слева: здесь появятся его треки.')}</p>
              <TrackRows list={listTracks} preview={preview} empty={list ? tr('Плейлист пуст.') : ''} />
            </div>
          )}
        </div>
        </div>
        {error && <p className="mx-4 mb-0 mt-3 rounded-md border border-err/40 bg-err/10 px-3 py-2 text-sm text-[#f2a8a1]">{error}</p>}
        <div className="flex items-center gap-2 border-t border-line px-4 py-3">
          {pad && <button type="button" onClick={remove} className="rounded-md px-3 py-2 text-sm text-ink-3 hover:text-err">{tr('Убрать пэд')}</button>}
          <button type="button" onClick={onClose} className="ml-auto rounded-md border border-line px-4 py-2 text-sm text-ink-2 hover:text-ink">{tr('Отмена')}</button>
          <button type="button" disabled={saving} onClick={save} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40">{saving ? tr('Сохраняю…') : tr('Сохранить')}</button>
        </div>
    </Dialog>
  );
}
