import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App.tsx';
import { connect } from './store.ts';
import { applyTheme } from './theme.ts';
import { applyRuneArt } from './console/runes.ts';

applyTheme();
applyRuneArt();

// Before the rename the console kept its preferences under "audio-deck.*": carry them over once.
try {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('audio-deck.')) {
      const next = `skald.${key.slice('audio-deck.'.length)}`;
      if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key)!);
    }
  }
} catch { /* no storage */ }

connect();

// Installable app on the phone. Browsers allow service workers only on https or localhost
// (on a home network over plain http the console still works, just without installing).
if ('serviceWorker' in navigator && window.isSecureContext && !import.meta.env.DEV && !('desktop' in window)) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => { /* optional */ }); });
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
