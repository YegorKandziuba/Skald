// Small rules with big consequences: who may connect, mix settings, source folders, crossfader and ramp maths.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import Fastify from 'fastify';
import { rampValue, xfadeGain } from '@skald/shared';
import { isHomeAddress, isTrustedOrigin, registerGuard } from '../src/http/guard.ts';
import { effectiveRoots } from '../src/library/scanner.ts';
import { cleanMixSettings, DEFAULT_MIX } from '../src/playback/settings.ts';

describe('home network only', () => {
  it('lets this computer and the home Wi-Fi in', () => {
    for (const ip of ['127.0.0.1', '192.168.1.5', '10.0.0.2', '172.16.0.1', '172.31.255.1', '::1', '::ffff:192.168.0.3', 'fd00::1', 'fe80::1'])
      assert.equal(isHomeAddress(ip), true, ip);
  });
  it('keeps the internet and VPNs (Radmin 26.x) out', () => {
    for (const ip of ['26.12.3.4', '8.8.8.8', '172.32.0.1', '100.64.0.1', '2001:db8::1', 'мусор', '', undefined])
      assert.equal(isHomeAddress(ip as string | undefined), false, String(ip));
  });
  it('trusts only local page origins', () => {
    assert.equal(isTrustedOrigin(undefined), true, 'no Origin: not a cross-site page');
    for (const o of ['http://localhost:5173', 'http://127.0.0.1:30100', 'http://192.168.1.10:30000', 'http://[::1]:3000', 'http://deck.localhost'])
      assert.equal(isTrustedOrigin(o), true, o);
    for (const o of ['null', 'https://evil.example', 'http://26.1.2.3:30000', 'http://8.8.8.8', 'не-адрес'])
      assert.equal(isTrustedOrigin(o), false, o);
  });
  it('the guard answers 403 to strangers and lets the home network through', async () => {
    const app = Fastify();
    const log: string[] = [];
    registerGuard(app, (m) => log.push(m));
    app.get('/x', async () => ({ ok: true }));
    const vpn = await app.inject({ url: '/x', remoteAddress: '26.0.0.5' });
    assert.equal(vpn.statusCode, 403);
    const site = await app.inject({ url: '/x', remoteAddress: '127.0.0.1', headers: { origin: 'https://evil.example' } });
    assert.equal(site.statusCode, 403);
    const phone = await app.inject({ url: '/x', remoteAddress: '192.168.0.23', headers: { origin: 'http://192.168.0.10:30100' } });
    assert.equal(phone.statusCode, 200);
    assert.equal(log.length, 2);
    await app.close();
  });
});

describe('mix settings', () => {
  it('keeps valid values and drops the rest', () => {
    const s = cleanMixSettings({ preset: 'nope' as never, autoMixMs: 5000, duckDepth: 5, loopSmoothMs: -10, impactDelayMs: Number.NaN, talkDepth: 0 });
    assert.equal(s.preset, DEFAULT_MIX.preset);
    assert.equal(s.autoMixMs, DEFAULT_MIX.autoMixMs, 'only 2/4/6/8 seconds');
    assert.equal(s.duckDepth, 0.9);
    assert.equal(s.loopSmoothMs, 0);
    assert.equal(s.impactDelayMs, DEFAULT_MIX.impactDelayMs);
    assert.equal(s.talkDepth, 0.1);
    assert.equal(cleanMixSettings({ preset: 'filter_wash', autoMixMs: 8000 }).autoMixMs, 8000);
  });
});

describe('source folders', () => {
  it('a folder inside another is not scanned twice; a sibling with a similar name is kept', () => {
    const music = path.resolve('music');
    const roots = effectiveRoots([music, path.join(music, 'Sub'), path.resolve('music2'), `${music}${path.sep}`, music.toUpperCase()]);
    assert.ok(roots.some((r) => r.toLowerCase() === music.toLowerCase()));
    assert.ok(roots.includes(path.resolve('music2')));
    assert.ok(!roots.some((r) => r.endsWith(`${path.sep}Sub`)));
  });
});

describe('crossfader and ramps', () => {
  it('equal power: the sum of both decks\' power stays 1', () => {
    for (const x of [0, 0.1, 0.3, 0.5, 0.77, 1]) {
      const p = xfadeGain('A', x) ** 2 + xfadeGain('B', x) ** 2;
      assert.ok(Math.abs(p - 1) < 1e-9, `x=${x}`);
    }
    assert.equal(xfadeGain('A', 0), 1);
    assert.equal(xfadeGain('B', -3), 0);
    assert.equal(xfadeGain('B', 7), 1);
  });
  it('ramps hold before the start, finish on time, and filters move on a log scale', () => {
    const r = { from: 0, to: 1, ms: 1000 };
    assert.equal(rampValue('xfade', r, 100, 50), 0);
    assert.equal(rampValue('xfade', r, 100, 600), 0.5);
    assert.equal(rampValue('xfade', r, 100, 5000), 1);
    assert.equal(rampValue('xfade', { from: 0, to: 1, ms: 0 }, 100, 100), 1);
    const mid = rampValue('filterA', { from: 20000, to: 300, ms: 1000 }, 0, 500);
    assert.ok(Math.abs(mid - Math.sqrt(20000 * 300)) < 1e-6);
  });
});

describe('first run: finding Foundry', () => {
  it('reads the Data folder from Foundry\'s own options.json, else its default place', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
    const os = await import('node:os');
    const { detectFoundryData, moduleVersion } = await import('../src/http/setup.ts');
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'skald-setup-'));
    try {
      const userData = path.join(tmp, 'Мои игры', 'FoundryVTT');
      mkdirSync(path.join(userData, 'Data', 'modules', 'skald'), { recursive: true });
      writeFileSync(path.join(userData, 'Data', 'modules', 'skald', 'module.json'), JSON.stringify({ version: '0.10.0' }));
      const config = path.join(tmp, 'Local', 'FoundryVTT', 'Config', 'options.json');
      mkdirSync(path.dirname(config), { recursive: true });
      writeFileSync(config, JSON.stringify({ dataPath: userData.split(path.sep).join('/') }));
      const found = detectFoundryData([config]);
      assert.equal(path.resolve(found!.path), path.resolve(userData, 'Data'));
      assert.equal(moduleVersion(found!.path), '0.10.0');

      // No options.json: Foundry's default place next to it.
      rmSync(config);
      mkdirSync(path.join(tmp, 'Local', 'FoundryVTT', 'Data', 'worlds'), { recursive: true });
      assert.equal(detectFoundryData([config])?.from, 'default');
      assert.equal(detectFoundryData([path.join(tmp, 'nowhere', 'Config', 'options.json')]), null);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('versions', () => {
  it('compares dotted versions numerically, with or without a leading v', async () => {
    const { newerVersion } = await import('@skald/shared');
    assert.equal(newerVersion('v0.13.1', '0.13.0'), true);
    assert.equal(newerVersion('0.10.0', '0.9.9'), true, '10 is more than 9, not less');
    assert.equal(newerVersion('0.16.1', '0.16.1-test.1'), true, 'the release is newer than its test build');
    assert.equal(newerVersion('0.16.1-test.1', '0.16.0'), true);
    assert.equal(newerVersion('0.16.0', '0.16.1-test.1'), false);
    assert.equal(newerVersion('0.16.1-test.10', '0.16.1-test.9'), true);
    assert.equal(newerVersion('v1.0.0', '0.13.0'), true);
    assert.equal(newerVersion('0.13.0', '0.13.0'), false);
    assert.equal(newerVersion('0.12.9', '0.13.0'), false);
  });
});

describe('file name case on each system', () => {
  it('Windows and macOS ignore letter case, Linux does not', async () => {
    const { pathKey } = await import('../src/library/paths.ts');
    assert.equal(pathKey('/Music/Track.mp3', true), '/music/track.mp3');
    assert.equal(pathKey('/Music/Track.mp3', false), '/Music/Track.mp3');
    const music = path.resolve('Music');
    const lower = path.resolve('music');
    // Linux: "Music" and "music" are two folders, both scanned; Windows: one folder, inside another counts once.
    assert.equal(effectiveRoots([music, path.join(lower, 'Sub')], false).length, 2);
    assert.equal(effectiveRoots([music, path.join(lower, 'Sub')], true).length, 1);
  });
});
