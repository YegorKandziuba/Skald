// Pad editor: what the pad plays, how it plays, its name and colour, and where it sits on the page. Like the
// playlist builder it is two sides: the pad on the left, the library on the right (a click on a track puts it on
// the pad, or adds it to a scene as a layer). For a pool or a playlist the right side shows what will play.
// On top of the left side the pad itself is drawn as it will look on the board, and changes as you edit.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  dbToGain, PAD_TYPES, padFamily, playGainDb, type PadKindOf,
  type LayerPadConfig, type Pad, type PadConfigFor, type PadInput, type PadType, type PadWhere, type PoolPadConfig, type SceneRef, type ScenePadConfig,
  type SfxPadConfig, type Track, type TrackKind, type TrackPadConfig, type TransitionPreset,
} from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { api } from './api.ts';
import { iconBtn, LibraryPicker, PreviewButton, TrackRows, type PickWords, type Preview } from './LibraryPicker.tsx';
import { PAD_DEFAULT_COLOR, PAD_HINT, PAD_LABEL, padSubtitle, padTracksMissing } from './padState.ts';
import { PadTile } from './PadTile.tsx';
import { StudioPad } from './console/StudioPad.tsx';
import { PlaylistOptions } from './PlaylistShelf.tsx';
import { useStore } from './store.ts';
import { useStudio } from './theme.ts';
import { Cover, fmt, Icon, KIND_LABEL, TAG_COLORS, tagStyle, TRANSITION_LABEL, type IconName } from './ui.tsx';
import { tr } from './i18n.ts';
import { usePadPlace, usePeople } from './players.ts';
import { repressHint, RepressSelect, useRepressDefaults } from './repress.tsx';
import { ScenePicker } from './scenes.tsx';

const PRESET_LABEL = TRANSITION_LABEL;

/** Every control of the pad window: one height, one look. */
const BOX = 'h-10 min-w-0 rounded-lg border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-ink-3';
const FIELD = `${BOX} w-full`;
/** The width of the labels on the left, and of the pad drawn above them. */
const LEFT = 'sm:grid-cols-[11.5rem_minmax(0,1fr)]';

const TYPE_ICON: Record<PadType, IconName> = { track: 'note', tag_pool: 'shuffle', playlist: 'list', ambience_layer: 'waves', ambience_scene: 'layers', sfx: 'bolt' };

/** A part of the left side: a heading and what is under it. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 py-5 first:pt-0 last:pb-0">
      <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

/** One setting: its name on the left (above it, on a phone), the control and a note on the right. */
function Row({ label, htmlFor, note, children }: { label: string; htmlFor?: string; note?: ReactNode; children: ReactNode }) {
  const name = 'text-sm text-ink-2 sm:pt-2.5';
  return (
    <div className={`grid gap-1.5 sm:gap-4 ${LEFT}`}>
      {htmlFor ? <label htmlFor={htmlFor} className={name}>{label}</label> : <span className={name}>{label}</span>}
      <div className="min-w-0 space-y-1.5">
        {children}
        {note && <p className="text-[13px] leading-snug text-ink-3">{note}</p>}
      </div>
    </div>
  );
}

/** Two or three choices side by side. */
function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-lg border border-line bg-bg p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`rounded-md px-2 py-1.5 text-sm leading-tight ${value === v ? 'bg-panel-2 font-semibold text-ink shadow' : 'text-ink-3 hover:text-ink'}`}>{l}</button>
      ))}
    </div>
  );
}

/** Where a pad plays: at the table, in a room, or (sounds and layers, not music) whispered to a player. */
function WhereSelect({ type, whisper, value, onChange }: { type: PadType; whisper: boolean; value: PadWhere | undefined; onChange: (w: PadWhere | undefined) => void }) {
  const rooms = useStore((s) => s.playback?.rooms) ?? [];
  const list = usePeople();
  const players = whisper ? list : [];
  if (!value && !rooms.length && !players.length) return null;
  const key = !value ? '' : 'room' in value ? `room:${value.room}` : `to:${value.to.join(',')}`;
  const known = !value || ('room' in value ? rooms.some((r) => r.id === value.room) : value.to.length === 1 && players.some((p) => p.id === value.to[0]));
  const room = !!value && 'room' in value;
  const note = room && type === 'track' ? tr('Трек станет музыкой комнаты.') : room && type === 'playlist' ? tr('Плейлист станет музыкой комнаты.') : undefined;
  return (
    <Row label={tr('Где звучит')} htmlFor="pad-where" note={note}>
      <select id="pad-where" value={key} onChange={(e) => {
        const v = e.target.value;
        onChange(!v ? undefined : v.startsWith('room:') ? { room: v.slice(5) } : { to: v.slice(3).split(',') });
      }} className={FIELD}>
        <option value="">{type === 'track' || type === 'playlist' || (type === 'tag_pool' && !whisper) ? tr('за общим столом, через деки') : tr('за общим столом')}</option>
        {rooms.length > 0 && <optgroup label={tr('В комнате')}>{rooms.map((r) => <option key={r.id} value={`room:${r.id}`}>{r.name}</option>)}</optgroup>}
        {players.length > 0 && <optgroup label={tr('Шёпотом игроку')}>{players.map((p) => <option key={p.id} value={`to:${p.id}`}>{p.name}</option>)}</optgroup>}
        {!known && <option value={key}>{value && 'room' in value ? tr('комната убрана') : tr('игроки не найдены')}</option>}
      </select>
    </Row>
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
  if (pad) {
    // The scenes are the pad's whatever its type: kept apart (see PadEditor).
    const { scenes: _scenes, ...config } = structuredClone(pad.config);
    (d as Record<PadType, unknown>)[pad.type] = config;
  }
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
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-bg/40 p-2.5">
      {t
        ? <Cover t={t} px={64} className="size-16 shrink-0 rounded-lg border border-line" />
        : <span className="grid size-16 shrink-0 place-items-center rounded-lg border border-dashed border-line text-ink-3"><Icon name="note" className="size-6" /></span>}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-base font-semibold ${t ? 'text-ink' : id ? 'text-err' : 'text-ink-2'}`}>{t ? t.title : id ? tr('Трек не найден в библиотеке') : tr('Трек не выбран')}</span>
        <span className="block truncate text-[13px] text-ink-3">
          {t ? `${fmt(t.durationSec)} · ${t.album ?? t.artist ?? KIND_LABEL[t.kind]}` : <>{kind === 'music' ? tr('Выберите трек в библиотеке') : kind === 'ambience' ? tr('Выберите эмбиент в библиотеке') : tr('Выберите звук в библиотеке')}<span className="hidden md:inline"> {tr('справа')}</span></>}
        </span>
      </span>
      {t && preview && <PreviewButton t={t} p={preview} className={iconBtn} />}
      <button type="button" onClick={onFind} className="shrink-0 rounded-lg border border-line px-3 py-2 text-sm text-ink-2 hover:text-ink md:hidden">{t ? tr('Другой') : tr('Выбрать')}</button>
    </div>
  );
}

function PresetSelect({ value, onChange }: { value: TransitionPreset | null; onChange: (v: TransitionPreset | null) => void }) {
  return (
    <Row label={tr('Переход')} htmlFor="pad-preset">
      <select id="pad-preset" value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as TransitionPreset | null)} className={FIELD}>
        <option value="">{tr('как выбрано на пульте')}</option>
        {(Object.keys(PRESET_LABEL) as TransitionPreset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
      </select>
    </Row>
  );
}

function Volume({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <span className="flex h-10 items-center gap-3">
      <input type="range" min={0} max={1.5} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-[#4b7a5a]" aria-label={label} />
      <span className="w-11 text-right text-sm tabular-nums text-ink-2">{Math.round(value * 100)}%</span>
    </span>
  );
}

const noop = () => {};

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
  const [scenes, setScenes] = useState<SceneRef[]>(pad?.config.scenes ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Phones show one side at a time.
  const [side, setSide] = useState<'pad' | 'more'>('pad');
  const [initial] = useState(() => JSON.stringify({ type, drafts, label, color, cell, scenes }));
  const dirty = JSON.stringify({ type, drafts, label, color, cell, scenes }) !== initial;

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
    const config = { ...drafts[type], ...(scenes.length ? { scenes } : {}) };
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

  // The pad as it will look on the board.
  const studio = useStudio();
  const place = usePadPlace();
  const repressDefaults = useRepressDefaults();
  const pageName = useStore((st) => st.board?.projects.flatMap((p) => p.pages).find((g) => g.id === pageId)?.name);
  const family = padFamily({ type, config: drafts[type] } as PadKindOf);
  const shown = { id: pad?.id ?? 0, pageId, slot, type, label: label.trim() || autoLabel() || PAD_LABEL[type], color, config: { ...drafts[type], ...(scenes.length ? { scenes } : {}) } } as Pad;
  const unset = one ? !drafts[one].trackId : type === 'playlist' ? !list : type === 'tag_pool' ? !pool.tags.length : !scene.layers.length;
  const subtitle = unset ? tr('ещё не выбрано') : padSubtitle(shown, byId, () => poolList.length, playlists, place);
  const missing = !unset && padTracksMissing(shown, byId, playlists);
  const accent = color ?? PAD_DEFAULT_COLOR[type];

  const tab = (on: boolean) => `flex-1 truncate rounded-md px-3 py-2 text-sm ${on ? 'bg-panel-2 font-semibold text-ink' : 'text-ink-3'}`;
  return (
    <Dialog onClose={onClose} dirty={dirty} labelledBy="pad-title" panelClass="flex h-[min(880px,100%)] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-5 py-3">
          <div className="min-w-0 flex-1">
            <h2 id="pad-title" className="truncate text-base font-semibold text-ink">{pad ? tr`Пэд «${pad.label}»` : tr('Новый пэд')}</h2>
            <p className="truncate text-[13px] text-ink-3">{pageName ? tr`Страница «${pageName}», ячейка ${slot + 1}` : tr`Ячейка ${slot + 1}`}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
        </div>
        <div className="flex gap-1 border-b border-line p-1.5 md:hidden" role="tablist" aria-label={tr('Что показывать')}>
          <button type="button" role="tab" aria-selected={side === 'pad'} onClick={() => setSide('pad')} className={tab(side === 'pad')}>{tr('Пэд')}</button>
          <button type="button" role="tab" aria-selected={side === 'more'} onClick={() => setSide('more')} className={tab(side === 'more')}>{moreLabel}</button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(420px,1fr)_minmax(0,1fr)]">
        <div className={`min-h-0 divide-y divide-line overflow-y-auto px-5 py-5 md:block md:border-r md:border-line ${side === 'pad' ? 'block' : 'hidden'}`}>

          <div className={`grid gap-4 pb-5 ${LEFT}`}>
            <div inert aria-hidden="true" className="pointer-events-none w-full max-w-[11.5rem] self-start">
              {studio
                ? <div className="st-padzone"><div className="st-cell"><StudioPad pad={shown} status="off" subtitle={subtitle} missing={missing} editing={false} sound={null} onPress={noop} onNext={noop} onMenu={noop} /></div></div>
                : <div className="rounded-xl bg-bg/60 p-2"><PadTile pad={shown} scenes={scenes.map((x) => x.name)} status="off" subtitle={subtitle} missing={missing} editing={false} tall sound={null} onPress={noop} onNext={noop} onMenu={noop} /></div>}
            </div>
            <div className="min-w-0 space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-sm text-ink-2">{tr('Надпись')}</span>
                <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder={autoLabel() ?? PAD_LABEL[type]} className={`${FIELD} text-base`} />
              </label>
              <div>
                <span id="pad-color" className="mb-1.5 block text-sm text-ink-2">{tr('Цвет')}</span>
                {/* The type's own colour, and beside it the eight others in two rows of four. */}
                <div className="flex items-center gap-3" role="radiogroup" aria-labelledby="pad-color">
                  <button type="button" role="radio" aria-checked={color === null} onClick={() => setColor(null)}
                    className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm ${color === null ? 'border-ink text-ink' : 'border-line text-ink-3 hover:text-ink'}`}>
                    <span className="size-3 rounded-full" style={{ background: PAD_DEFAULT_COLOR[type] }} />{tr('по типу')}
                  </button>
                  <div className="grid grid-cols-4 gap-1.5">
                    {TAG_COLORS.map((c) => (
                      <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={tr`Цвет ${c}`} onClick={() => setColor(c)}
                        className={`size-8 rounded-full border-2 transition-transform hover:scale-110 ${color === c ? 'border-ink' : 'border-transparent'}`} style={{ background: c }} />
                    ))}
                  </div>
                </div>
              </div>
              {pad && (
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  {tr('Ячейка')}
                  <input type="number" min={1} max={cells} value={cell} onChange={(e) => setCell(Number(e.target.value))} className={`${BOX} w-20 shrink-0`} />
                  <span className="whitespace-nowrap text-ink-3">{tr('из')} {cells}</span>
                </label>
              )}
            </div>
          </div>

          <Section title={tr('Что играет')}>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={tr('Тип пэда')}>
              {PAD_TYPES.map((t) => {
                const c = PAD_DEFAULT_COLOR[t];
                const on = type === t;
                // Studio and Fantasy: a key of the theme, its light lit in the type's colour when chosen.
                if (studio) return (
                  <button key={t} type="button" role="radio" aria-checked={on} onClick={() => setType(t)} title={PAD_HINT[t]}
                    style={{ '--d': c } as CSSProperties} className={`st-btn st-ptype ${on ? 'on' : ''}`}>
                    <span className="st-dot" />
                    <span style={{ color: c }}><Icon name={TYPE_ICON[t]} className="size-5" /></span>
                    <span className="max-w-full text-center leading-tight [overflow-wrap:anywhere]">{PAD_LABEL[t]}</span>
                  </button>
                );
                return (
                  <button key={t} type="button" role="radio" aria-checked={on} onClick={() => setType(t)} title={PAD_HINT[t]}
                    style={on ? { borderColor: c, background: `${c}2b`, boxShadow: `inset 0 0 0 1px ${c}` } : undefined}
                    className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-sm transition-colors ${on ? 'font-semibold text-ink' : 'border-line text-ink-2 hover:border-ink-3 hover:text-ink'}`}>
                    <span style={{ color: c }}><Icon name={TYPE_ICON[t]} className="size-5" /></span>
                    <span className="max-w-full text-center leading-tight [overflow-wrap:anywhere]">{PAD_LABEL[t]}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-sm leading-snug text-ink-3" style={{ borderLeft: `2px solid ${accent}`, paddingLeft: 10 }}>{PAD_HINT[type]}</p>

            {one && <Chosen t={byId.get(drafts[one].trackId)} id={drafts[one].trackId} kind={PICK_KIND[one]!} preview={preview} onFind={() => setSide('more')} />}

            {type === 'tag_pool' && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5" aria-label={tr('Теги пула')}>
                  {tags.map((t) => {
                    const on = pool.tags.includes(t.name);
                    return (
                      <button key={t.id} type="button" aria-pressed={on} onClick={() => set('tag_pool', { tags: on ? pool.tags.filter((n) => n !== t.name) : [...pool.tags, t.name] } as Partial<PoolPadConfig>)}
                        style={on ? tagStyle(t.color ?? '#a9b3be') : undefined} className={`rounded-full border px-3 py-1.5 text-sm ${on ? 'text-ink' : 'border-line text-ink-3 hover:text-ink'}`}>{t.name}</button>
                    );
                  })}
                  {!tags.length && <p className="text-[13px] text-ink-3">{tr('Тегов пока нет: создайте их в библиотеке («Теги»).')}</p>}
                </div>
                <p className={`text-[13px] leading-snug ${poolCount ? 'text-ink-3' : 'text-warn'}`}>{tr`Подходит треков: ${poolCount}. Нажатие играет случайный из них, повторное — следующий.`}</p>
              </div>
            )}

            {type === 'playlist' && (
              <div className="space-y-2">
                <select value={drafts.playlist.playlistId || ''} onChange={(e) => { const id = Number(e.target.value); set('playlist', { playlistId: id }); const p = playlists.find((x) => x.id === id); if (p && !label.trim()) setLabel(p.name.slice(0, 60)); }}
                  aria-label={tr('Плейлист')} className={`${FIELD} h-11 text-base`}>
                  <option value="">{tr('— выберите плейлист —')}</option>
                  <PlaylistOptions withCount />
                </select>
                {!playlists.length && <p className="text-[13px] text-warn">{tr('Плейлистов пока нет: создайте их на вкладке «Плейлисты».')}</p>}
              </div>
            )}

            {type === 'ambience_scene' && (
              <div className="space-y-2">
                <div className="flex items-baseline justify-between text-sm text-ink-2"><span>{tr('Слои сцены')}</span><span className="text-ink-3">{scene.layers.length} {tr('из')} {MAX_SCENE_LAYERS}</span></div>
                {scene.layers.map((l, i) => {
                  const t = byId.get(l.trackId);
                  return (
                    <div key={l.trackId || i} className="rounded-xl border border-line bg-bg/40 px-2.5 pt-2.5 pb-0.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {t ? <Cover t={t} px={36} className="size-9 shrink-0 rounded-md border border-line" /> : <span className="size-9 shrink-0 rounded-md border border-dashed border-line" />}
                        <span className={`min-w-0 flex-1 truncate text-sm font-medium ${t ? 'text-ink' : 'text-err'}`}>{t?.title ?? tr('Трек не найден в библиотеке')}</span>
                        {t && preview && <PreviewButton t={t} p={preview} className={iconBtn} />}
                        <button type="button" onClick={() => set('ambience_scene', { layers: scene.layers.filter((_, j) => j !== i) })} aria-label={tr`Убрать слой: ${t?.title ?? ''}`} title={tr('Убрать слой')} className={`${iconBtn} hover:text-err`}><Icon name="close" className="size-3.5" /></button>
                      </div>
                      <Volume value={l.volume} label={tr`Громкость: ${t?.title ?? ''}`} onChange={(v) => set('ambience_scene', { layers: scene.layers.map((x, j) => (j === i ? { ...x, volume: v } : x)) } as Partial<ScenePadConfig>)} />
                    </div>
                  );
                })}
                {!scene.layers.length && (
                  <p className="rounded-xl border border-dashed border-line px-3 py-5 text-center text-sm text-ink-3">
                    {tr('Нажмите на эмбиент в библиотеке')}<span className="hidden md:inline"> {tr('справа')}</span> {tr('— он станет слоем сцены.')}
                    <button type="button" onClick={() => setSide('more')} className="mt-2 block w-full text-ink-2 underline md:hidden">{tr('Открыть библиотеку')}</button>
                  </p>
                )}
                <button type="button" onClick={fromCurrent} className="h-9 rounded-lg border border-line px-3 text-sm text-ink-2 hover:text-ink">{tr('Взять то, что играет сейчас')}</button>
                {!ambienceTracks.length && <p className="text-[13px] text-warn">{tr('В библиотеке нет треков типа «Эмбиент»: отметьте нужные треки как эмбиент.')}</p>}
              </div>
            )}
          </Section>

          <Section title={tr('Как играет')}>
            {type === 'track' && !drafts.track.where && (
              <Row label={tr('Что делает пэд')}>
                <Segmented label={tr('Что делает пэд')} value={drafts.track.mode} onChange={(m) => set('track', { mode: m } as Partial<TrackPadConfig>)}
                  options={[['transition', tr('Запустить переходом')], ['cue', tr('Только загрузить в свободную деку')]] as const} />
              </Row>
            )}
            {type === 'track' && !drafts.track.where && drafts.track.mode === 'transition' && <PresetSelect value={drafts.track.preset} onChange={(v) => set('track', { preset: v })} />}
            {type === 'tag_pool' && (
              <Row label={tr('Тип')}>
                <Segmented label={tr('Тип')} value={pool.kind} onChange={(k) => set('tag_pool', { kind: k })}
                  options={(['music', 'ambience', 'sfx'] as const).map((k) => [k, KIND_LABEL[k]] as const)} />
              </Row>
            )}
            {type === 'tag_pool' && pool.kind === 'music' && <PresetSelect value={pool.preset} onChange={(v) => set('tag_pool', { preset: v })} />}
            {type === 'ambience_layer' && (
              <Row label={tr('Громкость')}>
                <Volume value={drafts.ambience_layer.volume} label={tr('Громкость')} onChange={(v) => set('ambience_layer', { volume: v } as Partial<LayerPadConfig>)} />
              </Row>
            )}
            {type === 'sfx' && (
              <Row label={tr('Приглушать музыку и эмбиент')}>
                <Segmented label={tr('Приглушать музыку и эмбиент')} value={drafts.sfx.duck === null ? 'track' : drafts.sfx.duck ? 'yes' : 'no'}
                  onChange={(v) => set('sfx', { duck: v === 'track' ? null : v === 'yes' } as Partial<SfxPadConfig>)}
                  options={[['track', tr('как у трека')], ['yes', tr('да')], ['no', tr('нет')]] as const} />
              </Row>
            )}
            <WhereSelect type={type} whisper={type === 'ambience_layer' || type === 'sfx' || (type === 'tag_pool' && drafts.tag_pool.kind !== 'music')}
              value={drafts[type].where} onChange={(w) => set(type, { where: w } as Partial<Drafts[typeof type]>)} />
            <Row label={tr('Нажатие, пока играет')} htmlFor="pad-repress" note={repressHint(family, drafts[type].repress ?? repressDefaults[family])}>
              <RepressSelect id="pad-repress" className={FIELD} family={family} value={drafts[type].repress}
                onChange={(r) => set(type, { repress: r } as Partial<Drafts[typeof type]>)} />
            </Row>
            <Row label={tr('Включать со сценой Foundry')} htmlFor="pad-scenes">
              <ScenePicker id="pad-scenes" className={FIELD} value={scenes} onChange={setScenes} />
            </Row>
          </Section>
        </div>
        <div className={`min-h-0 flex-col md:flex ${side === 'more' ? 'flex' : 'hidden'}`}>
          {(one || type === 'ambience_scene') && (
            <LibraryPicker key={type} kind={PICK_KIND[type]} on={picked} preview={preview} words={one ? ONE_WORDS : SCENE_WORDS}
              onToggle={(t) => (one ? pickTrack(one, t) : toggleLayer(t))} />
          )}
          {type === 'tag_pool' && (
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
              <p className="mb-2 px-1 text-[13px] text-ink-3">
                {pool.tags.length ? tr`Пэд играет случайный из этих треков (${KIND_LABEL[pool.kind].toLowerCase()} с тегами ${pool.tags.join(' + ')}).` : tr('Выберите теги слева: здесь появятся треки, из которых пэд берёт случайный.')}
              </p>
              <TrackRows list={poolList} preview={preview} empty={pool.tags.length ? tr('Таких треков нет: попробуйте другие теги или тип.') : ''} />
            </div>
          )}
          {type === 'playlist' && (
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
              <p className="mb-2 px-1 text-[13px] text-ink-3">{list ? tr`Плейлист «${list.name}» по порядку.` : tr('Выберите плейлист слева: здесь появятся его треки.')}</p>
              <TrackRows list={listTracks} preview={preview} empty={list ? tr('Плейлист пуст.') : ''} />
            </div>
          )}
        </div>
        </div>
        {error && <p className="mx-5 mb-0 mt-3 rounded-md border border-err/40 bg-err/10 px-3 py-2 text-sm text-[#f2a8a1]">{error}</p>}
        <div className="flex items-center gap-2 border-t border-line px-5 py-3">
          {pad && <button type="button" onClick={remove} className="h-10 rounded-lg px-3 text-sm text-ink-3 hover:bg-err/10 hover:text-err">{tr('Убрать пэд')}</button>}
          <button type="button" onClick={onClose} className="ml-auto h-10 rounded-lg border border-line px-4 text-sm text-ink-2 hover:text-ink">{tr('Отмена')}</button>
          <button type="button" disabled={saving} onClick={save} className="h-10 rounded-lg bg-ink px-5 text-sm font-semibold text-bg disabled:opacity-40">{saving ? tr('Сохраняю…') : tr('Сохранить')}</button>
        </div>
    </Dialog>
  );
}
