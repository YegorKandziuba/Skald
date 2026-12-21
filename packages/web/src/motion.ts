// Motion the GPU plays. Whatever follows the clock predictably (a deck's playhead, its level from the track's peaks,
// the progress of a sound) is worked out a few seconds ahead and handed to the browser as an animation of transform
// or opacity. The browser's compositor plays it at the screen's own rate; the main thread only plans again every few
// seconds and when something changes (play, pause, a seek, a fader). The rule for every theme: nothing on screen is
// redrawn many times a second by script, and only transform and opacity move. See docs/themes.md.
import { useEffect, type RefObject } from 'react';

/** How far ahead a course is worked out (ms), how often it is planned again, and how finely it is sampled. */
export const PLAN_AHEAD = 8000;
export const REPLAN = 6000;
export const STEP = 1000 / 30;

export interface Part {
  ref: RefObject<Element | null>;
  /** The numbers this part shows at a moment (`Date.now()` time). */
  at: (ms: number) => number[];
  /** How the numbers look in CSS. Only transform and opacity: the GPU plays them without the main thread. */
  css: (v: number[]) => Keyframe;
  /** Jump from value to value (LED segments, a layer switched on or off) instead of gliding between them. */
  steps?: boolean;
  /** A change bigger than this between two samples is a jump (a loop starting over), not a glide. */
  jump?: number;
}

const near = (a: number[], b: number[], eps: number) => a.every((x, k) => Math.abs(x - b[k]!) <= eps);

/**
 * The samples of a course that matter: a straight stretch keeps only its ends, steps keep only their changes. Plain
 * playback of a deck is then two keyframes for eight seconds, and an animation that never changes is not made at all
 * (Chrome does not hand such an animation to the GPU and plays it on the main thread instead).
 */
export function keyframes(t0: number, part: Part, eps = 0.02): Keyframe[] | null {
  const n = Math.round(PLAN_AHEAD / STEP);
  const values = Array.from({ length: n + 1 }, (_, i) => part.at(t0 + i * STEP));
  if (values.every((v) => near(v, values[0]!, eps))) return null;
  const keep = [0];
  const jumps = new Set<number>();
  for (let i = 1; i < n; i++) {
    const last = keep[keep.length - 1]!;
    if (part.steps) { if (!near(values[i]!, values[last]!, eps)) keep.push(i); continue; }
    if (part.jump !== undefined && values[i + 1]!.some((x, k) => Math.abs(x - values[i]![k]!) > part.jump!)) { keep.push(i); jumps.add(i); continue; }
    if (jumps.has(i - 1)) { keep.push(i); continue; }
    const f = (i - last) / (i + 1 - last);
    const line = values[last]!.map((x, k) => x + (values[i + 1]![k]! - x) * f);
    if (!near(values[i]!, line, eps)) keep.push(i);
  }
  keep.push(n);
  return keep.map((i) => ({
    ...part.css(values[i]!),
    offset: i / n,
    ...(part.steps || jumps.has(i) ? { easing: 'steps(1, end)' } : {}),
  }));
}

/**
 * Plays these parts' courses on the GPU while `moving`; still, it only puts them where they are now. Pass parts made
 * with useMemo: a new list plans anew (a seek, a fader, a new track).
 */
export function usePlannedMotion(parts: readonly Part[] | null, moving: boolean) {
  useEffect(() => {
    if (!parts) return;
    let anims: Animation[] = [];
    let timer = 0;
    const plan = () => {
      for (const a of anims) a.cancel();
      anims = [];
      clearTimeout(timer);
      const t0 = Date.now();
      for (const p of parts) {
        const el = p.ref.current as (Element & ElementCSSInlineStyle) | null;
        if (!el) continue;
        Object.assign(el.style, p.css(p.at(t0)));
        if (!moving || document.hidden) continue;
        const frames = keyframes(t0, p);
        if (frames) anims.push(el.animate(frames, { duration: PLAN_AHEAD, fill: 'forwards' }));
      }
      if (moving && !document.hidden) timer = window.setTimeout(plan, REPLAN);
    };
    plan();
    document.addEventListener('visibilitychange', plan);
    return () => {
      clearTimeout(timer);
      for (const a of anims) a.cancel();
      document.removeEventListener('visibilitychange', plan);
    };
  }, [parts, moving]);
}
