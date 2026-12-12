// Looks of the console. Each device keeps its own choice (a phone can stay on another theme than the PC);
// the classic look stays the default. Switching is instant: no reload, nothing goes to the server.
import type { BusId, DeckId } from '@skald/shared';
import { create } from 'zustand';
import dsegUrl from 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Bold.woff2?url';
import { tr } from './i18n.ts';

export type ThemeId = 'classic' | 'studio';

export const THEMES: { id: ThemeId; label: string; hint: string }[] = [
  { id: 'classic', label: tr('Классика'), hint: tr('Спокойный тёмный пульт') },
  { id: 'studio', label: tr('Студия'), hint: tr('Аппаратный пульт: деки с джогами, ручки, фейдеры, силиконовые пэды') },
];

const KEY = 'skald.theme';
/** Browser bar colour on phones, per theme. */
const BAR: Record<ThemeId, string> = { classic: '#0f141a', studio: '#131518' };

function stored(): ThemeId {
  // "?theme=studio" in the address picks a theme and remembers it (screenshots for the README, a link for a phone).
  const asked = new URLSearchParams(location.search).get('theme');
  if (asked === 'studio' || asked === 'classic') {
    try { localStorage.setItem(KEY, asked); } catch { /* private mode */ }
    return asked;
  }
  try { return localStorage.getItem(KEY) === 'studio' ? 'studio' : 'classic'; } catch { return 'classic'; }
}

/** Put the theme on the page: the colour tokens and fonts switch by the data-theme attribute. */
export function applyTheme(theme: ThemeId = stored()) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[theme]);
}

export const useTheme = create<{ theme: ThemeId; setTheme: (t: ThemeId) => void }>((set) => ({
  theme: stored(),
  setTheme: (theme) => {
    try { localStorage.setItem(KEY, theme); } catch { /* private mode: for this visit only */ }
    applyTheme(theme);
    set({ theme });
  },
}));

/** Colours the console draws with, per theme (SVG attributes cannot read CSS variables). */
export interface Palette {
  deck: Record<DeckId, string>;
  /** The part of a waveform not played yet. */
  deckRest: Record<DeckId, string>;
  bus: Record<BusId, string>;
  tone: Record<'ok' | 'warn' | 'err', string>;
}

export const PALETTE: Record<ThemeId, Palette> = {
  classic: {
    deck: { A: '#6e9bd8', B: '#d49a5e' },
    deckRest: { A: '#4a5663', B: '#4a5663' },
    bus: { music: '#c8645a', environment: '#5f9d73', interface: '#cc9a45' },
    tone: { ok: '#4fb37a', warn: '#d6a23c', err: '#d0574d' },
  },
  studio: {
    deck: { A: '#27c4f0', B: '#ff8a2a' },
    deckRest: { A: '#2a5e6f', B: '#6b4c34' },
    bus: { music: '#e5484d', environment: '#2fbf75', interface: '#f0b93a' },
    tone: { ok: '#3ee07c', warn: '#f5c84c', err: '#ff4a3d' },
  },
};

export const usePalette = () => PALETTE[useTheme((s) => s.theme)];
export const useStudio = () => useTheme((s) => s.theme) === 'studio';

// The segment-display face of the Studio clocks. Declared here because CSS cannot point into a package;
// the browser downloads it only when a Studio clock is on screen.
const face = document.createElement('style');
face.textContent = `@font-face{font-family:"DSEG7 Classic";src:url("${dsegUrl}") format("woff2");font-weight:700;font-display:block}`;
document.head.append(face);
