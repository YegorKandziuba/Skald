// Client state: library, tags, scan status, playback and the WebSocket link to the Companion server.
import { create } from 'zustand';
import type { Board, ConsoleCommand, Playlist, FoundryLink, PlaybackView, ScanStatus, ServerInfo, ServerMessage, Tag, Track, UploadStatus } from '@skald/shared';
import { api } from './api.ts';
import { tr, translate } from './i18n.ts';

type Link = 'connecting' | 'online' | 'offline';

interface State {
  link: Link;
  info: ServerInfo | null;
  foundry: FoundryLink;
  tracks: Track[];
  tags: Tag[];
  scan: ScanStatus | null;
  /** Upload mode: tracks still on their way to Foundry. */
  upload: UploadStatus | null;
  playback: PlaybackView | null;
  /** serverTime − Date.now(), to show progress on the server clock. */
  clockSkew: number;
  previewId: string | null;
  lastError: string | null;
  /** A short confirmation (pad added, import done). */
  notice: string | null;
  board: Board | null;
  reloadBoard: () => Promise<void>;
  playlists: Playlist[];
  reloadPlaylists: () => Promise<void>;
  setPreview: (id: string | null) => void;
  reload: () => Promise<void>;
  upsertTrack: (t: Track) => void;
  send: (cmd: ConsoleCommand) => void;
}

let socket: WebSocket | null = null;

export const useStore = create<State>((set, get) => ({
  link: 'connecting',
  info: null,
  foundry: { connected: false },
  tracks: [],
  tags: [],
  scan: null,
  upload: null,
  playback: null,
  clockSkew: 0,
  previewId: null,
  lastError: null,
  notice: null,
  board: null,
  reloadBoard: async () => { set({ board: await api.board() }); },
  playlists: [],
  reloadPlaylists: async () => { set({ playlists: await api.playlists() }); },
  setPreview: (id) => set({ previewId: id }),
  reload: async () => {
    const [tracks, tags, info] = await Promise.all([api.tracks(), api.tags(), api.info()]);
    set({ tracks, tags, scan: info.scan, info });
  },
  upsertTrack: (t) => {
    const list = get().tracks;
    const i = list.findIndex((x) => x.id === t.id);
    set({ tracks: i < 0 ? [...list, t] : list.map((x) => (x.id === t.id ? t : x)) });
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
        case 'library.track': s.upsertTrack(msg.track); break;
        case 'library.tracks': {
          // Many tracks at once (tags, type): one pass instead of a full reload.
          const fresh = new Map(msg.tracks.map((t) => [t.id, t]));
          const list = useStore.getState().tracks.map((t) => fresh.get(t.id) ?? t);
          for (const t of msg.tracks) if (!list.some((x) => x.id === t.id)) list.push(t);
          useStore.setState({ tracks: list });
          break;
        }
        case 'library.tags': useStore.setState({ tags: msg.tags }); break;
        case 'library.changed': void s.reload(); break;
        case 'scan.status': useStore.setState({ scan: msg.status }); break;
        case 'upload.status': useStore.setState({ upload: msg.status }); break;
        case 'playback.state': useStore.setState({ playback: msg.state, clockSkew: msg.serverTime - Date.now() }); break;
        case 'foundry.link': useStore.setState({ foundry: msg.link }); break;
        case 'board.changed': void s.reloadBoard(); break;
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
