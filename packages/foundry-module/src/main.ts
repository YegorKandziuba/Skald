// Skald: entry point of the Foundry module.
// The active GM connects to the Companion server; every client (GM and players) plays through the same engine.
import type { PlayerAudioStatus, SocketMessage } from '@skald/shared';
import { Bridge, CHANNEL, httpBase, MODULE_ID } from './bridge.ts';
import { AudioEngine } from './engine.ts';
import { loopBuffer } from './loop.ts';
import { guideApp } from './guide.ts';
import { DeckPanel } from './panel.ts';
import { Uploader } from './uploader.ts';
import { tr } from './i18n.ts';

let engine: AudioEngine | null = null;
let bridge: Bridge | null = null;
let panel: DeckPanel | null = null;

/** The console's page: the same host and port as the WebSocket the module talks to. */
function consoleUrl() {
  return httpBase(game.settings.get(MODULE_ID, 'companionUrl') as string);
}

/** The module was called «Аудио-дека» (id audio-deck) before 0.12: its old setting moves over once. */
function takeOverOldSetting() {
  try {
    const old = localStorage.getItem('audio-deck.companionUrl');
    if (old && !localStorage.getItem('skald.companionUrl')) localStorage.setItem('skald.companionUrl', old);
  } catch { /* no storage */ }
}

/** The old module (before the rename) still on: both would play every sound twice, so Skald waits. */
function oldModuleActive() {
  return !!(game.modules.get('audio-deck') as { active?: boolean } | undefined)?.active;
}

Hooks.once('init', () => {
  takeOverOldSetting();
  game.settings.register(MODULE_ID, 'companionUrl', {
    name: 'SKALD.UrlName',
    hint: 'SKALD.UrlHint',
    scope: 'client',
    config: true,
    type: String,
    default: 'ws://localhost:30100/ws',
    requiresReload: true,
  });
  // The guide, also for players (what to do when they hear nothing).
  game.settings.registerMenu(MODULE_ID, 'guide', {
    name: 'SKALD.GuideName',
    label: 'SKALD.GuideLabel',
    hint: 'SKALD.GuideHint',
    icon: 'fa-solid fa-book',
    type: guideApp(),
    restricted: false,
  });
});

Hooks.once('ready', () => {
  if (oldModuleActive()) {
    if (game.user.isGM) ui.notifications.error(tr('Skald: отключите старый модуль «Аудио-дека» в «Управлении модулями». Skald его заменяет, а пока включены оба, звук играл бы дважды — поэтому Skald пока не запускается.'), { permanent: true });
    return;
  }
  engine = new AudioEngine();
  const isActiveGM = !!game.users.activeGM?.isSelf;

  let lastError: string | null = null;
  /** Whether this client hears the deck: sent to the game master, who shows it on the console. */
  const status = (): PlayerAudioStatus => ({ userId: game.user.id, name: game.user.name, isGM: game.user.isGM, unlocked: !!engine?.audible, error: lastError });
  const report = () => {
    if (bridge) bridge.clientStatus(status());
    else { const msg: SocketMessage = { kind: 'clientStatus', status: status() }; game.socket.emit(CHANNEL, msg); }
  };
  engine.onError = (message) => {
    if (message === lastError) return;
    lastError = message;
    report();
  };

  game.socket.on(CHANNEL, (msg: SocketMessage) => {
    if (!engine) return;
    if (msg.kind === 'clientStatus') { bridge?.clientStatus(msg.status); return; }
    if (msg.kind === 'cmd') engine.apply(msg.cmd);
    else if (msg.kind === 'snapshot' && msg.to === game.user.id) engine.reconcile(msg.snapshot);
    else if (msg.kind === 'snapshotRequest' && game.users.activeGM?.isSelf) {
      const reply: SocketMessage = { kind: 'snapshot', to: msg.userId, snapshot: engine.snapshot() };
      game.socket.emit(CHANNEL, reply);
    }
  });

  if (isActiveGM) {
    bridge = new Bridge(engine, () => game.settings.get(MODULE_ID, 'companionUrl') as string);
    bridge.start();
    // The game master's deck panel in the Playlists sidebar (drawn again with the sidebar).
    panel = new DeckPanel(bridge, engine, consoleUrl);
    const pads = panel.pads;
    bridge.onChange = () => { panel?.render(); pads.update(); };
    bridge.onPads = (page) => pads.show(page);
    bridge.onBoardChanged = () => pads.boardChanged();
    Hooks.on('renderPlaylistDirectory', (_app: unknown, html: HTMLElement | { 0?: HTMLElement }) => panel?.mount(html instanceof HTMLElement ? html : html[0]));
    panel.mount(ui.playlists?.element);
  } else {
    // A player who joined late or pressed F5 asks the GM what is playing right now.
    const request: SocketMessage = { kind: 'snapshotRequest', userId: game.user.id };
    game.socket.emit(CHANNEL, request);
  }

  // Report once now, again when the first click unlocks audio; the game master drops players who leave.
  window.setTimeout(report, 1500);
  if (game.audio.locked) void game.audio.awaitFirstGesture().then(() => window.setTimeout(report, 300));
  Hooks.on('userConnected', (user: { id: string }, connected: boolean) => {
    if (!connected) bridge?.clientGone(user.id);
    else if (bridge) window.setTimeout(report, 2000);
  });
  // Scenes: one activated, added, renamed or removed, or a player pulled to another one.
  for (const hook of ['createScene', 'updateScene', 'deleteScene', 'canvasReady', 'renderSceneNavigation', 'userConnected']) Hooks.on(hook, () => window.setTimeout(() => bridge?.sendScenes(), 50));
  // The console's rooms show the world's users with their names, colours and their characters' tokens.
  for (const hook of ['createUser', 'updateUser', 'deleteUser']) Hooks.on(hook, () => bridge?.sendStatus());
  // A character's picture or token changed (not its hit points: those change all through a fight).
  Hooks.on('updateActor', (actor: unknown, changes: unknown) => {
    const id = (actor as { id?: string } | null)?.id;
    const c = changes as { img?: unknown; prototypeToken?: { texture?: { src?: unknown } } } | null;
    if (c?.img === undefined && c?.prototypeToken?.texture?.src === undefined) return;
    if (id && game.users.contents.some((u) => u.character?.id === id)) bridge?.sendStatus();
  });

  const mod = game.modules.get(MODULE_ID);
  // loopBuffer: for checking a loop seam from the console.
  if (mod) mod.api = { get engine() { return engine; }, get bridge() { return bridge; }, get panel() { return panel; }, loopBuffer, Uploader };
});
