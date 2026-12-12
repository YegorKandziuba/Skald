// DJ console: decks A and B, the equal-power crossfader and transitions (auto-mix).
import { AUTOMIX_SECONDS, DECKS, deckPosition, liveDeck, otherDeck, xfadeGain, xfadeNow, type DeckId, type DeckView, type PlaybackView, type QueueView, type TransitionPreset } from '@skald/shared';
import { useRef, useState } from 'react';
import { CueEditor, fmtFine } from './CueEditor.tsx';
import { api } from './api.ts';
import { CUE_COLORS, Waveform } from './Waveform.tsx';
import { carriesTracks, droppedTracks } from './dnd.ts';
import { useStore } from './store.ts';
import { Cover, TRANSITIONS_INFO } from './ui.tsx';
import { fmtTime, useNow, usePref, useThrottledSlider } from './util.ts';

const STATUS_LABEL = { idle: 'пусто', cued: 'готова', playing: 'играет', paused: 'пауза' } as const;
const PRESETS = TRANSITIONS_INFO;
const DECK_COLOR: Record<DeckId, string> = { A: '#6e9bd8', B: '#d49a5e' };
const LOOP_LENGTHS = [8, 16, 32] as const;
/** Longer tracks stream from a media element in Foundry and cannot loop a part. */
/** Longer tracks play as a stream in Foundry: their loop is cut into a short clip on the server first (about a second). */
const LONG_TRACK_SEC = 600;
const DECK_ACCENT: Record<DeckId, { text: string; border: string; bg: string; bar: string }> = {
  A: { text: 'text-deck-a', border: 'border-deck-a/70', bg: 'bg-deck-a/10', bar: 'bg-deck-a' },
  B: { text: 'text-deck-b', border: 'border-deck-b/70', bg: 'bg-deck-b/10', bar: 'bg-deck-b' },
};

function Svg({ d, className = 'size-4' }: { d: string; className?: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className={className}><path d={d} fill="currentColor" /></svg>;
}
const ICON = {
  play: 'M8 5v14l11-7z',
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  stop: 'M6 6h12v12H6z',
  loop: 'M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z',
  eject: 'M5 17h14v2H5zm7-12 7 10H5z',
  note: 'M9 18a3 3 0 1 1-2-2.83V5l12-2v11a3 3 0 1 1-2-2.83V6.36L9 7.7z',
};

// Shared with the panel inside Foundry; the hotkeys import them from here.
export { deckPosition, liveDeck, xfadeNow };

/**
 * Jump marks of the track on a deck: an empty mark takes the current place, a set mark jumps there.
 * Right click or a long press clears a mark.
 */
function HotCue({ index, sec, onSet, onJump, onClear, disabled }: { index: number; sec: number | null; onSet: () => void; onJump: () => void; onClear: () => void; disabled: boolean }) {
  const timer = useRef<number | null>(null);
  const held = useRef(false);
  const set = sec !== null;
  return (
    <button type="button" disabled={disabled}
      onPointerDown={() => { held.current = false; if (set) timer.current = window.setTimeout(() => { held.current = true; onClear(); }, 650); }}
      onPointerUp={() => { if (timer.current) window.clearTimeout(timer.current); }}
      onPointerLeave={() => { if (timer.current) window.clearTimeout(timer.current); }}
      onClick={() => { if (held.current) return; if (set) onJump(); else onSet(); }}
      onContextMenu={(e) => { e.preventDefault(); if (set) onClear(); }}
      title={set ? `Метка ${index + 1}: ${fmtFine(sec)} — перейти. Правой кнопкой или долгим нажатием — стереть` : `Метка ${index + 1}: поставить на текущее место`}
      aria-label={set ? `Перейти к метке ${index + 1}` : `Поставить метку ${index + 1}`}
      style={set ? { borderColor: CUE_COLORS[index], background: CUE_COLORS[index], color: '#0f141a' } : undefined}
      className={`grid h-8 min-w-0 place-items-center rounded-md border text-sm font-bold tabular-nums transition hover:brightness-110 disabled:opacity-30 ${set ? '' : 'border-dashed border-line text-ink-3 hover:text-ink-2'}`}>
      {index + 1}
    </button>
  );
}

function DeckCard({ v, gain, serverNow }: { v: DeckView; gain: number; serverNow: number }) {
  const send = useStore((s) => s.send);
  const track = useStore((s) => s.tracks.find((t) => t.id === v.trackId));
  const volume = useThrottledSlider(v.volume, (x) => send({ type: 'cmd.deck.volume', deck: v.id, volume: x }));
  const a = DECK_ACCENT[v.id];
  const pos = deckPosition(v, serverNow);
  const heard = v.status === 'playing' && gain > 0.5;
  const idle = v.status === 'idle';
  const [editing, setEditing] = useState(false);
  const [dropping, setDropping] = useState(false);
  const long = (v.duration ?? 0) > LONG_TRACK_SEC;
  const btn = 'grid size-10 place-items-center rounded-lg border border-line bg-panel-2 text-ink-2 transition hover:border-ink-3 hover:text-ink disabled:opacity-30';
  const cues = track?.hotCues ?? [];
  /** Marks belong to the track: they come back whenever it is on a deck. */
  const setCue = (i: number, sec: number | null) => {
    if (!track) return;
    const next = [0, 1, 2, 3].map((k) => (k === i ? sec : cues[k] ?? null));
    void api.patchTrack(track.id, { hotCues: next }).catch((e) => useStore.setState({ lastError: (e as Error).message }));
  };
  return (
    <div onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setDropping(true); } }} onDragLeave={() => setDropping(false)}
      onDrop={(e) => { e.preventDefault(); setDropping(false); const [id] = droppedTracks(e); if (id) send({ type: 'cmd.deck.load', deck: v.id, trackId: id }); }}
      className={`min-w-0 rounded-xl border p-3 transition-colors ${dropping ? 'border-ok bg-ok/10' : heard ? `${a.border} ${a.bg}` : 'border-line bg-panel-2/40'}`}>
      <div className="flex items-center gap-3">
        <div className="relative size-12 shrink-0 overflow-hidden rounded-lg border border-line bg-panel-2">
          {track ? <Cover t={track} px={48} className="size-full" /> : <div className="grid size-full place-items-center text-ink-3"><Svg d={ICON.note} /></div>}
          <span className={`absolute left-0 top-0 rounded-br-md bg-bg/85 px-1.5 text-xs font-bold ${a.text}`}>{v.id}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{v.title ?? 'Дека свободна'}</div>
          <div className="text-xs text-ink-3">
            <span className={v.status === 'playing' ? a.text : ''}>{STATUS_LABEL[v.status]}</span>
            {!idle && <> · {fmtTime(pos)} / {fmtTime(v.duration)}{v.cueStartSec > 0 ? ` · старт ${fmtTime(v.cueStartSec)}` : ''}</>}
          </div>
        </div>
        {/* How much of this deck the crossfader lets through. */}
        <div className="flex h-12 w-2 flex-col justify-end overflow-hidden rounded bg-line" title={`Слышно: ${Math.round(gain * 100)} %`}>
          <div className={`w-full ${a.bar}`} style={{ height: `${v.status === 'playing' ? gain * 100 : 0}%` }} />
        </div>
      </div>
      <div className="mt-3">
        {v.trackId && v.duration
          ? <Waveform trackId={v.trackId} duration={v.duration} position={pos} cue={v.cueStartSec} hotCues={cues} region={v.loopRegion} accent={DECK_COLOR[v.id]}
              onSeek={(sec) => send({ type: 'cmd.deck.seek', deck: v.id, sec })} onLoop={(start, end) => send({ type: 'cmd.deck.loopRegion', deck: v.id, start, end })} />
          : <div className="h-11 rounded-md bg-bg/60" />}
      </div>
      {!idle && (
        <div className="mt-2 grid grid-cols-[3.25rem_1fr_2rem] items-center gap-x-1.5 gap-y-1.5">
          <span className="text-xs uppercase tracking-wide text-ink-3">Метки</span>
          <div className="grid grid-cols-4 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <HotCue key={i} index={i} sec={cues[i] ?? null} disabled={!track}
                onSet={() => setCue(i, Math.round(pos * 100) / 100)} onJump={() => send({ type: 'cmd.deck.seek', deck: v.id, sec: cues[i]! })} onClear={() => setCue(i, null)} />
            ))}
          </div>
          <button type="button" disabled={!track} onClick={() => setEditing(true)} title="Точная правка меток и петли" aria-label="Точная правка меток и петли"
            className="row-span-2 grid h-full place-items-center rounded-md border border-line text-ink-3 hover:text-ink disabled:opacity-30">
            <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true"><path fill="currentColor" d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z" /></svg>
          </button>
          <span className="text-xs uppercase tracking-wide text-ink-3">Петля</span>
          {v.loopRegion
            ? (
              <div className="grid grid-cols-[1fr_auto] gap-1">
                <span className={`flex h-8 min-w-0 items-center gap-1.5 truncate rounded-md border px-2 text-xs ${a.border} ${a.bg}`} title="Играет по кругу этот участок">
                  <span className={`font-semibold ${a.text}`}>⟲</span>{fmtTime(v.loopRegion.start)}–{fmtTime(v.loopRegion.end)}
                  <span className="text-ink-3">· {Math.round(v.loopRegion.end - v.loopRegion.start)} с</span>
                </span>
                <button type="button" onClick={() => send({ type: 'cmd.deck.loopRegion', deck: v.id, start: null })} title="Отпустить петлю: трек пойдёт дальше с того же места"
                  className="h-8 rounded-md border border-line px-2.5 text-xs text-ink-2 hover:text-ink">Отпустить</button>
              </div>
            )
            : (
              <div className="grid grid-cols-3 gap-1">
                {LOOP_LENGTHS.map((len) => (
                  <button key={len} type="button" onClick={() => send({ type: 'cmd.deck.loopRegion', deck: v.id, start: pos, end: pos + len })}
                    title={`Зациклить ${len} секунд с текущего места (или протяните по волне)${long ? '. Трек длинный: петля включится через секунду' : ''}`}
                    className="h-8 rounded-md border border-line text-xs tabular-nums text-ink-3 hover:text-ink disabled:opacity-30">{len} с</button>
                ))}
              </div>
            )}
        </div>
      )}
      {editing && track && <CueEditor deck={v.id} track={track} onClose={() => setEditing(false)} />}
      <div className="mt-3 flex items-center gap-1.5">
        {v.status === 'playing'
          ? <button type="button" className={btn} onClick={() => send({ type: 'cmd.deck.pause', deck: v.id })} aria-label={`Пауза деки ${v.id}`} title="Пауза"><Svg d={ICON.pause} /></button>
          : <button type="button" className={btn} disabled={idle} onClick={() => send({ type: 'cmd.deck.play', deck: v.id })} aria-label={`Играть деку ${v.id}`} title="Играть (без перехода)"><Svg d={ICON.play} /></button>}
        <button type="button" className={btn} disabled={idle || v.status === 'cued'} onClick={() => send({ type: 'cmd.deck.stop', deck: v.id })} aria-label={`Стоп деки ${v.id}`} title="Стоп и назад к точке старта"><Svg d={ICON.stop} /></button>
        <button type="button" className={`${btn} ${v.loop ? 'border-ink-3 text-ink' : ''}`} disabled={idle} aria-pressed={v.loop}
          onClick={() => send({ type: 'cmd.deck.loop', deck: v.id, loop: !v.loop })} aria-label="По кругу" title={v.loop ? 'Играет по кругу' : 'Играет один раз'}><Svg d={ICON.loop} /></button>
        <button type="button" className={btn} disabled={idle} onClick={() => send({ type: 'cmd.deck.eject', deck: v.id })} aria-label={`Освободить деку ${v.id}`} title="Убрать трек с деки"><Svg d={ICON.eject} /></button>
        <input type="range" min={0} max={1} step={0.01} value={volume.value} aria-label={`Громкость деки ${v.id}`}
          onChange={(e) => volume.onChange(Number(e.target.value))} onPointerUp={volume.onRelease} onKeyUp={volume.onRelease}
          className="ml-1 min-w-0 flex-1 accent-[#a9b3be]" />
      </div>
    </div>
  );
}

/** The playlist feeding the decks: what plays, what comes next, and the controls to move on or let go. */
function QueueStrip({ q, serverNow }: { q: QueueView; serverNow: number }) {
  const send = useStore((s) => s.send);
  const autoIn = q.autoAt ? Math.max(0, Math.round((q.autoAt - serverNow) / 1000)) : null;
  const btn = 'shrink-0 rounded-md border border-line bg-panel-2 px-2.5 py-1.5 text-xs text-ink-2 hover:text-ink disabled:opacity-35';
  return (
    <div className={`mx-3 mb-3 rounded-lg border px-3 py-2 ${q.active ? 'border-ok/40 bg-ok/5' : 'border-line bg-panel-2/40'}`}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs text-ink-2">
          <span className="font-semibold text-ink">Плейлист «{q.name}»</span> · {q.index + 1}/{q.total} · {q.mode === 'auto' ? 'автомикс' : 'вручную'}
          {!q.active && (q.finished ? ' · закончился' : ' · на паузе (деки у вас)')}
        </span>
        {q.active && <button type="button" className={btn} onClick={() => send({ type: 'cmd.queue.next' })} disabled={!q.next} title="Перейти к следующему треку плейлиста">⏭ Следующий</button>}
        {q.active && <button type="button" className={btn} onClick={() => send({ type: 'cmd.queue.stop' })} title="Плейлист отпускает деки, музыка продолжает играть">Отпустить</button>}
        {!q.active && !q.finished && <button type="button" className={btn} onClick={() => send({ type: 'cmd.queue.resume' })} title="Плейлист снова ведёт деки">Продолжить</button>}
        {q.finished && <button type="button" className={btn} onClick={() => send({ type: 'cmd.queue.start', playlistId: q.playlistId })}>Сначала</button>}
      </div>
      <div className="mt-0.5 truncate text-xs text-ink-3">
        {q.current ? `Сейчас: ${q.current.title}` : ''}{q.next ? ` · далее: ${q.next.title}` : ' · дальше треков нет'}{autoIn !== null && q.active ? ` · переход через ${fmtTime(autoIn)}` : ''}
      </div>
    </div>
  );
}

/** Clock, crossfader position and deck roles shared by the deck panel and the transport bar. */
function useMix() {
  const pb = useStore((s) => s.playback);
  const send = useStore((s) => s.send);
  const skew = useStore((s) => s.clockSkew);
  const moving = !!pb && (!!pb.mix.transition || pb.mix.xfade.ms > 0 || !!pb.queue?.autoAt);
  const now = useNow(moving ? 50 : 250);
  const serverNow = now + skew;
  const remoteX = pb ? xfadeNow(pb, serverNow) : 0;
  const fader = useThrottledSlider(remoteX, (x) => send({ type: 'cmd.xfade', x }));
  const x = fader.dragging ? fader.value : remoteX;
  return { pb, send, serverNow, fader, x };
}

/** An empty deck: a slim line that takes a dropped track (or one from the library). */
function EmptyDeck({ id }: { id: DeckId }) {
  const send = useStore((s) => s.send);
  const [dropping, setDropping] = useState(false);
  const a = DECK_ACCENT[id];
  return (
    <div onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setDropping(true); } }} onDragLeave={() => setDropping(false)}
      onDrop={(e) => { e.preventDefault(); setDropping(false); const [tid] = droppedTracks(e); if (tid) send({ type: 'cmd.deck.load', deck: id, trackId: tid }); }}
      className={`flex items-center gap-3 rounded-xl border border-dashed px-3 py-2.5 text-sm transition ${dropping ? 'border-ok bg-ok/10 text-ink' : 'border-line text-ink-3'}`}>
      <span className={`grid size-7 place-items-center rounded-md bg-panel-2 text-xs font-bold ${a.text}`}>{id}</span>
      <span className="min-w-0 flex-1 leading-snug"><span className="text-ink-2">Дека {id} свободна.</span> Перетащите сюда трек или нажмите «{id}» у трека в библиотеке</span>
    </div>
  );
}

export function DjPanel() {
  const { pb, send, serverNow, x } = useMix();
  const [layout, setLayout] = usePref<'auto' | 'side' | 'stack'>('skald.deckLayout', 'auto');
  if (!pb) return null;
  const { settings } = pb.mix;
  const setSettings = (p: Partial<typeof settings>) => send({ type: 'cmd.mix.settings', settings: p });
  const busy = DECKS.filter((d) => pb.decks[d].status !== 'idle');
  const grid = busy.length < 2 ? '' : layout === 'side' ? 'grid-cols-2' : layout === 'stack' ? '' : '@xl:grid-cols-2';

  return (
    <section className="@container shrink-0 overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-ink-2">Музыка: деки</h2>
        <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => setLayout(layout === 'stack' ? 'side' : 'stack')} aria-label="Расположение дек"
          title={layout === 'stack' ? 'Деки друг над другом. Нажмите — поставить рядом' : 'Нажмите — поставить деки друг над другом (удобно для длинных треков)'}
          className="grid size-8 place-items-center rounded-md border border-line text-ink-3 hover:text-ink">
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true"><path fill="currentColor" d={layout === 'stack' ? 'M3 4h8v16H3zm10 0h8v16h-8z' : 'M3 3h18v8H3zm0 10h18v8H3z'} /></svg>
        </button>
        <button type="button" aria-pressed={pb.mix.talk} onClick={() => send({ type: 'cmd.talk', on: !pb.mix.talk })}
          title="Пока включено, музыка и эмбиент звучат тише, чтобы вас было хорошо слышно (клавиша V)"
          className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs transition ${pb.mix.talk ? 'border-ok/70 bg-ok/15 text-[#a9e0bf]' : 'border-line text-ink-3 hover:text-ink-2'}`}>
          <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3m5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11z" /></svg>
          Голос мастера
        </button>
        </div>
      </div>

      <div className={`grid gap-2 p-3 ${grid}`}>
        {DECKS.map((d) => (pb.decks[d].status === 'idle'
          ? <EmptyDeck key={d} id={d} />
          : <DeckCard key={d} v={pb.decks[d]} gain={xfadeGain(d, x)} serverNow={serverNow} />))}
      </div>

      {pb.queue && <QueueStrip q={pb.queue} serverNow={serverNow} />}

    </section>
  );
}

/**
 * The transport: crossfader, the kind of transition and the transition button. It sits under the DJ column and
 * never scrolls away, so the main action is always in reach during play.
 */
export function MixBar() {
  const { pb, send, serverNow, fader, x } = useMix();
  const tracks = useStore((s) => s.tracks);
  if (!pb) return null;
  const { settings, transition } = pb.mix;
  const live = liveDeck(pb, x);
  const target: DeckId | null = live ? otherDeck(live) : DECKS.find((d) => pb.decks[d].status !== 'idle') ?? null;
  const ready = !!target && pb.decks[target].status !== 'idle';
  const canMix = ready && !transition;
  const progress = transition ? Math.min(1, (serverNow - transition.since) / transition.ms) : 0;
  const stingers = tracks.filter((t) => t.kind === 'sfx' && t.cacheStatus === 'ready' && !t.missing);
  const setSettings = (p: Partial<typeof settings>) => send({ type: 'cmd.mix.settings', settings: p });
  const seg = (on: boolean) => `h-8 min-w-0 truncate rounded-md border px-2 text-xs transition ${on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`;

  let label = 'Загрузите трек во вторую деку';
  if (transition) label = `Переход на деку ${transition.to}…`;
  else if (ready && live) label = `Переход на деку ${target}${settings.preset === 'impact_cut' ? ' · кат' : ` · ${settings.autoMixMs / 1000} с`}`;
  else if (ready) label = `Запустить деку ${target}`;

  return (
    <div className="space-y-2.5 border-t border-line bg-panel px-3 pb-3 pt-2.5 shadow-[0_-8px_24px_rgba(0,0,0,0.35)]">
      <div className="flex items-center gap-3">
        <span className="w-4 text-center text-sm font-bold text-deck-a">A</span>
        <input type="range" min={0} max={1} step={0.005} value={x} aria-label="Кроссфейдер" title="Кроссфейдер: влево — дека A, вправо — дека B (стрелки ← →)"
          onChange={(e) => fader.onChange(Number(e.target.value))} onPointerUp={fader.onRelease} onKeyUp={fader.onRelease}
          className="xfader min-w-0 flex-1" />
        <span className="w-4 text-center text-sm font-bold text-deck-b">B</span>
      </div>
      <div className="grid gap-1.5">
        <div className="grid grid-cols-3 gap-1" role="group" aria-label="Вид перехода">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" title={p.hint} aria-pressed={settings.preset === p.id} onClick={() => setSettings({ preset: p.id })} className={seg(settings.preset === p.id)}>{p.label}</button>
          ))}
        </div>
        <p className="min-h-8 px-0.5 text-xs leading-snug text-ink-2">{PRESETS.find((p) => p.id === settings.preset)?.hint}</p>
        {settings.preset !== 'impact_cut'
          ? (
            <div className="grid grid-cols-4 gap-1" role="group" aria-label="Длительность перехода">
              {AUTOMIX_SECONDS.map((sec) => (
                <button key={sec} type="button" aria-pressed={settings.autoMixMs === sec * 1000} onClick={() => setSettings({ autoMixMs: sec * 1000 })} className={seg(settings.autoMixMs === sec * 1000)}>{sec} с</button>
              ))}
            </div>
          )
          : (
            <select value={settings.stingerId ?? ''} onChange={(e) => setSettings({ stingerId: e.target.value || null })} aria-label="Стингер"
              title={stingers.length ? 'Стингер: короткий звук на стыке (удар, гонг)' : 'Отметьте короткий трек как «Звук», чтобы выбрать его стингером'}
              className="h-8 min-w-0 rounded-md border border-line bg-bg px-2 text-xs text-ink">
              <option value="">{stingers.length ? 'Без стингера' : 'Стингеров нет'}</option>
              {stingers.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          )}
      </div>
      <button type="button" disabled={!canMix} onClick={() => send({ type: 'cmd.transition' })} title="Переход на другую деку (пробел)"
        className="relative w-full overflow-hidden rounded-lg bg-ink py-3 text-sm font-semibold text-bg transition hover:brightness-110 disabled:opacity-35">
        {transition && <span className="absolute inset-y-0 left-0 bg-ok/40" style={{ width: `${progress * 100}%` }} />}
        <span className="relative">{label}</span>
      </button>
    </div>
  );
}
