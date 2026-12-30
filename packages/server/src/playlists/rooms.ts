// Playlists in rooms: a playlist leads one room's music, one track after another, each change a crossfade.
//
// Like a playlist on the decks:
// - manual mode: the track loops; "next" moves on;
// - auto mode: each track plays once and the next one crossfades in just before it ends.
// A room has no decks, so it is simpler: its music is one sound, and the next track replaces it.
// The playlist lets go when the room's music is stopped or replaced by hand, or the room is removed.
import type { Playlist, RoomQueueView } from '@skald/shared';
import type { LibraryRepo } from '../library/repo.ts';
import type { PlaybackService } from '../playback/service.ts';
import { PlaylistError, type PlaylistRepo } from './repo.ts';
import { playOrder, shuffled } from './queue.ts';

interface RoomQueue {
  room: string;
  playlist: Playlist;
  order: string[];
  index: number;
  soundId: string | null;
  timer?: NodeJS.Timeout;
  /** Its track just ended and the next one is about to start. */
  between?: boolean;
}

/** A room's music crossfades over 2.5 s (as in the playback service); the next track starts this much earlier. */
const CROSSFADE_MS = 2500;
const MARGIN_MS = 400;

export class RoomQueues {
  #q = new Map<string, RoomQueue>();
  #acting = false;

  constructor(private readonly playlists: PlaylistRepo, private readonly playback: PlaybackService, private readonly repo: LibraryRepo) {
    playback.onRoomsChange = () => this.#follow();
    playback.onRoomMusicEnded = (room, id) => this.#ended(room, id);
    playback.roomQueueView = (room) => this.view(room);
  }

  view(room: string): RoomQueueView | null {
    const q = this.#q.get(room);
    if (!q) return null;
    const next = this.#nextIndex(q);
    const nextId = next === null ? null : q.order[next];
    return {
      playlistId: q.playlist.id, name: q.playlist.name, mode: q.playlist.mode, index: q.index, total: q.order.length,
      next: nextId ? this.repo.get(nextId)?.title ?? '—' : null,
    };
  }

  /** A playlist leads the room's music: from track `index` of its list, or from its beginning (any track when it is shuffled). */
  start(room: string, playlistId: number, index?: number) {
    if (this.playback.roomMusicId(room) === undefined) throw new Error('Комната не найдена');
    const playlist = this.playlists.get(playlistId);
    if (!playlist) throw new PlaylistError('Плейлист не найден');
    const before = this.#q.get(room);
    const { order, at } = playOrder(playlist, index, (id) => this.repo.get(id), before?.playlist.id === playlistId ? before.order[before.index] : undefined);
    this.#clear(before);
    const q: RoomQueue = { room, playlist, order, index: at, soundId: null };
    this.#q.set(room, q);
    this.#play(q);
  }

  /** On to the next track now. */
  next(room: string) {
    const q = this.#q.get(room);
    if (!q) throw new PlaylistError('В комнате не играет плейлист');
    if (this.#nextIndex(q) === null) throw new PlaylistError('Дальше треков нет');
    this.#advance(q);
  }

  /** Tracks left the library (never one that sounds): they will not come up in the rooms. */
  forget(gone: ReadonlySet<string>) {
    for (const q of this.#q.values()) {
      if (!q.order.some((id) => gone.has(id))) continue;
      q.index = q.order.slice(0, q.index + 1).filter((id) => !gone.has(id)).length - 1;
      q.order = q.order.filter((id) => !gone.has(id));
      this.#arm(q);
    }
  }

  // ------------------------------------------------------------ inner workings

  #nextIndex(q: RoomQueue): number | null {
    if (q.index + 1 < q.order.length) return q.index + 1;
    return q.playlist.repeat && q.order.length ? 0 : null;
  }

  #play(q: RoomQueue) {
    const trackId = q.order[q.index]!;
    this.#acting = true;
    try {
      q.soundId = this.playback.roomMusic(q.room, trackId, { loop: q.playlist.mode === 'manual', again: true });
    } finally {
      this.#acting = false;
    }
    this.#arm(q);
    this.playback.emitView();
  }

  #advance(q: RoomQueue) {
    const next = this.#nextIndex(q);
    if (next === null) return;
    if (next === 0 && q.playlist.shuffle) q.order = shuffled(q.order, q.order[q.index]);
    q.index = next;
    this.#play(q);
  }

  /** Auto mode: the next track comes in just before this one ends. */
  #arm(q: RoomQueue) {
    clearTimeout(q.timer);
    q.timer = undefined;
    if (q.playlist.mode !== 'auto' || !q.soundId || this.#nextIndex(q) === null) return;
    const left = this.playback.secondsLeft(q.soundId);
    if (left === null) return;
    q.timer = setTimeout(() => {
      q.timer = undefined;
      if (this.#q.get(q.room) !== q) return;
      try { this.#advance(q); } catch (err) { console.error('[room playlist]', err); }
    }, Math.max(0, left * 1000 - CROSSFADE_MS - MARGIN_MS));
  }

  /** The track played to its end (the last one, or a timer that came too late): on to the next, or done. */
  #ended(room: string, soundId: string) {
    const q = this.#q.get(room);
    if (!q || q.soundId !== soundId) return;
    if (this.#nextIndex(q) === null) { this.#clear(q); return; }
    // Called from inside the playback service: let it finish its own update first.
    q.between = true;
    queueMicrotask(() => {
      q.between = false;
      if (this.#q.get(room) !== q) return;
      try { this.#advance(q); } catch (err) { console.error('[room playlist]', err); this.#clear(q); this.playback.emitView(); }
    });
  }

  /** After every change: a playlist whose room is gone, or whose music someone stopped or replaced, lets go. */
  #follow() {
    if (this.#acting) return;
    let changed = false;
    for (const q of [...this.#q.values()]) {
      const music = this.playback.roomMusicId(q.room);
      if (music === undefined || (!q.between && music !== q.soundId)) { this.#clear(q); changed = true; }
    }
    if (changed) this.playback.emitView();
  }

  #clear(q: RoomQueue | undefined) {
    if (!q) return;
    clearTimeout(q.timer);
    if (this.#q.get(q.room) === q) this.#q.delete(q.room);
  }
}
