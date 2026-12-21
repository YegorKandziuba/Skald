// Foundry scenes start the pads bound to them, so the game master does not have to.
//
// - The game master activates a scene: the table hears what is prepared for it. A scene changes only what it has: its
//   music replaces the music, its ambience replaces the ambience, its sounds play once. A scene with nothing prepared
//   changes nothing: the table plays on.
// - A player pulled to a scene that is not the active one hears that scene in a room of its own: Skald makes the room
//   with the first player and removes it when the last one leaves. A scene with nothing prepared makes no room: its
//   players keep hearing the table. A room the game master made is theirs: players in it are never moved.
// - Opening the world starts nothing: only a change of the active scene does (a reconnect does not restart a scene).
import { padFamily, type FoundryScene, type Pad, type PadWhere, type SceneLayer } from '@skald/shared';
import type { PlaybackService } from '../playback/service.ts';
import type { QueueService } from '../playlists/queue.ts';
import type { SceneReport } from '../ws/hub.ts';
import type { PadRunner } from './pads.ts';
import type { BoardRepo } from './repo.ts';

/** A room's name is short; a scene's name may not be. */
const ROOM_NAME = 40;

export interface SceneDirectorDeps {
  board: BoardRepo;
  pads: PadRunner;
  playback: PlaybackService;
  queue: QueueService;
  /** Something a scene could not start: the consoles show it. */
  problem: (message: string) => void;
}

export class SceneDirector {
  #world: string | null = null;
  /** The active scene at the last report; undefined before the first one (which starts nothing). */
  #active: string | null | undefined = undefined;
  /** The scene each player online looked at, at the last report. */
  #seen = new Map<string, string | null>();
  #scenes = new Map<string, FoundryScene>();

  constructor(private readonly d: SceneDirectorDeps) {}

  get enabled(): boolean {
    return this.d.playback.settings.sceneSound;
  }

  /** The pads a scene starts, in the board's order: projects, pages, cells. */
  padsOf(sceneId: string): Pad[] {
    const b = this.d.board.board();
    const order = new Map<number, number>();
    for (const p of b.projects) for (const g of p.pages) order.set(g.id, order.size);
    return b.pads
      .filter((p) => p.config.scenes?.some((s) => s.id === sceneId))
      .sort((a, b) => (order.get(a.pageId) ?? 0) - (order.get(b.pageId) ?? 0) || a.slot - b.slot);
  }

  /** What the module reports: the scenes, the active one, who looks at which. */
  report(world: string, r: SceneReport) {
    if (world !== this.#world) {
      this.#world = world;
      this.#active = undefined;
      this.#seen.clear();
    }
    this.#scenes = new Map(r.scenes.map((s) => [s.id, s]));
    const changed = this.#active !== undefined && r.active !== this.#active;
    this.#active = r.active;
    if (changed && r.active && this.enabled) this.#atTable(r.active);
    this.#placePlayers(r, changed);
  }

  /** The game master activated a scene: the table hears what is prepared for it. */
  #atTable(sceneId: string) {
    const list = this.padsOf(sceneId);
    if (!list.length) return;
    // A pad set to play in a room or to whisper keeps doing that; the rest play at the table.
    const placed = list.filter((p) => 'where' in p.config && p.config.where);
    for (const p of placed) this.#try(sceneId, () => this.d.pads.start(p));
    this.#play(sceneId, list.filter((p) => !placed.includes(p)));
  }

  /**
   * Start a scene's pads in one place (the table, or a scene's room): the first music pad (two would only replace each
   * other), every ambience layer at once (the place's other layers fade out), every sound once.
   */
  #play(sceneId: string, list: Pad[], room?: string) {
    const where: PadWhere | undefined = room ? { room } : undefined;
    const music = list.find((p) => padFamily(p) === 'music');
    if (music) {
      this.#try(sceneId, () => {
        // At the table a track or a pool takes the decks from the playlist playing there, as a press by hand does.
        if (!room && (music.type === 'track' || music.type === 'tag_pool') && this.#wouldStart(music)) this.d.queue.detach();
        this.d.pads.start(music, where);
      });
    }
    const layers = new Map<string, number>();
    for (const p of list) {
      if (p.type === 'ambience_layer') layers.set(p.config.trackId, p.config.volume);
      if (p.type === 'ambience_scene') for (const l of p.config.layers) layers.set(l.trackId, l.volume);
    }
    if (layers.size) {
      const all: SceneLayer[] = [...layers].map(([trackId, volume]) => ({ trackId, volume }));
      this.#try(sceneId, () => this.d.playback.applyScene(all, where ?? null));
    }
    for (const p of list) {
      const pool = p.type === 'tag_pool' && padFamily(p) !== 'music';
      if (p.type === 'sfx' || pool) this.#try(sceneId, () => this.d.pads.start(p, where));
    }
  }

  /** Whether starting this music pad would change what plays (it is not already on). */
  #wouldStart(pad: Pad): boolean {
    if (pad.type === 'track') return !this.d.playback.musicAudible(pad.config.trackId);
    return true;
  }

  /**
   * Players who moved to another scene: into that scene's room (made with the first of them), or back to the table.
   * \`all\`: the active scene changed, so everyone is looked at again; otherwise only the players who moved.
   */
  #placePlayers(r: SceneReport, all: boolean) {
    const pb = this.d.playback;
    const roomOf = (user: string) => pb.view().rooms.find((x) => x.players.includes(user));
    // Players who left the world leave their scene's room too.
    for (const user of [...this.#seen.keys()]) {
      if (user in r.viewers) continue;
      this.#seen.delete(user);
      const room = roomOf(user);
      if (room?.scene) pb.movePlayer(user, null);
    }
    for (const [user, scene] of Object.entries(r.viewers)) {
      const before = this.#seen.get(user);
      this.#seen.set(user, scene);
      if (!all && before === scene) continue;
      const current = roomOf(user);
      // A room the game master made: theirs to manage.
      if (current && !current.scene) continue;
      const target = this.enabled && scene && scene !== r.active && this.padsOf(scene).length ? scene : null;
      if (!target) {
        if (current) pb.movePlayer(user, null);
        continue;
      }
      if (current?.scene === target) continue;
      const room = pb.view().rooms.find((x) => x.scene === target);
      if (room) { pb.movePlayer(user, room.id); continue; }
      this.#try(target, () => {
        const name = (this.#scenes.get(target)?.name ?? '').trim().slice(0, ROOM_NAME);
        const id = pb.createRoom(name, 'replace', [user], target);
        // Whispers stay out: in a scene's room everything plays to everyone in it.
        this.#play(target, this.padsOf(target).filter((p) => !('where' in p.config && p.config.where && 'to' in p.config.where)), id);
      });
    }
    // A scene's room nobody is in any more: its sound fades out.
    for (const room of pb.view().rooms) if (room.scene && !room.players.length) pb.removeRoom(room.id);
  }

  #try(sceneId: string, fn: () => unknown) {
    try {
      fn();
    } catch (err) {
      const name = this.#scenes.get(sceneId)?.name ?? sceneId;
      this.d.problem(`Сцена Foundry «${name}»: ${(err as Error).message}`);
    }
  }
}
