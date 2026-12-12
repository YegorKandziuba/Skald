// Once a day the console asks GitHub whether a newer Skald is out. It can be switched off in the settings;
// nothing else ever leaves the computer.
import { useEffect, useState } from 'react';
import { newerVersion, PROJECT } from '@skald/shared';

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
