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
import { TagPickerHost } from './tags.tsx';
import { TrackInfo } from './TrackInfo.tsx';
import { TrackPanel } from './TrackPanel.tsx';
import { useMedia, usePref } from './util.ts';
import { useHelp, useHotkeys } from './hotkeys.tsx';
import { Guide } from './Guide.tsx';
import { UpdateDialog } from './UpdateDialog.tsx';
import { useModuleAfterUpdate } from './updates.ts';
import { carriesPad, carriesPlaylist, carriesTracks, droppedTracks } from './dnd.ts';
import { addTracksToPlaylist } from './Playlists.tsx';
import { padInputFor } from './TrackPanel.tsx';
import { useStudio } from './theme.ts';
import { KnobDefs } from './console/controls.tsx';
import { ConsoleHeader, MasterPanel } from './console/Header.tsx';
import { Decks, Layers, Mixer } from './console/Decks.tsx';
import { Rooms } from './console/Rooms.tsx';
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
  const undo = useStore((s) => (s.undo && s.undo.notice === s.notice ? s.undo : null));
  useEffect(() => {
    if (!error && !notice) return;
    const t = window.setTimeout(() => useStore.setState({ lastError: null, notice: null, undo: null }), error ? 4500 : undo ? 9000 : 3000);
    return () => window.clearTimeout(t);
  }, [error, notice, undo]);
  if (error) {
    return (
      <div role="alert" className="fixed left-1/2 top-16 z-[1000] w-[min(92vw,520px)] -translate-x-1/2 rounded-lg border border-err/50 bg-[#2a1716] px-4 py-3 text-sm text-[#f2a8a1] shadow-2xl">
        {error}
      </div>
    );
  }
  if (!notice) return null;
  return (
    <div role="status" className="fixed left-1/2 top-16 z-[1000] flex w-[min(92vw,520px)] -translate-x-1/2 items-center gap-3 rounded-lg border border-ok/50 bg-[#15261c] px-4 py-3 text-sm text-[#a9e0bf] shadow-2xl">
      <span className="min-w-0 flex-1 break-words">{notice}</span>
      {undo && (
        <button type="button" onClick={() => { useStore.setState({ notice: null, undo: null }); undo.run(); }}
          className="shrink-0 rounded-md border border-ok/50 px-3 py-1.5 font-semibold hover:border-ok hover:text-ink">{undo.label}</button>
      )}
    </div>
  );
}

// On a phone every part is a screen of its own; on a wide screen the left column shows the decks or the rooms,
// and the right one the pads, playlists or library.
type Screen = 'pads' | 'console' | 'library' | 'playlists' | 'players';
const SCREENS: [Screen, string][] = [['pads', tr('Пэды')], ['console', tr('Пульт')], ['playlists', tr('Плейлисты')], ['library', tr('Библиотека')], ['players', tr('Комнаты')]];
const RIGHT_TABS = SCREENS.filter(([id]) => id !== 'console' && id !== 'players');
type Side = 'decks' | 'rooms';
/** What a track dragged onto a tab does: pads and playlists take it right there. */
const tabHint = (id: Screen) => id === 'library' ? undefined : tr('Перетащите сюда трек, чтобы открыть вкладку. Если вы отпустите трек на вкладке, Skald добавит его');

// Stable functions (outside the component): the hook runs again only when the server's info changes.
const moduleUpdated = (version: string) => {
  useStore.setState({ notice: tr`Skald обновил модуль в Foundry до версии ${version}. Перезагрузите мир в Foundry (F5).` });
  void api.info().then((info) => useStore.setState({ info }));
};
const moduleUpdateFailed = (message: string) => useStore.setState({ lastError: tr`Не удалось обновить модуль в Foundry: ${message}` });

export function App() {
  const tracks = useStore((s) => s.tracks);
  const previewId = useStore((s) => s.previewId);
  const setPreview = useStore((s) => s.setPreview);
  const info = useStore((s) => s.info);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const updateOpen = useStore((s) => s.updateOpen);
  useModuleAfterUpdate(info, moduleUpdated, moduleUpdateFailed);
  // Phones show one screen at a time; wide screens keep the DJ column and show pads or the library next to it.
  const [screen, setScreen] = usePref<Screen>('skald.screen', 'pads');
  const right: Screen = screen === 'console' || screen === 'players' ? 'pads' : screen;
  const wide = useMedia('(min-width: 1024px)');
  const [side, setSide] = usePref<Side>('skald.aside', 'decks');
  const roomsCount = useStore((s) => s.playback?.rooms.length ?? 0);
  const roomsHere = wide && side === 'rooms';
  const help = useHelp();
  const studio = useStudio();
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
  // Something to play dragged over "Комнаты": the rooms open after a moment, ready to take it.
  const sideSpring = useRef<number | null>(null);
  const sideDrag = (id: Side) => ({
    onDragEnter: (e: DragEvent) => {
      if (!(carriesTracks(e) || carriesPad(e) || carriesPlaylist(e)) || side === id) return;
      e.preventDefault();
      if (sideSpring.current) window.clearTimeout(sideSpring.current);
      sideSpring.current = window.setTimeout(() => { sideSpring.current = null; setSide(id); }, SPRING_MS);
    },
    onDragLeave: () => { if (sideSpring.current) { window.clearTimeout(sideSpring.current); sideSpring.current = null; } },
  });
  const [autoOpened, setAutoOpened] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  // First run: the setup steps. Later, a folder that went missing: the settings, once.
  useEffect(() => {
    if (!info || autoOpened) return;
    if (!info.sourceDirs.length || !info.foundryDataPath) { setSetupOpen(true); setAutoOpened(true); }
    else if (info.problems.length) { setSettingsOpen(true); setAutoOpened(true); }
  }, [info, autoOpened]);

  const infoTrack = useStore((s) => (s.infoTrackId ? s.tracks.find((t) => t.id === s.infoTrackId) ?? null : null));
  const current = tracks.find((t) => t.id === previewId) ?? null;
  /** A right-side screen: on a phone the one chosen, on a wide screen the tab chosen. */
  const shown = (id: Screen) => (wide ? right === id : screen === id) ? 'flex' : 'hidden';

  /** Show a track in the panel, ready to listen from its start point. */
  const select = (t: Track, play = false) => {
    const a = audioRef.current!;
    if (previewId !== t.id) {
      setPreview(t.id);
      a.src = api.mediaUrl(t);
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
  // The track in the panel was taken out of the library: its panel goes, and so must its sound.
  const previewGone = !!previewId && !current;
  useEffect(() => {
    if (!previewGone) return;
    audioRef.current?.pause();
    setPreview(null);
  }, [previewGone, setPreview]);

  return (
    <div className="st-root flex h-full min-w-0 flex-col">
      {studio && <KnobDefs />}
      <ConsoleHeader onSettings={() => setSettingsOpen(true)} onHelp={() => help.show()} />
      {help.open && <Guide onClose={help.hide} start={help.section} />}
      {settingsOpen && <SettingsDialog info={info} onClose={() => setSettingsOpen(false)} onSetup={() => { setSettingsOpen(false); setSetupOpen(true); }} />}
      {setupOpen && <Setup onClose={() => setSetupOpen(false)} onGuide={() => help.show()} />}
      {updateOpen && <UpdateDialog onClose={() => useStore.setState({ updateOpen: false })} />}
      {infoTrack && <TrackInfo atLoop track={infoTrack} onClose={() => useStore.setState({ infoTrackId: null })} />}
      <ErrorToast />
      <ContextMenuHost />
      <TagPickerHost />
      <div className="st-row3 flex min-h-0 min-w-0 flex-1">
        {/* The decks and the layers scroll; the mixer under them stays in reach. */}
        <aside className={`st-aside min-h-0 w-full min-w-0 flex-col lg:flex lg:w-[min(586px,44vw)] xl:w-[min(680px,40vw)] lg:shrink-0 ${screen === 'console' ? 'flex' : 'hidden'}`}>
          {wide && (
            <div className={`st-side st-modes ${studio ? 'st-module' : ''}`} role="tablist" aria-label={tr('Левая панель')}>
              {([['decks', tr('Деки')], ['rooms', tr('Комнаты')]] as [Side, string][]).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={side === id} onClick={() => setSide(id)} {...sideDrag(id)}
                  className="st-btn st-mode" title={id === 'rooms' ? tr('Игроки за столом и в комнатах. Чтобы открыть, перетащите сюда трек') : undefined}>
                  <span className="st-dot" />{label}{id === 'rooms' && roomsCount > 0 && <small>{roomsCount}</small>}
                </button>
              ))}
            </div>
          )}
          <div className="st-scroll">
            {roomsHere ? <Rooms /> : <><MasterPanel /><Decks /><Layers /></>}
          </div>
          {!roomsHere && <Mixer />}
        </aside>
        {/* min-w-0: without it a long track title widens the whole window. */}
        <main className={`min-h-0 w-full min-w-0 flex-1 flex-col lg:flex ${screen !== 'console' ? 'flex' : 'hidden'} ${studio ? 'st-module' : ''}`}>
          {studio && (
            <div className="st-modes st-desk" role="tablist" aria-label={tr('Правая панель')}>
              {RIGHT_TABS.map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={right === id} onClick={() => setScreen(id)} {...tabDrag(id)}
                  title={tabHint(id)}
                  className="st-btn st-mode" style={springOver === id ? { ['--d' as string]: 'var(--color-ok)', color: 'var(--color-ok)' } : undefined}>
                  <span className="st-dot" />{label}
                </button>
              ))}
            </div>
          )}
          {!studio && (
            <div className="hidden gap-1 border-b border-line px-3 pt-3 lg:flex" role="tablist" aria-label={tr('Правая панель')}>
              {RIGHT_TABS.map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={right === id} onClick={() => setScreen(id)} {...tabDrag(id)}
                  title={tabHint(id)}
                  className={`-mb-px rounded-t-lg border px-4 py-2 text-sm font-semibold transition ${springOver === id ? 'border-ok bg-ok/15 text-ink' : right === id ? 'border-line border-b-bg bg-bg text-ink' : 'border-transparent text-ink-3 hover:text-ink-2'}`}>{label}</button>
              ))}
            </div>
          )}
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${shown('pads')}`}><Soundboard preview={{ previewId, previewing: playing, onPreview: togglePreview }} /></div>
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${shown('playlists')}`}><Playlists previewId={previewId} previewing={playing} onPreview={togglePreview} /></div>
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${shown('library')}`}><Library previewId={previewId} previewing={playing} onOpen={(t) => select(t)} onPreview={togglePreview} /></div>
          {!wide && screen === 'players' && <div className="st-scroll"><Rooms /></div>}
        </main>
      </div>
      <audio ref={audioRef} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      {current && audioRef.current && <TrackPanel audio={audioRef.current} track={current} playing={playing} onClose={closePanel} />}
      <nav className={`grid grid-cols-5 pb-[env(safe-area-inset-bottom)] lg:hidden ${studio ? 'st-nav' : 'border-t border-line bg-panel'}`} aria-label={tr('Экраны')}>
        {SCREENS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={screen === id} onClick={() => setScreen(id)}
            className={`min-w-0 truncate px-0.5 py-3.5 text-[12px] font-semibold sm:text-[13px] ${screen === id ? 'text-ink' : 'text-ink-3'}`}>{label}</button>
        ))}
      </nav>
    </div>
  );
}
