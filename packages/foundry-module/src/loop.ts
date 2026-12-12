// A loop inside a track, without a click or a jolt at the seam.
//
// Looping the raw part of a track jumps from its last sample straight back to its first: the waveform breaks
// (a click) and the music lurches. Instead the part is copied into its own buffer whose seam is already blended:
// over the first `smooth` seconds the music that really follows the loop's end fades out while the loop's start
// fades in (equal power). Played in a loop, that buffer runs on without a break, and its period is still exactly
// end − start, so every client and the server agree on where the music is.

const cache = new WeakMap<AudioBuffer, Map<string, AudioBuffer>>();

export function loopBuffer(ctx: BaseAudioContext, src: AudioBuffer, start: number, end: number, smoothSec: number): AudioBuffer {
  const key = `${start.toFixed(3)}:${end.toFixed(3)}:${smoothSec.toFixed(3)}`;
  let byKey = cache.get(src);
  const hit = byKey?.get(key);
  if (hit) return hit;
  const sr = src.sampleRate;
  const s0 = Math.max(0, Math.round(start * sr));
  const s1 = Math.min(src.length, Math.round(end * sr));
  const n = Math.max(1, s1 - s0);
  const c = Math.max(0, Math.min(Math.round(smoothSec * sr), Math.floor(n / 3)));
  const out = ctx.createBuffer(src.numberOfChannels, n, sr);
  const afterEnd = s1 + c <= src.length;
  const beforeStart = s0 - c >= 0;
  for (let ch = 0; ch < src.numberOfChannels; ch++) {
    const a = src.getChannelData(ch);
    const o = out.getChannelData(ch);
    o.set(a.subarray(s0, s1));
    if (!c) continue;
    if (afterEnd) {
      // Head: what follows the end fades out, the loop's own start fades in.
      for (let j = 0; j < c; j++) {
        const w = (j / c) * (Math.PI / 2);
        o[j] = a[s0 + j]! * Math.sin(w) + a[s1 + j]! * Math.cos(w);
      }
    } else if (beforeStart) {
      // A loop at the very end of the track: the tail fades into what precedes the loop's start instead.
      for (let j = 0; j < c; j++) {
        const w = (j / c) * (Math.PI / 2);
        const i = n - c + j;
        o[i] = a[s0 + i]! * Math.cos(w) + a[s0 - c + j]! * Math.sin(w);
      }
    } else {
      // The loop is the whole track: at least soften the edges.
      const k = Math.min(c, Math.round(0.01 * sr));
      for (let j = 0; j < k; j++) { o[j] = o[j]! * (j / k); o[n - 1 - j] = o[n - 1 - j]! * (j / k); }
    }
  }
  if (!byKey) { byKey = new Map(); cache.set(src, byKey); }
  byKey.set(key, out);
  return out;
}

/** Plays a blended loop buffer; can jump inside the loop and fade in and out. */
export class LoopPlayer {
  readonly period: number;
  #ctx: BaseAudioContext;
  #buffer: AudioBuffer;
  #dest: AudioNode;
  #node: AudioBufferSourceNode;
  #gain: GainNode;
  #ctxStart: number;
  #into0: number;
  #volume: number;

  /**
   * `start`/`end` are seconds within `src`; `base` is where `src` begins in the track (a clip of a long track),
   * so positions come out in track time.
   */
  constructor(
    ctx: BaseAudioContext, src: AudioBuffer, readonly start: number, readonly end: number, smoothSec: number,
    dest: AudioNode, volume: number, into: number, when: number, fadeSec: number, readonly base = 0,
  ) {
    this.#ctx = ctx;
    this.#buffer = loopBuffer(ctx, src, start, end, smoothSec);
    this.period = this.#buffer.duration;
    this.#dest = dest;
    this.#volume = volume;
    this.#into0 = this.#wrap(into);
    this.#ctxStart = when;
    [this.#node, this.#gain] = this.#play(when, this.#into0, fadeSec);
  }

  #wrap(into: number) {
    return ((into % this.period) + this.period) % this.period;
  }

  #play(when: number, into: number, fadeSec: number): [AudioBufferSourceNode, GainNode] {
    const node = new AudioBufferSourceNode(this.#ctx, { buffer: this.#buffer, loop: true });
    const gain = new GainNode(this.#ctx, { gain: 0 });
    node.connect(gain).connect(this.#dest);
    node.start(when, into);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(this.#volume, when + Math.max(0.005, fadeSec));
    return [node, gain];
  }

  #fadeOut(node: AudioBufferSourceNode, gain: GainNode, fadeSec: number) {
    const t = this.#ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + Math.max(0.005, fadeSec));
    node.stop(t + Math.max(0.005, fadeSec) + 0.02);
  }

  /** Position in the track (seconds) at a time of the audio context. */
  positionAt(ctxTime: number): number {
    return this.base + this.start + this.#wrap(this.#into0 + Math.max(0, ctxTime - this.#ctxStart));
  }

  /** Jump to another place inside the loop, crossfading. */
  jump(into: number, fadeSec: number) {
    const when = this.#ctx.currentTime + 0.01;
    this.#fadeOut(this.#node, this.#gain, fadeSec);
    this.#into0 = this.#wrap(into);
    this.#ctxStart = when;
    [this.#node, this.#gain] = this.#play(when, this.#into0, fadeSec);
  }

  setVolume(volume: number, rampSec: number) {
    this.#volume = volume;
    const t = this.#ctx.currentTime;
    this.#gain.gain.cancelScheduledValues(t);
    this.#gain.gain.setValueAtTime(this.#gain.gain.value, t);
    this.#gain.gain.linearRampToValueAtTime(volume, t + Math.max(0.005, rampSec));
  }

  stop(fadeSec: number) {
    this.#fadeOut(this.#node, this.#gain, fadeSec);
  }
}
