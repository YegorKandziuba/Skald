// The volume of a looping layer, right on its pad: the mouse wheel over a playing layer pad turns it up or down
// (Shift: finer), in both themes. Only a pad that plays one looping layer has a volume of its own.
import type { Pad, PlaybackView, PlayingView } from '@skald/shared';
import { useRef } from 'react';
import { useStore } from './store.ts';
import { useThrottledSlider, useWheel } from './util.ts';
import { samePlace } from './padState.ts';

/** Gain range of a layer (as in the layer list): up to +3.5 dB. */
export const LAYER_MAX = 1.5;

/** The looping sound a single-track pad has playing outside the decks, if any. */
export function padSound(pad: Pad, pb: PlaybackView | null): PlayingView | null {
  if (!pb || (pad.type !== 'ambience_layer' && pad.type !== 'sfx')) return null;
  const { trackId, where } = pad.config;
  return pb.playing.find((p) => !p.deck && p.loop && p.trackId === trackId && samePlace(p, where)) ?? null;
}

export function usePadVolume(sound: PlayingView | null, enabled: boolean) {
  const send = useStore((s) => s.send);
  const id = sound?.id;
  const vol = useThrottledSlider(sound?.volume ?? 1, (v) => { if (id) send({ type: 'cmd.volume', id, volume: v }); });
  const cur = useRef(vol.value);
  cur.current = vol.value;
  const timer = useRef<number | null>(null);
  const wheelRef = useWheel<HTMLElement>(sound && enabled ? (notches, e) => {
    const next = Math.min(LAYER_MAX, Math.max(0, cur.current + notches * 0.05 * (e.shiftKey ? 0.25 : 1)));
    cur.current = next;
    vol.onChange(next);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { timer.current = null; vol.onRelease(); }, 300);
  } : null);
  return { wheelRef, value: sound ? vol.value : null };
}
