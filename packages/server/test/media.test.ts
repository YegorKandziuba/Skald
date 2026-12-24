// ffmpeg for real, on whatever system the tests run (Windows here, Linux in GitHub Actions): a generated tone is
// normalized to Opus, its waveform drawn, a loop clip cut and a cover thumbnail made.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseFile } from 'music-metadata';
import { computePeaks, cutClip, makeThumbnail, transcodeNormalized } from '../src/media/ffmpeg.ts';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
let dir = '';
let source = '';

before(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'skald-media-'));
  source = path.join(dir, 'Тема таверны.wav');
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=6', '-ac', '2', source]);
});
after(() => rmSync(dir, { recursive: true, force: true }));

describe('ffmpeg on this system', () => {
  it('normalizes a track to Opus at the target loudness', async () => {
    const out = path.join(dir, 'track.ogg');
    const lufs = await transcodeNormalized(source, out, { bitrateKbps: 128, targetLufs: -14, truePeakDb: -1.5, lra: 11 });
    assert.ok(existsSync(out) && statSync(out).size > 1000);
    const meta = await parseFile(out, { duration: true });
    assert.equal(meta.format.codec, 'Opus');
    assert.ok(Math.abs((meta.format.duration ?? 0) - 6) < 0.3);
    assert.ok(lufs === null || Number.isFinite(lufs));
  });

  it('normalizes a clipped sound louder than 0 LUFS, which loudnorm refuses to take back', async () => {
    const loud = path.join(dir, 'Взрыв.wav');
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'aevalsrc=if(lt(mod(t*3000\\,1)\\,0.5)\\,1\\,-1):d=2', loud]);
    const out = path.join(dir, 'loud.ogg');
    const lufs = await transcodeNormalized(loud, out, { bitrateKbps: 128, targetLufs: -14, truePeakDb: -1.5, lra: 11 });
    assert.ok(lufs !== null && lufs > 0, `measured ${lufs} LUFS`);
    assert.ok(existsSync(out) && statSync(out).size > 1000);
    const log = spawnSync(ffmpeg, ['-hide_banner', '-nostdin', '-i', out, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const result = Number(/I:\s+(-?[\d.]+) LUFS\s*\n\s*Threshold/.exec(log.slice(log.lastIndexOf('Summary:')))?.[1]);
    assert.ok(Math.abs(result + 14) < 1.5, `normalized to ${result} LUFS`);
  });

  it('waits for a temporary file that another ffmpeg still writes (Windows does not let it be deleted)', async () => {
    const out = path.join(dir, 'busy.ogg');
    // An ffmpeg left from before a restart: it holds the file for about a second and a half.
    const other = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-re', '-f', 'lavfi', '-i', 'sine=frequency=200:duration=1.5', '-c:a', 'libopus', '-f', 'ogg', `${out}.part.ogg`]);
    const ended = new Promise((done) => other.on('close', done));
    for (let i = 0; i < 100 && !existsSync(`${out}.part.ogg`); i++) await new Promise((r) => setTimeout(r, 20));
    await transcodeNormalized(source, out, { bitrateKbps: 128, targetLufs: -14, truePeakDb: -1.5, lra: 11 });
    await ended;
    const meta = await parseFile(out, { duration: true });
    assert.ok(Math.abs((meta.format.duration ?? 0) - 6) < 0.3);
    assert.ok(!existsSync(`${out}.part.ogg`));
  });

  it('draws the waveform and cuts a loop clip', async () => {
    const track = path.join(dir, 'track.ogg');
    const peaks = path.join(dir, 'peaks.json');
    await computePeaks(track, 6, peaks);
    const data = JSON.parse(readFileSync(peaks, 'utf8')) as { peaks?: number[] } | number[];
    const values = Array.isArray(data) ? data : data.peaks ?? [];
    assert.ok(values.length > 10, 'peaks were computed');
    mkdirSync(path.join(dir, 'loops'), { recursive: true });
    const clip = path.join(dir, 'loops', 'clip.ogg');
    await cutClip(track, clip, 1, 2.5);
    const meta = await parseFile(clip, { duration: true });
    assert.ok(Math.abs((meta.format.duration ?? 0) - 2.5) < 0.3);
  });

  it('makes a cover thumbnail', async () => {
    const cover = path.join(dir, 'cover.png');
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x6e9bd8:s=600x600', '-frames:v', '1', cover]);
    const thumb = path.join(dir, 'thumb.jpg');
    await makeThumbnail(cover, thumb, 192);
    assert.ok(existsSync(thumb) && statSync(thumb).size > 100);
  });
});
