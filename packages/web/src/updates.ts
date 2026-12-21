// Once a day the console asks GitHub whether a newer Skald is out. It can be switched off in the settings;
// nothing else ever leaves the computer.
import { useEffect, useState } from 'react';
import { newerVersion, PROJECT, type ServerInfo } from '@skald/shared';
import { api } from './api.ts';

const OFF_KEY = 'skald.updates';
const CACHE_KEY = 'skald.latestRelease';
const DAY = 24 * 60 * 60 * 1000;

interface Latest { tag: string; url: string; at: number }

export function updatesEnabled(): boolean {
  try { return localStorage.getItem(OFF_KEY) !== 'off'; } catch { return true; }
}

export function setUpdatesEnabled(on: boolean) {
  try {
    if (on) localStorage.removeItem(OFF_KEY);
    else { localStorage.setItem(OFF_KEY, 'off'); localStorage.removeItem(CACHE_KEY); }
  } catch { /* private mode */ }
}

function cached(): Latest | null {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as Latest | null;
    return v && Date.now() - v.at < DAY ? v : null;
  } catch { return null; }
}

/** The newest release when it is newer than `current`, or null. */
export function useNewerRelease(current: string | undefined): { version: string; url: string } | null {
  const [latest, setLatest] = useState<Latest | null>(null);
  useEffect(() => {
    if (!current || !updatesEnabled()) return;
    const hit = cached();
    if (hit) { setLatest(hit); return; }
    const ctrl = new AbortController();
    fetch(`https://api.github.com/repos/${PROJECT.repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() as Promise<{ tag_name?: string; html_url?: string }> : null))
      .then((j) => {
        if (!j?.tag_name || !j.html_url) return;
        const v: Latest = { tag: j.tag_name, url: j.html_url, at: Date.now() };
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(v)); } catch { /* private mode */ }
        setLatest(v);
      })
      .catch(() => { /* offline, or no releases yet */ });
    return () => ctrl.abort();
  }, [current]);
  return latest && current && newerVersion(latest.tag, current) ? { version: latest.tag.replace(/^v/i, ''), url: latest.url } : null;
}

// "The app and the module": the choice is remembered, and the module goes into Foundry once the new version runs.
const WITH_MODULE_KEY = 'skald.updateWithModule';
const MODULE_AFTER_KEY = 'skald.moduleAfterUpdate';
const WEEK = 7 * DAY;

export function updateWithModule(): boolean {
  try { return localStorage.getItem(WITH_MODULE_KEY) !== 'no'; } catch { return true; }
}

export function setUpdateWithModule(on: boolean) {
  try { localStorage.setItem(WITH_MODULE_KEY, on ? 'yes' : 'no'); } catch { /* private mode */ }
}

/** Remember to put the module into Foundry when version `version` starts (the restart clears the page). */
export function moduleAfterUpdate(version: string | null) {
  try {
    if (version) localStorage.setItem(MODULE_AFTER_KEY, JSON.stringify({ version, at: Date.now() }));
    else localStorage.removeItem(MODULE_AFTER_KEY);
  } catch { /* private mode */ }
}

/**
 * After an update with "the app and the module": once the new version answers, its module goes into the Foundry on
 * this computer. Waits while the old version still runs (the installer may be slow); forgets the wish after a week.
 */
function readWish(): { version: string; at: number } | null {
  try {
    const w = JSON.parse(localStorage.getItem(MODULE_AFTER_KEY) ?? 'null') as { version?: unknown; at?: unknown } | null;
    return w && typeof w.version === 'string' && typeof w.at === 'number' ? { version: w.version, at: w.at } : null;
  } catch {
    return null;
  }
}

export function useModuleAfterUpdate(info: ServerInfo | null, done: (version: string) => void, failed: (message: string) => void) {
  useEffect(() => {
    if (!info) return;
    const wish = readWish();
    if (!wish) return;
    if (Date.now() - wish.at > WEEK) { moduleAfterUpdate(null); return; }
    if (newerVersion(wish.version, info.version)) return;
    moduleAfterUpdate(null);
    const m = info.foundryModule;
    if (!m || m.installed === m.bundled) return;
    api.installModule().then((r) => done(r.version), (e: Error) => failed(e.message));
  }, [info, done, failed]);
}
