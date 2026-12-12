// Small helpers shared by the console panels.
import { useEffect, useRef, useState } from 'react';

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

/** A small per-device preference (view mode, open folder); works without storage too. */
export function usePref<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try { return (localStorage.getItem(key) as T | null) ?? initial; } catch { return initial; }
  });
  const set = (v: T) => {
    setValue(v);
    try { localStorage.setItem(key, v); } catch { /* private mode */ }
  };
  return [value, set];
}

