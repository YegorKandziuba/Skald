// Foundry's sounds, freed from memory once they stop.
//
// Foundry 14 fades a stopped sound out and disconnects its source node, but never stops the node itself.
// The browser keeps a source that was started and has not ended, together with its decoded track (about 90 MB for
// four minutes), and a disconnected source never ends: every track played stayed in memory until the page was
// reloaded. After some hours nothing more could be loaded. So a stopped source is ended here, in silence.

/** A silent way to the speakers for each audio context: a source ends only while something plays it. */
const sinks = new WeakMap<BaseAudioContext, GainNode>();

function silence(ctx: BaseAudioContext): GainNode {
  let sink = sinks.get(ctx);
  if (!sink) {
    sink = ctx.createGain();
    sink.gain.value = 0;
    sink.connect(ctx.destination);
    sinks.set(ctx, sink);
  }
  return sink;
}

/** A Foundry sound that lets go of its track each time it stops. */
export function createSound(src: string, ctx: AudioContext): FoundrySound {
  const sound = new foundry.audio.Sound(src, { context: ctx });
  let node: AudioScheduledSourceNode | null = null;
  // Told once the source has started: one that never did is not kept, and cannot be stopped.
  sound.addEventListener('play', () => {
    const source = sound.sourceNode;
    // Tracks over ten minutes stream from a media element, which Foundry unloads itself.
    node = source && 'stop' in source ? source as AudioScheduledSourceNode : null;
  });
  // Told after the fade, when Foundry has disconnected the source.
  sound.addEventListener('stop', () => {
    const ended = node;
    node = null;
    if (!ended) return;
    ended.addEventListener('ended', () => ended.disconnect(), { once: true });
    ended.connect(silence(ctx));
    ended.stop();
  });
  return sound;
}
