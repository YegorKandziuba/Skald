// The rooms: the second face of the left column, next to the decks, and a screen of its own on a phone. Each room
// is drawn like a deck: a jog with its number and the music's cover, a display with the music, its time and its
// playlist, a fader for the music's volume, the players' tokens (their characters' tokens from Foundry) in a well
// below, and the room's ambience and sounds. Tracks, playlists and pads dropped on a room play there; dropped on a
// player, they are whispered to that player only. Without dragging (on a phone) "Включить" picks what to play.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { deckPosition, liveDeck, type PlayingView, type RoomMode, type RoomView, type Track } from '@skald/shared';
import { api } from '../api.ts';
import { useMenu, type MenuEntry } from '../ContextMenu.tsx';
import { carriesPad, carriesPlaylist, carriesTracks, droppedPad, droppedPlaylist, droppedTracks } from '../dnd.ts';
import { carriesPlayer, dragPlayer, droppedPlayer, roomOf, roomSounds, roomsSupported, usePeople, type Person } from '../players.ts';
import { useStore } from '../store.ts';
import { useFantasy, usePalette, useRift, useStudio } from '../theme.ts';
import { Rift } from './Rift.tsx';
import { fmtTime, setPref, useNow, useThrottledSlider } from '../util.ts';
import { Waveform } from '../Waveform.tsx';
import { LayerRow, usePlayhead, useProgressAt } from './Decks.tsx';
import { Bracket, Jog, Screws, Seg, VFader } from './controls.tsx';
import { RoomPicker, type PickPlace } from './RoomPicker.tsx';
import { tr } from '../i18n.ts';
import { Icon } from '../ui.tsx';

/** Each room has a colour of its own, by its place in the list: its jog, its display, its fader. */
const ROOM_COLORS = ['#e07a5f', '#3fb5a3', '#9b8cf0', '#e6b44c', '#5aa9e6', '#d46a9c', '#8fc25a', '#c9915e'];
export const roomColor = (rooms: RoomView[], id: string) => ROOM_COLORS[Math.max(0, rooms.findIndex((r) => r.id === id)) % ROOM_COLORS.length]!;

const MODE_LABEL: Record<RoomMode, string> = { replace: tr('Вместо стола'), overlay: tr('Поверх стола') };
/** On the room's switch "Общий стол": whether its players still hear the table. */
const MODE_SHORT: Record<RoomMode, string> = { replace: tr('Выкл'), overlay: tr('Вкл') };
const MODE_HINT: Record<RoomMode, string> = {
  replace: tr('Игроки этой комнаты не слышат общий стол. Они слышат только музыку и эмбиент комнаты'),
  overlay: tr('Игроки этой комнаты слышат общий стол и вдобавок — звуки комнаты'),
};

const ICON = {
  headphones: 'M12 3a9 9 0 0 0-9 9v7a2 2 0 0 0 2 2h3v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h3a2 2 0 0 0 2-2v-7a9 9 0 0 0-9-9z',
  dots: 'M6 10.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zm6 0a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zm6 0a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
  next: 'M6 6l8.5 6L6 18zm9 0h2v12h-2z',
  stop: 'M6 6h12v12H6z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
};
const Ico = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={d} /></svg>;
const coverSrc = (t: Track) => api.coverUrl(t.id, Math.round(52 * Math.min(2, window.devicePixelRatio || 1)), t.updatedAt);

/** Where something dropped plays: at the table, in a room, or as a whisper to some players. */
type Place = { table: true } | { room: string } | { to: string[] };

const notice = (text: string) => useStore.setState({ notice: text });

/** Tracks dropped somewhere: music, layers and sounds go there (one music track at most); a whisper takes no music. */
function playTracks(ids: string[], place: Place) {
  const { tracks, send } = useStore.getState();
  const where = 'room' in place ? { room: place.room } : 'to' in place ? { to: place.to } : {};
  let music = 0;
  let skipped = 0;
  for (const id of ids) {
    const t = tracks.find((x) => x.id === id);
    if (!t) continue;
    if (t.kind === 'music' && ('to' in place || music++)) { skipped++; continue; }
    send({ type: 'cmd.play', trackId: id, ...where });
  }
  if (skipped) {
    notice('to' in place
      ? tr('Музыка не играет шёпотом. Отправьте её в комнату. Skald отправил звуки и эмбиент.')
      : tr('Комната играет один музыкальный трек. Skald взял первый трек.'));
  }
}

/** Something dropped on the table, a room or a player. */
function dropOn(e: DragEvent, place: Place) {
  const { send } = useStore.getState();
  const player = carriesPlayer(e) ? droppedPlayer(e) : null;
  if (player) {
    if (!('to' in place)) send({ type: 'cmd.room.move', userId: player, room: 'room' in place ? place.room : null });
    return;
  }
  const pad = carriesPad(e) ? droppedPad(e) : null;
  if (pad !== null) {
    send({ type: 'cmd.pad', padId: pad, ...('room' in place ? { where: { room: place.room } } : 'to' in place ? { where: { to: place.to } } : {}) });
    return;
  }
  const playlist = carriesPlaylist(e) ? droppedPlaylist(e) : null;
  if (playlist !== null) {
    if ('to' in place) notice(tr('Плейлист не играет шёпотом. Отправьте его в комнату.'));
    else if ('room' in place) send({ type: 'cmd.room.playlist', room: place.room, playlistId: playlist });
    else send({ type: 'cmd.queue.start', playlistId: playlist });
    return;
  }
  const ids = droppedTracks(e);
  if (ids.length) playTracks(ids, place);
}

/** A drop target, lit while something it takes hovers over it. A player takes no other player. */
function useDrop(place: Place) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    if (!over) return;
    const reset = () => { depth.current = 0; setOver(false); };
    window.addEventListener('dragend', reset);
    window.addEventListener('drop', reset);
    return () => { window.removeEventListener('dragend', reset); window.removeEventListener('drop', reset); };
  }, [over]);
  const can = (e: DragEvent) => carriesTracks(e) || carriesPad(e) || carriesPlaylist(e) || (!('to' in place) && carriesPlayer(e));
  return {
    over,
    props: {
      onDragEnter: (e: DragEvent) => { if (!can(e)) return; e.preventDefault(); e.stopPropagation(); depth.current++; setOver(true); },
      onDragOver: (e: DragEvent) => { if (!can(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = carriesPlayer(e) ? 'move' : 'copy'; },
      onDragLeave: (e: DragEvent) => { if (!can(e)) return; e.stopPropagation(); if (--depth.current <= 0) { depth.current = 0; setOver(false); } },
      onDrop: (e: DragEvent) => {
        if (!can(e)) return;
        e.preventDefault();
        e.stopPropagation();
        depth.current = 0;
        setOver(false);
        dropOn(e, place);
      },
    },
  };
}

/** Open a menu from the keyboard: under the element. */
const menuAt = (e: KeyboardEvent) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return { clientX: r.left, clientY: r.bottom, preventDefault: () => e.preventDefault() };
};

/** How a player hears: fine, waiting for a first click in Foundry, an error, or not in the world. */
function hearing(p: Person): { cls: string; text: string } {
  if (!p.online) return { cls: 'off', text: tr('не в сети') };
  if (p.status && !p.status.unlocked) return { cls: 'mute', text: tr('Браузер игрока ждёт первого щелчка в окне Foundry') };
  if (p.status?.error) return { cls: 'err', text: p.status.error };
  return { cls: 'ok', text: tr('слышит') };
}

/**
 * A player: the token of their character. Drag it to another place to move the player there; drop a sound on it
 * to whisper; click it for a whisper, where they listen and what is whispered to them.
 */
function Token({ p, rooms, whispers, onWhisper }: { p: Person; rooms: RoomView[]; whispers: PlayingView[]; onWhisper: (p: Person) => void }) {
  const send = useStore((s) => s.send);
  const openMenu = useMenu((s) => s.open);
  const drop = useDrop({ to: [p.id] });
  const room = roomOf(rooms, p.id);
  const h = hearing(p);
  const menu = (): MenuEntry[] => [
    { label: tr('Шепнуть…'), hint: tr('Звук, эмбиент или пэд только для этого игрока'), onClick: () => onWhisper(p) },
    ...whispers.map((w): MenuEntry => ({ label: tr`Остановить шёпот: ${w.title}`, onClick: () => send({ type: 'cmd.stop', id: w.id }) })),
    { section: tr('Где слушает') },
    { label: tr('За общим столом'), checked: !room, onClick: () => send({ type: 'cmd.room.move', userId: p.id, room: null }) },
    ...rooms.map((r): MenuEntry => ({ label: r.name, checked: room?.id === r.id, onClick: () => send({ type: 'cmd.room.move', userId: p.id, room: r.id }) })),
  ];
  const open = (e: MouseEvent) => { e.stopPropagation(); openMenu(e, p.name, menu); };
  return (
    <div {...drop.props} role="button" tabIndex={0} draggable onDragStart={(e) => dragPlayer(e, p.id, p.name)}
      onClick={open} onContextMenu={open} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openMenu(menuAt(e), p.name, menu); }}
      title={`${p.name}: ${h.text}${whispers.length ? tr`. Шёпот: ${whispers.map((w) => w.title).join(', ')}` : ''}`}
      className={`st-token ${h.cls} ${drop.over ? 'is-drop' : ''}`} style={{ '--t': p.color ?? '#8a939d' } as CSSProperties}>
      <span className="face">
        {p.avatar ? <img src={p.avatar} alt="" draggable={false} /> : <b>{p.name.trim().charAt(0).toUpperCase() || '?'}</b>}
      </span>
      <i className="hear" aria-hidden="true" />
      {whispers.length > 0 && <span className="wh" aria-label={tr`Шёпот: ${whispers.length}`}>{whispers.length}</span>}
      <span className="nm">{p.name}</span>
    </div>
  );
}

/** The players of a place, in a well under it. */
function Players({ list, rooms, playing, empty, onWhisper }: { list: Person[]; rooms: RoomView[]; playing: PlayingView[]; empty: string; onWhisper: (p: Person) => void }) {
  return (
    <div className="st-recess st-rwell">
      {list.length
        ? list.map((p) => <Token key={p.id} p={p} rooms={rooms} whispers={playing.filter((w) => w.to?.includes(p.id))} onWhisper={onWhisper} />)
        : <span className="st-rempty">{empty}</span>}
    </div>
  );
}

/** "Слушать": the game master hears this place in Foundry (the players are not affected). */
function Listen({ on, onListen, title }: { on: boolean; onListen: () => void; title: string }) {
  return (
    <button type="button" className="st-btn sq st-rlisten" aria-pressed={on} onClick={() => { if (!on) onListen(); }}
      title={on ? tr('Вы слышите в Foundry это место') : title} aria-label={on ? tr('Вы слышите это место') : title}>
      <Ico d={ICON.headphones} />
    </button>
  );
}

/** Back to the decks: the left column's other face, or the console screen on a phone. */
function showDecks() {
  setPref('skald.aside', 'decks');
  if (!window.matchMedia('(min-width: 1024px)').matches) setPref('skald.screen', 'console');
}

/**
 * The table: everyone who is in no room. Drawn as the head of the rooms and set apart from them: its display shows
 * the live deck (its colour lights the module), the table's layers and playlist; the decks themselves are on "Деки".
 */
function TableModule({ list, rooms, playing, monitor, serverNow, onWhisper }: {
  list: Person[]; rooms: RoomView[]; playing: PlayingView[]; monitor: string | null; serverNow: number; onWhisper: (p: Person) => void;
}) {
  const send = useStore((s) => s.send);
  const pb = useStore((s) => s.playback);
  const connected = useStore((s) => s.foundry.connected);
  const pal = usePalette();
  const studio = useStudio();
  const fantasy = useFantasy();
  const rift = useRift();
  const drop = useDrop({ table: true });
  const here = list.filter((p) => !roomOf(rooms, p.id));
  const also = rooms.filter((r) => r.mode === 'overlay' && r.players.length);
  const live = pb ? liveDeck(pb, pb.mix.xfade.to) : null;
  const deck = live && pb ? pb.decks[live] : null;
  const track = useStore((s) => (deck?.trackId ? s.tracks.find((t) => t.id === deck.trackId) : undefined));
  const layers = playing.filter((p) => !p.deck && !p.room && !p.to && p.bus === 'environment');
  const on = deck?.status === 'playing';
  // Lit by the live deck while it plays; a bright steel otherwise (candle gold in Fantasy, pale ice in the Rift), so the table never fades into the rooms.
  const color = on && live ? pal.deck[live] : fantasy ? '#e6c47e' : rift ? '#8fb4c9' : studio ? '#b8d8ff' : '#c9d3dd';
  const pos = deck ? deckPosition(deck, serverNow) : 0;
  const left = on && deck?.duration ? Math.max(0, deck.duration - pos) : null;
  const tableProgress = useProgressAt(usePlayhead(deck), deck?.duration);
  const q = pb?.queue?.active ? pb.queue : null;
  const sub = [
    q ? tr`Плейлист «${q.name}» · ${q.index + 1}/${q.total}` : '',
    layers.length ? tr`эмбиент: ${layers.map((l) => l.title).join(', ')}` : '',
  ].filter(Boolean).join(' · ') || tr('Музыка и эмбиент стола — на «Деках»');
  return (
    <section {...drop.props} className={`st-module st-deck st-rtable ${drop.over ? 'is-drop' : ''} ${on ? 'is-playing' : 'is-idle'}`}
      style={{ '--c': color } as CSSProperties} aria-label={tr('Общий стол')}>
      {rift && <Rift />}
      <Screws />
      <div className="st-deck-grid">
        <div className="st-jog">
          <Jog color={color} progress={deck?.duration ? pos / deck.duration : 0} progressAt={tableProgress} playing={on} letter={live ?? '·'} cover={track?.hasCover ? coverSrc(track) : null} />
        </div>
        <div className="st-display">
          <div className="st-rname">
            <h3>{tr('Общий стол')}</h3>
            <span className={`st-state ${on ? 'on' : ''}`}>{on ? tr`Дека ${live}` : tr('Тишина')}</span>
          </div>
          <div className="st-dhead">
            <div>
              <div className="st-dtitle" title={on ? deck?.title ?? undefined : undefined}>{on ? deck?.title ?? '—' : tr('Деки молчат')}</div>
              <div className="st-dsub"><span>{sub}</span></div>
            </div>
            <div className="st-time"><div className="st-cap">{on ? tr('Осталось') : tr('Время')}</div><Seg text={left === null ? '-:--' : `-${fmtTime(left)}`} /></div>
          </div>
        </div>
        <div className="st-controls">
          <div className="st-grp">
            <Bracket>{tr('Стол')}</Bracket>
            <div className="st-row">
              <button type="button" className="st-btn" onClick={showDecks} title={tr('Деки, микшер и слои общего стола')}>{tr('К декам')}</button>
              <Listen on={monitor === null} onListen={() => send({ type: 'cmd.room.monitor', room: null })} title={tr('Слушать стол')} />
            </div>
          </div>
          {also.length > 0 && <p className="st-rhint st-ralso">{tr`Стол слышат и из комнат: ${also.map((r) => r.name).join(', ')}`}</p>}
        </div>
      </div>
      <div className="st-rfoot">
        <Players list={here} rooms={rooms} playing={playing} onWhisper={onWhisper}
          empty={list.length ? tr('За столом никого: все в комнатах') : connected ? tr('В мире пока нет игроков') : tr('Игроки появятся, когда Foundry подключится к Skald')} />
      </div>
    </section>
  );
}

function RoomDeck({ room, index, color, list, rooms, playing, monitor, serverNow, onPick, onWhisper }: {
  room: RoomView; index: number; color: string; list: Person[]; rooms: RoomView[]; playing: PlayingView[]; monitor: string | null; serverNow: number;
  onPick: (place: PickPlace) => void; onWhisper: (p: Person) => void;
}) {
  const send = useStore((s) => s.send);
  const openMenu = useMenu((s) => s.open);
  const studio = useStudio();
  const rift = useRift();
  const [renaming, setRenaming] = useState(false);
  const drop = useDrop({ room: room.id });
  const sounds = roomSounds(playing, room);
  const music = sounds.find((s) => s.id === room.music) ?? null;
  const track = useStore((s) => (music ? s.tracks.find((t) => t.id === music.trackId) : undefined));
  const layers = sounds.filter((s) => s.id !== room.music);
  const people = room.players.map((id) => list.find((p) => p.id === id) ?? { id, name: tr('игрок не найден'), color: null, avatar: null, online: false, status: null });
  const q = room.queue;
  // The room keeps its music volume from track to track (a playlist's next track starts there), like a deck's fader.
  const volume = useThrottledSlider(room.volume ?? 1, (v) => send({ type: 'cmd.room.update', room: room.id, volume: v }));
  let pos = 0;
  if (music) {
    pos = music.offset + Math.max(0, serverNow - music.since) / 1000;
    if (music.loop && music.duration) pos %= music.duration;
  }
  const left = music?.duration ? Math.max(0, music.duration - pos) : null;
  // The waveform's playhead moves on the GPU (motion.ts); the room itself redraws once a second.
  const skew = useStore((s) => s.clockSkew);
  const { offset, since, loop, duration } = music ?? { offset: 0, since: 0, loop: false, duration: null };
  const playhead = useMemo(() => (music ? (ms: number) => {
    const at = offset + Math.max(0, ms + skew - since) / 1000;
    return loop && duration ? at % duration : at;
  } : null), [!!music, offset, since, loop, duration, skew]); // eslint-disable-line react-hooks/exhaustive-deps
  const progressAt = useProgressAt(playhead, duration);
  const rename = (name: string) => { const v = name.trim(); if (v && v !== room.name) send({ type: 'cmd.room.update', room: room.id, name: v }); setRenaming(false); };
  const pick = () => onPick({ room: room.id, name: room.name });
  const menu = (): MenuEntry[] => [
    { label: tr('Включить…'), hint: tr('Плейлист, музыка, эмбиент, звук или пэд — только в этой комнате'), onClick: pick },
    { label: tr('Переименовать'), onClick: () => setRenaming(true) },
    { section: tr('Как комната звучит') },
    ...(['replace', 'overlay'] as RoomMode[]).map((m): MenuEntry => ({ label: MODE_LABEL[m], hint: MODE_HINT[m], checked: room.mode === m, onClick: () => send({ type: 'cmd.room.update', room: room.id, mode: m }) })),
    { divider: true },
    { label: tr('Вернуть всех за стол'), disabled: !room.players.length, onClick: () => { for (const u of room.players) send({ type: 'cmd.room.move', userId: u, room: null }); } },
    { label: tr('Убрать комнату'), danger: true, hint: tr('Её звуки затихнут, игроки вернутся за стол'), onClick: () => send({ type: 'cmd.room.remove', room: room.id }) },
  ];
  const sub = q
    ? tr`Плейлист «${q.name}» · ${q.index + 1}/${q.total}${q.next ? tr` · далее: ${q.next}` : ''}`
    : music ? (music.loop ? tr('Музыка комнаты · по кругу') : tr('Музыка комнаты · один раз'))
    : tr('Перетащите сюда трек, плейлист или пэд — или нажмите «Включить»');
  return (
    <section {...drop.props} className={`st-module st-deck st-rdeck ${drop.over ? 'is-drop' : ''} ${music ? 'is-playing' : 'is-idle'}`}
      style={{ '--c': color } as CSSProperties} aria-label={room.name} onContextMenu={(e) => openMenu(e, room.name, menu)}>
      {rift && <Rift />}
      <Screws />
      <div className="st-deck-grid">
        <div className="st-jog">
          <Jog color={color} progress={music?.duration ? pos / music.duration : 0} progressAt={progressAt} playing={!!music} letter={String(index + 1)}
            cover={track?.hasCover ? coverSrc(track) : null} />
        </div>
        <div className="st-display">
          <div className="st-rname">
            {renaming
              ? <input autoFocus defaultValue={room.name} maxLength={40} aria-label={tr('Название комнаты')} className="st-rinput" onBlur={(e) => rename(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') rename(e.currentTarget.value); if (e.key === 'Escape') setRenaming(false); }} />
              : <h3 onDoubleClick={() => setRenaming(true)} title={tr('Дважды щёлкните, чтобы переименовать')} aria-label={room.name}>{room.name}</h3>}
            {room.scene && (
              <span className="shrink-0 opacity-70" title={tr('Комната сцены Foundry. Skald создал её для игроков на этой сцене. Он уберёт её, когда игроки вернутся')}
                aria-label={tr('Комната сцены Foundry')}><Icon name="scene" className="size-3.5" /></span>
            )}
            <span className={`st-state ${music ? 'on' : ''}`}>{music ? tr('Играет') : tr('Тишина')}</span>
          </div>
          <div className="st-dhead">
            <div>
              <div className="st-dtitle" title={music?.title}>{music?.title ?? tr('Без музыки')}</div>
              <div className="st-dsub"><span>{sub}</span></div>
            </div>
            <div className="st-time"><div className="st-cap">{music ? tr('Осталось') : tr('Время')}</div><Seg text={left === null ? '-:--' : `-${fmtTime(left)}`} /></div>
          </div>
          {music && music.duration
            ? <div className="st-dwave"><Waveform trackId={music.trackId} duration={music.duration} position={pos} playhead={playhead} cue={0} hotCues={[]} region={null} accent={color} bare disabled height={studio ? 32 : 28} onSeek={() => {}} /></div>
            : null}
        </div>
        <div className="st-strip">
          <VFader s={volume} color={color} lit={!!music} label={tr`Громкость музыки: ${room.name}`} height={studio ? 128 : 112} />
        </div>
        <div className="st-controls">
          <div className="st-grp">
            <Bracket>{tr('Общий стол')}</Bracket>
            <div className="st-sel st-rmode" role="group" aria-label={tr('Как комната звучит')}>
              {(['replace', 'overlay'] as RoomMode[]).map((m) => (
                <button key={m} type="button" className="st-btn" aria-pressed={room.mode === m} title={MODE_HINT[m]}
                  onClick={() => send({ type: 'cmd.room.update', room: room.id, mode: m })}><i /><span>{MODE_SHORT[m]}</span></button>
              ))}
            </div>
          </div>
          <div className="st-grp st-grp-cues">
            <Bracket>{tr('Комната')}</Bracket>
            <div className="st-row">
              <button type="button" className="st-btn st-rpick" onClick={pick} title={tr('Плейлист, музыка, эмбиент, звук или пэд — только в этой комнате')}><Ico d={ICON.plus} />{tr('Включить')}</button>
              {q && <button type="button" className="st-btn sq" disabled={!q.next} onClick={() => send({ type: 'cmd.room.next', room: room.id })}
                title={q.next ? tr`Следующий: ${q.next}` : tr('Дальше треков нет')} aria-label={tr('Следующий трек')}><Ico d={ICON.next} /></button>}
              <button type="button" className="st-btn sq" disabled={!music} onClick={() => { if (music) send({ type: 'cmd.stop', id: music.id }); }}
                title={tr('Остановить музыку комнаты')} aria-label={tr('Остановить музыку комнаты')}><Ico d={ICON.stop} /></button>
              <Listen on={monitor === room.id} onListen={() => send({ type: 'cmd.room.monitor', room: room.id })} title={tr('Слушать эту комнату (игрокам это не мешает)')} />
              <button type="button" className="st-btn sq" onClick={(e) => openMenu(e, room.name, menu)} aria-label={tr`Действия с комнатой «${room.name}»`}><Ico d={ICON.dots} /></button>
            </div>
          </div>
        </div>
      </div>
      <div className="st-rfoot">
        <Players list={people} rooms={rooms} playing={playing} empty={tr('Перетащите сюда фишки игроков')} onWhisper={onWhisper} />
        {layers.length > 0 && (
          <div className="st-recess st-lscreen" aria-label={tr('Эмбиент и звуки комнаты')}>
            {layers.map((s) => <LayerRow key={s.id} p={s} serverNow={serverNow} />)}
          </div>
        )}
      </div>
    </section>
  );
}

function NewRoom({ count }: { count: number }) {
  const send = useStore((s) => s.send);
  const [editing, setEditing] = useState(false);
  const full = count >= 8;
  const create = (name: string) => { send({ type: 'cmd.room.create', name: name.trim() || tr`Комната ${count + 1}`, mode: 'replace' }); setEditing(false); };
  return (
    <section className="st-module st-rnew">
      {editing
        ? (
          <>
            <input autoFocus maxLength={40} placeholder={tr('Видение, подвал, сон…')} aria-label={tr('Название новой комнаты')} className="st-rinput"
              onKeyDown={(e) => { if (e.key === 'Enter') create(e.currentTarget.value); if (e.key === 'Escape') setEditing(false); }}
              onBlur={(e) => { if (e.target.value.trim()) create(e.target.value); else setEditing(false); }} />
            <span className="st-rhint">{tr('Enter — создать, Esc — отмена')}</span>
          </>
        )
        : (
          <>
            <button type="button" className="st-btn" disabled={full} onClick={() => setEditing(true)}
              title={full ? tr('Есть уже 8 комнат. Сначала уберите одну') : undefined}><Ico d={ICON.plus} />{tr('Новая комната')}</button>
            <span className="st-rhint">
              {count
                ? tr('Чтобы перенести игрока, перетащите его фишку. Трек, плейлист или пэд на комнате играет только там. Трек или пэд на игроке играет шёпотом.')
                : tr('Игроки в комнате не слышат общий стол. Они слышат свою музыку и свой эмбиент. Пример: видение одного героя.')}
            </span>
          </>
        )}
    </section>
  );
}

export function Rooms() {
  const pb = useStore((s) => s.playback);
  const foundry = useStore((s) => s.foundry);
  const skew = useStore((s) => s.clockSkew);
  const list = usePeople();
  const rooms = pb?.rooms ?? [];
  const playing = pb?.playing ?? [];
  const monitor = pb?.monitor ?? null;
  // The music's time changes once a second; the waveforms' playheads move on their own, on the GPU.
  const serverNow = useNow(1000) + skew;
  const [pick, setPick] = useState<PickPlace | null>(null);
  const whisper = (p: Person) => setPick({ to: [p.id], name: p.name });
  return (
    <>
      {!roomsSupported(foundry) && (
        <section className="st-module st-rwarn" role="alert">
          {tr('Модуль Skald в Foundry старее программы. Он играет комнаты и шёпот всем игрокам, поэтому Skald их не включает. Обновите модуль (Настройки → Foundry). Потом перезагрузите мир.')}
        </section>
      )}
      <TableModule list={list} rooms={rooms} playing={playing} monitor={monitor} serverNow={serverNow} onWhisper={whisper} />
      <div className="st-module st-rsect" role="heading" aria-level={2}>
        <span className="st-silk">{tr('Комнаты')}</span>
        <span className="st-silk st-rcount">{tr`${rooms.length} из 8`}</span>
      </div>
      {rooms.map((r, i) => (
        <RoomDeck key={r.id} room={r} index={i} color={roomColor(rooms, r.id)} list={list} rooms={rooms} playing={playing} monitor={monitor}
          serverNow={serverNow} onPick={setPick} onWhisper={whisper} />
      ))}
      <NewRoom count={rooms.length} />
      {pick && <RoomPicker place={pick} onClose={() => setPick(null)} />}
    </>
  );
}
