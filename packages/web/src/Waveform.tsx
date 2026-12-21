// Waveform of a track: where it is loud and quiet, the playhead, the start point, the jump marks and the loop.
// On a deck a tap jumps there for everyone and dragging across marks a part to loop; in the mark editor
// it can be zoomed in (a part of the track, `view`) with the detailed peaks.
import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { tr } from './i18n.ts';
import { holdPointer } from './util.ts';

interface Peaks { rate: number; peaks: number[] }
const cache = new Map<string, Promise<Peaks | null>>();

function loadPeaks(trackId: string, hi: boolean): Promise<Peaks | null> {
  const key = `${trackId}:${hi ? 'hi' : 'lo'}`;
  let p = cache.get(key);
  if (!p) {
    p = fetch(`/api/tracks/${trackId}/peaks${hi ? '?hi=1' : ''}`).then((r) => (r.ok ? (r.json() as Promise<Peaks>) : null)).catch(() => null);
    cache.set(key, p);
  }
  return p;
}

/** The overview peaks of a track (shared with the waveform), for level meters. */
export function usePeaks(trackId: string | null) {
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  useEffect(() => {
    let alive = true;
    setPeaks(null);
    if (trackId) void loadPeaks(trackId, false).then((p) => { if (alive) setPeaks(p); });
    return () => { alive = false; };
  }, [trackId]);
  return peaks;
}

/** How loud the track is around `sec`, 0..1 (the highest peak of the neighbouring slices). */
export function peakAt(p: Peaks | null, sec: number) {
  if (!p?.rate) return 0;
  const i = Math.floor(sec * p.rate);
  let m = 0;
  for (let k = i - 1; k <= i + 1; k++) m = Math.max(m, p.peaks[k] ?? 0);
  return m / 255;
}

/** Like `peakAt`, but gliding from slice to slice instead of stepping: for a meter that moves smoothly. */
export function peakGlide(p: Peaks | null, sec: number) {
  if (!p?.rate) return 0;
  const x = sec * p.rate - 0.5;
  const i = Math.floor(x), f = x - i;
  const near = (k: number) => Math.max(p.peaks[k - 1] ?? 0, p.peaks[k] ?? 0, p.peaks[k + 1] ?? 0);
  return (near(i) * (1 - f) + near(i + 1) * f) / 255;
}

/** Jump mark colours, the same on the waveform and on the buttons. */
export const CUE_COLORS = ['#e25d55', '#e0a23b', '#4fb37a', '#5b9be0'];

export interface WaveformProps {
  trackId: string;
  duration: number;
  position: number;
  cue: number;
  hotCues: (number | null)[];
  /** The marks' own names, drawn beside their flags where there is room. */
  cueNames?: readonly (string | null | undefined)[];
  region: { start: number; end: number } | null;
  accent: string;
  /** Colour of the part not played yet (a neutral grey by default). */
  rest?: string;
  /** No background of its own: the waveform sits on a display that already has one. */
  bare?: boolean;
  disabled?: boolean;
  /** Part of the track to show (zoomed in); the whole track when absent. */
  view?: { start: number; end: number };
  /** Detailed peaks (for zooming in). */
  hi?: boolean;
  /** Marker drawn larger (the one being edited): 'c0'…'c3', 'ls', 'le'. */
  selected?: string | null;
  height?: number;
  onSeek: (sec: number) => void;
  onLoop?: (start: number, end: number) => void;
  /** Wheel over the waveform: zoom in (<0) or out (>0) around a time. */
  onZoom?: (delta: number, atSec: number) => void;
}

const DRAG_PX = 6;

export function Waveform({ trackId, duration, position, cue, hotCues, cueNames, region, accent, rest = '#4a5663', bare, disabled, view, hi, selected, height = 44, onSeek, onLoop, onZoom }: WaveformProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<{ x0: number; x1: number } | null>(null);
  const v0 = view?.start ?? 0;
  const v1 = view?.end ?? duration;

  useEffect(() => {
    let alive = true;
    setPeaks(null);
    void loadPeaks(trackId, !!hi).then((p) => { if (alive) setPeaks(p); });
    return () => { alive = false; };
  }, [trackId, hi]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !width) return;
    const h = height;
    const dpr = window.devicePixelRatio || 1;
    // Setting a canvas size makes a new picture buffer even when it is the same size: only when it changed
    // (the panel resized, the window moved to a screen with other scaling). The position redraws this often.
    const w = Math.round(width * dpr), hp = Math.round(h * dpr);
    if (el.width !== w) el.width = w;
    if (el.height !== hp) el.height = hp;
    const g = el.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, h);
    const span = Math.max(0.001, v1 - v0);
    const x = (sec: number) => ((sec - v0) / span) * width;
    const mid = h / 2;

    if (region) {
      g.fillStyle = `${accent}2e`;
      g.fillRect(x(region.start), 0, Math.max(1, x(region.end) - x(region.start)), h);
      g.fillStyle = accent;
      g.fillRect(x(region.start) - (selected === 'ls' ? 1 : 0), 0, selected === 'ls' ? 4 : 2, h);
      g.fillRect(x(region.end) - (selected === 'le' ? 3 : 2), 0, selected === 'le' ? 4 : 2, h);
    }
    if (drag) {
      g.fillStyle = 'rgba(230,234,239,0.14)';
      g.fillRect(Math.min(drag.x0, drag.x1), 0, Math.abs(drag.x1 - drag.x0), h);
    }

    // Bars: 2 px every 3 px; the part already played takes the deck's colour.
    const step = 3;
    const bars = Math.floor(width / step);
    const data = peaks?.peaks ?? [];
    const rate = peaks?.rate ?? 0;
    const playedX = x(position);
    for (let i = 0; i < bars; i++) {
      let val = 0.12;
      if (data.length && rate) {
        const ta = v0 + (i / bars) * span;
        const tb = v0 + ((i + 1) / bars) * span;
        const a = Math.max(0, Math.floor(ta * rate));
        const b = Math.min(data.length, Math.max(a + 1, Math.ceil(tb * rate)));
        let m = 0;
        for (let k = a; k < b; k++) m = Math.max(m, data[k]!);
        val = Math.max(0.05, m / 255);
      }
      const bh = Math.max(1, val * (h - 8));
      g.fillStyle = i * step < playedX ? accent : rest;
      g.fillRect(i * step, mid - bh / 2, 2, bh);
    }

    if (cue > 0) { g.fillStyle = '#d6a23c'; g.fillRect(x(cue), 0, 2, h); }
    const flag = height >= 80 ? 15 : 12;
    g.font = `700 ${flag - 3}px Inter, Segoe UI, sans-serif`;
    g.textBaseline = 'middle';
    hotCues.forEach((c, i) => {
      if (c === null || c === undefined || c < v0 || c > v1) return;
      const cx = Math.round(x(c));
      const big = selected === `c${i}`;
      g.fillStyle = CUE_COLORS[i]!;
      g.fillRect(cx, 0, big ? 3 : 2, h);
      g.fillRect(cx, 0, flag + (big ? 3 : 0), flag + (big ? 3 : 0));
      g.fillStyle = '#0f141a';
      g.fillText(String(i + 1), cx + (big ? 5 : 3.5), (flag + (big ? 3 : 0)) / 2 + 0.5);
    });
    // Names beside the flags, each cut short before the next mark so that none covers another.
    const shown = hotCues.map((c, i) => ({ c, i })).filter(({ c }) => c !== null && c !== undefined && c >= v0 && c <= v1)
      .map(({ c, i }) => ({ i, cx: Math.round(x(c!)) })).sort((a, b) => a.cx - b.cx);
    g.font = `600 ${flag - 3}px Inter, Segoe UI, sans-serif`;
    shown.forEach(({ i, cx }, k) => {
      const name = cueNames?.[i]?.trim();
      if (!name) return;
      const left = cx + flag + 6;
      const room = Math.min(180, (shown[k + 1]?.cx ?? width) - left - 6);
      if (room < 24) return;
      let text = name;
      while (text.length > 1 && g.measureText(text).width > room - 6) text = text.slice(0, -1);
      if (text !== name) text = `${text.slice(0, -1)}…`;
      const w = g.measureText(text).width + 6;
      g.fillStyle = 'rgba(15,20,26,.82)';
      g.fillRect(left - 3, 0, w, flag);
      g.fillStyle = CUE_COLORS[i]!;
      g.fillText(text, left, flag / 2 + 0.5);
    });
    if (position >= v0 && position <= v1) {
      g.fillStyle = '#ffffff';
      g.fillRect(Math.min(width - 2, playedX), 0, 2, h);
    }
  }, [width, height, peaks, duration, position, cue, hotCues, cueNames, region, accent, rest, drag, v0, v1, selected]);

  const secAtX = (px: number) => {
    const r = canvas.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, v0 + (px / r.width) * (v1 - v0)));
  };
  const xAt = (clientX: number) => clientX - canvas.current!.getBoundingClientRect().left;
  const down = (e: PointerEvent) => {
    if (disabled || !duration || e.button !== 0) return;
    holdPointer(e);
    setDrag({ x0: xAt(e.clientX), x1: xAt(e.clientX) });
  };
  const move = (e: PointerEvent) => { if (drag) setDrag({ ...drag, x1: xAt(e.clientX) }); };
  const up = () => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    if (onLoop && Math.abs(d.x1 - d.x0) >= DRAG_PX) onLoop(secAtX(Math.min(d.x0, d.x1)), secAtX(Math.max(d.x0, d.x1)));
    else onSeek(secAtX(d.x1));
  };
  const wheel = (e: WheelEvent) => { if (onZoom) onZoom(e.deltaY, secAtX(xAt(e.clientX))); };

  return (
    <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onWheel={wheel}
      role="slider" aria-label={tr('Позиция в треке: нажмите, чтобы перейти; протяните, чтобы зациклить участок')} aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(position)}
      style={{ height }} className={`block w-full touch-none rounded-md ${bare ? '' : 'bg-bg/60'} ${disabled ? 'opacity-40' : 'cursor-pointer'}`} />
  );
}
