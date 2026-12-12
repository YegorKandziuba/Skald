// Keyboard shortcuts for playing live. The list of them is in the guide (key "?").
import { useEffect, useState } from 'react';
import { DECKS, type DeckId } from '@skald/shared';
import { api } from './api.ts';
import { deckPosition, liveDeck, xfadeNow } from '@skald/shared';
import { KEYS_SECTION } from './Guide.tsx';
import { useStore } from './store.ts';

/** Typing in a field, or a window/menu is open: the keys belong to it. */
function busy(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return true;
  // A focused knob or fader takes the arrows for itself.
  if (t?.closest?.('[role="slider"]')) return true;
  return !!document.querySelector('[aria-modal="true"], [role="menu"]');
}

export function useHotkeys(openSearch: () => void, openHelp: (section?: string) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || busy(e)) return;
      const { playback: pb, send, clockSkew, tracks } = useStore.getState();
      const key = e.code;
      // The "/ ?" key by its place on the keyboard: on the Russian layout it types "." and ",".
      if (e.key === '?' || (key === 'Slash' && e.shiftKey)) { e.preventDefault(); openHelp(KEYS_SECTION); return; }
      if (e.key === '/' || key === 'Slash') { e.preventDefault(); openSearch(); return; }
      if (!pb) return;
      const serverNow = Date.now() + clockSkew;
      const x = xfadeNow(pb, serverNow);
      const live: DeckId | null = liveDeck(pb, x) ?? (DECKS.find((d) => pb.decks[d].status !== 'idle') ?? null);
      const handled = () => e.preventDefault();
      switch (key) {
        case 'Space': handled(); send({ type: 'cmd.transition' }); return;
        case 'ArrowLeft': handled(); send({ type: 'cmd.xfade', x: e.shiftKey ? 0 : Math.max(0, Math.round((x - 0.1) * 10) / 10) }); return;
        case 'ArrowRight': handled(); send({ type: 'cmd.xfade', x: e.shiftKey ? 1 : Math.min(1, Math.round((x + 0.1) * 10) / 10) }); return;
        case 'KeyQ': case 'KeyW': {
          handled();
          const d: DeckId = key === 'KeyQ' ? 'A' : 'B';
          send({ type: pb.decks[d].status === 'playing' ? 'cmd.deck.pause' : 'cmd.deck.play', deck: d });
          return;
        }
        case 'KeyV': handled(); send({ type: 'cmd.talk', on: !pb.mix.talk }); return;
        case 'KeyN': handled(); send({ type: 'cmd.queue.next' }); return;
        case 'KeyS': if (e.shiftKey) { handled(); send({ type: 'cmd.fadeOutAll', fadeMs: 2500 }); } return;
        case 'KeyL': {
          if (!live) return;
          handled();
          const v = pb.decks[live];
          if (v.loopRegion) send({ type: 'cmd.deck.loopRegion', deck: live, start: null });
          else { const pos = deckPosition(v, serverNow); send({ type: 'cmd.deck.loopRegion', deck: live, start: pos, end: pos + 8 }); }
          return;
        }
        case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': {
          if (!live) return;
          handled();
          const i = Number(key.slice(-1)) - 1;
          const v = pb.decks[live];
          const track = tracks.find((t) => t.id === v.trackId);
          if (!track) return;
          if (e.shiftKey) {
            const cues = [0, 1, 2, 3].map((k) => (k === i ? Math.round(deckPosition(v, serverNow) * 100) / 100 : track.hotCues[k] ?? null));
            void api.patchTrack(track.id, { hotCues: cues }).catch((err) => useStore.setState({ lastError: (err as Error).message }));
          } else if (track.hotCues[i] != null) {
            send({ type: 'cmd.deck.seek', deck: live, sec: track.hotCues[i]! });
          }
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openSearch, openHelp]);
}

/** Open state of the guide window, and the section it opens at. */
export function useHelp() {
  const [section, setSection] = useState<string | null>(null);
  return { open: section !== null, section: section ?? undefined, show: (at = '') => setSection(at), hide: () => setSection(null) };
}
