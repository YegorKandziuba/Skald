// FFmpeg pipeline: two-pass EBU R128 loudness normalisation to OGG/Opus, and a peaks array for the cue editor.
import { spawn } from 'node:child_process';
import { rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

let ffmpegBin: string | null = null;

/** The desktop app ships ffmpeg.exe and passes its path in SKALD_FFMPEG; in development ffmpeg-static provides it. */
function ffmpeg(): string {
  if (!ffmpegBin) {
    const req = typeof require === 'function' ? require : createRequire(import.meta.url);
    ffmpegBin = process.env.SKALD_FFMPEG || (req('ffmpeg-static') as string);
  }
  return ffmpegBin;
}

export interface LoudnessTarget {
  targetLufs: number;
  truePeakDb: number;
  lra: number;
  bitrateKbps: number;
}

interface Measured {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

/** The file cannot be read as sound at all (as opposed to a failure while converting it). */
export class UnreadableAudio extends Error {}

interface RunOptions {
  collectStdout?: (chunk: Buffer) => void;
  /** Stops ffmpeg; the promise is rejected once the process is really gone and has let go of its files. */
  signal?: AbortSignal;
}

function run(args: string[], { collectStdout, signal }: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(ffmpeg(), ['-hide_banner', '-nostdin', ...args], { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    if (collectStdout) child.stdout.on('data', collectStdout);
    const stop = () => child.kill();
    signal?.addEventListener('abort', stop, { once: true });
    child.on('error', (err) => { signal?.removeEventListener('abort', stop); reject(err); });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) return reject(signal.reason);
      if (code === 0) return resolve(stderr);
      const message = `ffmpeg завершился с кодом ${code}: ${stderr.split(/\r?\n/).filter(Boolean).slice(-3).join(' | ')}`;
      reject(/Error opening input: (End of file|Invalid data found)/.test(stderr) ? new UnreadableAudio(message) : new Error(message));
    });
  });
}

/**
 * Windows does not let a file be deleted or replaced while another program holds it: an ffmpeg that is just ending, an
 * antivirus looking at the new file. That passes soon, so try again for a few seconds.
 */
async function patiently(what: () => Promise<void>, signal?: AbortSignal): Promise<void> {
  for (let wait = 50; ; wait *= 1.6) {
    try { return await what(); } catch (err) {
      if (wait > 2000 || signal?.aborted || !['EBUSY', 'EPERM', 'EACCES'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/** Pass 1: measure integrated loudness, true peak and LRA. */
async function measure(input: string, t: LoudnessTarget, signal?: AbortSignal): Promise<Measured | null> {
  const log = await run(['-i', input, '-vn', '-af', `loudnorm=I=${t.targetLufs}:TP=${t.truePeakDb}:LRA=${t.lra}:print_format=json`, '-f', 'null', '-'], { signal });
  const start = log.lastIndexOf('{');
  const end = log.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try {
    const m = JSON.parse(log.slice(start, end + 1)) as Measured;
    // Silence or very short clips measure as -inf: normalising them makes no sense.
    if (!Number.isFinite(Number(m.input_i)) || !Number.isFinite(Number(m.input_tp))) return null;
    return m;
  } catch {
    return null;
  }
}

/**
 * A Foundry file played as it is: how much louder or quieter to play it so it sounds as loud as Skald's copies
 * (dB). Only a plain gain: it stays below the true-peak limit (no clipping) and below +6 dB, the most a sound
 * may be raised. 0 if the loudness cannot be measured (silence, a very short sound).
 */
export async function measureGain(input: string, t: LoudnessTarget, signal?: AbortSignal): Promise<{ lufs: number | null; gainDb: number }> {
  const m = await measure(input, t, signal);
  if (!m) return { lufs: null, gainDb: 0 };
  const lufs = Number(m.input_i);
  const gain = Math.min(t.targetLufs - lufs, t.truePeakDb - Number(m.input_tp), 6);
  return { lufs, gainDb: Math.round(Math.max(-30, gain) * 10) / 10 };
}

/**
 * The values loudnorm accepts back as its measured_* and offset options. Outside them ffmpeg refuses to start
 * ("Result too large"): a clipped sound, squashed to the ceiling, measures louder than 0 LUFS.
 */
const LOUDNORM_ACCEPTS: [keyof Measured, number, number][] = [
  ['input_i', -99, 0], ['input_tp', -99, 99], ['input_lra', 0, 99], ['input_thresh', -99, 0], ['target_offset', -99, 99],
];

/** Pass 2's filter: loudnorm with the measurements, or the same plain gain if loudnorm would not take them. */
function normalizeFilter(m: Measured | null, t: LoudnessTarget): string {
  if (!m) return 'anull';
  const accepted = LOUDNORM_ACCEPTS.every(([key, lo, hi]) => {
    const v = Number(m[key]);
    return Number.isFinite(v) && v >= lo && v <= hi;
  });
  if (accepted) {
    return `loudnorm=I=${t.targetLufs}:TP=${t.truePeakDb}:LRA=${t.lra}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=summary`;
  }
  // What linear loudnorm would do: one gain to the target loudness, kept below the true-peak limit.
  const gain = Math.min(t.targetLufs - Number(m.input_i), t.truePeakDb - Number(m.input_tp));
  return `volume=${gain.toFixed(2)}dB`;
}

/**
 * Transcode `input` to OGG/Opus at `output`, normalised to the target loudness.
 * Writes to a temporary file first, so Foundry never sees a half-written track.
 * @returns the measured input loudness in LUFS (null if it could not be measured)
 */
export async function transcodeNormalized(input: string, output: string, t: LoudnessTarget, signal?: AbortSignal): Promise<number | null> {
  const m = await measure(input, t, signal);
  const filters = normalizeFilter(m, t);
  const tmp = `${output}.part.ogg`;
  await patiently(() => rm(tmp, { force: true }), signal);
  try {
    await run([
      '-y', '-i', input, '-vn', '-map_metadata', '-1',
      '-af', filters, '-ar', '48000',
      '-c:a', 'libopus', '-b:a', `${t.bitrateKbps}k`, '-vbr', 'on', '-application', 'audio',
      '-f', 'ogg', tmp,
    ], { signal });
    await patiently(() => rename(tmp, output), signal);
  } catch (err) {
    // What went wrong first is what matters; a temporary file left behind goes with the next attempt.
    await patiently(() => rm(tmp, { force: true })).catch(() => {});
    throw err;
  }
  return m ? Number(m.input_i) : null;
}

/**
 * Decode `input` to mono 8 kHz PCM and reduce it to `buckets` peak values in 0..255,
 * enough to draw a waveform for picking a cue point.
 */
/** Loudness outline of a track for waveforms: ~`perSec` values a second (0..255), at most `maxBuckets`. */
export async function computePeaks(input: string, durationSec: number, outputJson: string, perSec = 10, maxBuckets = 4000, signal?: AbortSignal): Promise<void> {
  const RATE = 8000;
  const buckets = Math.max(200, Math.min(maxBuckets, Math.round(durationSec * perSec)));
  const totalSamples = Math.max(1, Math.round(durationSec * RATE));
  const perBucket = Math.max(1, Math.ceil(totalSamples / buckets));
  const peaks = new Uint8Array(Math.ceil(totalSamples / perBucket) + 1);
  let sampleIndex = 0;
  let leftover: Buffer | null = null;
  await run(['-i', input, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], {
    signal,
    collectStdout: (chunk) => {
      const buf = leftover ? Buffer.concat([leftover, chunk]) : chunk;
      const usable = buf.length - (buf.length % 2);
      leftover = usable < buf.length ? Buffer.from(buf.subarray(usable)) : null;
      for (let i = 0; i < usable; i += 2) {
        const v = Math.min(255, Math.abs(buf.readInt16LE(i)) >> 7);
        const b = Math.floor(sampleIndex / perBucket);
        if (b < peaks.length && v > peaks[b]!) peaks[b] = v;
        sampleIndex++;
      }
    },
  });
  const used = Math.ceil(sampleIndex / perBucket);
  await writeFile(outputJson, JSON.stringify({ rate: RATE / perBucket, peaks: Array.from(peaks.subarray(0, used)) }));
}

/** A square cover thumbnail, sharp at the size it is shown (resampled once, with a good filter). */
export async function makeThumbnail(input: string, output: string, size: number): Promise<void> {
  const part = output.replace(/\.jpg$/, '.part.jpg');
  await run(['-y', '-i', input, '-vf', `scale=${size}:${size}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size}:${size}`, '-frames:v', '1', '-q:v', '3', part]);
  await rename(part, output);
}

/**
 * A short clip of a track for looping a part of a long (streamed) track: `start`..`start + duration` seconds,
 * encoded like the cache copy so it sounds the same.
 */
export async function cutClip(input: string, output: string, start: number, duration: number): Promise<void> {
  const part = output.replace(/\.ogg$/, '.part.ogg');
  await run(['-y', '-ss', start.toFixed(3), '-t', duration.toFixed(3), '-i', input, '-vn', '-c:a', 'libopus', '-b:a', '160k', '-ar', '48000', part]);
  await rename(part, output);
}
