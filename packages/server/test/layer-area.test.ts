// The part of a track an ambience layer repeats: joined without a hole, played by short tracks as a loop inside the
// file and by long ones from a copy of that part, for one track only and only when the game master asks for it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { layerArea, layerSeam, type AudioCommand, type LoopArea } from '@skald/shared';
import type { AppConfig } from '../src/config.ts';
import { tracks } from '../src/db/schema.ts';
import { registerMaintenanceRoutes } from '../src/http/maintenance.ts';
import { LayerCopies, layerCopyName, layerCopyOf, type CopyUploads } from '../src/library/layer-copies.ts';
import { cutLayer, seamPreview } from '../src/media/ffmpeg.ts';
import { UploadService } from '../src/upload/service.ts';
import type { Client, Hub } from '../src/ws/hub.ts';
import { addTrack, CACHE, playbackFor, tempDb, type TestDb } from './helpers.ts';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
const RATE = 8000;
let samples = '';
/** Thirty seconds of rain: silent for two, rising for one; the same backwards at the end. */
let rain = '';

const pcm = (file: string): Int16Array => {
  const raw = execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  return new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
};
/** The quietest tenth of a second around the place where the file starts over, against its middle (1: as loud). */
const seamLevel = (d: Int16Array) => {
  const rms = (from: number, n: number) => { let s = 0; for (let i = 0; i < n; i++) s += d[(from + i + d.length) % d.length]! ** 2; return Math.sqrt(s / n); };
  const w = RATE / 10;
  let low = Infinity;
  for (let k = -30; k < 30; k++) low = Math.min(low, rms(k * w, w));
  return low / rms(d.length >> 1, RATE * 4);
};

before(() => {
  samples = mkdtempSync(path.join(os.tmpdir(), 'skald-layer-'));
  rain = path.join(samples, 'Дождь.ogg');
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anoisesrc=d=26:c=pink:r=48000:a=0.4:seed=7', '-af', 'afade=t=in:d=1,afade=t=out:st=25:d=1,adelay=2000,apad=pad_dur=2', '-c:a', 'libopus', rain]);
});
after(() => rmSync(samples, { recursive: true, force: true }));

describe('the part itself', () => {
  it('counts only for a looping ambience layer, and never beyond the end of the file', () => {
    const t = { kind: 'ambience', playback: 'loop', durationSec: 60, loopArea: { start: 5, end: 50 } } as const;
    assert.deepEqual(layerArea(t), { start: 5, end: 50 });
    assert.equal(layerArea({ ...t, kind: 'music' }), null);
    assert.equal(layerArea({ ...t, playback: 'shot' }), null);
    assert.equal(layerArea({ ...t, loopArea: null }), null);
    // The file was replaced by a shorter one.
    assert.deepEqual(layerArea({ ...t, durationSec: 30 }), { start: 5, end: 30 });
    assert.equal(layerArea({ ...t, durationSec: 5.5 }), null);
  });

  it('makes the seam of what follows the part, or of what precedes it when too little follows', () => {
    assert.deepEqual(layerSeam({ start: 5, end: 50 }, 60), { sec: 1.5, from: 'after' });
    assert.deepEqual(layerSeam({ start: 5, end: 60 }, 60), { sec: 1.5, from: 'before' });
    assert.equal(layerSeam({ start: 5, end: 6.5 }, 60).sec, 0.5);
    assert.equal(layerSeam({ start: 0, end: 60 }, 60).sec, 0);
    const little = layerSeam({ start: 0.5, end: 59.2 }, 60);
    assert.ok(little.from === 'after' && Math.abs(little.sec - 0.78) < 1e-9);
  });

  it('becomes a file exactly as long as the part, without a hole where it starts over', async () => {
    assert.ok(seamLevel(pcm(rain)) < 0.01, 'the whole file falls silent at its ends');
    const cases: [string, LoopArea][] = [['after', { start: 4, end: 25 }], ['before', { start: 6, end: 26.9 }]];
    for (const [name, area] of cases) {
      const out = path.join(samples, `${name}.ogg`);
      // Pretending the file ends with the part leaves nothing after it to blend with.
      await cutLayer(rain, out, area, name === 'before' ? area.end : 30);
      const d = pcm(out);
      assert.ok(Math.abs(d.length / RATE - (area.end - area.start)) < 0.002, `${name}: ${d.length / RATE} s`);
      assert.ok(seamLevel(d) > 0.6, `${name}: the seam is at ${seamLevel(d).toFixed(2)} of the usual level`);
      assert.ok(!existsSync(out.replace('.ogg', '.part.ogg')));
    }
  });

  it('can be heard at its seam before it is saved', async () => {
    const file = path.join(samples, 'seam.ogg');
    writeFileSync(file, await seamPreview(rain, { start: 4, end: 25 }, 30));
    // Four seconds before, the blend, four seconds after.
    assert.ok(Math.abs(pcm(file).length / RATE - 9.5) < 0.05);
    writeFileSync(file, await seamPreview(rain, { start: 0, end: 30 }, 30));
    assert.ok(Math.abs(pcm(file).length / RATE - 8) < 0.05);
  });
});

let t: TestDb;
let env: ReturnType<typeof playbackFor>;
beforeEach(() => { t = tempDb(); env = playbackFor(t.db); });
afterEach(() => { env.playback.hardStop(); t.close(); });

type Play = Extract<AudioCommand, { op: 'play' }>;
const plays = () => env.hub.audio().filter((c): c is Play => c.op === 'play');
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.2, `${a} is not about ${b}`);

describe('a layer that repeats a part', () => {
  it('plays the whole file until a part is set, then only the part, and moves over while it sounds', () => {
    const id = addTrack(t.db, { kind: 'ambience', duration: 120 });
    const other = addTrack(t.db, { kind: 'ambience', duration: 120 });
    env.playback.play({ trackId: id, volume: 0.5 });
    env.playback.play({ trackId: other });
    assert.deepEqual([plays()[0]!.loopStart, plays()[0]!.offset], [undefined, 0]);
    env.hub.clear();

    env.repo.patch(id, { loopArea: { start: 10, end: 100 } });
    env.playback.relayer(id);
    assert.deepEqual(env.hub.ops(), ['stop', 'play'], 'only this track’s layer');
    const [p] = plays();
    assert.deepEqual([p!.loopStart, p!.loopEnd, p!.loopSmoothMs, p!.offset, p!.volume, p!.duration], [10, 100, 1500, 10, 0.5, 120]);
    assert.equal(env.playback.view().playing.length, 2);
    // Nothing changed: nothing is started anew.
    env.hub.clear();
    env.playback.relayer(id);
    assert.deepEqual(env.hub.ops(), []);

    env.repo.patch(id, { loopArea: null });
    env.playback.relayer(id);
    assert.deepEqual([plays()[0]!.loopStart, Math.round(plays()[0]!.offset)], [undefined, 10]);
  });

  it('keeps its room, its listeners and its start point, and works in an ambience scene', () => {
    const id = addTrack(t.db, { kind: 'ambience', duration: 120 });
    env.repo.patch(id, { loopArea: { start: 10, end: 100 }, cueStartSec: 40 });
    const room = env.playback.createRoom('Видение', 'replace', ['u1']);
    env.playback.play({ trackId: id, room });
    env.playback.play({ trackId: id, to: ['u2'] });
    assert.deepEqual(plays().map((p) => [p.offset, p.loopStart, p.room, p.to]), [[40, 10, room, undefined], [40, 10, undefined, ['u2']]]);
    env.hub.clear();
    env.repo.patch(id, { loopArea: { start: 20, end: 60 } });
    env.playback.relayer(id);
    assert.deepEqual(plays().map((p) => [Math.round(p.offset), p.loopStart, p.room, p.to]), [[40, 20, room, undefined], [40, 20, undefined, ['u2']]]);
    env.hub.clear();
    env.playback.applyScene([{ trackId: id, volume: 0.7 }]);
    assert.deepEqual([plays()[0]!.loopStart, plays()[0]!.loopEnd], [20, 60]);
  });

  it('a long track plays whole until the copy of its part is there, then from the copy; a restarted server knows it', () => {
    const id = addTrack(t.db, { id: 'ab12cd', kind: 'ambience', duration: 3600 });
    env.repo.patch(id, { loopArea: { start: 30, end: 3500 } });
    env.playback.play({ trackId: id });
    assert.deepEqual([plays()[0]!.src, plays()[0]!.loopStart, plays()[0]!.duration], [`${CACHE}/${id}.ogg`, undefined, 3600]);
    env.hub.clear();

    const copy = `${CACHE}/${id}-layer-30000-3500000-1.ogg`;
    env.playback.layerCopy = () => copy;
    env.playback.relayer(id);
    const [p] = plays();
    assert.deepEqual([p!.src, p!.loop, p!.loopStart, p!.duration, p!.offset], [copy, true, undefined, 3470, 0]);
    assert.ok(env.playback.plays(copy));

    // The part is moved: the old copy plays on while the new one is made, not the whole file.
    env.hub.clear();
    env.repo.patch(id, { loopArea: { start: 20, end: 3500 } });
    env.playback.layerCopy = () => null;
    env.playback.relayer(id);
    assert.deepEqual(env.hub.ops(), []);
    env.playback.layerCopy = () => `${CACHE}/${id}-layer-20000-3500000-1.ogg`;
    env.playback.relayer(id);
    near(plays()[0]!.offset, 10);

    const again = playbackFor(t.db);
    assert.ok(again.playback.adopt(env.playback.snapshot()));
    assert.deepEqual(again.playback.view().playing.map((x) => x.trackId), [id]);
    again.playback.hardStop();
  });
});

describe('copies of the parts of long tracks', () => {
  const cacheDir = () => path.join(t.dir, CACHE);
  const wait = async (ok: () => boolean) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(ok(), 'timed out'); };
  /** The file is the thirty seconds of rain; the library believes it is an hour long, as only long ones need a copy. */
  const longTrack = (id: string, area: LoopArea | null) => {
    addTrack(t.db, { id, kind: 'ambience', duration: 3600 });
    t.db.update(tracks).set({ cachePath: rain, cachedFromMtimeMs: 77, loopArea: area }).where(eq(tracks.id, id)).run();
  };
  const copiesFor = (uploads: CopyUploads | null = null, inUse: (src: string) => boolean = () => false) => {
    mkdirSync(cacheDir(), { recursive: true });
    const changes: [string, boolean][] = [];
    const copies = new LayerCopies({ repo: env.repo, cacheDir: cacheDir(), cacheFolder: CACHE, uploads, inUse, onChange: (id, ready) => changes.push([id, ready]) });
    return { copies, changes };
  };

  it('are made when asked for, replace the one before, and are not made for the rest', async () => {
    longTrack('aa11', { start: 4, end: 20 });
    longTrack('bb22', null);
    addTrack(t.db, { id: 'cc33', kind: 'ambience', duration: 200 });
    env.repo.patch('cc33', { loopArea: { start: 4, end: 20 } });
    const { copies, changes } = copiesFor();
    assert.equal(env.repo.get('aa11')!.loopCopy, 'making');
    assert.deepEqual([env.repo.get('bb22')!.loopCopy, env.repo.get('cc33')!.loopCopy], [null, null]);
    copies.sync();
    await wait(() => changes.length === 1);
    const first = layerCopyName(env.repo.row('aa11')!)!;
    assert.deepEqual([changes, readdirSync(cacheDir())], [[['aa11', true]], [first]]);
    assert.deepEqual([copies.src('aa11'), env.repo.get('aa11')!.loopCopy], [`${CACHE}/${first}`, 'ready']);
    assert.deepEqual(layerCopyOf(`https://assets.forge-vtt.com/x/${first}?1`), { trackId: 'aa11', start: 4 });
    assert.equal(layerCopyOf(`${CACHE}/aa11.ogg`), null);

    env.repo.patch('aa11', { loopArea: { start: 5, end: 20 } });
    copies.sync('aa11');
    await wait(() => changes.length === 2);
    assert.deepEqual(readdirSync(cacheDir()), [layerCopyName(env.repo.row('aa11')!)]);
    await copies.stop();
  });

  it('one that sounds is not deleted under the players; one that fails is told of and tried again on request', async () => {
    longTrack('aa11', { start: 4, end: 20 });
    const { copies, changes } = copiesFor(null, () => true);
    copies.sync('aa11');
    await wait(() => changes.length === 1);
    env.repo.patch('aa11', { loopArea: { start: 5, end: 20 } });
    t.db.update(tracks).set({ cachePath: path.join(samples, 'нет такого.ogg') }).where(eq(tracks.id, 'aa11')).run();
    copies.sync('aa11');
    await wait(() => changes.length === 2);
    assert.deepEqual([changes[1], env.repo.get('aa11')!.loopCopy, readdirSync(cacheDir()).length], [['aa11', false], 'error', 1]);
    copies.sync();
    t.db.update(tracks).set({ cachePath: rain }).where(eq(tracks.id, 'aa11')).run();
    copies.sync('aa11');
    await wait(() => changes.length === 3);
    assert.deepEqual([changes[2], readdirSync(cacheDir()).length], [['aa11', true], 2]);
    await copies.stop();
  });

  it('go to a Foundry on a server before they play, once', async () => {
    longTrack('aa11', { start: 4, end: 20 });
    mkdirSync(cacheDir(), { recursive: true });
    const sent: { key: string; dir: string; name: string }[] = [];
    const hub = { broadcast() {}, send(_c: Client, m: { type: string; items?: typeof sent }) { if (m.type === 'upload.request') sent.push(...m.items!); } };
    const svc = new UploadService({ repo: env.repo, hub: hub as unknown as Hub, folder: CACHE, cacheDir: cacheDir(), priority: () => new Set() });
    const { copies, changes } = copiesFor(svc);
    copies.sync();
    await wait(() => changes.length === 1);
    assert.deepEqual([changes[0], env.repo.get('aa11')!.loopCopy, copies.src('aa11')], [['aa11', false], 'making', null], 'made, but Foundry is not there');

    const client = {} as Client;
    svc.hello(client);
    svc.storage(client, { 'aa11.ogg': 'files/aa11.ogg' });
    copies.retry();
    await wait(() => sent.length === 1);
    const name = layerCopyName(env.repo.row('aa11')!)!;
    assert.deepEqual([sent[0]!.key, sent[0]!.dir, sent[0]!.name], [`f:${name}`, CACHE, name]);
    svc.uploaded(sent[0]!.key, `files/${name}`);
    await wait(() => changes.length === 2);
    assert.deepEqual([changes[1], copies.src('aa11')], [['aa11', true], `files/${name}`]);

    // Foundry connects again and has the file: it is not sent once more.
    svc.storage(client, { 'aa11.ogg': 'files/aa11.ogg', [name]: `files/${name}` });
    copies.retry();
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual([sent.length, copies.src('aa11')], [1, `files/${name}`]);
    await copies.stop();
  });

  it('"Clean" keeps the ones in use and deletes the ones of parts no longer set; a backup holds the part', async () => {
    longTrack('aa11', { start: 4, end: 20 });
    mkdirSync(cacheDir(), { recursive: true });
    const wanted = layerCopyName(env.repo.row('aa11')!)!;
    for (const f of ['aa11.ogg', wanted, 'aa11-layer-1000-9000-1.ogg']) writeFileSync(path.join(cacheDir(), f), 'ogg');
    const app = Fastify();
    const none = { list: () => [], folders: () => [], export: () => ({}) };
    let restored = 0;
    registerMaintenanceRoutes(app, {
      db: t.db, repo: env.repo, hub: env.hub as unknown as Hub, cfg: { cacheDir: cacheDir(), dataDirAbs: t.dir } as AppConfig,
      board: none as never, playlists: none as never, scanner: {} as never, onRestored: () => { restored++; },
    });
    await app.inject({ method: 'POST', url: '/api/maintenance/clean-cache', payload: {} });
    assert.deepEqual(readdirSync(cacheDir()).sort(), ['aa11.ogg', wanted].sort());

    const backup = (await app.inject('/api/library/export')).json();
    env.repo.patch('aa11', { loopArea: null });
    const res = await app.inject({ method: 'POST', url: '/api/library/import', payload: { ...backup, board: undefined } });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual([env.repo.get('aa11')!.loopArea, restored], [{ start: 4, end: 20 }, 1]);
    // A backup made before parts could be set leaves them alone.
    const { loopArea: _none, ...old } = backup.tracks[0];
    await app.inject({ method: 'POST', url: '/api/library/import', payload: { ...backup, board: undefined, tracks: [old] } });
    assert.deepEqual(env.repo.get('aa11')!.loopArea, { start: 4, end: 20 });
    await app.close();
  });
});
