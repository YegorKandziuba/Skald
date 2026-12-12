// The console: header, the DJ column (decks, layers, buses), the library and the selected-track panel.
// Wide screens show the DJ column and the library side by side; phones switch between them at the bottom.
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import type { Track } from '@skald/shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { DjPanel, MixBar } from './DjPanel.tsx';
import { Library } from './Library.tsx';
import { Playlists } from './Playlists.tsx';
import { NowPlaying } from './NowPlaying.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { Setup } from './Setup.tsx';
import { Soundboard } from './Soundboard.tsx';
import { ContextMenuHost } from './ContextMenu.tsx';
import { TrackPanel } from './TrackPanel.tsx';
import { Icon } from './ui.tsx';
import { usePref } from './util.ts';
import { useHelp, useHotkeys } from './hotkeys.tsx';
import { Guide } from './Guide.tsx';
import { useNewerRelease } from './updates.ts';
import { desktop } from './desktop.ts';
import { carriesTracks, droppedTracks } from './dnd.ts';
import { addTracksToPlaylist } from './Playlists.tsx';
import { padInputFor } from './TrackPanel.tsx';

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
    useStore.setState({ notice: `На странице «${page.name}» новых пэдов: ${added}` });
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

/**
 * One status line for the whole link: console ↔ server ↔ Foundry ↔ players. Quiet and green when all is well;
 * a bright strip when the players will not hear the deck, saying why.
 */
function LinkStatus() {
  const link = useStore((s) => s.link);
  const foundry = useStore((s) => s.foundry);
  const all = foundry.players ?? [];
  const players = all.filter((p) => !p.isGM);
  // The game master's own client counts only when a track failed there (not having clicked yet is the GM's own
  // business); playing alone, without players, it is the only one that can say a file is missing.
  const deaf = [...all.filter((p) => p.isGM && p.error), ...players.filter((p) => !p.unlocked || p.error)];
  let tone: 'ok' | 'warn' | 'err' = 'ok';
  let title = '';
  let detail = '';
  if (link !== 'online') {
    tone = 'err';
    title = link === 'connecting' ? 'Подключение к Skald…' : 'Нет связи со Skald';
    detail = 'Пульт переподключится сам, как только сервер снова будет доступен.';
  } else if (!foundry.connected) {
    tone = 'err';
    title = 'Foundry не подключён — игроки ничего не услышат';
    detail = 'Откройте мир в Foundry под мастером: модуль «Skald» подключится сам.';
  } else if (deaf.length) {
    tone = 'warn';
    title = `Не слышат: ${deaf.map((p) => p.name).join(', ')}`;
    detail = deaf.map((p) => (p.error ? `${p.name}: ${p.error}` : `${p.name} ещё не кликнул в окне Foundry — браузер не даёт звуку играть до первого клика`)).join(' · ');
    if (deaf.some((p) => p.error?.includes('не загрузился'))) detail += ' · Foundry не нашёл файл: проверьте в настройках Skald папку Data Foundry.';
  }
  const heard = players.filter((p) => p.unlocked && !p.error).length;
  if (tone === 'ok') {
    return (
      <span className="inline-flex min-w-0 items-center gap-2 rounded-full border border-ok/40 bg-ok/10 px-3 py-1 text-xs text-[#a9e0bf]" title={`Мир «${foundry.world}», ${foundry.user}`}>
        <span className="relative flex size-2 shrink-0"><span className="absolute inset-0 animate-ping rounded-full bg-ok/60" /><span className="relative size-2 rounded-full bg-ok" /></span>
        <span className="truncate">Foundry · «{foundry.world}»{players.length ? ` · слышат ${heard} из ${players.length}` : ' · игроков нет'}</span>
      </span>
    );
  }
  const colors = tone === 'err' ? 'border-err/60 bg-gradient-to-r from-err/25 to-err/5 text-[#f6c1bb]' : 'border-warn/60 bg-gradient-to-r from-warn/25 to-warn/5 text-[#f0d9a6]';
  return (
    <div role="status" className={`flex min-w-0 flex-1 items-center gap-3 rounded-lg border px-3 py-1.5 ${colors}`}>
      <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true"><path fill="currentColor" d="M12 2 1 21h22zm1 15h-2v-2h2zm0-4h-2V9h2z" /></svg>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{title}</div>
        <div className="truncate text-xs opacity-80" title={detail}>{detail}</div>
      </div>
    </div>
  );
}

function Header({ onSettings, onHelp }: { onSettings: () => void; onHelp: () => void }) {
  const scan = useStore((s) => s.scan);
  const upload = useStore((s) => s.upload);
  const problems = useStore((s) => s.info?.problems.length ?? 0);
  const newer = useNewerRelease(useStore((s) => s.info?.version));
  const busy = scan && (scan.processing || scan.queued);
  return (
    <header className="flex min-w-0 items-center gap-3 border-b border-line bg-panel px-4 py-2.5">
      <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-gradient-to-br from-panel-2 to-bg text-ink-2"><Icon name="note" className="size-5" /></div>
      <div className="mr-1 hidden shrink-0 sm:block">
        <div className="font-display text-[15px] font-bold tracking-wide">Skald</div>
        <div className="text-xs text-ink-3">Foundry Audio Deck</div>
      </div>
      <LinkStatus />
      {busy ? <span className="hidden truncate text-xs text-ink-3 md:inline">Конвертация: в работе {scan.processing}, в очереди {scan.queued}</span> : null}
      {upload && (upload.pending > 0 || upload.failed > 0) ? (
        <span className="hidden truncate text-xs text-ink-3 md:inline" title={upload.ready ? 'Модуль в Foundry загружает готовые треки' : 'Загрузка продолжится, когда мастер откроет мир в Foundry'}>
          В Foundry: {upload.ready ? `загружается ${upload.pending}` : `ждут загрузки ${upload.pending}`}{upload.failed ? `, не загрузилось ${upload.failed}` : ''}
        </span>
      ) : null}
      {newer && (
        <button type="button" onClick={() => (desktop ? void desktop.openExternal(newer.url) : window.open(newer.url, '_blank', 'noopener'))}
          title="Открыть страницу новой версии на GitHub"
          className="ml-auto inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-ok/50 bg-ok/10 px-3 text-sm text-[#a9e0bf] hover:bg-ok/20">
          <span className="size-2 rounded-full bg-ok" />Вышла версия {newer.version}
        </button>
      )}
      <button type="button" onClick={onHelp} aria-label="Инструкция" title="Инструкция и горячие клавиши (?)"
        className={`${newer ? '' : 'ml-auto '}inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-line bg-panel-2 px-2.5 text-sm text-ink-2 hover:text-ink`}>
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true"><path fill="currentColor" d="M21 4H3a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h7a2 2 0 0 1 2 2 2 2 0 0 1 2-2h7a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1M11 17.5A3.9 3.9 0 0 0 9 17H4V6h5a2 2 0 0 1 2 2zm9-.5h-5c-.7 0-1.4.2-2 .5V8a2 2 0 0 1 2-2h5z" /></svg>
        <span className="hidden xl:inline">Инструкция</span>
      </button>
      <button type="button" onClick={onSettings} aria-label="Настройки" title="Настройки"
        className={`relative grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-panel-2 text-ink-2 hover:text-ink ${problems ? 'border-warn/60 text-warn' : ''}`}>
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.5 7.5 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.5 7.5 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.5 7.5 0 0 0 1.7 1L11 21h4l.4-2.9a7.5 7.5 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5A3.5 3.5 0 1 1 13 8.5a3.5 3.5 0 0 1 0 7z" /></svg>
        {problems ? <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-warn" /> : null}
      </button>
    </header>
  );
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
const SCREENS: [Screen, string][] = [['pads', 'Пэды'], ['console', 'Пульт'], ['playlists', 'Плейлисты'], ['library', 'Библиотека']];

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
    <div className="flex h-full min-w-0 flex-col">
      <Header onSettings={() => setSettingsOpen(true)} onHelp={() => help.show()} />
      {help.open && <Guide onClose={help.hide} start={help.section} />}
      {settingsOpen && <SettingsDialog info={info} onClose={() => setSettingsOpen(false)} onSetup={() => { setSettingsOpen(false); setSetupOpen(true); }} />}
      {setupOpen && <Setup onClose={() => setSetupOpen(false)} onGuide={() => help.show()} />}
      <ErrorToast />
      <ContextMenuHost />
      <div className="flex min-h-0 min-w-0 flex-1">
        {/* The decks and the mixer scroll; the transport bar under them stays in reach. */}
        <aside className={`min-h-0 w-full min-w-0 flex-col lg:flex lg:w-[min(560px,44vw)] xl:w-[min(680px,40vw)] lg:shrink-0 lg:border-r lg:border-line ${screen === 'console' ? 'flex' : 'hidden'}`}>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
            <DjPanel />
            <NowPlaying />
          </div>
          <MixBar />
        </aside>
        {/* min-w-0: without it a long track title widens the whole window. */}
        <main className={`min-h-0 w-full min-w-0 flex-1 flex-col lg:flex ${screen !== 'console' ? 'flex' : 'hidden'}`}>
          <div className="hidden gap-1 border-b border-line px-3 pt-3 lg:flex" role="tablist" aria-label="Правая панель">
            {SCREENS.filter(([id]) => id !== 'console').map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={right === id} onClick={() => setScreen(id)} {...tabDrag(id)}
                title={id === 'library' ? undefined : 'Перетащите сюда трек: вкладка откроется, или отпустите прямо здесь — трек добавится'}
                className={`-mb-px rounded-t-lg border px-4 py-2 text-sm font-semibold transition ${springOver === id ? 'border-ok bg-ok/15 text-ink' : right === id ? 'border-line border-b-bg bg-bg text-ink' : 'border-transparent text-ink-3 hover:text-ink-2'}`}>{label}</button>
            ))}
          </div>
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${right === 'pads' ? 'flex' : 'hidden'}`}><Soundboard /></div>
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${right === 'playlists' ? 'flex' : 'hidden'}`}><Playlists previewId={previewId} previewing={playing} onPreview={togglePreview} /></div>
          <div className={`min-h-0 min-w-0 flex-1 flex-col ${right === 'library' ? 'flex' : 'hidden'}`}><Library previewId={previewId} previewing={playing} onOpen={(t) => select(t)} onPreview={togglePreview} /></div>
        </main>
      </div>
      <audio ref={audioRef} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      {current && audioRef.current && <TrackPanel audio={audioRef.current} track={current} playing={playing} onClose={closePanel} />}
      <nav className="grid grid-cols-4 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Экраны">
        {SCREENS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={screen === id} onClick={() => setScreen(id)}
            className={`py-3.5 text-[13px] font-semibold ${screen === id ? 'text-ink' : 'text-ink-3'}`}>{label}</button>
        ))}
      </nav>
    </div>
  );
}
