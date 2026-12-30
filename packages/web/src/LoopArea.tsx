// What an ambience layer repeats: the whole file, or only a part of it. Set for one track, in its properties; off
// until the game master turns it on. The seam (how the part's end flows into its beginning) can be heard first,
// in this browser only.
import { useEffect, useRef, useState } from 'react';
import { LONG_TRACK_SEC, LOOP_AREA_MIN_SEC, type LoopArea, type Track } from '@skald/shared';
import { fmtFine, TimeField } from './CueEditor.tsx';
import { Option } from './Delivery.tsx';
import { Waveform } from './Waveform.tsx';
import { tr } from './i18n.ts';

const NUDGES = [-1, -0.1, 0.1, 1];
/** How much of the track an edge is shown with, close up (seconds). */
const CLOSE_UP_SEC = 20;
/** The detailed waveform is worth loading only when this little of the track is shown. */
const DETAIL_SEC = 180;
const ACCENT = '#4fb37a';

type Edge = 'start' | 'end';

const round = (t: number) => Math.round(t * 100) / 100;

/** Can this track repeat a part of itself? */
export const canRepeatPart = (t: Track) => t.kind === 'ambience' && t.playback === 'loop' && (t.durationSec ?? 0) > LOOP_AREA_MIN_SEC * 2;

export const sameArea = (a: LoopArea | null, b: LoopArea | null) => a === b || (!!a && !!b && a.start === b.start && a.end === b.end);

/** Plays the seam as the players will hear it; a new part or closing the window stops it. */
function useSeam(track: Track, area: LoopArea | null, onError: (text: string) => void) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const stop = () => {
    const a = audio.current;
    audio.current = null;
    if (a) { a.onended = a.onerror = a.onplaying = null; a.pause(); a.removeAttribute('src'); }
    setState('idle');
  };
  useEffect(() => stop, [track.id, area?.start, area?.end]);
  const play = () => {
    if (!area) return;
    stop();
    const a = new Audio(`/api/tracks/${track.id}/seam?start=${area.start}&end=${area.end}`);
    audio.current = a;
    const fail = () => { stop(); onError(tr('Не удалось подготовить стык для прослушивания')); };
    a.onplaying = () => setState('playing');
    a.onended = stop;
    a.onerror = fail;
    setState('loading');
    // Stopped before it began (another click): not an error.
    a.play().catch(() => { if (audio.current === a) fail(); });
  };
  return { state, play, stop };
}

export function LoopAreaEditor({ track, area, onChange, onError, inView }: { inView: boolean; track: Track; area: LoopArea | null; onChange: (a: LoopArea | null) => void; onError: (text: string) => void }) {
  const dur = track.durationSec ?? 0;
  const [sel, setSel] = useState<Edge>('start');
  const [view, setView] = useState({ start: 0, end: dur });
  // Turned off and on again: the part set before comes back.
  const [last, setLast] = useState<LoopArea>(area ?? { start: 0, end: round(dur) });
  const box = useRef<HTMLDivElement>(null);
  // After the window has put the focus in its first field, which scrolls to the top.
  useEffect(() => {
    if (!inView) return;
    const frame = requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [inView]);
  const seam = useSeam(track, area, onError);
  const ready = track.cacheStatus === 'ready' && !track.missing;
  const span = view.end - view.start;

  const change = (a: LoopArea) => { setLast(a); onChange(a); };
  const put = (edge: Edge, t: number) => {
    if (!area) return;
    const x = round(Math.max(0, Math.min(dur, t)));
    change(edge === 'start'
      ? { start: round(Math.max(0, Math.min(x, area.end - LOOP_AREA_MIN_SEC))), end: area.end }
      : { start: area.start, end: round(Math.min(dur, Math.max(x, area.start + LOOP_AREA_MIN_SEC))) });
  };
  const look = (at: number, wide: number) => {
    const w = Math.min(dur, Math.max(2, wide));
    const start = Math.max(0, Math.min(dur - w, at - w / 2));
    setView({ start, end: start + w });
  };
  const zoom = (delta: number, at: number) => {
    const w = Math.min(dur, Math.max(2, span * (delta > 0 ? 1.25 : 0.8)));
    const start = Math.max(0, Math.min(dur - w, at - w * ((at - view.start) / (span || 1))));
    setView({ start, end: start + w });
  };

  const small = 'h-8 rounded-md border border-line px-2 text-xs tabular-nums text-ink-3 hover:text-ink disabled:opacity-30';
  const row = (edge: Edge, label: string) => (
    <div onClick={() => setSel(edge)} className={`flex flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5 ${sel === edge ? 'border-ink-3 bg-panel-2' : 'border-transparent'}`}>
      <span className="w-16 text-sm text-ink-2">{label}</span>
      <TimeField value={area![edge]} onChange={(t) => put(edge, t)} label={label} />
      {NUDGES.map((d) => (
        <button key={d} type="button" className={small} onClick={() => put(edge, area![edge] + d)} aria-label={tr`${label}: ${`${d > 0 ? '+' : '−'}${Math.abs(d)}`} с`}>{d > 0 ? '+' : '−'}{Math.abs(d)}</button>
      ))}
      <button type="button" className={small} onClick={() => look(area![edge], CLOSE_UP_SEC)}>{tr('Крупно')}</button>
    </div>
  );

  return (
    <div ref={box} className="space-y-2">
      <p className="text-xs text-ink-3">{tr('Что повторять по кругу')}</p>
      <div className="flex flex-col gap-2 sm:flex-row" role="radiogroup" aria-label={tr('Что повторять по кругу')}>
        <Option on={!area} onPick={() => onChange(null)} title={tr('Весь файл')} text={tr('От начала до конца и снова с начала.')} />
        <Option on={!!area} onPick={() => { if (!area) onChange(last); }} title={tr('Только отрезок')} text={tr('Без тишины и затухания по краям. Skald плавно соединяет стык.')} />
      </div>
      {area && !ready && <p className="text-xs text-[#e8c98a]">{tr('Skald ещё готовит трек. Потом здесь появится волна.')}</p>}
      {area && (
        <div className="space-y-2 rounded-lg border border-line p-2">
          <Waveform trackId={track.id} duration={dur} position={-1} cue={track.cueStartSec} hotCues={[]} region={area} accent={ACCENT}
            view={view} hi={span <= DETAIL_SEC} selected={sel === 'start' ? 'ls' : 'le'} height={84} disabled={!ready}
            label={tr('Отрезок на волне. Нажмите, чтобы передвинуть ближний край. Проведите мышью, чтобы задать отрезок')}
            onSeek={(t) => { const edge: Edge = Math.abs(t - area.start) <= Math.abs(t - area.end) ? 'start' : 'end'; setSel(edge); put(edge, t); }}
            onLoop={(a, b) => change({ start: round(Math.min(a, dur - LOOP_AREA_MIN_SEC)), end: round(Math.min(dur, Math.max(b, a + LOOP_AREA_MIN_SEC))) })}
            onZoom={zoom} />
          <div className="flex items-center gap-2 text-xs text-ink-3">
            <button type="button" className={small} disabled={span >= dur} onClick={() => setView({ start: 0, end: dur })}>{tr('Весь трек')}</button>
            <span className="ml-auto tabular-nums">{fmtFine(view.start)} – {fmtFine(view.end)}</span>
          </div>
          {row('start', tr('Начало'))}
          {row('end', tr('Конец'))}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!ready} onClick={seam.state === 'idle' ? seam.play : seam.stop}
              className="rounded-md border border-line bg-panel-2 px-3 py-2 text-xs text-ink-2 hover:text-ink disabled:opacity-30">
              {seam.state === 'loading' ? tr('Готовлю…') : seam.state === 'playing' ? tr('Остановить') : tr('Послушать стык')}
            </button>
            <span className="min-w-0 flex-1 text-xs text-ink-3">{tr('Играет только у вас: конец отрезка и сразу его начало.')}</span>
          </div>
          <p className="text-xs text-ink-3">{tr('Ставьте края там, где звук ровный. Если звук на краю нарастает или стихает, на стыке будет провал.')}</p>
          {dur > LONG_TRACK_SEC && (
            <p className={`text-xs ${track.loopCopy === 'error' ? 'text-[#f2a8a1]' : 'text-ink-3'}`}>
              {!sameArea(area, track.loopArea) || !track.loopCopy ? tr('Трек длиннее 10 минут. После сохранения Skald сделает копию отрезка. Пока она не готова, играет весь файл.')
                : track.loopCopy === 'ready' ? tr('Копия отрезка готова.')
                  : track.loopCopy === 'error' ? tr('Skald не сделал копию отрезка, и играет весь файл. Чтобы попробовать ещё раз, нажмите «Сохранить».')
                    : tr('Skald делает копию отрезка. Пока играет весь файл.')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
