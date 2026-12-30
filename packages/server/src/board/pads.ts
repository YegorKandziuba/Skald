// What pressing a pad does, for each pad type, and what pressing it again does while it still plays.
import { padRepress, tagRulesLabel, type Pad, type PadWhere, type PoolPadConfig, type Repress } from '@skald/shared';
import type { LibraryRepo } from '../library/repo.ts';
import type { PlaybackService } from '../playback/service.ts';
import type { QueueService } from '../playlists/queue.ts';
import type { RoomQueues } from '../playlists/rooms.ts';
import { BoardError, type BoardRepo } from './repo.ts';

/** A second press this soon after the first is a double tap by mistake: it does not stop what the first one started. */
const DOUBLE_TAP_MS = 400;

export class PadRunner {
  /** Tag pools draw from a shuffled bag, so a track does not come back before the others have played. */
  #bags = new Map<number, string[]>();
  #last = new Map<number, string>();
  #pressed = new Map<number, number>();

  constructor(
    private readonly board: BoardRepo, private readonly repo: LibraryRepo, private readonly playback: PlaybackService,
    private readonly queue: QueueService, private readonly rooms: RoomQueues,
  ) {}

  /** Press a pad. `where`: play it there this once (a pad dropped on a room or a player), whatever the pad says. */
  trigger(padId: number, _action?: 'next', where?: unknown) {
    const pad = this.board.pad(padId);
    if (!pad) throw new BoardError('Пэд не найден');
    const place = cleanWhere(where);
    const run = place ? { ...pad, config: { ...pad.config, where: place } } as Pad : pad;
    // A pad set to play in a room that has since been removed.
    const at = 'where' in run.config ? run.config.where : undefined;
    if (at && 'room' in at && !this.playback.hasRoom(at.room)) {
      throw new BoardError(place ? 'Комната не найдена' : `Комнаты пэда «${pad.label}» больше нет. Выберите в окне пэда другое место`);
    }
    const now = Date.now();
    const quick = now - (this.#pressed.get(padId) ?? -Infinity) < DOUBLE_TAP_MS;
    this.#pressed.set(padId, now);
    const playing = this.#playing(run);
    if (playing.length) {
      const again: Repress = padRepress(run, this.playback.settings.repress);
      if (again === 'ignore' || (again === 'stop' && quick)) return;
      if (again === 'stop') return this.#stop(run, playing);
    }
    this.#run(run);
  }

  /**
   * Start a pad unless what it plays already plays there (a scene the players come back to does not restart its
   * music). `where`: play it there instead of where the pad says. Returns whether it started anything.
   */
  start(pad: Pad, where?: PadWhere): boolean {
    const run = where ? { ...pad, config: { ...pad.config, where } } as Pad : pad;
    if (this.#playing(run).length) return false;
    this.#run(run);
    return true;
  }

  /**
   * What this pad started that still plays in its place, as ids of sounds (`deck:A` for a deck): the track on an
   * audible deck or as the room's music, the pool's last track, the playlist's current track, the layers of a scene
   * (all of them: a scene only partly on is brought back whole), the sound effect.
   */
  #playing(pad: Pad): string[] {
    const where = 'where' in pad.config ? pad.config.where : undefined;
    const music = (trackId: string) => (where ? this.playback.soundsOf(trackId, where) : this.#decksWith(trackId));
    switch (pad.type) {
      case 'track': return music(pad.config.trackId);
      case 'tag_pool': {
        const last = this.#last.get(pad.id);
        if (!last) return [];
        return pad.config.kind === 'music' ? music(last) : this.playback.soundsOf(last, where);
      }
      case 'playlist': {
        if (where && 'room' in where) {
          const q = this.rooms.view(where.room);
          const id = q?.playlistId === pad.config.playlistId ? this.playback.roomMusicId(where.room) : null;
          return id ? [id] : [];
        }
        const q = this.queue.view();
        return q?.active && q.playlistId === pad.config.playlistId && q.current ? this.#decksWith(q.current.trackId) : [];
      }
      case 'ambience_layer': case 'sfx': return this.playback.soundsOf(pad.config.trackId, where);
      case 'ambience_scene': {
        const on = pad.config.layers.map((l) => this.playback.soundsOf(l.trackId, where));
        return on.length && on.every((ids) => ids.length) ? on.flat() : [];
      }
    }
  }

  #decksWith(trackId: string): string[] {
    return (['A', 'B'] as const).filter((d) => {
      const st = this.playback.deckState(d);
      return st.trackId === trackId && st.status === 'playing';
    }).filter(() => this.playback.musicAudible(trackId)).map((d) => `deck:${d}`);
  }

  /** Fade out what the pad started (a playlist lets go of the decks first, so it does not start its next track). */
  #stop(pad: Pad, playing: string[]) {
    if (pad.type === 'playlist' && !('where' in pad.config && pad.config.where)) this.queue.stop();
    for (const id of playing) {
      if (id.startsWith('deck:')) this.playback.deckStop(id.slice(5) as 'A' | 'B');
      else this.playback.stop(id);
    }
  }

  #run(pad: Pad) {
    switch (pad.type) {
      case 'track': {
        const { trackId, mode, preset, where } = pad.config;
        // In a room the track is the room's music: the decks stay with the table.
        if (where) return this.playback.play({ trackId, ...where });
        if (mode === 'cue') this.playback.load(trackId);
        else this.playback.play({ trackId, preset: preset ?? undefined });
        return;
      }
      case 'tag_pool': {
        // Pressing the pad again (or "next") moves on to another track from the pool.
        const { preset, where } = pad.config;
        return this.playback.play({ trackId: this.#draw(pad.id, pad.config, where), preset: preset ?? undefined, ...where });
      }
      case 'playlist': {
        const { playlistId, where } = pad.config;
        if (where && 'to' in where) throw new BoardError('Плейлист можно включить за столом или в комнате, но не шёпотом');
        return where ? this.rooms.start(where.room, playlistId) : this.queue.start(playlistId);
      }
      case 'ambience_layer': {
        // Pressed again with "again": the layer starts over from its beginning.
        const { trackId, volume, where } = pad.config;
        for (const id of this.playback.soundsOf(trackId, where)) this.playback.stop(id, 1200);
        this.playback.play({ trackId, volume, ...where });
        return;
      }
      case 'ambience_scene':
        if (!pad.config.layers.length) throw new BoardError('Сцена не имеет слоёв. Добавьте их в окне пэда');
        return this.playback.applyScene(pad.config.layers, pad.config.where);
      case 'sfx': {
        const { trackId, duck, where } = pad.config;
        const t = this.repo.get(trackId);
        const on = this.playback.soundsOf(trackId, where);
        // A looping effect (a clock, a boiling pot) cannot play twice, so pressing it again stops it; a one-shot fires
        // again on every press.
        if (t?.playback === 'loop' && on.length) for (const id of on) this.playback.stop(id);
        else this.playback.play({ trackId, duck, ...where });
        return;
      }
    }
  }

  /** A track from the pool, not the one playing in that place now (the decks at the table, the room's music in a room). */
  #draw(padId: number, cfg: PoolPadConfig, where?: PadWhere): string {
    const pool = this.repo.list({ kind: cfg.kind, tags: cfg.tags, not: cfg.not, match: cfg.match })
      .filter((t) => t.cacheStatus === 'ready' && !t.missing)
      .map((t) => t.id);
    if (!pool.length) throw new BoardError(`В пуле нет готовых треков с тегами ${tagRulesLabel(cfg) || '(теги не выбраны)'}`);
    const current = pool.filter((id) => (!where && this.playback.musicAudible(id)) || this.playback.soundsOf(id, where).length);
    let bag = (this.#bags.get(padId) ?? []).filter((id) => pool.includes(id) && !current.includes(id));
    if (!bag.length) {
      bag = pool.filter((id) => !current.includes(id));
      if (!bag.length) bag = [...pool];
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j]!, bag[i]!]; }
      // A fresh shuffle should not start with the track that just played.
      const last = this.#last.get(padId);
      if (bag.length > 1 && bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1]!, bag[0]!];
    }
    const next = bag.pop()!;
    this.#bags.set(padId, bag);
    this.#last.set(padId, next);
    return next;
  }
}

/** A place sent with a command: a room, or players to whisper to; anything else means none. */
function cleanWhere(w: unknown): PadWhere | undefined {
  if (!w || typeof w !== 'object') return undefined;
  const o = w as { room?: unknown; to?: unknown };
  if (typeof o.room === 'string' && o.room) return { room: o.room };
  if (Array.isArray(o.to)) {
    const to = o.to.filter((x): x is string => typeof x === 'string' && !!x);
    if (to.length) return { to };
  }
  return undefined;
}
