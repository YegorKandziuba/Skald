// The console: header, the DJ column (decks, layers, buses), the library and the selected-track panel.
// Wide screens show the DJ column and the library side by side; phones switch between them at the bottom.
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import type { Track } from '@skald/shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { Library } from './Library.tsx';
import { Playlists } from './Playlists.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { Setup } from './Setup.tsx';
import { Soundboard } from './Soundboard.tsx';
import { ContextMenuHost } from './ContextMenu.tsx';
import { TrackPanel } from './TrackPanel.tsx';
import { usePref } from './util.ts';
import { useHelp, useHotkeys } from './hotkeys.tsx';
import { Guide } from './Guide.tsx';
import { carriesTracks, droppedTracks } from './dnd.ts';
import { addTracksToPlaylist } from './Playlists.tsx';
import { padInputFor } from './TrackPanel.tsx';
import { useTheme } from './theme.ts';
import { KnobDefs } from './console/controls.tsx';
import { ConsoleHeader, MasterPanel } from './console/Header.tsx';
import { Decks, Layers, Mixer } from './console/Decks.tsx';
import { tr } from './i18n.ts';

/** How long a dragged track hovers over a tab before the tab opens (as in file managers). */
const SPRING_MS = 450;

/** Tracks dropped right on the "Пэды" tab: new pads in the free cells of the open page. */
async function dropOnPads(ids: string[]) {
  const { board, tracks } = useStore.getState();
  const pages = board?.projects.flatMap((p) => p.pages) ?? [];
  let pref: string | null = null;
  try { pref = localStorage.getItem('skald.page'); } catch { /* no storage */ }
  const page = pages.find((g) => String(g.id) === pref) ?? pages[0];
  if (!page) return;
  let added = 0;
  try {
    for (const id of ids) {
      const t = tracks.find((x) => x.id === id);
      if (!t) continue;
      await api.addPad(page.id, padInputFor(t));
      added++;
    }
    useStore.setState({ notice: tr`На странице «${page.name}» новых пэдов: ${added}` });
  } catch (e) {
    useStore.setState({ lastError: (e as Error).message });
  }
}

/** Tracks dropped right on the "Плейлисты" tab: into the playlist that is open there. */
function dropOnPlaylists(ids: string[]) {
  const { playlists } = useStore.getState();
  let pref: string | null = null;
  try { pref = localStorage.getItem('skald.playlist'); } catch { /* no storage */ }
  const p = playlists.find((x) => String(x.id) === pref) ?? playlists[0];
  if (p) void addTracksToPlaylist(p.id, ids);
  else void addTracksToPlaylist('new', ids);
}

/** Errors from the server (a deck is busy, the layer limit…) and short confirmations show up for a few seconds. */
function ErrorToast() {
  const error = useStore((s) => s.lastError);
  const notice = useStore((s) => s.notice);
  useEffect(() => {
    if (!error && !notice) return;
    const t = window.setTimeout(() => useStore.setState({ lastError: null, notice: null }), error ? 4500 : 3000);
    return () => window.clearTimeout(t);
  }, [error, notice]);
  if (error) {
    return (
      <div role="alert" className="fixed left-1/2 top-16 z-[1000] w-[min(92vw,520px)] -translate-x-1/2 rounded-lg border border-err/50 bg-[#2a1716] px-4 py-3 text-sm text-[#f2a8a1] shadow-2xl">
        {error}
      </div>
    );
  }
  if (!notice) return null;
  return (
    <div role="status" className="fixed left-1/2 top-16 z-[1000] w-[min(92vw,520px)] -translate-x-1/2 rounded-lg border border-ok/50 bg-[#15261c] px-4 py-3 text-sm text-[#a9e0bf] shadow-2xl">
      {notice}
    </div>
  );
}

type Screen = 'pads' | 'console' | 'library' | 'playlists';
const SCREENS: [Screen, string][] = [['pads', tr('Пэды')], ['console', tr('Пульт')], ['playlists', tr('Плейлисты')], ['library', tr('Библиотека')]];

export function App() {
  const tracks = useStore((s) => s.tracks);
  const previewId = useStore((s) => s.previewId);
  const setPreview = useStore((s) => s.setPreview);
  const info = useStore((s) => s.info);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Phones show one screen at a time; wide screens keep the DJ column and show pads or the library next to it.
  const [screen, setScreen] = usePref<Screen>('skald.screen', 'pads');
  const right: Screen = screen === 'console' ? 'pads' : screen;
  const help = useHelp();
  const studio = useTheme((s) => s.theme) === 'studio';
  const openSearch = useCallback(() => {
    setScreen('library');
    window.setTimeout(() => document.querySelector<HTMLInputElement>('[data-library-search]')?.focus(), 50);
  }, [setScreen]);
  useHotkeys(openSearch, help.show);
  // Dragging tracks over a tab opens it after a moment; dropping on the tab itself adds them there.
  const spring = useRef<{ id: Screen; timer: number } | null>(null);
  const [springOver, setSpringOver] = useState<Screen | null>(null);
  const clearSpring = () => { if (spring.current) window.clearTimeout(spring.current.timer); spring.current = null; setSpringOver(null); };
  // A drag that ends anywhere (dropped elsewhere, or cancelled) leaves no tab half-open.
  useEffect(() => {
    const end = () => { if (spring.current) window.clearTimeout(spring.current.timer); spring.current = null; setSpringOver(null); };
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => { window.removeEventListener('dragend', end); window.removeEventListener('drop', end); };
  }, []);
  const tabDrag = (id: Screen) => ({
    onDragEnter: (e: DragEvent) => {
      if (!carriesTracks(e)) return;
      e.preventDefault();
      if (spring.current?.id === id) return;
      clearSpring();
      setSpringOver(id);
      spring.current = { id, timer: window.setTimeout(() => { setScreen(id); setSpringOver(null); }, SPRING_MS) };
    },
    onDragOver: (e: DragEvent) => { if (carriesTracks(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDragLeave: () => { if (spring.current?.id === id) clearSpring(); },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      clearSpring();
      const ids = droppedTracks(e);
      if (!ids.length) return;
      if (id === 'pads') void dropOnPads(ids);
      else if (id === 'playlists') dropOnPlaylists(ids);
    },
  });
  const [autoOpened, setAutoOpened] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  // First run: the setup steps. Later, a folder that went missing: the settings, once.
  useEffect(() => {
    if (!info || autoOpened) return;
    if (!info.sourceDirs.length || !info.foundryDataPath) { setSetupOpen(true); setAutoOpened(true); }
    else if (info.problems.length) { setSettingsOpen(true); setAutoOpened(true); }
  }, [info, autoOpened]);

  const current = tracks.find((t) => t.id === previewId) ?? null;

  /** Show a track in the panel, ready to listen from its start point. */
  const select = (t: Track, play = false) => {
    const a = audioRef.current!;
    if (previewId !== t.id) {
      setPreview(t.id);
      a.src = api.mediaUrl(t.id);
      a.currentTime = t.cueStartSec || 0;
    }
    if (play) void a.play().catch(() => { /* not ready yet */ });
  };
  const togglePreview = (t: Track) => {
    const a = audioRef.current!;
    if (previewId === t.id && !a.paused) a.pause();
    else select(t, true);
  };
  const closePanel = () => {
    audioRef.current?.pause();
    setPreview(null);
  };

  return (
    <div className="st-root flex h-full min-w-0 flex-col">
      {studio && <KnobDefs />}
      <ConsoleHeader onSettings={() => setSettingsOpen(true)} onHelp={() => help.show()} />
      {help.open && <Guide onClose={help.hide} start={help.section} />}
      {settingsOpen && <SettingsDialog info={info} onClose={() => setSettingsOpen(false)} onSetup={() => { setSettingsOpen(false); setSetupOpen(true); }} />}
      {setupOpen && <Setup onClose={() => setSetupOpen(false)} onGuide={() => help.show()} />}
      <ErrorToast />
      <ContextMenuHost />
      <div className="st-row3 flex min-h-0 min-w-0 flex-1">
        {/* The decks and the layers scroll; the mixer under them stays in reach. */}
        <aside className={`st-aside min-h-0 w-full min-w-0 flex-col lg:flex lg:w-[min(586px,44vw)] xl:w-[min(680px,40vw)] lg:shrink-0 ${screen === 'console' ? 'flex' : 'hidden'}`}>
          <div className="st-scroll">
            <MasterPanel />
            <Decks />
            <Layers />
          </div>
          <Mixer />
        </aside>
        {/* min-w-0: without it a long track title widens the whole window. */}
        <main className={`min-h-0 w-full min-w-0 flex-1 flex-col lg:flex ${screen !== 'console' ? 'flex' : 'hidden'} ${studio ? 'st-module' : ''}`}>
          {studio && (
            <div className="st-modes st-desk" role="tablist" aria-label={tr('Правая панель')}>
              {SCREENS.filter(([id]) => id !== 'console').map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={right === id} onClick={() => setScreen(id)} {...tabDrag(id)}
                  title={id === 'library' ? undefined : tr('Перетащите сюда трек: вкладка откроется, или отпустите прямо здесь — трек добавится')}
                  className="st-btn st-mode" style={springOver === id ? { ['--d' as string]: 'var(--color-ok)', color: 'var(--color-ok)' } : undefined}>
                  <span className="st-dot" />{label}
                </button>
              ))}
            </div>
          )}
          {!studio && (
            <div className="hidden gap-1 border-b border-line px-3 pt-3 lg:flex" role="tablist" aria-label={tr('Правая панель')}>
              {SCREENS.filter(([id]) => id !== 'console').map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={right === id} onClick={() => setScreen(id)} {...tabDrag(id)}
                  title={id === 'library' ? undefined : tr('Перетащите сюда трек: вкладка откроется, или отпустите прямо здесь — трек добавится')}
                  className={`-mb-px rounded-t-lg border px-4 py-2 text-sm font-semibold transition ${springOver === id ? 'border-ok bg-ok/15 text-ink' : right === id ? 'border-line border-b-bg bg-bg text-ink' : 'border-transparent text-ink-3 hover:text-ink-2'}`}>{label}</button>
              ))}
            </div>
          )}
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${right === 'pads' ? 'flex' : 'hidden'}`}><Soundboard preview={{ previewId, previewing: playing, onPreview: togglePreview }} /></div>
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${right === 'playlists' ? 'flex' : 'hidden'}`}><Playlists previewId={previewId} previewing={playing} onPreview={togglePreview} /></div>
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${right === 'library' ? 'flex' : 'hidden'}`}><Library previewId={previewId} previewing={playing} onOpen={(t) => select(t)} onPreview={togglePreview} /></div>
        </main>
      </div>
      <audio ref={audioRef} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      {current && audioRef.current && <TrackPanel audio={audioRef.current} track={current} playing={playing} onClose={closePanel} />}
      <nav className={`grid grid-cols-4 pb-[env(safe-area-inset-bottom)] lg:hidden ${studio ? 'st-nav' : 'border-t border-line bg-panel'}`} aria-label={tr('Экраны')}>
        {SCREENS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={screen === id} onClick={() => setScreen(id)}
            className={`py-3.5 text-[13px] font-semibold ${screen === id ? 'text-ink' : 'text-ink-3'}`}>{label}</button>
        ))}
      </nav>
    </div>
  );
}
