// Reading the deck state the same way everywhere: on the console and on the panel inside Foundry.
import { DECKS, rampValue, type DeckId } from './audio.ts';
import type { DeckView, PlaybackView } from './ws.ts';

/** Where the crossfader is right now (it may be moving). */
export function xfadeNow(pb: PlaybackView, now: number) {
  const m = pb.mix.xfade;
  return rampValue('xfade', m, m.since, now);
}

/** The deck the audience hears: the only one playing, or the one the crossfader leans to. */
export function liveDeck(pb: PlaybackView, x: number): DeckId | null {
  const playing = DECKS.filter((d) => pb.decks[d].status === 'playing');
  if (playing.length <= 1) return playing[0] ?? null;
  return x < 0.5 ? 'A' : 'B';
}

/** A deck's position at server time `serverNow`: inside its loop, or wrapped for a looping track. */
export function deckPosition(v: DeckView, serverNow: number) {
  if (v.status !== 'playing') return v.offset;
  let pos = v.offset + Math.max(0, serverNow - v.since) / 1000;
  const r = v.loopRegion;
  if (r && v.offset < r.end && pos >= r.end) pos = r.start + ((pos - r.start) % (r.end - r.start));
  else if (v.loop && v.duration) pos %= v.duration;
  return v.duration ? Math.min(pos, v.duration) : pos;
}
