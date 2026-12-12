// What the console shows about the mix, shared by both themes and the hotkeys: the crossfader as it moves,
// the buses and the layer limit.
import { xfadeNow, type BusId } from '@skald/shared';
import { useStore } from './store.ts';
import { useNow, useThrottledSlider } from './util.ts';
import { tr } from './i18n.ts';

/** The three buses as the console names them; the interface bus carries one-shot sounds. */
export const BUS_LABEL: Record<BusId, string> = { music: tr('Музыка'), environment: tr('Эмбиент'), interface: tr('Звуки') };
/** Ambience layers that may play at once. */
export const MAX_LAYERS = 6;

/** Playback, the server clock and the crossfader (moving smoothly while a transition runs). */
export function useMix() {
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
