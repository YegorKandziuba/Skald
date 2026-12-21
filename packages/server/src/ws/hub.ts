// Keeps track of connected WebSocket clients, routes their messages and broadcasts server messages.
import type { WebSocket } from 'ws';
import { FOUNDRY_COMMANDS, type ClientMessage, type ClientRole, type ConsoleCommand, type FoundryLink, type FoundryReport, type FoundryScene, type PlayerAudioStatus, type ServerMessage, type WorldUser } from '@skald/shared';

export interface Client {
  socket: WebSocket;
  role: ClientRole | null;
  name: string | null;
  foundry?: { world: string; user: string; version: string; module?: string; users?: WorldUser[]; features?: string[] };
  /** For the Foundry link: who is in the world and whether they hear the deck. */
  players?: PlayerAudioStatus[];
  /** The world's scenes, the active one, and which scene each player online looks at. */
  scenes?: SceneReport;
}

export interface SceneReport { scenes: FoundryScene[]; active: string | null; viewers: Record<string, string | null> }

const sceneId = (v: unknown): string | null => (typeof v === 'string' && v ? v.slice(0, 64) : null);

/** The scenes as the module reports them, kept to sane sizes. */
export function cleanScenes(msg: { scenes?: unknown; active?: unknown; viewers?: unknown }): SceneReport {
  const scenes: FoundryScene[] = (Array.isArray(msg.scenes) ? msg.scenes : []).slice(0, 1000).flatMap((x) => {
    const o = x as Partial<FoundryScene> | null;
    const id = sceneId(o?.id);
    if (!id || typeof o?.name !== 'string') return [];
    return [{ id, name: o.name.slice(0, 200), ...(typeof o.playlist === 'string' && o.playlist ? { playlist: o.playlist.slice(0, 200) } : {}) }];
  });
  const viewers: Record<string, string | null> = {};
  if (msg.viewers && typeof msg.viewers === 'object') {
    for (const [user, scene] of Object.entries(msg.viewers as Record<string, unknown>).slice(0, 200)) viewers[user.slice(0, 64)] = sceneId(scene);
  }
  return { scenes, active: sceneId(msg.active), viewers };
}

export interface HubHandlers {
  onConsoleHello?: (client: Client) => void;
  onConsoleCommand?: (cmd: ConsoleCommand, client: Client) => void;
  onFoundryHello?: (client: Client) => void;
  onFoundryReport?: (report: FoundryReport, client: Client) => void;
  onFoundryGone?: (client: Client) => void;
}

/** The world's users as the module reports them, kept to sane sizes. */
/** A portrait is a small picture the module drew itself: a data: URL of an image, no bigger than this. */
const AVATAR_MAX = 48_000;
const cleanAvatar = (v: unknown): string | null =>
  typeof v === 'string' && v.length <= AVATAR_MAX && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : null;

function cleanUsers(list: unknown[]): WorldUser[] {
  return list.slice(0, 200).flatMap((u) => {
    const x = u as Partial<WorldUser> | null;
    if (!x || typeof x.id !== 'string' || typeof x.name !== 'string') return [];
    return [{
      id: x.id.slice(0, 64), name: x.name.slice(0, 80), color: typeof x.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(x.color) ? x.color : null, isGM: !!x.isGM,
      avatar: cleanAvatar(x.avatar),
    }];
  });
}

export class Hub {
  #clients = new Set<Client>();
  handlers: HubHandlers = {};

  constructor(private readonly version: string) {}

  attach(socket: WebSocket) {
    const client: Client = { socket, role: null, name: null };
    this.#clients.add(client);
    socket.on('message', (raw: Buffer) => {
      let msg: ClientMessage;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      try {
        this.#route(client, msg);
      } catch (err) {
        this.send(client, { type: 'error', message: (err as Error).message });
      }
    });
    const drop = () => {
      if (!this.#clients.delete(client)) return;
      if (client.role === 'foundry') { this.#emitLink(); this.handlers.onFoundryGone?.(client); }
    };
    socket.on('close', drop);
    socket.on('error', drop);
  }

  #route(client: Client, msg: ClientMessage) {
    switch (msg.type) {
      case 'hello':
        client.role = msg.role;
        client.name = msg.clientName ?? null;
        this.send(client, { type: 'welcome', serverVersion: this.version });
        if (msg.role === 'console') {
          this.send(client, { type: 'foundry.link', link: this.foundryLink });
          this.handlers.onConsoleHello?.(client);
        } else {
          this.handlers.onFoundryHello?.(client);
        }
        return;
      case 'ping':
        this.send(client, { type: 'pong', t: msg.t, serverTime: Date.now() });
        return;
      case 'foundry.status':
        if (client.role !== 'foundry') return;
        client.foundry = {
          world: msg.world, user: msg.user, version: msg.version,
          ...(typeof msg.module === 'string' ? { module: msg.module.slice(0, 32) } : {}),
          ...(Array.isArray(msg.users) ? { users: cleanUsers(msg.users) } : {}),
          ...(Array.isArray(msg.features) ? { features: msg.features.filter((f): f is string => typeof f === 'string').slice(0, 20).map((f) => f.slice(0, 32)) } : {}),
        };
        this.#emitLink();
        this.handlers.onFoundryReport?.(msg, client);
        return;
      case 'foundry.ended':
      case 'foundry.state':
      case 'foundry.storage':
      case 'foundry.uploaded':
      case 'foundry.uploadFailed':
      case 'foundry.playlists':
      case 'foundry.sounds.ack':
      case 'foundry.sounds.failed':
      case 'foundry.pads':
      case 'foundry.lang':
        if (client.role === 'foundry') this.handlers.onFoundryReport?.(msg, client);
        return;
      case 'foundry.scenes':
        if (client.role !== 'foundry') return;
        client.scenes = cleanScenes(msg);
        this.#emitLink();
        this.handlers.onFoundryReport?.(msg, client);
        return;
      case 'foundry.clients':
        if (client.role !== 'foundry') return;
        client.players = msg.clients;
        this.#emitLink();
        return;
      default:
        if (client.role === 'console' && msg.type.startsWith('cmd.')) this.handlers.onConsoleCommand?.(msg as ConsoleCommand, client);
        // The game master's panel in Foundry: only the basic live controls.
        else if (client.role === 'foundry' && (FOUNDRY_COMMANDS as readonly string[]).includes(msg.type)) this.handlers.onConsoleCommand?.(msg as ConsoleCommand, client);
    }
  }

  /** The game master's Foundry that is connected (the one the console shows). */
  get foundryClient(): Client | null {
    return [...this.#clients].find((c) => c.role === 'foundry' && c.foundry) ?? null;
  }

  get foundryLink(): FoundryLink {
    const f = this.foundryClient;
    if (!f?.foundry) return { connected: false };
    const s = f.scenes;
    return { connected: true, ...f.foundry, players: f.players ?? [], ...(s && { scenes: s.scenes, activeScene: s.active, viewers: s.viewers }) };
  }

  #emitLink() {
    this.broadcast({ type: 'foundry.link', link: this.foundryLink }, 'console');
  }

  send(client: Client, msg: ServerMessage) {
    if (client.socket.readyState === client.socket.OPEN) client.socket.send(JSON.stringify(msg));
  }

  broadcast(msg: ServerMessage, role: ClientRole | 'all' = 'all') {
    const data = JSON.stringify(msg);
    for (const c of this.#clients) {
      if (role !== 'all' && c.role !== role) continue;
      if (c.socket.readyState === c.socket.OPEN) c.socket.send(data);
    }
  }

  /** Drop every connection at once (the server stops or restarts). */
  closeAll() {
    for (const c of this.#clients) c.socket.terminate();
    this.#clients.clear();
  }

  get counts() {
    let consoles = 0, foundry = 0;
    for (const c of this.#clients) { if (c.role === 'console') consoles++; else if (c.role === 'foundry') foundry++; }
    return { consoles, foundry };
  }
}
