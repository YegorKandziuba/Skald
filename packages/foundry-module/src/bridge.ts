// The GM's link to the Companion server: receives audio commands, stamps them with Foundry server time,
// plays them locally and forwards them to every player over the game socket.
import type { AudioCommand, ClientMessage, ConsoleCommand, FoundryPadPage, PlaybackSnapshot, PlaybackView, PlayerAudioStatus, ServerMessage, SocketMessage, UploadStatus, WorldUser } from '@skald/shared';
import type { AudioEngine } from './engine.ts';
import { Uploader } from './uploader.ts';
import { readPlaylists } from './playlists.ts';
import { SoundFetcher } from './sounds.ts';
import { accessProblem, type AccessProblem } from './access.ts';
import { AppWatch } from './watch.ts';
import { portrait, portraitNow, portraitSrc } from './portraits.ts';
import { foundryLang, takeLanguagePack, tr, translate, wantsPack } from './i18n.ts';

/** The deck's web address from its WebSocket address (ws://localhost:30100/ws → http://localhost:30100/). */
export function httpBase(wsUrl: string): string {
  try {
    const u = new URL(wsUrl);
    return `${u.protocol === 'wss:' ? 'https:' : 'http:'}//${u.host}/`;
  } catch {
    return 'http://localhost:30100/';
  }
}

export const MODULE_ID = 'skald';
export const CHANNEL = `module.${MODULE_ID}`;
/** What this module can do, for the app: "rooms" — each client plays only the rooms and whispers it hears. */
/** rooms: rooms and whispers; scenes: it reports the world's scenes and who looks at which. */
const FEATURES = ['rooms', 'scenes'];
/** Players move between scenes without a hook that says so in every Foundry version: looked at this often. */
const SCENES_EVERY_MS = 1000;

/** A Foundry colour (a Color object since v12) as #rrggbb. */
function cssColor(c: unknown): string | null {
  const css = (c as { css?: unknown } | null)?.css ?? (c == null ? null : String(c));
  return typeof css === 'string' && /^#[0-9a-f]{3,8}$/i.test(css) ? css : null;
}

/** Everyone the world has, online or not: the console's "Players" tab lists them. */
function worldUsers(): WorldUser[] {
  return (game.users.contents ?? []).map((u) => ({
    id: u.id, name: u.name, color: cssColor(u.color), isGM: u.isGM, avatar: portraitNow(portraitSrc(u)) ?? null,
  }));
}
/** Head start given to every client before a sound begins, so everyone starts together. */
const LEAD_MS = 150;
/**
 * The app is off: the page tries again after these waits (the last one repeats). Each try that fails is a red line in
 * the browser's console, so they are few; when the worker watches for the app (see watch.ts), only a safety net is left.
 */
const WAITS_MS = [2000, 8000, 30_000, 60_000];
const WATCHED_WAIT_MS = 10 * 60_000;
/** Coming back to the Foundry tab tries at once, but not more often than this. */
const RETURN_MS = 10_000;
/** The worker has this long to show that it gets through to the app as well. */
const PROVE_MS = 15_000;

export class Bridge {
  #ws: WebSocket | null = null;
  #retry = 0;
  #timer: number | undefined;
  #triedAt = 0;
  #watch: AppWatch | null = null;
  /** The worker looks for the app now. */
  #watched = false;
  /** How many times the worker said the app was there and the page did not get through. */
  #misled = 0;
  #everConnected = false;
  #warnedLost = false;
  connected = false;
  /** The decks as the console sees them (names, positions, playlist): for the panel in the sidebar. */
  view: PlaybackView | null = null;
  /** Server clock minus this one, from the last deck state. */
  skew = 0;
  /** Names of the sounds seen on the deck, by sound id: still known after the link drops. */
  readonly titles = new Map<string, string>();
  /** The link or the deck state changed. */
  onChange: (() => void) | null = null;
  /** A page of pads came (the pads window asked for it), or the pads changed on the console. */
  onPads: ((page: FoundryPadPage) => void) | null = null;
  onBoardChanged: (() => void) | null = null;
  /** Upload mode (Foundry on a server): uploads the deck's tracks into Foundry. */
  readonly uploader: Uploader;
  /** Upload mode: how many tracks still have to reach Foundry (null: not in upload mode). */
  uploadStatus: UploadStatus | null = null;
  /** The playlist import: downloads the sounds the deck's library lacks and sends them to the deck. */
  readonly sounds: SoundFetcher;
  /** Why the browser keeps this page from the app, seen after connecting failed (null: no reason seen). */
  problem: AccessProblem | null = null;
  #failed = 0;
  #warnedProblem = false;

  constructor(private readonly engine: AudioEngine, private readonly url: () => string) {
    engine.onEnded = (id) => this.#send({ type: 'foundry.ended', id });
    this.uploader = new Uploader((msg) => this.#send(msg), () => httpBase(this.url()));
    this.uploader.onChange = () => this.onChange?.();
    this.sounds = new SoundFetcher((msg) => this.#send(msg), () => httpBase(this.url()));
  }

  start() {
    this.#watch = new AppWatch(this.url, () => {
      if (this.connected) this.#watch!.stop();
      else if (this.#watched) { this.#misled++; this.#retry = 0; this.#open(); }
    });
    this.#open();
    window.setInterval(() => this.sendScenes(), SCENES_EVERY_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !this.connected && !this.#watched && Date.now() - this.#triedAt > RETURN_MS) this.#open();
    });
  }

  #open() {
    window.clearTimeout(this.#timer);
    if (this.#ws && this.#ws.readyState <= WebSocket.OPEN) return;
    this.#rest();
    this.#triedAt = Date.now();
    let ws: WebSocket;
    try { ws = new WebSocket(this.url()); } catch (err) { console.error('Skald | неверный адрес сервера', err); return; }
    this.#ws = ws;
    let opened = false;
    ws.onopen = () => {
      opened = true;
      this.connected = true;
      this.#retry = 0;
      this.#misled = 0;
      // Whether the worker gets through too, for the next time (it is stopped by its answer).
      if (!this.#watch!.proven) { this.#watch!.start(); window.setTimeout(() => { if (this.connected) this.#watch!.stop(); }, PROVE_MS); }
      this.#warnedLost = false;
      this.#failed = 0;
      this.problem = null;
      this.#send({ type: 'hello', role: 'foundry', clientName: `Foundry: ${game.user.name}` });
      if (wantsPack()) this.#send({ type: 'foundry.lang', lang: foundryLang() });
      this.sendStatus(true);
      this.sendScenes(true);
      // A restarted server picks up from here instead of silencing the players.
      this.#send({ type: 'foundry.state', snapshot: this.engine.snapshotNow() });
      this.#sendClients();
      if (!this.#everConnected) ui.notifications.info(tr('Skald: пульт подключён.'));
      this.#everConnected = true;
      this.onChange?.();
    };
    ws.onmessage = (ev) => this.#onMessage(JSON.parse(String(ev.data)) as ServerMessage);
    ws.onclose = () => {
      this.connected = false;
      this.#ws = null;
      this.view = null;
      this.uploadStatus = null;
      this.uploader.reset();
      this.sounds.reset();
      this.onChange?.();
      if (this.#everConnected && !this.#warnedLost) { ui.notifications.warn(tr('Skald: связь с пультом потеряна, переподключаюсь…')); this.#warnedLost = true; }
      // Twice in a row the app could not be reached: see whether the browser is the reason.
      if (!opened && ++this.#failed === 2) void this.#diagnose();
      this.#wait();
    };
  }

  /** Not connected: leave it to the worker to find the app, or try again in a while. */
  #wait() {
    // Misled once (the app was just closing): the page tries by itself for a while. Twice: until it gets through.
    const trust = !this.#misled || (this.#misled === 1 && this.#retry >= WAITS_MS.length);
    this.#watched = trust && this.#watch!.reliable;
    if (this.#watched) this.#watch!.start();
    this.#timer = window.setTimeout(() => this.#open(), this.#watched ? WATCHED_WAIT_MS : WAITS_MS[Math.min(this.#retry++, WAITS_MS.length - 1)]);
  }

  /** The page tries by itself now: the worker rests. */
  #rest() {
    this.#watched = false;
    this.#watch?.stop();
  }

  #lastStatus = '';

  /**
   * The world, this module and the world's users (sent again when a user is added, renamed or recoloured, or a
   * character gets another token). Users change often (the scene they look at, flags): only a real change is sent,
   * since the portraits make the message large.
   */
  sendStatus(force = false) {
    const status = (always: boolean) => {
      const users = worldUsers();
      const key = JSON.stringify(users);
      if (!always && key === this.#lastStatus) return;
      this.#lastStatus = key;
      this.#send({
        type: 'foundry.status', world: game.world.title, user: game.user.name, version: game.version,
        module: (game.modules.get(MODULE_ID) as { version?: string } | undefined)?.version,
        users, features: FEATURES,
      });
    };
    status(force);
    // Portraits not drawn yet: once they are, the console gets them too.
    const waiting = (game.users.contents ?? []).map(portraitSrc).filter((src): src is string => !!src && portraitNow(src) === undefined);
    if (waiting.length) void Promise.all(waiting.map(portrait)).then(() => status(false));
  }

  #lastScenes = '';

  /**
   * The world's scenes, the active one and which scene each player online looks at: Skald starts the pads bound to a
   * scene when it is activated, and plays a scene that some players were pulled to in a room of its own. Only a
   * change is sent.
   */
  sendScenes(force = false) {
    if (!this.connected || !game.scenes) return;
    const scenes = game.scenes.contents.map((s) => ({ id: s.id, name: s.navName || s.name || '—', playlist: s.playlist?.name ?? null }));
    const viewers = Object.fromEntries(game.users.contents.filter((u) => u.active && !u.isGM).map((u) => [u.id, u.viewedScene ?? null]));
    const msg: ClientMessage = { type: 'foundry.scenes', scenes, active: game.scenes.active?.id ?? null, viewers };
    const key = JSON.stringify(msg);
    if (!force && key === this.#lastScenes) return;
    this.#lastScenes = key;
    this.#send(msg);
  }

  #clients = new Map<string, PlayerAudioStatus>();
  #clientsTimer: number | undefined;

  /** A player (or the game master) reported whether they hear the deck. */
  clientStatus(status: PlayerAudioStatus) {
    this.#clients.set(status.userId, status);
    this.#queueClients();
  }

  /** A player left the world. */
  clientGone(userId: string) {
    if (this.#clients.delete(userId)) this.#queueClients();
  }

  #queueClients() {
    window.clearTimeout(this.#clientsTimer);
    this.#clientsTimer = window.setTimeout(() => this.#sendClients(), 300);
  }

  #sendClients() {
    this.#send({ type: 'foundry.clients', clients: [...this.#clients.values()] });
  }

  /** The browser may be keeping this page from the app (an http Foundry, a refused permission): say how to fix it. */
  async #diagnose() {
    const problem = await accessProblem(this.url()).catch(() => null);
    if (this.connected) return;
    const changed = problem?.kind !== this.problem?.kind;
    this.problem = problem;
    if (changed) this.onChange?.();
    if (!problem || this.#warnedProblem) return;
    this.#warnedProblem = true;
    ui.notifications.warn(problem.kind === 'insecure'
      ? tr('Skald: нет связи с программой. Адрес Foundry начинается с http://, и браузер закрывает связь. Откройте панель Skald во вкладке «Плейлисты». Она показывает, что делать.')
      : tr('Skald: нет связи с программой. Браузер не разрешает связь с программами на этом компьютере. Откройте панель Skald во вкладке «Плейлисты». Она показывает, что делать.'));
  }

  #send(msg: unknown) {
    if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(msg));
  }

  #onMessage(msg: ServerMessage) {
    if (msg.type === 'audio') this.dispatch(msg.cmd);
    else if (msg.type === 'audio.snapshot') this.dispatch({ op: 'snapshot', snapshot: this.#stampSnapshot(msg.snapshot) });
    else if (msg.type === 'playback.state') {
      this.view = msg.state;
      this.skew = msg.serverTime - Date.now();
      for (const p of msg.state.playing) this.titles.set(p.id, p.title);
      if (this.titles.size > 200) for (const id of [...this.titles.keys()].slice(0, this.titles.size - 200)) this.titles.delete(id);
      this.onChange?.();
    }
    else if (msg.type === 'upload.config') void this.uploader.configure(msg.folder);
    else if (msg.type === 'upload.request') this.uploader.request(msg.items);
    else if (msg.type === 'upload.status') { this.uploadStatus = msg.status; this.onChange?.(); }
    // The console imports the world's playlists: only read here.
    else if (msg.type === 'foundry.playlists.request') this.#send({ type: 'foundry.playlists', requestId: msg.requestId, playlists: readPlaylists() });
    else if (msg.type === 'foundry.sounds.fetch') this.sounds.request(msg.token, msg.items);
    else if (msg.type === 'pads.page') this.onPads?.(msg.page);
    else if (msg.type === 'board.changed') this.onBoardChanged?.();
    else if (msg.type === 'lang.pack') { if (takeLanguagePack(msg.pack)) this.onChange?.(); }
    else if (msg.type === 'addons.changed' && msg.kind === 'languages' && wantsPack()) this.#send({ type: 'foundry.lang', lang: foundryLang() });
    // A refused command from the panel ("Дека B пуста…"): say it where the game master looks.
    else if (msg.type === 'error') ui.notifications.warn(`Skald: ${translate(msg.message)}`);
  }

  /** The server's snapshot is "as of now": pin its positions and moves to the Foundry clock. */
  #stampSnapshot(snap: PlaybackSnapshot): PlaybackSnapshot {
    const now = game.time.serverTime;
    const params = Object.fromEntries(Object.entries(snap.params ?? {}).map(([k, r]) => [k, { ...r, at: now }]));
    return { ...snap, sounds: snap.sounds.map((s) => ({ ...s, at: now })), params };
  }

  /** Timed commands get an absolute Foundry time; a batch shares one clock so its parts stay together. */
  #stamp(cmd: AudioCommand, base: number): AudioCommand {
    switch (cmd.op) {
      case 'play':
      case 'stop':
      case 'param':
      case 'seek':
        return { ...cmd, at: base + (cmd.delayMs ?? 0) };
      case 'batch':
        return { ...cmd, cmds: cmd.cmds.map((c) => this.#stamp(c, base)) };
      default:
        return cmd;
    }
  }

  /** The pads window wants a page of pads (absent: the first). */
  requestPads(page?: number) {
    this.#send({ type: 'foundry.pads', ...(page ? { page } : {}) });
  }

  /** A command from the panel, as if pressed on the console (only the basic live ones are accepted). */
  command(cmd: ConsoleCommand) {
    if (!this.connected) { ui.notifications.warn(tr('Skald: пульт не подключён.')); return; }
    this.#send(cmd);
  }

  /** Stamp a command with the Foundry clock, play it here and send it to every other client. */
  dispatch(cmd: AudioCommand) {
    // Starts get a head start so every client begins together; a lone fader move or stop happens at once.
    const lead = cmd.op === 'play' || cmd.op === 'batch' || cmd.op === 'seek' ? LEAD_MS : 0;
    const stamped = this.#stamp(cmd, game.time.serverTime + lead);
    this.engine.apply(stamped);
    const out: SocketMessage = { kind: 'cmd', cmd: stamped };
    game.socket.emit(CHANNEL, out);
  }
}
