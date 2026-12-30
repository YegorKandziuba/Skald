// Looks of the console. Each device keeps its own choice (a phone can stay on another theme than the PC);
// the classic look stays the default. Switching is instant: no reload, nothing goes to the server.
import type { BusId, DeckId, ThemeInfo } from '@skald/shared';
import { useMemo } from 'react';
import { create } from 'zustand';
import { applySkin, fetchSkin, refreshFontStack } from './addons.ts';
import dsegUrl from 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Bold.woff2?url';
import { riftArt } from './console/rifts.ts';
import { tr } from './i18n.ts';

export type ThemeId = 'classic' | 'studio' | 'fantasy' | 'rift';

export const THEMES: { id: ThemeId; label: string; hint: string }[] = [
  { id: 'classic', label: tr('Классика'), hint: tr('Спокойный тёмный пульт') },
  { id: 'studio', label: tr('Студия'), hint: tr('Аппаратный пульт: деки с джогами, ручки, фейдеры, силиконовые пэды') },
  { id: 'fantasy', label: tr('Фэнтези'), hint: tr('Пульт из тёмной и бронзовой кожи с латунью: деки-астролябии, лампы-самоцветы') },
  { id: 'rift', label: tr('Разлом'), hint: tr('Самая тёмная: чёрный камень, в трещинах которого светится музыка') },
];

const KEY = 'skald.theme';
/** Browser bar colour on phones, per theme. */
const BAR: Record<ThemeId, string> = { classic: '#0f141a', studio: '#131518', fantasy: '#140e0b', rift: '#07090b' };
const isTheme = (v: string | null): v is ThemeId => THEMES.some((t) => t.id === v);

function stored(): ThemeId {
  // "?theme=studio" in the address picks a theme and remembers it (screenshots for the README, a link for a phone).
  const asked = new URLSearchParams(location.search).get('theme');
  if (isTheme(asked)) {
    try { localStorage.setItem(KEY, asked); } catch { /* private mode */ }
    return asked;
  }
  try { const v = localStorage.getItem(KEY); return isTheme(v) ? v : 'classic'; } catch { return 'classic'; }
}

// A community theme (a folder of the app, see addons.ts) lies over a built-in one, its base: the base keeps the
// layout and the controls, the community theme brings colours, CSS and fonts. It is asked from the app before the
// first draw; one that is gone leaves the built-in theme chosen before it.
const SKIN_KEY = 'skald.skin';
const skinId = (() => { try { return localStorage.getItem(SKIN_KEY); } catch { return null; } })();
const fetched = skinId ? await fetchSkin(skinId) : null;
if (fetched === null && skinId) { try { localStorage.removeItem(SKIN_KEY); } catch { /* private mode */ } }
const startSkin = fetched && fetched !== 'offline' && !fetched.broken ? fetched : null;

let riftDrawn = false;
/** The Rift's stone and cracks are drawn the first time it is shown: the other themes do not pay for them. */
function drawRift() {
  if (riftDrawn) return;
  riftDrawn = true;
  const sheet = document.createElement('style');
  sheet.textContent = riftArt();
  document.head.append(sheet);
}

/** Put the theme on the page: the colour tokens and fonts switch by the data-theme attribute. */
export function applyTheme(theme: ThemeId = stored(), skin: ThemeInfo | null = startSkin) {
  const base = skin?.base ?? theme;
  document.documentElement.dataset.theme = base;
  applySkin(skin);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', skin?.colors.bg ?? BAR[base]);
  if (base === 'rift') drawRift();
  refreshFontStack();
}

interface ThemeState {
  /** The built-in theme on screen (a community theme's base while one is chosen). */
  theme: ThemeId;
  /** The community theme over it. */
  skin: ThemeInfo | null;
  setTheme: (t: ThemeId) => void;
  setSkin: (s: ThemeInfo) => void;
  /** The community theme in use changed on disk (null: it is gone). */
  skinChanged: (s: ThemeInfo | null) => void;
}

export const useTheme = create<ThemeState>((set, get) => ({
  theme: startSkin?.base ?? stored(),
  skin: startSkin,
  setTheme: (theme) => {
    try { localStorage.setItem(KEY, theme); localStorage.removeItem(SKIN_KEY); } catch { /* private mode: for this visit only */ }
    applyTheme(theme, null);
    set({ theme, skin: null });
  },
  setSkin: (skin) => {
    try { localStorage.setItem(SKIN_KEY, skin.id); } catch { /* private mode: for this visit only */ }
    applyTheme(skin.base, skin);
    set({ theme: skin.base, skin });
  },
  skinChanged: (skin) => {
    if (skin && !skin.broken) get().setSkin(skin);
    else get().setTheme(stored());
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
  // Gem colours on dark leather: sapphire and flame for the decks, ruby, emerald and topaz for the buses.
  fantasy: {
    deck: { A: '#5cc2f2', B: '#f59a3c' },
    deckRest: { A: '#34505f', B: '#5f4630' },
    bus: { music: '#e0505e', environment: '#43c98a', interface: '#e3b04b' },
    tone: { ok: '#4fd08a', warn: '#e9bf55', err: '#f0525e' },
  },
  // What burns in black stone: cold light on deck A, embers on deck B.
  rift: {
    deck: { A: '#2db6ff', B: '#ff7a33' },
    deckRest: { A: '#1f4257', B: '#5a3320' },
    bus: { music: '#ff4d5a', environment: '#38c47c', interface: '#ffc23d' },
    tone: { ok: '#62df8d', warn: '#ffc23d', err: '#ff4a4a' },
  },
};

/** Every theme but the Classic draws the same hardware console (jogs, knobs, faders, pads); only its looks differ. */
export const hardware = (t: ThemeId) => t !== 'classic';

/** The palette of a built-in theme with a community theme's colours over it. */
export function skinPalette(p: Palette, skin: ThemeInfo | null): Palette {
  if (!skin) return p;
  const c = skin.colors;
  return {
    deck: { A: c.deckA ?? p.deck.A, B: c.deckB ?? p.deck.B },
    deckRest: p.deckRest,
    bus: { music: c.music ?? p.bus.music, environment: c.ambience ?? p.bus.environment, interface: c.sfx ?? p.bus.interface },
    tone: { ok: c.ok ?? p.tone.ok, warn: c.warn ?? p.tone.warn, err: c.err ?? p.tone.err },
  };
}

export const usePalette = () => {
  const theme = useTheme((s) => s.theme);
  const skin = useTheme((s) => s.skin);
  return useMemo(() => skinPalette(PALETTE[theme], skin), [theme, skin]);
};
/** The hardware console is on screen (any theme but the Classic). */
export const useStudio = () => hardware(useTheme((s) => s.theme));
export const useFantasy = () => useTheme((s) => s.theme) === 'fantasy';
export const useRift = () => useTheme((s) => s.theme) === 'rift';

// The segment-display face of the Studio clocks. Declared here because CSS cannot point into a package;
// the browser downloads it only when a Studio clock is on screen.
const face = document.createElement('style');
face.textContent = `@font-face{font-family:"DSEG7 Classic";src:url("${dsegUrl}") format("woff2");font-weight:700;font-display:block}`;
document.head.append(face);
