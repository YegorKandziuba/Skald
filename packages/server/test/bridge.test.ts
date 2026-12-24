// The module looks for the app while it is off: every try of the page that fails is a red line in the browser's
// console, so there must be few of them, and still the app has to be found soon after it starts.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';

// Not a literal: the module's code needs the browser's types, which these tests do without.
const BRIDGE = '../../foundry-module/src/bridge.ts';
interface Link { connected: boolean; start(): void }

const g = globalThis as unknown as Record<string, unknown>;
/** The app: on or off, and whether the page and the worker get through to it. */
const app = { on: false, page: true, worker: true };
let tries = 0;
let live: FakeSocket | null = null;
let visible: () => void = () => {};

class FakeSocket {
  static readonly OPEN = 1;
  readyState = 0;
  onopen?: () => void; onclose?: () => void; onmessage?: (e: unknown) => void;
  constructor() {
    tries++;
    queueMicrotask(() => {
      if (app.on && app.page) { this.readyState = 1; live = this; this.onopen?.(); } else { this.readyState = 3; this.onclose?.(); }
    });
  }
  send() {}
}
/** The worker as the page sees it: told an address, it knocks by its own clock. */
class FakeWorker {
  port: { onmessage?: (e: { data: unknown }) => void; postMessage: (url: unknown) => void };
  static made = true;
  constructor() {
    if (!FakeWorker.made) throw new Error('no shared workers');
    let timer: ReturnType<typeof setInterval> | undefined;
    const port: FakeWorker['port'] = {
      postMessage: (url) => {
        clearInterval(timer);
        if (url) timer = setInterval(() => { if (app.on && app.worker) port.onmessage?.({ data: 'up' }); }, 3000);
      },
    };
    this.port = port;
    queueMicrotask(() => port.onmessage?.({ data: 'ready' }));
  }
}

const stored = new Map<string, string>();
/** Time goes by, with everything promised on the way. */
async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 1000) { mock.timers.tick(Math.min(1000, left)); await soon(); }
}
async function start(page = 'localhost') {
  g.location = { hostname: page, origin: `https://${page}` };
  const { Bridge } = await import(BRIDGE) as { Bridge: new (engine: unknown, url: () => string) => Link };
  const bridge = new Bridge({ snapshotNow: () => ({}) }, () => 'ws://localhost:30100/ws');
  bridge.start();
  await soon();
  return bridge;
}
function appOff() { app.on = false; const s = live; live = null; if (s) { s.readyState = 3; s.onclose?.(); } }

beforeEach(() => {
  Object.assign(app, { on: false, page: true, worker: true });
  tries = 0; live = null; FakeWorker.made = true; stored.clear();
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  g.window = globalThis;
  g.isSecureContext = true;
  g.document = { visibilityState: 'visible', addEventListener: (_: string, f: () => void) => { visible = f; } };
  g.localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) };
  g.WebSocket = FakeSocket;
  g.SharedWorker = FakeWorker;
  g.ui = { notifications: { info() {}, warn() {} } };
  g.game = { user: { name: 'GM' }, users: { contents: [] }, world: { title: 'W' }, version: '14', modules: new Map(), i18n: { lang: 'ru' } };
});
afterEach(() => mock.timers.reset());

describe('looking for the app while it is off', () => {
  it('an hour without the app: a few tries of the page, coming back to the tab adds none', async () => {
    const bridge = await start();
    for (let i = 0; i < 60; i++) { await pass(60_000); visible(); await soon(); }
    assert.ok(tries <= 8, `${tries} tries in an hour`);
    assert.equal(bridge.connected, false);
  });

  it('the app starts: found within seconds, by a try that succeeds', async () => {
    const bridge = await start();
    await pass(30 * 60_000);
    const before = tries;
    app.on = true;
    await pass(5000);
    assert.equal(bridge.connected, true);
    assert.equal(tries, before + 1);
  });

  it('the app restarts: no try fails, and it is found again', async () => {
    app.on = true;
    const bridge = await start();
    await pass(20_000);
    assert.equal(tries, 1);
    appOff();
    await pass(12_000);
    assert.equal(tries, 1);
    app.on = true;
    await pass(5000);
    assert.deepEqual([bridge.connected, tries], [true, 2]);
  });

  it('no shared workers: the page tries by itself, ever more seldom, and at once when its tab is opened', async () => {
    FakeWorker.made = false;
    const bridge = await start();
    await pass(60 * 60_000);
    assert.ok(tries > 50 && tries < 70, `${tries} tries in an hour`);
    app.on = true;
    await pass(15_000);
    visible();
    await soon();
    assert.equal(bridge.connected, true);
  });

  it('Foundry on a server: the worker is relied on only after it has reached the app once', async () => {
    const bridge = await start('vtt.example.com');
    await pass(5 * 60_000);
    assert.ok(tries >= 5, 'the page tries: only it can ask the browser for permission');
    app.on = true;
    await pass(65_000);
    assert.equal(bridge.connected, true);
    await pass(5000);
    assert.equal(stored.get('skald.watch'), '1');
    appOff();
    const before = tries;
    await pass(5 * 60_000);
    assert.equal(tries, before);
  });

  it('the browser refuses the worker there: the page goes on trying', async () => {
    app.on = true; app.worker = false;
    const bridge = await start('vtt.example.com');
    await pass(20_000);
    assert.equal(stored.size, 0);
    appOff();
    await pass(60_000);
    app.on = true;
    await pass(65_000);
    assert.equal(bridge.connected, true);
  });

  it('the worker gets through and the page does not: no storm of tries', async () => {
    app.on = true; app.page = false;
    await start();
    await pass(60 * 60_000);
    assert.ok(tries < 90, `${tries} tries in an hour`);
    app.page = true;
    await pass(65_000);
    assert.ok(live);
  });
});
