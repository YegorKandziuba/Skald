// Which pads are "on" right now, worked out from the playback state: the same on the console and in Foundry.
import { DECKS } from './audio.ts';
import type { Pad, PadWhere } from './board.ts';
import type { PlaybackView, PlayingView } from './ws.ts';
import { liveDeck, xfadeNow } from './view.ts';

export type PadStatus = 'on' | 'cued' | 'off';

/** A sound plays where the pad plays: the same room, the same whisper, or the table. */
export function samePlace(p: PlayingView, where: PadWhere | undefined) {
  if (where && 'to' in where) return !!p.to && [...p.to].sort().join() === [...where.to].sort().join();
  return !p.to && (p.room ?? null) === (where && 'room' in where ? where.room : null);
}

/**
 * Whether a pad is on: its track on the live deck or playing where the pad plays, its playlist leading the decks or
 * the room, all its scene's layers on (and no others). `inPool` says whether a track belongs to a tag pool pad.
 */
export function padStatus(pad: Pad, pb: PlaybackView | null, serverNow: number, inPool: (pad: Pad & { type: 'tag_pool' }, trackId: string) => boolean): PadStatus {
  if (!pb) return 'off';
  const live = liveDeck(pb, xfadeNow(pb, serverNow));
  const liveTrack = live ? pb.decks[live].trackId : null;
  const outside = pb.playing.filter((p) => !p.deck);
  switch (pad.type) {
    case 'track': {
      if (pad.config.where) return outside.some((p) => p.trackId === pad.config.trackId && samePlace(p, pad.config.where)) ? 'on' : 'off';
      if (liveTrack === pad.config.trackId) return 'on';
      return DECKS.some((d) => pb.decks[d].trackId === pad.config.trackId && pb.decks[d].status !== 'idle') ? 'cued' : 'off';
    }
    case 'tag_pool': {
      const fits = (id: string | null | undefined) => !!id && inPool(pad, id);
      const where = pad.config.where;
      if (pad.config.kind === 'music' && !where) return fits(liveTrack) ? 'on' : 'off';
      return outside.some((p) => fits(p.trackId) && samePlace(p, where)) ? 'on' : 'off';
    }
    case 'playlist': {
      const where = pad.config.where;
      if (where && 'room' in where) return pb.rooms.some((r) => r.id === where.room && r.queue?.playlistId === pad.config.playlistId) ? 'on' : 'off';
      return pb.queue?.active && pb.queue.playlistId === pad.config.playlistId ? 'on' : 'off';
    }
    case 'ambience_layer':
    case 'sfx':
      return outside.some((p) => p.trackId === pad.config.trackId && samePlace(p, pad.config.where)) ? 'on' : 'off';
    case 'ambience_scene': {
      const layers = new Set(outside.filter((p) => p.bus === 'environment' && samePlace(p, pad.config.where)).map((p) => p.trackId));
      const want = pad.config.layers.map((l) => l.trackId);
      return want.length > 0 && want.every((id) => layers.has(id)) && layers.size === new Set(want).size ? 'on' : 'off';
    }
  }
}
