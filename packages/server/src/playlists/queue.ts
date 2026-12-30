// The playlist queue: a playlist feeds both decks in turn, so every change of track can be a real transition.
//
// The track that plays sits on one deck; the next one waits, already loaded, on the other.
// - manual mode: the playing track loops; "next" (or the console's transition button) moves on;
// - auto mode: each track plays once and the next one mixes in just before it ends.
// When the user takes the decks over (loads another track, plays a pad), the queue lets go and remembers its place.
import { otherDeck, type DeckId, type Playlist, type QueueView, type Track } from '@skald/shared';
import type { LibraryRepo } from '../library/repo.ts';
import type { PlaybackService } from '../playback/service.ts';
import { PlaylistError, type PlaylistRepo } from './repo.ts';

interface QueueState {
  playlist: Playlist;
  /** Track ids in play order (shuffled or not), only the ones ready for Foundry. */
  order: string[];
  index: number;
  deck: DeckId | null;
  soundId: string | null;
  active: boolean;
  finished: boolean;
  /** The last track of a non-repeating playlist: when it ends, the queue is done. */
  lastLap: boolean;
  endedSoundId: string | null;
  autoAt: number | null;
}

/** How long before the end of a track the auto-mix starts the next one, on top of the transition itself. */
const AUTO_MARGIN_MS = 400;

export function shuffled<T>(list: T[], avoidFirst?: T): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  if (a.length > 1 && a[0] === avoidFirst) [a[0], a[1]] = [a[1]!, a[0]!];
  return a;
}

/** A playlist plays on the decks: only music, and only when its copy for Foundry is ready. */
const playable = (t: Track | null) => !!t?.foundryPath && !t.missing && t.kind === 'music';

/**
 * The order a playlist plays in: only music tracks ready for Foundry (sounds and ambience in a playlist are passed
 * over: a playlist plays on the decks), shuffled if the playlist says so. `index`: the track of its list to start
 * from; without one a playlist starts from its first track, a shuffled one from any, but not from `last` (what it
 * played last). Throws when nothing is ready.
 */
export function playOrder(playlist: Playlist, index: number | undefined, track: (trackId: string) => Track | null, last?: string): { order: string[]; at: number } {
  const ok = playlist.trackIds.filter((id) => playable(track(id)));
  if (!ok.length) {
    const music = playlist.trackIds.some((id) => track(id)?.kind === 'music');
    throw new PlaylistError(!playlist.trackIds.length ? 'Плейлист пуст. Добавьте в него треки'
      : music ? 'В плейлисте нет треков, готовых для Foundry'
      : 'В плейлисте нет музыки. Плейлисты играют только треки с типом «Музыка»');
  }
  const chosen = index === undefined ? undefined : playlist.trackIds[index];
  const at = chosen === undefined ? -1 : ok.indexOf(chosen);
  if (!playlist.shuffle) return { order: ok, at: Math.max(0, at) };
  // A chosen track goes first and the others follow in any order.
  return { order: at < 0 ? shuffled(ok, last) : [ok[at]!, ...shuffled(ok.filter((_, i) => i !== at))], at: 0 };
}

export class QueueService {
  #s: QueueState | null = null;
  #acting = false;
  #timer: NodeJS.Timeout | undefined;
  /** The auto-mix time the consoles were last told about. */
  #shownAutoAt: number | null = null;

  constructor(private readonly playlists: PlaylistRepo, private readonly playback: PlaybackService, private readonly repo: LibraryRepo) {
    playback.onChange = () => this.#follow();
    playback.onDeckEnded = (_deck, soundId) => { if (this.#s && soundId === this.#s.soundId) this.#s.endedSoundId = soundId; };
    playback.queueView = () => this.view();
  }

  view(): QueueView | null {
    const s = this.#s;
    if (!s) return null;
    const entry = (i: number | null) => {
      if (i === null) return null;
      const id = s.order[i];
      return id ? { trackId: id, title: this.repo.get(id)?.title ?? '—' } : null;
    };
    return {
      playlistId: s.playlist.id, name: s.playlist.name, mode: s.playlist.mode, active: s.active, finished: s.finished,
      index: s.index, total: s.order.length, current: entry(s.index), next: entry(this.#nextIndex()), autoAt: s.active ? s.autoAt : null,
    };
  }

  // ------------------------------------------------------------ commands

  /** Play a playlist: from track `index` of its list, or from its beginning (any track when it is shuffled). */
  start(playlistId: number, index?: number) {
    const playlist = this.playlists.get(playlistId);
    if (!playlist) throw new PlaylistError('Плейлист не найден');
    const { order, at } = playOrder(playlist, index, (id) => this.repo.get(id), this.#s?.playlist.id === playlistId ? this.#s.order[this.#s.index] : undefined);
    this.#s = { playlist, order, index: at, deck: null, soundId: null, active: true, finished: false, lastLap: false, endedSoundId: null, autoAt: null };
    this.#playCurrent();
  }

  /** Move on to the next track now, through the playlist's transition. */
  next() {
    const s = this.#s;
    if (!s) throw new PlaylistError('Плейлист не запущен');
    if (this.playback.transitioning) throw new PlaylistError('Переход уже идёт');
    s.active = true;
    s.finished = false;
    this.#advance();
  }

  /** Let go of the decks; the music keeps playing. */
  stop() {
    if (!this.#s) return;
    this.#s.active = false;
    this.#clearTimer();
    this.playback.emitView();
  }

  /** Pick up again: the queue's track still plays — follow it; otherwise go on with the next one. */
  resume() {
    const s = this.#s;
    if (!s) throw new PlaylistError('Плейлист не запущен');
    s.active = true;
    s.finished = false;
    const id = s.order[s.index];
    const deck = (['A', 'B'] as const).find((d) => { const st = this.playback.deckState(d); return st.trackId === id && st.status === 'playing'; });
    if (deck) {
      s.deck = deck;
      s.soundId = this.playback.deckState(deck).soundId;
      this.#act(() => this.playback.deckLoop(deck, s.playlist.mode === 'manual'));
      this.#follow();
    } else {
      this.#advance();
    }
  }

  /** The user is about to put other music on the decks: the queue steps aside. */
  detach() {
    if (this.#s?.active) this.stop();
  }

  /** A playlist was edited: the queue takes the new settings and goes on from the track it is at. */
  refresh(playlistId: number) {
    const s = this.#s;
    if (!s || s.playlist.id !== playlistId) return;
    const p = this.playlists.get(playlistId);
    if (!p) { this.#s = null; this.playback.emitView(); return; }
    const modeChanged = p.mode !== s.playlist.mode;
    const mixNow = p.shuffle && !s.playlist.shuffle;
    s.playlist = p;
    const [keep, had] = [new Set(p.trackIds), new Set(s.order)];
    this.#drop((id) => !keep.has(id));
    s.order.push(...p.trackIds.filter((id) => !had.has(id) && playable(this.repo.get(id))));
    const here = s.order[s.index];
    if (mixNow) {
      const rest = shuffled(s.order.filter((id) => id !== here));
      s.order = here === undefined ? rest : [here, ...rest];
      s.index = here === undefined ? -1 : 0;
    } else if (!p.shuffle) {
      // Not shuffled: always the order of the list, also after a track was moved in it.
      const all = new Set(s.order);
      s.order = p.trackIds.filter((id) => all.has(id));
      s.index = here === undefined ? -1 : s.order.indexOf(here);
    }
    s.lastLap = this.#nextIndex() === null;
    if (modeChanged && s.active && s.deck) this.#act(() => this.playback.deckLoop(s.deck!, p.mode === 'manual'));
    this.#follow();
    // The consoles show its name, mode and next track, also while it is paused.
    this.#act(() => this.playback.emitView());
  }

  /** Tracks left the library (never one that sounds): they will not come up. A paused one was the queue's place: it steps aside. */
  forget(gone: ReadonlySet<string>) {
    const s = this.#s;
    if (!s || !s.order.some((id) => gone.has(id))) return;
    s.playlist = this.playlists.get(s.playlist.id) ?? s.playlist;
    const lost = gone.has(s.order[s.index] ?? '');
    this.#drop((id) => gone.has(id));
    if (lost && s.active) { s.active = false; this.#clearTimer(); }
    this.#follow();
  }

  // ------------------------------------------------------------ inner workings

  /**
   * Take tracks out of the order without losing the place in it: the last track kept up to here, which is the current
   * one or the one before it (−1: none, the next is the first).
   */
  #drop(out: (id: string) => boolean) {
    const s = this.#s!;
    s.index = s.order.slice(0, s.index + 1).filter((id) => !out(id)).length - 1;
    s.order = s.order.filter((id) => !out(id));
  }

  #act(fn: () => void) {
    this.#acting = true;
    try { fn(); } finally { this.#acting = false; }
  }

  /** The track after the current one; after the last, the first again (repeat) or none. */
  #nextIndex(): number | null {
    const s = this.#s;
    if (!s || !s.order.length) return null;
    if (s.index + 1 < s.order.length) return s.index + 1;
    return s.playlist.repeat && s.order.length > 1 ? 0 : null;
  }

  /** Start the current track: through the playlist's transition if music plays, on its own if not. */
  #playCurrent() {
    const s = this.#s!;
    const trackId = s.order[s.index]!;
    const loop = s.playlist.mode === 'manual';
    const live = this.playback.liveDeck;
    const preset = s.playlist.preset ?? undefined;
    let target: DeckId;
    this.#act(() => {
      if (live) {
        target = otherDeck(live);
        this.playback.load(trackId, target, true);
        this.playback.deckLoop(target, loop);
        this.playback.transition(preset, s.playlist.transitionMs);
      } else {
        target = this.playback.sideDeck;
        this.playback.load(trackId, target, true);
        this.playback.deckLoop(target, loop);
        this.playback.startSolo(target);
      }
    });
    s.deck = target!;
    s.soundId = this.playback.deckState(target!).soundId;
    s.endedSoundId = null;
    s.lastLap = this.#nextIndex() === null;
    this.#follow();
  }

  #advance(): void {
    const s = this.#s!;
    const next = this.#nextIndex();
    if (next === null) {
      // The end of a playlist that does not repeat.
      s.finished = true;
      s.active = false;
      this.#clearTimer();
      this.playback.emitView();
      return;
    }
    if (next === 0 && s.playlist.shuffle) s.order = shuffled(s.order, s.order[s.index]);
    s.index = next;
    this.#playCurrent();
  }

  #clearTimer() {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#s) this.#s.autoAt = null;
  }

  /** Runs after every change of the decks: keep up with them, pre-load the next track, time the auto-mix. */
  #follow(): void {
    const s = this.#s;
    if (this.#acting || !s || !s.active || !s.deck) return;
    const currentId = s.order[s.index];
    const here = this.playback.deckState(s.deck);
    const otherId = otherDeck(s.deck);
    const there = this.playback.deckState(otherId);
    const nextIdx = this.#nextIndex();
    const nextId = nextIdx === null ? null : s.order[nextIdx];

    // The console's own transition button played the waiting track: that is "next".
    if (nextId && there.trackId === nextId && there.status === 'playing' && this.playback.liveDeck === otherId && !this.playback.transitioning) {
      s.index = nextIdx!;
      s.deck = otherId;
      s.soundId = there.soundId;
      s.lastLap = this.#nextIndex() === null;
      this.#act(() => this.playback.deckLoop(otherId, s.playlist.mode === 'manual'));
      return this.#follow();
    }

    if (here.soundId !== s.soundId) {
      if (here.trackId === currentId && (here.status === 'playing' || here.status === 'paused')) {
        // Paused and resumed by hand: still our track.
        s.soundId = here.soundId;
      } else if (s.endedSoundId && s.endedSoundId === s.soundId) {
        // It played to its end (auto mode, or a track set to play once).
        s.endedSoundId = null;
        if (s.lastLap) { s.finished = true; s.active = false; this.#clearTimer(); this.playback.emitView(); return; }
        return this.#advance();
      } else if (!this.playback.transitioning) {
        // Someone else's music now: let go.
        s.active = false;
        this.#clearTimer();
        this.playback.emitView();
        return;
      }
    }

    // Keep the next track waiting on the free deck: it preloads for everyone and shows what comes next.
    if (nextId && !this.playback.transitioning && there.status !== 'playing' && there.status !== 'paused' && there.trackId !== nextId) {
      this.#act(() => {
        this.playback.load(nextId, otherId, true);
        this.playback.deckLoop(otherId, s.playlist.mode === 'manual');
      });
    }

    this.#armAuto(here);
    // The consoles show a countdown to the auto-mix: tell them when its time moved.
    const shown = this.#shownAutoAt;
    if ((s.autoAt === null) !== (shown === null) || (s.autoAt !== null && shown !== null && Math.abs(s.autoAt - shown) > 750)) {
      this.#shownAutoAt = s.autoAt;
      this.#act(() => this.playback.emitView());
    }
  }

  #armAuto(here: ReturnType<PlaybackService['deckState']>) {
    const s = this.#s!;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const wanted = s.playlist.mode === 'auto' && here.status === 'playing' && !!here.duration && !this.playback.transitioning && this.#nextIndex() !== null;
    if (!wanted) { s.autoAt = null; return; }
    const lead = s.playlist.preset === 'impact_cut' ? 600 : s.playlist.transitionMs;
    const leftMs = (here.duration! - here.position) * 1000;
    const wait = leftMs - lead - AUTO_MARGIN_MS;
    s.autoAt = Date.now() + Math.max(0, wait);
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      const cur = this.#s;
      if (!cur?.active || cur.playlist.mode !== 'auto') return;
      if (this.playback.transitioning) return this.#follow();
      try { this.#advance(); } catch (err) { console.error('[queue]', err); }
    }, Math.max(0, wait));
  }
}
