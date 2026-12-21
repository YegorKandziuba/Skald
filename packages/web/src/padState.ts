// Which pads are "on" right now, worked out from the playback state, and how pads describe themselves.
import { PAD_COLORS, padStatus as sharedPadStatus, type Pad, type PadStatus, type PadType, type PadWhere, type PlaybackView, type Playlist, type Tag, type Track } from '@skald/shared';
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
export const PAD_DEFAULT_COLOR: Readonly<Record<PadType, string>> = PAD_COLORS;

export type { PadStatus } from '@skald/shared';
export { samePlace } from '@skald/shared';

/** Whether a pad is on now; a tag pool is on while one of its tracks plays where it plays. */
export function padStatus(pad: Pad, pb: PlaybackView | null, tracks: Map<string, Track>, serverNow: number): PadStatus {
  return sharedPadStatus(pad, pb, serverNow, (p, id) => {
    const t = tracks.get(id);
    return !!t && t.kind === p.config.kind && p.config.tags.every((n) => t.tags.includes(n));
  });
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
