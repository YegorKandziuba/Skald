// Small helpers shared by the console panels.
import { useEffect, useRef, useState } from 'react';
import type { Track } from '@skald/shared';

// A track's searchable text in lower case, made once per version of the track (a changed track is a new object)
// instead of for every track on every key press.
const searchText = new WeakMap<Track, string>();

/** Whether a track's title, artist, album, folder, tags or genre contain `needle` (already in lower case). */
export function trackMatches(t: Track, needle: string) {
  let s = searchText.get(t);
  if (s === undefined) {
    s = `${t.title} ${t.artist ?? ''} ${t.album ?? ''} ${t.relDir} ${t.tags.join(' ')} ${t.genre ?? ''}`.toLowerCase();
    searchText.set(t, s);
  }
  return s.includes(needle);
}

export const fmtTime = (sec: number | null | undefined) => {
  if (sec == null || !Number.isFinite(sec)) return '—';
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const toDb = (v: number) => (v <= 0.0001 ? '−∞' : `${(20 * Math.log10(v)).toFixed(1)} dB`);

/** Re-render every `ms` milliseconds (progress bars, moving faders). */
export function useNow(ms = 500) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/**
 * A slider that feels local while dragging and sends at most one value per `ms` (the last one always goes out).
 * Returns the value to show and the change handlers.
 */
export function useThrottledSlider(remote: number, send: (v: number) => void, ms = 50) {
  const [local, setLocal] = useState<number | null>(null);
  const st = useRef({ last: 0, timer: null as number | null, value: 0 });
  const sendRef = useRef(send);
  sendRef.current = send;
  const onChange = (v: number) => {
    setLocal(v);
    const s = st.current;
    s.value = v;
    const fire = () => { s.timer = null; s.last = Date.now(); sendRef.current(s.value); };
    const wait = ms - (Date.now() - s.last);
    if (wait <= 0) fire();
    else if (s.timer === null) s.timer = window.setTimeout(fire, wait);
  };
  // Keep showing the dragged value briefly after release, until the server confirms it.
  const onRelease = () => window.setTimeout(() => setLocal(null), 400);
  return { value: local ?? remote, dragging: local !== null, onChange, onRelease };
}

/**
 * The mouse wheel over an element, in notches (one click of a usual wheel ≈ 1; up is positive). While `onWheel`
 * is given, the page does not scroll under the pointer; with null the wheel scrolls as usual. React's own wheel
 * handler cannot hold the page back, hence the native listener. Returns the ref to put on the element.
 */
export function useWheel<T extends Element>(onWheel: ((notches: number, e: WheelEvent) => void) | null) {
  const cb = useRef(onWheel);
  cb.current = onWheel;
  const [el, setEl] = useState<T | null>(null);
  useEffect(() => {
    if (!el) return;
    const h = (e: Event) => {
      const w = e as WheelEvent;
      if (!cb.current) return;
      w.preventDefault();
      const unit = w.deltaMode === 1 ? 1 / 3 : w.deltaMode === 2 ? 3 : 1 / 100;
      cb.current(-w.deltaY * unit, w);
    };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [el]);
  return setEl;
}

/** A small per-device preference (view mode, open folder); works without storage too. */
export function usePref<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try { return (localStorage.getItem(key) as T | null) ?? initial; } catch { return initial; }
  });
  // Every place that keeps the same setting follows a change made in another (a menu opening a playlist).
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ key: string; value: string }>).detail; if (d.key === key) setValue(d.value as T); };
    window.addEventListener(PREF_EVENT, on);
    return () => window.removeEventListener(PREF_EVENT, on);
  }, [key]);
  return [value, (v: T) => setPref(key, v)];
}

const PREF_EVENT = 'skald-pref';

/**
 * Start dragging a slider: the pointer stays with it wherever it goes, any selected text is let go, and until the
 * pointer is released nothing on the page can be selected (index.css, html.sliding).
 */
export function holdPointer(e: { currentTarget: Element; pointerId: number }) {
  const el = e.currentTarget;
  try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
  window.getSelection()?.removeAllRanges();
  const root = document.documentElement;
  root.classList.add('sliding');
  const done = () => { root.classList.remove('sliding'); el.removeEventListener('lostpointercapture', done); el.removeEventListener('pointerup', done); el.removeEventListener('pointercancel', done); };
  el.addEventListener('lostpointercapture', done);
  el.addEventListener('pointerup', done);
  el.addEventListener('pointercancel', done);
}

/** Change a setting from outside the components that keep it: they all follow. */
export function setPref(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(PREF_EVENT, { detail: { key, value } }));
}


/** A Foundry path as people read it: %20 and the like decoded (left as it is if it isn't valid). */
export const decodeSafe = (p: string) => { try { return decodeURIComponent(p); } catch { return p; } };

/** Whether a media query matches now, following it as the window changes. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const update = () => setOn(m.matches);
    update();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, [query]);
  return on;
}
