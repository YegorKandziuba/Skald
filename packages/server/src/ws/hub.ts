// Keeps track of connected WebSocket clients, routes their messages and broadcasts server messages.
import type { WebSocket } from 'ws';
import { FOUNDRY_COMMANDS, type ClientMessage, type ClientRole, type ConsoleCommand, type FoundryLink, type FoundryReport, type PlayerAudioStatus, type ServerMessage } from '@skald/shared';

export interface Client {
  socket: WebSocket;
  role: ClientRole | null;
  name: string | null;
  foundry?: { world: string; user: string; version: string };
  /** For the Foundry link: who is in the world and whether they hear the deck. */
  players?: PlayerAudioStatus[];
}

export interface HubHandlers {
  onConsoleHello?: (client: Client) => void;
  onConsoleCommand?: (cmd: ConsoleCommand, client: Client) => void;
  onFoundryHello?: (client: Client) => void;
  onFoundryReport?: (report: FoundryReport, client: Client) => void;
  onFoundryGone?: (client: Client) => void;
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
        client.foundry = { world: msg.world, user: msg.user, version: msg.version };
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
        if (client.role === 'foundry') this.handlers.onFoundryReport?.(msg, client);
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
    return f?.foundry ? { connected: true, ...f.foundry, players: f.players ?? [] } : { connected: false };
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
