// How hard a theme makes the computer work while music plays. Opens the console in a hidden Chrome, lets it run, and
// reports the main thread's work over 10 s and whether every animation runs on the graphics card.
//
//   npm run perf -- [--url http://127.0.0.1:30100] [theme…]
//
// Start a track on a deck first (in the app, or with the dev server); the numbers mean little with nothing playing.
// Chrome is looked for in the usual places; set CHROME to its path if it is elsewhere. Nothing is changed in the app:
// the browser has a profile of its own, deleted at the end. See docs/themes.md, "Speed".
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const at = args.indexOf('--url');
const url = at >= 0 ? args.splice(at, 2)[1] : 'http://127.0.0.1:30101';
const themes = args.length ? args : ['classic', 'studio', 'fantasy', 'rift'];
const chrome = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!chrome) { console.error('Chrome not found: set CHROME to its path.'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(path.join(tmpdir(), 'skald-perf-'));
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
let target;
for (let i = 0; i < 75 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ }
}
if (!target) { proc.kill(); console.error('Chrome did not start.'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const wait = new Map();
let events = [];
let traced = () => {};
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
  if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
  if (m.method === 'Tracing.tracingComplete') traced();
});
const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const value = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true })).result.result.value;

await cdp('Page.enable');
await cdp('Performance.enable');
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('skald.aside','decks'); localStorage.setItem('skald.screen','pads');" });

let bad = false;
for (const theme of themes) {
  await cdp('Page.navigate', { url: `${url}/?theme=${encodeURIComponent(theme)}` });
  await sleep(4000);
  await value('document.fonts.ready.then(() => 1)');
  const metrics = async () => Object.fromEntries((await cdp('Performance.getMetrics')).result.metrics.map((m) => [m.name, m.value]));
  const a = await metrics();
  await sleep(10_000);
  const b = await metrics();
  const ms = (k) => Math.round((b[k] - a[k]) * 1000);

  events = [];
  const done = new Promise((r) => { traced = r; });
  await cdp('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.animations'] }, transferMode: 'ReportEvents' });
  await sleep(3000);
  await cdp('Tracing.end');
  await done;
  const paints = events.filter((e) => e.name === 'Paint' && e.ph !== 'E').length / 3;
  const failed = new Set(events.filter((e) => e.name === 'Animation' && e.args?.data?.compositeFailed).map((e) => e.args.data.compositeFailed));
  const playing = await value("document.querySelectorAll('[class*=\"is-playing\"]').length");

  const busy = ms('TaskDuration');
  const warn = [];
  if (failed.size) warn.push(`animations that run on the main thread, not the graphics card (Chrome codes ${[...failed].join(', ')}): animate only transform and opacity, and never a value that does not change`);
  if (paints > 6) warn.push(`${paints.toFixed(1)} repaints a second: something is redrawn while music plays`);
  if (busy > 400) warn.push(`main thread busy ${busy} ms of 10 s`);
  if (warn.length) bad = true;
  console.log(`\n${theme}${playing ? '' : ' (nothing is playing: start a track for real numbers)'}`);
  console.log(`  main thread busy ${busy} ms of 10 000 (script ${ms('ScriptDuration')}, style ${ms('RecalcStyleDuration')}, layout ${ms('LayoutDuration')})`);
  console.log(`  ${paints.toFixed(1)} repaints a second, ${failed.size ? 'some' : 'no'} animations off the graphics card`);
  for (const w of warn) console.log(`  ! ${w}`);
  if (!warn.length) console.log('  ok');
}
ws.close();
proc.kill();
await sleep(500);
rmSync(profile, { recursive: true, force: true });
process.exit(bad ? 2 : 0);
