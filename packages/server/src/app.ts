// The Companion server as a library: the command-line entry and the desktop app both start it through here.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import type { ConsoleCommand, ServerInfo } from '@skald/shared';
import { registerCompression } from './http/compress.ts';
import { originOf, registerGuard } from './http/guard.ts';
import { registerMaintenanceRoutes } from './http/maintenance.ts';
import { registerSetupRoutes } from './http/setup.ts';
import { UploadService } from './upload/service.ts';
import { padTrackIds } from './board/repo.ts';
import type { Client } from './ws/hub.ts';
import { loadConfig, type AppConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { BoardRepo } from './board/repo.ts';
import { SceneDirector } from './board/scenes.ts';
import { PadRunner } from './board/pads.ts';
import { foundryPadPage } from './board/foundryPads.ts';
import { registerBoardRoutes } from './http/board.ts';
import { registerAddonRoutes } from './http/addons.ts';
import { AddonStore } from './addons/store.ts';
import { registerPlaylistRoutes } from './http/playlists.ts';
import { registerFoundryRoutes, registerModuleRoutes } from './http/foundry.ts';
import { FoundryImport } from './foundry/import.ts';
import { localModule } from './foundry/module.ts';
import { QueueService } from './playlists/queue.ts';
import { RoomQueues } from './playlists/rooms.ts';
import { PlaylistRepo } from './playlists/repo.ts';
import { registerRoutes } from './http/routes.ts';
import { audioFileOf, LibraryRepo, playsOriginal } from './library/repo.ts';
import { TrackRemoval } from './library/removal.ts';
import { Scanner } from './library/scanner.ts';
import { PlaybackService } from './playback/service.ts';
import { loadMixSettings, saveMixSettings } from './playback/settings.ts';
import { loadRooms, saveRooms } from './playback/rooms.ts';
import { LayerCopies } from './library/layer-copies.ts';
import { cutClip } from './media/ffmpeg.ts';
import { Hub } from './ws/hub.ts';

export const VERSION = '0.17.0';

/** A copy of the database once a day, the last two weeks kept: tags, marks and edits live only there. */
async function backupDatabase(sqlite: { backup: (file: string) => Promise<unknown> }, dataDir: string) {
  const dir = path.join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(dir, `skald-${day}.sqlite`);
  if (!existsSync(file)) await sqlite.backup(file);
  // Copies from before the rename (audio-deck-…) age out the same way.
  const old = readdirSync(dir).filter((f) => /^(?:skald|audio-deck)-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)).sort((a, b) => a.slice(-17).localeCompare(b.slice(-17))).slice(0, -14);
  for (const f of old) rmSync(path.join(dir, f), { force: true });
}

export interface ServerOptions {
  /** Path of config.json. */
  configFile: string;
  /** Folder that relative paths in the config resolve against. */
  baseDir: string;
  /** Drizzle migrations folder. */
  migrationsDir: string;
  /** Built web console to serve at "/", if any. */
  webDist: string | null;
  /** Show request logs (development). */
  verbose?: boolean;
  /** The console saved new settings: the owner should restart the server with them. */
  onSettingsChanged?: () => void;
  /** Write the server log to this file (the desktop app keeps it in its data folder). */
  logFile?: string;
  /** The Foundry module this app carries (desktop app): it can be put into a Foundry on this computer. */
  moduleDir?: string;
}

export interface RunningServer {
  cfg: AppConfig;
  port: number;
  lanUrls: string[];
  stop: () => Promise<void>;
}

export function lanUrls(port: number): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => `http://${n!.address}:${port}`);
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const cfg = loadConfig(opts.configFile, opts.baseDir);
  const { db, sqlite } = openDb(cfg.dataDirAbs, opts.migrationsDir);
  const hub = new Hub(VERSION);
  const upload = cfg.delivery === 'upload';
  const repo = new LibraryRepo(db, cfg.cacheFolder, upload);
  const scanner = new Scanner(cfg, db, repo, hub);
  const playback = new PlaybackService(repo, hub, { load: () => loadMixSettings(db), save: (m) => saveMixSettings(db, m) }, { load: () => loadRooms(db), save: (r) => saveRooms(db, r) });
  // Loops of long (streamed) tracks play from a short clip of that part, cut into the Foundry cache.
  playback.loopClipper = async (trackId, start, end, smoothMs) => {
    const row = repo.row(trackId);
    // A Foundry sound played as it is: the clip is cut from its source file (Skald keeps no copy of it).
    const audio = row ? audioFileOf(row) : null;
    if (!row || !audio || !existsSync(audio)) throw new Error('копия трека для Foundry не найдена');
    const pad = smoothMs / 1000 + 0.25;
    const from = Math.max(0, start - pad);
    const to = Math.min(row.durationSec ?? end + pad, end + pad);
    const dir = path.join(cfg.cacheDir, 'loops');
    mkdirSync(dir, { recursive: true });
    // Named by the file it is cut from too: switching how a Foundry sound plays must not reuse the other one's clip.
    const name = `${trackId}${playsOriginal(row) ? '-src' : ''}-${Math.round(from * 1000)}-${Math.round(to * 1000)}.ogg`;
    const out = path.join(dir, name);
    if (!existsSync(out)) await cutClip(audio, out, from, to - from);
    // Upload mode: the clip has to reach Foundry first (about a second more).
    const src = uploads ? await uploads.ensureFile(`loops/${name}`) : `${cfg.cacheFolder}/loops/${name}`;
    return { src, offset: from };
  };
  /** Foundry's Data folder when Foundry runs on this computer; empty when it is on a server. */
  const localFoundryData = cfg.delivery === 'local' ? cfg.foundryDataPath : '';
  const playlists = new PlaylistRepo(db);
  const queue = new QueueService(playlists, playback, repo);
  const roomQueues = new RoomQueues(playlists, playback, repo);
  const board = new BoardRepo(db);
  // Community themes and languages: a saved file reaches every console and the Foundry module at once.
  const addons = new AddonStore(cfg.dataDirAbs, (kind, id) => hub.broadcast({ type: 'addons.changed', kind, id }));
  const foundryImport = new FoundryImport({
    db, hub, playlists, cacheFolder: cfg.cacheFolder,
    foundryData: localFoundryData,
    downloadDir: path.join(cfg.dataDirAbs, 'foundry-files'),
    adopt: (file, origin) => scanner.adopt(file, origin),
  });
  board.ensureDefault();
  // Upload mode: the module in the game master's Foundry uploads the copies; playlist and pad tracks go first.
  const uploads = upload ? new UploadService({
    repo, hub, folder: cfg.cacheFolder, cacheDir: cfg.cacheDir,
    priority: () => new Set([...playlists.list().flatMap((p) => p.trackIds), ...board.board().pads.flatMap((p) => padTrackIds(p))]),
  }) : null;
  // Long ambience layers that repeat only a part of their track play from a copy of that part.
  const layerCopies = new LayerCopies({
    repo, cacheDir: cfg.cacheDir, cacheFolder: cfg.cacheFolder, uploads, inUse: (src) => playback.plays(src),
    onChange: (id, ready) => {
      const track = repo.get(id);
      if (track) hub.broadcast({ type: 'library.track', track }, 'console');
      if (ready) playback.relayer(id);
    },
  });
  playback.layerCopy = (id) => layerCopies.src(id);
  scanner.onTranscoded = (id) => { uploads?.pump(); layerCopies.sync(id); };
  const pads = new PadRunner(board, repo, playback, queue, roomQueues);
  // Foundry scenes start their pads: at the table when activated, in a room of their own for players pulled there.
  const scenes = new SceneDirector({
    board, pads, playback, queue,
    problem: (message) => { app.log.warn(message); hub.broadcast({ type: 'error', message }, 'console'); },
  });
  /** Music the user puts on the decks by hand: the playlist steps aside first. */
  const manualMusic = (cmd: ConsoleCommand): boolean => {
    switch (cmd.type) {
      case 'cmd.deck.load': case 'cmd.deck.eject': return true;
      // Music sent into a room leaves the decks (and the playlist on them) alone.
      case 'cmd.play': return repo.get(cmd.trackId)?.kind === 'music' && !cmd.room;
      case 'cmd.pad': {
        if (cmd.where) return false;
        const p = board.pad(cmd.padId);
        return (p?.type === 'track' && !p.config.where) || (p?.type === 'tag_pool' && p.config.kind === 'music' && !p.config.where);
      }
      default: return false;
    }
  };
  /** Sound for some players only: a room or a whisper. */
  const personal = (cmd: ConsoleCommand): boolean => {
    if (cmd.type === 'cmd.play') return !!cmd.room || !!cmd.to?.length;
    if (cmd.type === 'cmd.pad') { const p = board.pad(cmd.padId); return !!cmd.where || (!!p && 'where' in p.config && !!p.config.where); }
    return cmd.type === 'cmd.room.playlist';
  };
  /** Modules before 0.16 play every sound to everyone: a room or a whisper would reach all the players. */
  const roomsUnderstood = (client: Client | null = hub.foundryClient) => !client?.foundry || !!client.foundry.features?.includes('rooms');

  // forceCloseConnections: a restart (new settings) must not wait for an open console page or a long download.
  const app = Fastify({ forceCloseConnections: true, logger: { level: opts.verbose ? 'info' : 'warn', ...(opts.logFile ? { file: opts.logFile } : {}) } });
  void backupDatabase(sqlite, cfg.dataDirAbs).catch((err) => app.log.error(`Не удалось сделать копию базы: ${(err as Error).message}`));

  /**
   * A freshly connected Foundry first tells what it is playing: a restarted server picks that up instead of
   * silencing the players. Without an answer (an older module) the server sends its own state.
   */
  const awaitingState = new Map<Client, NodeJS.Timeout>();
  const sendState = (client: Client) => {
    const snapshot = playback.snapshot();
    if (!roomsUnderstood(client)) snapshot.sounds = snapshot.sounds.filter((s) => !s.room && !s.to);
    hub.send(client, { type: 'audio.snapshot', snapshot });
  };

  hub.handlers = {
    onConsoleHello: (client) => {
      hub.send(client, { type: 'playback.state', state: playback.view(), serverTime: Date.now() });
      if (uploads) hub.send(client, { type: 'upload.status', status: uploads.status });
    },
    onFoundryHello: (client) => {
      // The panel inside Foundry shows what plays (track names, decks, playlist).
      hub.send(client, { type: 'playback.state', state: playback.view(), serverTime: Date.now() });
      // Who is in which room, before anything plays: a restarted server that picks up what Foundry plays sends no snapshot.
      hub.send(client, { type: 'audio', cmd: { op: 'audience', audience: playback.audience(), fadeMs: 0 } });
      awaitingState.set(client, setTimeout(() => { awaitingState.delete(client); sendState(client); }, 1500));
      uploads?.hello(client);
    },
    onFoundryGone: (client) => { uploads?.gone(client); foundryImport.gone(client); },
    onFoundryReport: (report, client) => {
      if (report.type === 'foundry.ended') return playback.ended(report.id);
      if (report.type === 'foundry.storage') { uploads?.storage(client, report.files); return layerCopies.retry(); }
      if (report.type === 'foundry.uploaded') return uploads?.uploaded(report.key, report.path);
      if (report.type === 'foundry.uploadFailed') return uploads?.failed(report.key, report.error);
      if (report.type === 'foundry.playlists') return foundryImport.receive(report.requestId, report.playlists);
      if (report.type === 'foundry.sounds.ack') return foundryImport.ack(report.token);
      if (report.type === 'foundry.sounds.failed') return foundryImport.failed(report.token, report.key, report.error);
      if (report.type === 'foundry.lang') {
        hub.send(client, { type: 'lang.pack', pack: addons.languageFor(report.lang) });
        return;
      }
      if (report.type === 'foundry.scenes') {
        if (client.scenes) scenes.report(client.foundry?.world ?? '', client.scenes);
        return;
      }
      if (report.type === 'foundry.pads') {
        const page = foundryPadPage(board, repo, playlists, report.page);
        if (page) hub.send(client, { type: 'pads.page', page });
        return;
      }
      if (report.type === 'foundry.state') {
        clearTimeout(awaitingState.get(client));
        awaitingState.delete(client);
        if (playback.adopt(report.snapshot)) app.log.warn(`Подхватил то, что уже играет в Foundry: ${report.snapshot.sounds.length} звук(ов)`);
        else sendState(client);
        return;
      }
      if (report.type === 'foundry.status') app.log.warn(`Foundry на связи: мир «${report.world}», ${report.user}, v${report.version}`);
    },
    onConsoleCommand: (cmd) => {
      if (personal(cmd) && !roomsUnderstood()) throw new Error('Модуль Skald в Foundry устарел. Он играет это всем игрокам. Обновите модуль, чтобы использовать комнаты и шёпот.');
      if (manualMusic(cmd)) queue.detach();
      switch (cmd.type) {
        case 'cmd.play': playback.play(cmd); break;
        case 'cmd.stop': playback.stop(cmd.id, cmd.fadeMs); break;
        case 'cmd.volume': playback.setVolume(cmd.id, cmd.volume); break;
        case 'cmd.bus': playback.setBus(cmd.bus, cmd.volume); break;
        case 'cmd.fadeOutAll': playback.fadeOutAll(cmd.fadeMs); break;
        case 'cmd.hardStop': playback.hardStop(); break;
        case 'cmd.deck.load': playback.load(cmd.trackId, cmd.deck); break;
        case 'cmd.deck.play': playback.deckPlay(cmd.deck); break;
        case 'cmd.deck.pause': playback.deckPause(cmd.deck); break;
        case 'cmd.deck.stop': playback.deckStop(cmd.deck); break;
        case 'cmd.deck.eject': playback.deckEject(cmd.deck); break;
        case 'cmd.deck.volume': playback.deckVolume(cmd.deck, cmd.volume); break;
        case 'cmd.deck.loop': playback.deckLoop(cmd.deck, cmd.loop); break;
        case 'cmd.deck.seek': playback.deckSeek(cmd.deck, cmd.sec); break;
        case 'cmd.deck.loopRegion': playback.deckLoopRegion(cmd.deck, cmd.start, cmd.end); break;
        case 'cmd.talk': playback.talk(cmd.on); break;
        case 'cmd.xfade': playback.xfade(cmd.x); break;
        case 'cmd.transition': playback.transition(cmd.preset, cmd.ms); break;
        case 'cmd.mix.settings': playback.updateSettings(cmd.settings); break;
        case 'cmd.pad': pads.trigger(cmd.padId, cmd.action, cmd.where); break;
        case 'cmd.pad.move':
          if (!Number.isInteger(cmd.padId) || !Number.isInteger(cmd.slot)) throw new Error('Неверная ячейка');
          board.movePad(cmd.padId, cmd.slot);
          hub.broadcast({ type: 'board.changed' });
          break;
        case 'cmd.queue.start': queue.start(cmd.playlistId, cmd.index); break;
        case 'cmd.queue.next': queue.next(); break;
        case 'cmd.queue.stop': queue.stop(); break;
        case 'cmd.queue.resume': queue.resume(); break;
        case 'cmd.room.create': playback.createRoom(cmd.name, cmd.mode, cmd.players); break;
        case 'cmd.room.update': playback.updateRoom(cmd.room, cmd); break;
        case 'cmd.room.remove': playback.removeRoom(cmd.room); break;
        case 'cmd.room.move': playback.movePlayer(cmd.userId, cmd.room); break;
        case 'cmd.room.monitor': playback.setMonitor(cmd.room); break;
        case 'cmd.room.playlist': roomQueues.start(cmd.room, cmd.playlistId, cmd.index); break;
        case 'cmd.room.next': roomQueues.next(cmd.room); break;
      }
    },
  };

  registerGuard(app, (m) => app.log.warn(m), [originOf(cfg.foundryUrl)].filter((o): o is string => !!o));
  registerCompression(app);
  // Big messages (a batch of tracks after tagging hundreds at once) go packed; the frequent small ones do not.
  await app.register(websocket, { options: { perMessageDeflate: { threshold: 8 * 1024, serverNoContextTakeover: true, clientNoContextTakeover: true } } });

  // Web-ready audio from the Foundry Data cache: the same files Foundry serves, used here for headphone preview.
  if (cfg.cacheDir && existsSync(cfg.cacheDir)) {
    await app.register(fastifyStatic, { root: cfg.cacheDir, prefix: '/media/', acceptRanges: true, cacheControl: false });
  }

  if (opts.webDist && existsSync(opts.webDist)) {
    const webDist = opts.webDist;
    // Files are looked up when asked for, not listed once at start: a page built while the server runs
    // (an update, a developer's rebuild) is served at once instead of its new scripts falling through to index.html.
    // preCompressed: the packed copies the build made next to each script (.br, .gz) go to browsers that take them.
    // Built scripts, styles and fonts carry a hash of their content in the name: one name, one content for good, so
    // the browser keeps them without asking again (a phone on Wi-Fi opens the console without a round of checks).
    // Everything else (the page, the service worker, the manifest) is checked on every load: a new build after an
    // update must reach the browser at once, or it would ask for scripts that are gone.
    const assets = path.join(webDist, 'assets') + path.sep;
    await app.register(fastifyStatic, {
      root: webDist, prefix: '/', decorateReply: false, preCompressed: true,
      setHeaders: (reply, file) => { if (path.resolve(file).startsWith(assets)) reply.header('cache-control', 'public, max-age=31536000, immutable'); },
    });
    app.setNotFoundHandler((req, reply) => {
      const at = req.url.split('?')[0]!;
      // Any other address is a screen of the app; a missing file (a script, a picture) is a plain 404, never
      // the page in its place, so the browser does not try to run HTML as a script.
      if (req.method === 'GET' && !at.startsWith('/api/') && !at.startsWith('/media/') && !path.extname(at)) {
        return reply.type('text/html').send(readFileSync(path.join(webDist, 'index.html')));
      }
      return reply.code(404).send({ error: 'Не найдено' });
    });
  }

  app.register(async (scope) => {
    scope.get('/ws', { websocket: true }, (socket) => hub.attach(socket));
  });

  const info = (): ServerInfo => ({
    version: VERSION, platform: process.platform, port: cfg.port, sourceDirs: cfg.sourceDirs, foundryDataPath: cfg.foundryDataPath, delivery: cfg.delivery, foundryUrl: cfg.foundryUrl,
    cacheFolder: cfg.cacheFolder, lanUrls: lanUrls(cfg.port), problems: cfg.problems,
    foundryModule: localModule(localFoundryData, opts.moduleDir),
  });
  registerRoutes(app, {
    repo, scanner, hub, info, cfg, configFile: opts.configFile, onSettingsChanged: opts.onSettingsChanged,
    removal: new TrackRemoval({ db, repo, scanner, playlists, board, playback, queue, rooms: roomQueues, hub }),
    onKindsChanged: (kinds) => { if (board.followKinds(kinds)) hub.broadcast({ type: 'board.changed' }); },
    onLoopAreas: (id) => { layerCopies.sync(id ?? undefined); if (id) playback.relayer(id); },
    onTagChanged: (from, to) => { if (board.followTag(from, to)) hub.broadcast({ type: 'board.changed' }); },
  });
  registerBoardRoutes(app, board, hub);
  registerPlaylistRoutes(app, playlists, queue, hub);
  await registerFoundryRoutes(app, foundryImport, hub);
  registerModuleRoutes(app, localFoundryData, opts.moduleDir);
  registerMaintenanceRoutes(app, { db, repo, hub, cfg, board, playlists, scanner, onRestored: () => layerCopies.sync() });
  registerSetupRoutes(app, { cfg });
  registerAddonRoutes(app, addons);

  await app.listen({ port: cfg.port, host: cfg.host });
  addons.watch();
  if (!cfg.problems.length) { await scanner.start(); layerCopies.sync(); }

  return {
    cfg,
    port: cfg.port,
    lanUrls: lanUrls(cfg.port),
    stop: async () => {
      addons.close();
      await Promise.all([scanner.stop(), layerCopies.stop()]);
      // Consoles and the Foundry module reconnect by themselves once the server is back.
      hub.closeAll();
      await app.close();
      sqlite.close();
    },
  };
}

/** Keeps one server running and restarts it when the settings change. */
export class ServerRunner {
  current: RunningServer | null = null;
  #restarting: Promise<void> | null = null;

  constructor(private readonly opts: Omit<ServerOptions, 'onSettingsChanged'>, private readonly onRestarted?: (s: RunningServer) => void) {}

  async start() {
    this.current = await startServer({ ...this.opts, onSettingsChanged: () => void this.restart() });
    return this.current;
  }

  async restart() {
    if (this.#restarting) return this.#restarting;
    this.#restarting = (async () => {
      // Let the HTTP response for the settings save go out first.
      await new Promise((r) => setTimeout(r, 300));
      await this.current?.stop();
      this.current = null;
      await this.start();
      if (this.current) this.onRestarted?.(this.current);
    })().finally(() => { this.#restarting = null; });
    return this.#restarting;
  }

  async stop() {
    await this.current?.stop();
    this.current = null;
  }
}
