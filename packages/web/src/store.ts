// Client state: library, tags, scan status, playback and the WebSocket link to the Companion server.
import { create } from 'zustand';
import type { Board, ConsoleCommand, Playlist, PlaylistFolder, FoundryImportProgress, FoundryLink, PlaybackView, ScanStatus, ServerInfo, ServerMessage, Tag, TagCategory, Track, UploadStatus } from '@skald/shared';
import { api } from './api.ts';
import { onDark } from './color.ts';
import { tr, translate } from './i18n.ts';
import { addonsChanged } from './addons.ts';
import { useTheme } from './theme.ts';

type Link = 'connecting' | 'online' | 'offline';

interface State {
  link: Link;
  info: ServerInfo | null;
  foundry: FoundryLink;
  tracks: Track[];
  tags: Tag[];
  /** Categories of tags, in the user's order. */
  tagCategories: TagCategory[];
  /** The colour each tag is drawn in, by its name: its own, or its category's. */
  tagColors: ReadonlyMap<string, string>;
  scan: ScanStatus | null;
  /** Upload mode: tracks still on their way to Foundry. */
  upload: UploadStatus | null;
  /** An import of Foundry playlists is taking sounds in (null: none is). */
  foundryImport: FoundryImportProgress | null;
  playback: PlaybackView | null;
  /** serverTime − Date.now(), to show progress on the server clock. */
  clockSkew: number;
  previewId: string | null;
  lastError: string | null;
  /** A short confirmation (pad added, import done). */
  notice: string | null;
  /** A button on the confirmation `notice` that takes the action back; it goes with that very confirmation. */
  undo: { notice: string; label: string; run: () => void } | null;
  /** The window "Update Skald" (desktop app). */
  updateOpen: boolean;
  /** The track whose properties window was opened from outside the library (a layer's menu); null: none. */
  infoTrackId: string | null;
  board: Board | null;
  reloadBoard: () => Promise<void>;
  playlists: Playlist[];
  playlistFolders: PlaylistFolder[];
  reloadPlaylists: () => Promise<void>;
  setPreview: (id: string | null) => void;
  reload: () => Promise<void>;
  send: (cmd: ConsoleCommand) => void;
}

let socket: WebSocket | null = null;

const tagState = (tags: Tag[], tagCategories: TagCategory[]) => ({
  tags, tagCategories,
  tagColors: new Map(tags.flatMap((t) => {
    const color = t.color ?? tagCategories.find((c) => c.id === t.categoryId)?.color;
    return color ? [[t.name, onDark(color)] as const] : [];
  })),
});

/**
 * Track news comes in bursts: a scan finds thousands of files, each transcode reports its start and its end.
 * Applying each one at once copied the whole library and redrew it every time, which froze the console for
 * seconds; the news is gathered instead and applied together a few times a second (the last word per track wins).
 */
const FLUSH_MS = 150;
let freshTracks = new Map<string, Track>();
let freshScan: ScanStatus | undefined;
let flushTimer: number | undefined;

function gather(tracks: Track[], scan?: ScanStatus) {
  for (const t of tracks) freshTracks.set(t.id, t);
  if (scan) freshScan = scan;
  flushTimer ??= window.setTimeout(flush, FLUSH_MS);
}

function flush() {
  clearTimeout(flushTimer);
  flushTimer = undefined;
  const patch: Partial<State> = {};
  if (freshTracks.size) {
    const fresh = freshTracks;
    freshTracks = new Map();
    const list = useStore.getState().tracks.map((t) => {
      const f = fresh.get(t.id);
      if (!f) return t;
      fresh.delete(t.id);
      return f;
    });
    for (const t of fresh.values()) list.push(t);
    patch.tracks = list;
  }
  if (freshScan) { patch.scan = freshScan; freshScan = undefined; }
  if (patch.tracks || patch.scan) useStore.setState(patch);
}

export const useStore = create<State>((set) => ({
  link: 'connecting',
  info: null,
  foundry: { connected: false },
  tracks: [],
  tags: [],
  tagCategories: [],
  tagColors: new Map(),
  scan: null,
  upload: null,
  foundryImport: null,
  playback: null,
  clockSkew: 0,
  previewId: null,
  lastError: null,
  notice: null,
  undo: null,
  updateOpen: false,
  infoTrackId: null,
  board: null,
  reloadBoard: async () => { set({ board: await api.board() }); },
  playlists: [],
  playlistFolders: [],
  reloadPlaylists: async () => {
    const [playlists, playlistFolders] = await Promise.all([api.playlists(), api.playlistFolders()]);
    set({ playlists, playlistFolders });
  },
  setPreview: (id) => set({ previewId: id }),
  reload: async () => {
    // News that came before the reload goes in first: the fresh list then replaces it, never the other way round
    // (a removed track coming back from a late batch).
    flush();
    const [tracks, tags, categories, info] = await Promise.all([api.tracks(), api.tags(), api.tagCategories(), api.info()]);
    set({ tracks, ...tagState(tags, categories), scan: info.scan, info });
  },
  send: (cmd) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(cmd));
    else set({ lastError: tr('Нет связи с сервером') });
  },
}));

/**
 * Keep a WebSocket to the server open: reconnect with backoff, and when the tab comes back
 * from the background (phones put it to sleep) reconnect at once and reload the state.
 */
export function connect() {
  let retry = 0;
  let timer: number | undefined;

  const open = () => {
    clearTimeout(timer);
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
    useStore.setState({ link: 'connecting' });
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    socket = ws;
    ws.onopen = () => {
      retry = 0;
      ws.send(JSON.stringify({ type: 'hello', role: 'console', clientName: navigator.userAgent.includes('Android') ? 'Android' : tr('Браузер') }));
      useStore.setState({ link: 'online', lastError: null });
      void useStore.getState().reload();
      void useStore.getState().reloadBoard();
      void useStore.getState().reloadPlaylists();
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data as string) as ServerMessage;
      const s = useStore.getState();
      switch (msg.type) {
        case 'library.track': gather([msg.track]); break;
        // Many tracks at once (tags, type): one pass instead of a full reload.
        case 'library.tracks': gather(msg.tracks); break;
        case 'library.removed': {
          const gone = new Set(msg.ids);
          // News of a removed track that has not been applied yet must not bring it back.
          for (const id of msg.ids) freshTracks.delete(id);
          useStore.setState({ tracks: s.tracks.filter((t) => !gone.has(t.id)) });
          break;
        }
        case 'library.tags': useStore.setState(tagState(msg.tags, msg.categories)); break;
        case 'library.changed': void s.reload(); break;
        case 'scan.status': gather([], msg.status); break;
        case 'upload.status': useStore.setState({ upload: msg.status }); break;
        case 'foundry.import.progress': useStore.setState({ foundryImport: msg.progress }); break;
        case 'playback.state': useStore.setState({ playback: msg.state, clockSkew: msg.serverTime - Date.now() }); break;
        case 'foundry.link': useStore.setState({ foundry: msg.link }); break;
        case 'board.changed': void s.reloadBoard(); break;
        case 'addons.changed': addonsChanged(msg.kind, msg.id, useTheme.getState().skin?.id ?? null, (skin) => useTheme.getState().skinChanged(skin)); break;
        case 'playlists.changed': void s.reloadPlaylists(); break;
        case 'error': useStore.setState({ lastError: translate(msg.message) }); break;
      }
    };
    ws.onclose = () => {
      if (socket === ws) socket = null;
      useStore.setState({ link: 'offline' });
      timer = window.setTimeout(open, Math.min(10000, 500 * 2 ** retry++));
    };
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { retry = 0; open(); }
  });
  open();
}
