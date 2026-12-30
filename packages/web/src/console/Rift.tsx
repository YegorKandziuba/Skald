// The light in the cracks of the «Разлом» theme. Under everything on a slab lies its crack (the pictures are made in
// rifts.ts): dark while the slab is silent, lit in the deck's colour while it sounds, and as bright as the music is loud
// at that moment. The loudness is known ahead (the track's peaks at the playhead), so its course is worked out for
// some seconds and played by the graphics card as an opacity (motion.ts); nothing is redrawn.
import type { DeckView } from '@skald/shared';
import { DECKS, liveDeck } from '@skald/shared';
import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { usePlannedMotion, type Part } from '../motion.ts';
import { useStore } from '../store.ts';
import { usePalette } from '../theme.ts';
import { peakGlide, usePeaks } from '../Waveform.tsx';
import { usePlayhead } from './Decks.tsx';

const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

/**
 * How bright a deck's cracks are at a moment, 0.3…0.9; null while it does not play. Loud music has peaks near the top
 * all the time, so what counts is where the moment stands between the track's own quiet and loud places. Most of it is the
 * average of a second and a half, so it swells and sinks with the music; a little is the moment itself, a pulse on the
 * beat. Too little to flash: the light never changes by more than a fifth at once.
 */
function useGlow(v: DeckView | null) {
  const peaks = usePeaks(v?.trackId ?? null);
  const playhead = usePlayhead(v);
  return useMemo(() => {
    if (!playhead || !peaks?.peaks.length || calm.matches) return null;
    const sorted = [...peaks.peaks].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.08)]! / 255, hi = sorted[Math.floor(sorted.length * 0.95)]! / 255;
    // A drone, a tone: nothing to follow, an even light.
    if (hi - lo < 0.05) return () => 0.6;
    const wide = Math.max(0.12, hi - lo);
    const loud = (sec: number) => Math.min(1, Math.max(0, (peakGlide(peaks, Math.max(0, sec)) - lo) / wide));
    return (ms: number) => {
      const sec = playhead(ms);
      let swell = 0;
      for (let k = -4; k <= 4; k++) swell += loud(sec + k * 0.18) / 9;
      return 0.3 + 0.6 * (0.7 * swell + 0.3 * loud(sec));
    };
  }, [playhead, peaks]);
}

/** A slab's crack, lit. Whether it is lit at all is the slab's own state (is-playing, is-paused …) in rift.css. */
export function Rift({ glowAt = null, className = '', style }: { glowAt?: ((ms: number) => number) | null; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const parts = useMemo((): Part[] | null => (glowAt ? [{ ref, at: (ms) => [glowAt(ms)], css: ([o]) => ({ opacity: o!.toFixed(3) }) }] : null), [glowAt]);
  usePlannedMotion(parts, true);
  useEffect(() => { if (!glowAt && ref.current) ref.current.style.opacity = ''; }, [glowAt]);
  return <div className={`st-rift ${className}`} style={style} aria-hidden="true"><div ref={ref}><i /><b /></div></div>;
}

export function DeckRift({ v }: { v: DeckView }) {
  return <Rift glowAt={useGlow(v)} />;
}

/** The break in the head of the console: it carries the light of the deck the table hears. */
export function HeadRift() {
  const live = useStore((s) => (s.playback ? liveDeck(s.playback, s.playback.mix.xfade.to) : null));
  const v = useStore((s) => (live && s.playback ? s.playback.decks[live] : null));
  const pal = usePalette();
  const last = useRef(DECKS[0]!);
  if (live) last.current = live;
  return <Rift glowAt={useGlow(v)} className={v?.status === 'playing' ? 'on' : ''} style={{ '--c': pal.deck[last.current] } as CSSProperties} />;
}
