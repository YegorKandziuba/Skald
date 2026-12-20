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

function run(args: string[], { collectStdout }: { collectStdout?: (chunk: Buffer) => void } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg(), ['-hide_banner', '-nostdin', ...args], { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    if (collectStdout) child.stdout.on('data', collectStdout);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg завершился с кодом ${code}: ${stderr.split('\n').filter(Boolean).slice(-3).join(' | ')}`));
    });
  });
}

/** Pass 1: measure integrated loudness, true peak and LRA. */
async function measure(input: string, t: LoudnessTarget): Promise<Measured | null> {
  const log = await run(['-i', input, '-vn', '-af', `loudnorm=I=${t.targetLufs}:TP=${t.truePeakDb}:LRA=${t.lra}:print_format=json`, '-f', 'null', '-']);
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
export async function measureGain(input: string, t: LoudnessTarget): Promise<{ lufs: number | null; gainDb: number }> {
  const m = await measure(input, t);
  if (!m) return { lufs: null, gainDb: 0 };
  const lufs = Number(m.input_i);
  const gain = Math.min(t.targetLufs - lufs, t.truePeakDb - Number(m.input_tp), 6);
  return { lufs, gainDb: Math.round(Math.max(-30, gain) * 10) / 10 };
}

/**
 * Transcode `input` to OGG/Opus at `output`, normalised to the target loudness.
 * Writes to a temporary file first, so Foundry never sees a half-written track.
 * @returns the measured input loudness in LUFS (null if it could not be measured)
 */
export async function transcodeNormalized(input: string, output: string, t: LoudnessTarget): Promise<number | null> {
  const m = await measure(input, t);
  const filters = m
    ? `loudnorm=I=${t.targetLufs}:TP=${t.truePeakDb}:LRA=${t.lra}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=summary`
    : 'anull';
  const tmp = `${output}.part.ogg`;
  await rm(tmp, { force: true });
  try {
    await run([
      '-y', '-i', input, '-vn', '-map_metadata', '-1',
      '-af', filters, '-ar', '48000',
      '-c:a', 'libopus', '-b:a', `${t.bitrateKbps}k`, '-vbr', 'on', '-application', 'audio',
      '-f', 'ogg', tmp,
    ]);
    await rename(tmp, output);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
  return m ? Number(m.input_i) : null;
}

/**
 * Decode `input` to mono 8 kHz PCM and reduce it to `buckets` peak values in 0..255,
 * enough to draw a waveform for picking a cue point.
 */
/** Loudness outline of a track for waveforms: ~`perSec` values a second (0..255), at most `maxBuckets`. */
export async function computePeaks(input: string, durationSec: number, outputJson: string, perSec = 10, maxBuckets = 4000): Promise<void> {
  const RATE = 8000;
  const buckets = Math.max(200, Math.min(maxBuckets, Math.round(durationSec * perSec)));
  const totalSamples = Math.max(1, Math.round(durationSec * RATE));
  const perBucket = Math.max(1, Math.ceil(totalSamples / buckets));
  const peaks = new Uint8Array(Math.ceil(totalSamples / perBucket) + 1);
  let sampleIndex = 0;
  let leftover: Buffer | null = null;
  await run(['-i', input, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], {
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
