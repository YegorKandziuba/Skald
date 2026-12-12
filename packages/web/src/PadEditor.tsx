// Pad editor: what the pad plays, its name and colour, and where it sits on the page.
import { useMemo, useState } from 'react';
import {
  dbToGain, PAD_TYPES,
  type LayerPadConfig, type Pad, type PadConfigFor, type PadInput, type PadType, type PoolPadConfig, type ScenePadConfig,
  type SfxPadConfig, type Track, type TrackKind, type TrackPadConfig, type TransitionPreset,
} from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { api } from './api.ts';
import { PAD_DEFAULT_COLOR, PAD_HINT, PAD_LABEL } from './padState.ts';
import { useStore } from './store.ts';
import { Icon, KIND_LABEL, TAG_COLORS, tagStyle, TRANSITION_LABEL } from './ui.tsx';

const PRESET_LABEL = TRANSITION_LABEL;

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

function TrackPicker({ kind, value, onChange }: { kind: TrackKind; value: string; onChange: (id: string, t: Track) => void }) {
  const tracks = useStore((s) => s.tracks);
  const [q, setQ] = useState('');
  const [anyKind, setAnyKind] = useState(false);
  const selected = tracks.find((t) => t.id === value);
  const needle = q.trim().toLowerCase();
  const list = useMemo(() => tracks
    .filter((t) => (anyKind || t.kind === kind) && (!needle || `${t.title} ${t.artist ?? ''} ${t.relDir} ${t.tags.join(' ')}`.toLowerCase().includes(needle)))
    .slice(0, 200), [tracks, anyKind, kind, needle]);
  return (
    <div className="space-y-1.5">
      <div className="text-xs text-ink-3">
        Трек: {selected ? <span className="text-ink">{selected.title}</span> : value ? <span className="text-err">не найден в библиотеке</span> : <span className="text-warn">не выбран</span>}
      </div>
      <div className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск трека…" aria-label="Поиск трека"
          className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-1.5 text-sm outline-none focus:border-ink-3" />
        <label className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-3">
          <input type="checkbox" checked={anyKind} onChange={(e) => setAnyKind(e.target.checked)} /> все типы
        </label>
      </div>
      <ul className="max-h-44 overflow-y-auto rounded-md border border-line" role="listbox" aria-label="Треки">
        {list.map((t) => (
          <li key={t.id}>
            <button type="button" role="option" aria-selected={t.id === value} onClick={() => onChange(t.id, t)}
              className={`flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left text-sm ${t.id === value ? 'bg-ok/15 text-ink' : 'text-ink-2 hover:bg-panel-2'}`}>
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <span className="shrink-0 text-xs text-ink-3">{KIND_LABEL[t.kind]}</span>
            </button>
          </li>
        ))}
        {!list.length && <li className="px-3 py-2 text-xs text-ink-3">Нет треков типа «{KIND_LABEL[kind]}». Отметьте «все типы» или смените тип трека в библиотеке.</li>}
      </ul>
    </div>
  );
}

function PresetSelect({ value, onChange }: { value: TransitionPreset | null; onChange: (v: TransitionPreset | null) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-ink-3">
      Переход
      <select value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as TransitionPreset | null)} className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
        <option value="">как выбрано на пульте</option>
        {(Object.keys(PRESET_LABEL) as TransitionPreset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
      </select>
    </label>
  );
}

function Volume({ value, onChange, label = 'Громкость' }: { value: number; onChange: (v: number) => void; label?: string }) {
  return (
    <label className="flex items-center gap-2 text-xs text-ink-3">
      <span className="w-20 shrink-0">{label}</span>
      <input type="range" min={0} max={1.5} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-[#4b7a5a]" aria-label={label} />
      <span className="w-10 text-right tabular-nums">{Math.round(value * 100)}%</span>
    </label>
  );
}

export function PadEditor({ pageId, slot, pad, cells, onClose }: { pageId: number; slot: number; pad: Pad | null; cells: number; onClose: () => void }) {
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
  const [initial] = useState(() => JSON.stringify({ type, drafts, label, color, cell }));
  const dirty = JSON.stringify({ type, drafts, label, color, cell }) !== initial;

  const set = <K extends PadType>(k: K, v: Partial<PadConfigFor[K]>) => setDrafts((d) => ({ ...d, [k]: { ...d[k], ...v } }));
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const pickTrack = (k: 'track' | 'ambience_layer' | 'sfx') => (id: string, t: Track) => {
    set(k, { trackId: id });
    if (!label.trim()) setLabel(t.title.slice(0, 60));
  };
  const pool = drafts.tag_pool;
  const poolCount = tracks.filter((t) => t.kind === pool.kind && pool.tags.every((n) => t.tags.includes(n)) && t.cacheStatus === 'ready').length;
  const scene = drafts.ambience_scene;
  const ambienceTracks = tracks.filter((t) => t.kind === 'ambience');

  const autoLabel = () => {
    switch (type) {
      case 'track': return byId.get(drafts.track.trackId)?.title;
      case 'ambience_layer': return byId.get(drafts.ambience_layer.trackId)?.title;
      case 'sfx': return byId.get(drafts.sfx.trackId)?.title;
      case 'tag_pool': return pool.tags.join(' + ');
      case 'playlist': return playlists.find((p) => p.id === drafts.playlist.playlistId)?.name;
      case 'ambience_scene': return 'Сцена';
    }
  };

  const save = async () => {
    setError(null);
    const config = drafts[type];
    if ('trackId' in config && !config.trackId) return setError('Выберите трек');
    if (type === 'tag_pool' && !pool.tags.length) return setError('Выберите хотя бы один тег');
    if (type === 'playlist' && !playlists.some((p) => p.id === drafts.playlist.playlistId)) return setError('Выберите плейлист');
    if (type === 'ambience_scene' && !scene.layers.length) return setError('Добавьте в сцену хотя бы один слой');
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
    if (!pad || !window.confirm(`Убрать пэд «${pad.label}»? Треки в библиотеке останутся.`)) return;
    try { await api.deletePad(pad.id); onClose(); } catch (e) { setError((e as Error).message); }
  };

  /** Fill the scene from the ambience layers playing right now. */
  const fromCurrent = () => {
    const layers = (playback?.playing ?? []).filter((p) => p.bus === 'environment' && !p.deck).map((p) => {
      const t = byId.get(p.trackId);
      return { trackId: p.trackId, volume: Math.round((p.volume / dbToGain(t?.gainOffsetDb ?? 0)) * 100) / 100 };
    });
    if (!layers.length) return setError('Сейчас эмбиент не играет: включите слои и нажмите ещё раз');
    set('ambience_scene', { layers: layers.slice(0, 6) });
    setError(null);
  };

  const field = 'rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3';
  return (
    <Dialog onClose={onClose} dirty={dirty} labelledBy="pad-title" panelClass="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 id="pad-title" className="text-sm font-semibold uppercase tracking-wider text-ink-2">{pad ? 'Пэд' : 'Новый пэд'} · ячейка {slot + 1}</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label="Закрыть"><Icon name="close" /></button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto px-4 py-4">
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" role="radiogroup" aria-label="Тип пэда">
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
              <TrackPicker kind="music" value={drafts.track.trackId} onChange={pickTrack('track')} />
              <div className="flex flex-wrap gap-2 text-xs" role="radiogroup" aria-label="Что делает пэд">
                {([['transition', 'Запустить переходом'], ['cue', 'Только загрузить в свободную деку']] as const).map(([m, l]) => (
                  <button key={m} type="button" role="radio" aria-checked={drafts.track.mode === m} onClick={() => set('track', { mode: m } as Partial<TrackPadConfig>)}
                    className={`rounded-lg border px-3 py-1.5 ${drafts.track.mode === m ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3'}`}>{l}</button>
                ))}
              </div>
              {drafts.track.mode === 'transition' && <PresetSelect value={drafts.track.preset} onChange={(v) => set('track', { preset: v })} />}
            </div>
          )}

          {type === 'tag_pool' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5" aria-label="Теги пула">
                {tags.map((t) => {
                  const on = pool.tags.includes(t.name);
                  return (
                    <button key={t.id} type="button" aria-pressed={on} onClick={() => set('tag_pool', { tags: on ? pool.tags.filter((n) => n !== t.name) : [...pool.tags, t.name] } as Partial<PoolPadConfig>)}
                      style={on ? tagStyle(t.color ?? '#a9b3be') : undefined} className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'text-ink' : 'border-line text-ink-3'}`}>{t.name}</button>
                  );
                })}
                {!tags.length && <p className="text-xs text-ink-3">Тегов пока нет: создайте их в библиотеке («Теги»).</p>}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-ink-3">
                  Тип
                  <select value={pool.kind} onChange={(e) => set('tag_pool', { kind: e.target.value as TrackKind })} className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
                    {(['music', 'ambience', 'sfx'] as const).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </select>
                </label>
                {pool.kind === 'music' && <PresetSelect value={pool.preset} onChange={(v) => set('tag_pool', { preset: v })} />}
              </div>
              <p className={`text-xs ${poolCount ? 'text-ink-3' : 'text-warn'}`}>Подходит треков: {poolCount}. Нажатие играет случайный из них, повторное — следующий.</p>
            </div>
          )}

          {type === 'playlist' && (
            <div className="space-y-2">
              <select value={drafts.playlist.playlistId || ''} onChange={(e) => { const id = Number(e.target.value); set('playlist', { playlistId: id }); const p = playlists.find((x) => x.id === id); if (p && !label.trim()) setLabel(p.name.slice(0, 60)); }}
                aria-label="Плейлист" className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm text-ink">
                <option value="">— выберите плейлист —</option>
                {playlists.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.trackIds.length})</option>)}
              </select>
              {!playlists.length && <p className="text-xs text-warn">Плейлистов пока нет: создайте их на вкладке «Плейлисты».</p>}
            </div>
          )}

          {type === 'ambience_layer' && (
            <div className="space-y-3">
              <TrackPicker kind="ambience" value={drafts.ambience_layer.trackId} onChange={pickTrack('ambience_layer')} />
              <Volume value={drafts.ambience_layer.volume} onChange={(v) => set('ambience_layer', { volume: v } as Partial<LayerPadConfig>)} />
            </div>
          )}

          {type === 'ambience_scene' && (
            <div className="space-y-2">
              {scene.layers.map((l, i) => (
                <div key={i} className="space-y-1 rounded-lg border border-line p-2">
                  <div className="flex items-center gap-2">
                    <select value={l.trackId} aria-label={`Слой ${i + 1}`} onChange={(e) => set('ambience_scene', { layers: scene.layers.map((x, j) => (j === i ? { ...x, trackId: e.target.value } : x)) } as Partial<ScenePadConfig>)}
                      className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5 text-sm text-ink">
                      <option value="">— выберите слой —</option>
                      {ambienceTracks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                      {l.trackId && !ambienceTracks.some((t) => t.id === l.trackId) && <option value={l.trackId}>{byId.get(l.trackId)?.title ?? 'трек не найден'}</option>}
                    </select>
                    <button type="button" onClick={() => set('ambience_scene', { layers: scene.layers.filter((_, j) => j !== i) })} aria-label="Убрать слой" className="text-ink-3 hover:text-err"><Icon name="close" /></button>
                  </div>
                  <Volume value={l.volume} onChange={(v) => set('ambience_scene', { layers: scene.layers.map((x, j) => (j === i ? { ...x, volume: v } : x)) })} />
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={scene.layers.length >= 6} onClick={() => set('ambience_scene', { layers: [...scene.layers, { trackId: '', volume: 1 }] })}
                  className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-2 hover:text-ink disabled:opacity-40">+ Слой</button>
                <button type="button" onClick={fromCurrent} className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-2 hover:text-ink">Взять то, что играет сейчас</button>
              </div>
              {!ambienceTracks.length && <p className="text-xs text-warn">В библиотеке нет треков типа «Эмбиент»: отметьте нужные треки как эмбиент.</p>}
            </div>
          )}

          {type === 'sfx' && (
            <div className="space-y-3">
              <TrackPicker kind="sfx" value={drafts.sfx.trackId} onChange={pickTrack('sfx')} />
              <label className="flex items-center gap-2 text-xs text-ink-3">
                Приглушать музыку и эмбиент
                <select value={drafts.sfx.duck === null ? '' : drafts.sfx.duck ? 'yes' : 'no'} onChange={(e) => set('sfx', { duck: e.target.value === '' ? null : e.target.value === 'yes' } as Partial<SfxPadConfig>)}
                  className="rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink">
                  <option value="">как у трека</option>
                  <option value="yes">да</option>
                  <option value="no">нет</option>
                </select>
              </label>
            </div>
          )}

          <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[1fr_auto]">
            <label className="block text-xs text-ink-3">
              Надпись
              <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder={autoLabel() ?? PAD_LABEL[type]} className={`${field} mt-1 w-full`} />
            </label>
            {pad && (
              <label className="block text-xs text-ink-3">
                Ячейка (1–{cells})
                <input type="number" min={1} max={cells} value={cell} onChange={(e) => setCell(Number(e.target.value))} className={`${field} mt-1 w-24`} />
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Цвет пэда">
            <button type="button" role="radio" aria-checked={color === null} onClick={() => setColor(null)}
              className={`h-7 rounded-full border px-2.5 text-xs ${color === null ? 'border-ink text-ink' : 'border-line text-ink-3'}`}>по типу</button>
            {TAG_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={`Цвет ${c}`} onClick={() => setColor(c)}
                className={`size-7 rounded-full border-2 ${color === c ? 'border-ink' : 'border-transparent'}`} style={{ background: c }} />
            ))}
          </div>
          {error && <p className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-sm text-[#f2a8a1]">{error}</p>}
        </div>
        <div className="flex items-center gap-2 border-t border-line px-4 py-3">
          {pad && <button type="button" onClick={remove} className="rounded-md px-3 py-2 text-sm text-ink-3 hover:text-err">Убрать пэд</button>}
          <button type="button" onClick={onClose} className="ml-auto rounded-md border border-line px-4 py-2 text-sm text-ink-2 hover:text-ink">Отмена</button>
          <button type="button" disabled={saving} onClick={save} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40">{saving ? 'Сохраняю…' : 'Сохранить'}</button>
        </div>
    </Dialog>
  );
}
