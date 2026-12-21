// "Включить в комнате" / "Шепнуть": what to play in one room or to one player, picked from a list instead of
// dragged (on a phone nothing can be dragged). Music and playlists change the room's music and close the window;
// ambience and sounds can be added one after another, and a playing layer is switched off by a second tap.
import { useMemo, useState } from 'react';
import type { Pad, PadWhere, Track } from '@skald/shared';
import { Dialog } from '../Dialog.tsx';
import { PAD_LABEL, samePlace } from '../padState.ts';
import { useStore } from '../store.ts';
import { Cover, fmt, Icon } from '../ui.tsx';
import { trackMatches, usePref } from '../util.ts';
import { tr } from '../i18n.ts';

export type PickPlace = { room: string; name: string } | { to: string[]; name: string };

type Tab = 'playlists' | 'music' | 'ambience' | 'sfx' | 'pads';
const TABS: [Tab, string][] = [['playlists', tr('Плейлисты')], ['music', tr('Музыка')], ['ambience', tr('Эмбиент')], ['sfx', tr('Звуки')], ['pads', tr('Пэды')]];
const LIMIT = 300;

/** Can this pad be whispered (music and playlists cannot)? */
function whisperable(pad: Pad, tracks: Map<string, Track>) {
  switch (pad.type) {
    case 'sfx': case 'ambience_layer': return true;
    case 'tag_pool': return pad.config.kind !== 'music';
    case 'track': return tracks.get(pad.config.trackId)?.kind !== 'music' && tracks.has(pad.config.trackId);
    default: return false;
  }
}

/** Does this pad change the music (then the window closes after it)? */
function padIsMusic(pad: Pad, tracks: Map<string, Track>) {
  return pad.type === 'playlist' || (pad.type === 'tag_pool' && pad.config.kind === 'music') || (pad.type === 'track' && tracks.get(pad.config.trackId)?.kind === 'music');
}

export function RoomPicker({ place, onClose }: { place: PickPlace; onClose: () => void }) {
  const tracks = useStore((s) => s.tracks);
  const playlists = useStore((s) => s.playlists);
  const board = useStore((s) => s.board);
  const send = useStore((s) => s.send);
  const whisper = 'to' in place;
  const roomId = 'room' in place ? place.room : '';
  const tabs = whisper ? TABS.filter(([t]) => t !== 'playlists' && t !== 'music') : TABS;
  const [saved, setTab] = usePref<Tab>(whisper ? 'skald.whisperTab' : 'skald.roomTab', whisper ? 'ambience' : 'playlists');
  const tab = tabs.some(([t]) => t === saved) ? saved : tabs[0]![0];
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const where: PadWhere = whisper ? { to: place.to } : { room: place.room };
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  // What plays here, as short text: the list (up to a few hundred rows) is drawn again only when that changes,
  // not on every news of the playback (a crossfader moved on another console sends many).
  const here = useStore((s) => (s.playback?.playing ?? []).filter((p) => !p.deck && samePlace(p, where)).map((p) => p.trackId).join('\n'));
  const musicTrack = useStore((s) => {
    const r = roomId ? s.playback?.rooms.find((x) => x.id === roomId) : undefined;
    return (r?.music ? s.playback?.playing.find((p) => p.id === r.music)?.trackId : null) ?? null;
  });
  const queueId = useStore((s) => (roomId ? s.playback?.rooms.find((x) => x.id === roomId)?.queue?.playlistId ?? null : null));
  const hereSet = useMemo(() => new Set(here.split('\n').filter(Boolean)), [here]);

  const list = useMemo(() => {
    if (tab === 'playlists') return playlists.filter((p) => !needle || p.name.toLowerCase().includes(needle)).slice(0, LIMIT);
    return [];
  }, [tab, playlists, needle]);
  const trackList = useMemo(() => {
    if (tab !== 'music' && tab !== 'ambience' && tab !== 'sfx') return [];
    return tracks.filter((t) => t.kind === tab && !t.missing && t.cacheStatus === 'ready' && (!needle || trackMatches(t, needle))).slice(0, LIMIT);
  }, [tab, tracks, needle]);
  const pads = useMemo(() => {
    if (tab !== 'pads' || !board) return [];
    const pages = new Map(board.projects.flatMap((pr) => pr.pages.map((g) => [g.id, board.projects.length > 1 ? `${pr.name} · ${g.name}` : g.name] as const)));
    return board.pads
      .filter((p) => (!whisper || whisperable(p, byId)) && (!needle || p.label.toLowerCase().includes(needle)))
      .map((p) => ({ pad: p, page: pages.get(p.pageId) ?? '' }))
      .sort((a, b) => a.page.localeCompare(b.page) || a.pad.slot - b.pad.slot)
      .slice(0, LIMIT);
  }, [tab, board, whisper, byId, needle]);

  const done = (text: string) => { useStore.setState({ notice: text }); onClose(); };
  const playTrack = (t: Track) => {
    if (t.kind === 'music' && !whisper) {
      send({ type: 'cmd.play', trackId: t.id, room: place.room });
      return done(tr`«${t.title}» — музыка комнаты «${place.name}»`);
    }
    const on = (useStore.getState().playback?.playing ?? []).find((p) => !p.deck && p.trackId === t.id && p.loop && samePlace(p, where));
    if (on) send({ type: 'cmd.stop', id: on.id });
    else send({ type: 'cmd.play', trackId: t.id, ...where });
  };
  const playPad = (pad: Pad) => {
    send({ type: 'cmd.pad', padId: pad.id, where });
    if (padIsMusic(pad, byId)) done(tr`«${pad.label}» — в комнате «${place.name}»`);
  };

  const row = 'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-panel-2 active:bg-panel-2';
  const onTag = <span className="shrink-0 rounded-full bg-ok/15 px-2 py-0.5 text-[11px] font-semibold text-ok">{tr('играет')}</span>;
  return (
    <Dialog onClose={onClose} labelledBy="pick-title" panelClass="flex h-[min(640px,100%)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h2 id="pick-title" className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
          {whisper ? tr`Шепнуть: ${place.name}` : tr`Включить в комнате «${place.name}»`}
        </h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
      </div>
      <div className="space-y-2 border-b border-line px-3 py-3">
        <div className="flex flex-wrap gap-1" role="tablist">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`rounded-full border px-3 py-1 text-sm ${tab === id ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>{label}</button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Поиск…')} aria-label={tr('Поиск')}
          className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3" />
        <p className="text-xs text-ink-3">
          {tab === 'playlists' || tab === 'music'
            ? tr('Музыка комнаты сменится плавно. Деки и общий стол не меняются.')
            : tab === 'ambience' ? tr('Нажмите ещё раз, чтобы выключить слой.')
            : tab === 'pads' ? tr('Пэд сыграет здесь один раз, сам пэд не меняется.')
            : whisper ? tr('Звук услышит только этот игрок (и вы).') : tr('Звук сыграет только в этой комнате.')}
        </p>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-2">
        {tab === 'playlists' && list.map((p) => (
          <li key={p.id}>
            <button type="button" className={row} disabled={!p.trackIds.length}
              onClick={() => { send({ type: 'cmd.room.playlist', room: (place as { room: string }).room, playlistId: p.id }); done(tr`Плейлист «${p.name}» — в комнате «${place.name}»`); }}>
              <span className="grid size-9 shrink-0 place-items-center rounded-md border border-line bg-bg text-ink-3"><Icon name="list" className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink">{p.name}</span>
                <span className="block truncate text-xs text-ink-3">{tr`${p.trackIds.length} тр. · ${p.mode === 'auto' ? tr('автомикс') : tr('вручную')}`}</span>
              </span>
              {queueId === p.id && onTag}
            </button>
          </li>
        ))}
        {trackList.map((t) => {
          const on = t.kind === 'music' ? musicTrack === t.id : t.kind === 'ambience' && hereSet.has(t.id);
          return (
            <li key={t.id}>
              <button type="button" className={row} onClick={() => playTrack(t)}>
                <Cover t={t} px={36} className="size-9 shrink-0 rounded-md border border-line" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">{t.title}</span>
                  <span className="block truncate text-xs text-ink-3">{t.artist ?? t.relDir}</span>
                </span>
                {on ? onTag : <span className="shrink-0 text-xs tabular-nums text-ink-3">{fmt(t.durationSec)}</span>}
              </button>
            </li>
          );
        })}
        {pads.map(({ pad, page }) => (
          <li key={pad.id}>
            <button type="button" className={row} onClick={() => playPad(pad)}>
              <span className="grid size-9 shrink-0 place-items-center rounded-md border border-line text-[10px] font-semibold uppercase text-ink-2"
                style={{ background: pad.color ? `${pad.color}33` : undefined, borderColor: pad.color ?? undefined }}>{PAD_LABEL[pad.type].slice(0, 4)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink">{pad.label}</span>
                <span className="block truncate text-xs text-ink-3">{`${PAD_LABEL[pad.type]} · ${page}`}</span>
              </span>
            </button>
          </li>
        ))}
        {((tab === 'playlists' && !list.length) || ((tab === 'music' || tab === 'ambience' || tab === 'sfx') && !trackList.length) || (tab === 'pads' && !pads.length)) && (
          <li className="px-3 py-6 text-center text-sm text-ink-3">{tr('Ничего не найдено.')}</li>
        )}
      </ul>
    </Dialog>
  );
}
