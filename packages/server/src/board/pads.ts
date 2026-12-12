// What pressing a pad does, for each pad type.
import type { Pad, PoolPadConfig } from '@skald/shared';
import type { LibraryRepo } from '../library/repo.ts';
import type { PlaybackService } from '../playback/service.ts';
import type { QueueService } from '../playlists/queue.ts';
import { BoardError, type BoardRepo } from './repo.ts';

export class PadRunner {
  /** Tag pools draw from a shuffled bag, so a track does not come back before the others have played. */
  #bags = new Map<number, string[]>();
  #last = new Map<number, string>();

  constructor(private readonly board: BoardRepo, private readonly repo: LibraryRepo, private readonly playback: PlaybackService, private readonly queue: QueueService) {}

  trigger(padId: number, _action?: 'next') {
    const pad = this.board.pad(padId);
    if (!pad) throw new BoardError('Пэд не найден');
    this.#run(pad);
  }

  #run(pad: Pad) {
    switch (pad.type) {
      case 'track': {
        const { trackId, mode, preset } = pad.config;
        if (mode === 'cue') this.playback.load(trackId);
        else this.playback.play({ trackId, preset: preset ?? undefined });
        return;
      }
      case 'tag_pool':
        // Pressing the pad again (or "next") moves on to another track from the pool.
        return this.playback.play({ trackId: this.#draw(pad.id, pad.config), preset: pad.config.preset ?? undefined });
      case 'playlist':
        return this.queue.start(pad.config.playlistId);
      case 'ambience_layer': {
        const on = this.playback.soundsOf(pad.config.trackId);
        if (on.length) for (const id of on) this.playback.stop(id);
        else this.playback.play({ trackId: pad.config.trackId, volume: pad.config.volume });
        return;
      }
      case 'ambience_scene':
        if (!pad.config.layers.length) throw new BoardError('В сцене нет слоёв: добавьте их в редакторе пэда');
        return this.playback.applyScene(pad.config.layers);
      case 'sfx': {
        const t = this.repo.get(pad.config.trackId);
        const on = this.playback.soundsOf(pad.config.trackId);
        // A looping effect (a clock, a boiling pot) toggles; a one-shot fires again on every press.
        if (t?.playback === 'loop' && on.length) for (const id of on) this.playback.stop(id);
        else this.playback.play({ trackId: pad.config.trackId, duck: pad.config.duck });
        return;
      }
    }
  }

  #draw(padId: number, cfg: PoolPadConfig): string {
    const pool = this.repo.list({ kind: cfg.kind, tags: cfg.tags })
      .filter((t) => t.cacheStatus === 'ready' && !t.missing)
      .map((t) => t.id);
    if (!pool.length) throw new BoardError(`В пуле нет готовых треков с тегами ${cfg.tags.map((n) => `«${n}»`).join(' + ') || '(теги не выбраны)'}`);
    const current = pool.filter((id) => this.playback.musicAudible(id) || this.playback.soundsOf(id).length);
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
