// Upload mode: Foundry runs elsewhere and the module uploads the tracks; what the server asks for and records.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import Fastify from 'fastify';
import type { UploadItem } from '@skald/shared';
import { eq } from 'drizzle-orm';
import { tracks } from '../src/db/schema.ts';
import { registerGuard } from '../src/http/guard.ts';
import { LibraryRepo } from '../src/library/repo.ts';
import { UploadService } from '../src/upload/service.ts';
import type { Client, Hub } from '../src/ws/hub.ts';
import { addTrack, FakeHub, tempDb, type TestDb } from './helpers.ts';

let t: TestDb;
beforeEach(() => { t = tempDb(); });
afterEach(() => t.close());

/** A hub that also records what was sent to the one Foundry client. */
class UploadHub extends FakeHub {
  toFoundry: { type: string; items?: UploadItem[]; folder?: string }[] = [];
  send(_client: Client, msg: { type: string }) { this.toFoundry.push(msg as never); }
  requested() { return this.toFoundry.filter((m) => m.type === 'upload.request').flatMap((m) => m.items ?? []); }
}

function setup(priority: string[] = []) {
  const cacheDir = path.join(t.dir, 'foundry-upload', 'skald-cache');
  mkdirSync(cacheDir, { recursive: true });
  const repo = new LibraryRepo(t.db, 'skald-cache', true);
  const hub = new UploadHub();
  const svc = new UploadService({ repo, hub: hub as unknown as Hub, folder: 'skald-cache', cacheDir, priority: () => new Set(priority) });
  const client = {} as Client;
  const track = (title: string) => {
    const id = addTrack(t.db, { title });
    writeFileSync(path.join(cacheDir, `${id}.ogg`), 'ogg');
    return id;
  };
  return { repo, hub, svc, client, track, cacheDir };
}

describe('upload mode', () => {
  it('a ready track waits for Foundry and cannot play until it is uploaded', () => {
    const { repo, track } = setup();
    const id = track('Тема');
    const tr = repo.get(id)!;
    assert.equal(tr.cacheStatus, 'uploading');
    assert.equal(tr.foundryPath, null);
  });

  it('a Foundry file played as it is is not uploaded: Foundry plays its own file at once', () => {
    const env = setup();
    const id = addTrack(t.db, { title: 'Лес' });
    t.db.update(tracks).set({ foundrySrc: 'https://assets.forge-vtt.com/abc/forest.ogg', playOriginal: true, cachePath: null }).where(eq(tracks.id, id)).run();
    const own = env.track('Своя');
    assert.deepEqual([env.repo.get(id)!.cacheStatus, env.repo.get(id)!.foundryPath], ['ready', 'https://assets.forge-vtt.com/abc/forest.ogg']);
    env.svc.hello(env.client);
    // Even a file of its id in Foundry's folder does not make it play from there.
    env.svc.storage(env.client, { [`${id}.ogg`]: `skald-cache/${id}.ogg` });
    assert.deepEqual(env.hub.requested().map((i) => i.key), [`t:${own}`]);
    assert.equal(env.repo.get(id)!.foundryPath, 'https://assets.forge-vtt.com/abc/forest.ogg');
    assert.equal(env.svc.status.pending, 1);
  });

  it('asks Foundry what it holds, then uploads only what is missing, playlist tracks first', () => {
    const env = setup();
    const a = env.track('Альфа');
    const b = env.track('Бета');
    const c = env.track('Гамма');
    const svc = new UploadService({ repo: env.repo, hub: env.hub as unknown as Hub, folder: 'skald-cache', cacheDir: env.cacheDir, priority: () => new Set([c]) });
    svc.hello(env.client);
    assert.deepEqual(env.hub.toFoundry[0], { type: 'upload.config', folder: 'skald-cache' });
    assert.equal(env.hub.requested().length, 0, 'nothing before Foundry says what it holds');

    svc.storage(env.client, { [`${a}.ogg`]: `skald-cache/${a}.ogg` });
    assert.equal(env.repo.get(a)!.cacheStatus, 'ready');
    assert.equal(env.repo.get(a)!.foundryPath, `skald-cache/${a}.ogg`);
    const asked = env.hub.requested();
    assert.deepEqual(asked.map((i) => i.key), [`t:${c}`, `t:${b}`]);
    assert.deepEqual(asked[0], { key: `t:${c}`, url: `/media/${c}.ogg`, dir: 'skald-cache', name: `${c}.ogg`, size: 3 });

    svc.uploaded(`t:${c}`, `https://assets.example/skald-cache/${c}.ogg`);
    assert.equal(env.repo.get(c)!.foundryPath, `https://assets.example/skald-cache/${c}.ogg`, 'plays by the path Foundry gave');
    assert.equal(svc.status.pending, 1);
  });

  it('a file that vanished from Foundry is uploaded again; a failing one stops after three tries', () => {
    const env = setup();
    const a = env.track('Альфа');
    env.svc.hello(env.client);
    env.svc.storage(env.client, { [`${a}.ogg`]: `skald-cache/${a}.ogg` });
    env.svc.storage(env.client, {});
    assert.equal(env.repo.get(a)!.cacheStatus, 'uploading');
    for (let i = 0; i < 3; i++) env.svc.failed(`t:${a}`, 'too large');
    assert.equal(env.svc.status.failed, 1);
    assert.equal(env.svc.status.pending, 0);
  });

  it('a loop clip is uploaded on demand and the loop waits for its path', async () => {
    const env = setup();
    mkdirSync(path.join(env.cacheDir, 'loops'), { recursive: true });
    writeFileSync(path.join(env.cacheDir, 'loops', 'x-1-2.ogg'), 'clip');
    env.svc.hello(env.client);
    env.svc.storage(env.client, {});
    const waiting = env.svc.ensureFile('loops/x-1-2.ogg');
    const item = env.hub.requested().find((i) => i.key === 'f:loops/x-1-2.ogg')!;
    assert.deepEqual(item, { key: 'f:loops/x-1-2.ogg', url: '/media/loops/x-1-2.ogg', dir: 'skald-cache/loops', name: 'x-1-2.ogg', size: 4 });
    env.svc.uploaded(item.key, 'skald-cache/loops/x-1-2.ogg');
    assert.equal(await waiting, 'skald-cache/loops/x-1-2.ogg');
  });

  it('without Foundry a clip fails at once, and a Foundry that leaves fails the waiting ones', async () => {
    const env = setup();
    await assert.rejects(env.svc.ensureFile('loops/none.ogg'), /не подключён/);
    mkdirSync(path.join(env.cacheDir, 'loops'), { recursive: true });
    writeFileSync(path.join(env.cacheDir, 'loops', 'y.ogg'), 'clip');
    env.svc.hello(env.client);
    env.svc.storage(env.client, {});
    const waiting = env.svc.ensureFile('loops/y.ogg');
    env.svc.gone(env.client);
    await assert.rejects(waiting, /отключился/);
  });
});

describe('a Foundry on a server may reach the deck', () => {
  it('its page is trusted and may read the files; other sites still may not', async () => {
    const app = Fastify();
    registerGuard(app, () => {}, ['https://vtt.example.com']);
    app.get('/media/x.ogg', async () => 'ogg');
    const ok = await app.inject({ url: '/media/x.ogg', remoteAddress: '127.0.0.1', headers: { origin: 'https://vtt.example.com' } });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers['access-control-allow-origin'], 'https://vtt.example.com');
    const pre = await app.inject({ method: 'OPTIONS', url: '/media/x.ogg', remoteAddress: '127.0.0.1', headers: { origin: 'https://vtt.example.com', 'access-control-request-private-network': 'true' } });
    assert.equal(pre.statusCode, 204);
    assert.equal(pre.headers['access-control-allow-private-network'], 'true');
    const evil = await app.inject({ url: '/media/x.ogg', remoteAddress: '127.0.0.1', headers: { origin: 'https://evil.example' } });
    assert.equal(evil.statusCode, 403);
    await app.close();
  });
});
