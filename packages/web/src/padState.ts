// Which pads are "on" right now, worked out from the playback state, and how pads describe themselves.
import { DECKS, type Pad, type PadType, type PadWhere, type PlaybackView, type PlayingView, type Playlist, type Tag, type Track } from '@skald/shared';
import { liveDeck, xfadeNow } from '@skald/shared';
import { plural, tr } from './i18n.ts';

export const PAD_LABEL: Record<PadType, string> = {
  track: tr('Трек'),
  tag_pool: tr('Пул по тегам'),
  playlist: tr('Плейлист'),
  ambience_layer: tr('Слой эмбиента'),
  ambience_scene: tr('Сцена эмбиента'),
  sfx: tr('Звук'),
};
export const PAD_HINT: Record<PadType, string> = {
  track: tr('Музыкальный трек: запускается переходом или просто ложится в свободную деку'),
  tag_pool: tr('Случайный трек с выбранными тегами, без повторов подряд; повторное нажатие — следующий'),
  playlist: tr('Запускает плейлист через деки: с первого трека, в его режиме (вручную или автомикс)'),
  ambience_layer: tr('Один слой эмбиента: нажатие включает, ещё одно — выключает'),
  ambience_scene: tr('Целый набор слоёв: нужные плавно появляются, лишние уходят'),
  sfx: tr('Звуковой эффект: разовый играет на каждое нажатие, зацикленный включается и выключается'),
};
/** Pad colour when none is chosen: the colour of what it plays. */
export const PAD_DEFAULT_COLOR: Record<PadType, string> = {
  track: '#a8423a',
  tag_pool: '#9a7fd1',
  playlist: '#6e9bd8',
  ambience_layer: '#4b7a5a',
  ambience_scene: '#5fb3b3',
  sfx: '#b07f2c',
};

export type PadStatus = 'on' | 'cued' | 'off';

/** A sound plays where the pad plays: the same room, the same whisper, or the table. */
export function samePlace(p: PlayingView, where: PadWhere | undefined) {
  if (where && 'to' in where) return !!p.to && [...p.to].sort().join() === [...where.to].sort().join();
  return !p.to && (p.room ?? null) === (where && 'room' in where ? where.room : null);
}

export function padStatus(pad: Pad, pb: PlaybackView | null, tracks: Map<string, Track>, serverNow: number): PadStatus {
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
      const fits = (id: string | null | undefined) => {
        const t = id ? tracks.get(id) : undefined;
        return !!t && t.kind === pad.config.kind && pad.config.tags.every((n) => t.tags.includes(n));
      };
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

/** A short second line for the pad: what it plays, and where when not at the table ("Видение · …", "→ Илья · …"). */
export function padSubtitle(pad: Pad, tracks: Map<string, Track>, poolSize: (pad: Pad) => number, playlists: Playlist[] = [], place?: (w: PadWhere) => string): string {
  const where = 'where' in pad.config ? pad.config.where : undefined;
  const line = padLine(pad, tracks, poolSize, playlists);
  return where && place ? `${place(where)} · ${line}` : line;
}

function padLine(pad: Pad, tracks: Map<string, Track>, poolSize: (pad: Pad) => number, playlists: Playlist[]): string {
  const title = (id: string) => tracks.get(id)?.title ?? tr('трек не найден');
  switch (pad.type) {
    case 'track': return pad.config.mode === 'cue' ? tr`в деку · ${title(pad.config.trackId)}` : title(pad.config.trackId);
    case 'tag_pool': return `${pad.config.tags.join(' + ') || tr('без тегов')} · ${poolSize(pad)}`;
    case 'playlist': { const p = playlists.find((x) => x.id === pad.config.playlistId); return p ? tr`${p.trackIds.length} тр. · ${p.mode === 'auto' ? tr('автомикс') : tr('вручную')}` : tr('плейлист удалён'); }
    case 'ambience_layer': return title(pad.config.trackId);
    case 'ambience_scene': return `${pad.config.layers.length} ${plural(pad.config.layers.length, 'слой|слоя|слоёв')}`;
    case 'sfx': return title(pad.config.trackId);
  }
}

/** Track ids a pad needs; a pad whose track is gone is shown dimmed. */
export function padTracksMissing(pad: Pad, tracks: Map<string, Track>, playlists?: Playlist[]): boolean {
  const bad = (id: string) => { const t = tracks.get(id); return !t || t.missing; };
  switch (pad.type) {
    case 'track': case 'ambience_layer': case 'sfx': return bad(pad.config.trackId);
    case 'ambience_scene': return pad.config.layers.some((l) => bad(l.trackId));
    case 'tag_pool': return false;
    case 'playlist': return !!playlists && !playlists.some((p) => p.id === pad.config.playlistId);
  }
}

export const tagColor = (tags: Tag[], name: string) => tags.find((t) => t.name === name)?.color ?? null;
