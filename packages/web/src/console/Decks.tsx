// The DJ column: two decks (jog, display with title, clock and waveform, transport, jump marks, channel fader
// with a level meter), the playlist that feeds them, the list of ambience layers and sounds, and the mixer with
// the crossfader and the big transition key.
import { AUTOMIX_SECONDS, DECKS, deckPosition, liveDeck, otherDeck, xfadeGain, type DeckId, type DeckStatus, type DeckView, type PlayingView, type QueueView, type Track } from '@skald/shared';
import { memo, useMemo, useRef, useState, type CSSProperties } from 'react';
import { usePlannedMotion, type Part } from '../motion.ts';
import { api } from '../api.ts';
import { useMenu } from '../ContextMenu.tsx';
import { CueEditor, fmtFine } from '../CueEditor.tsx';
import { carriesTracks, droppedTracks } from '../dnd.ts';
import { MAX_LAYERS, useMix } from '../mix.ts';
import { useStore } from '../store.ts';
import { useFantasy, usePalette, useRift, useStudio } from '../theme.ts';
import { Cover, TRANSITIONS_INFO } from '../ui.tsx';
import { fmtTime, useNow, useThrottledSlider } from '../util.ts';
import { showRooms, usePeople, whisperLabel } from '../players.ts';
import { CUE_COLORS, peakGlide, usePeaks, Waveform } from '../Waveform.tsx';
import { Bracket, fmtDb, Jog, LedMeter, LevelBar, Screws, Seg, VFader, Vial, XFader } from './controls.tsx';
import { layerMenu } from './layerMenu.ts';
import { DeckRift } from './Rift.tsx';
import { tr } from '../i18n.ts';

/** The cover for the jog's middle (about 50 px across): the server's nearest thumbnail, sharp on dense screens. */
const coverSrc = (t: Track) => api.coverUrl(t.id, Math.round(52 * Math.min(2, window.devicePixelRatio || 1)), t.updatedAt);
const STATE: Record<DeckStatus, string> = { idle: tr('Пусто'), cued: tr('Готова'), playing: tr('Играет'), paused: tr('Пауза') };

const PATH = {
  play: 'M8 5v14l11-7z',
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  loop: 'M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z',
  eject: 'M5 17h14v2H5zm7-12 7 10H5z',
  edit: 'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z',
  x: 'M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7l-1.4-1.4L9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3z',
  stop: 'M6 6h12v12H6z',
};
const Ico = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={d} /></svg>;
const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });

/** A jump mark: an empty one takes the current place, a set one jumps there; right click or a long press clears it. */
function HotCue({ index, sec, name, onSet, onJump, onClear, disabled }: { index: number; sec: number | null; name?: string | null; onSet: () => void; onJump: () => void; onClear: () => void; disabled: boolean }) {
  const timer = useRef<number | null>(null);
  const held = useRef(false);
  const set = sec !== null;
  const cancel = () => { if (timer.current) window.clearTimeout(timer.current); };
  return (
    <button type="button" disabled={disabled} className={`st-btn st-hc ${set ? 'set' : ''}`} style={{ ['--cc' as string]: CUE_COLORS[index] }}
      onPointerDown={() => { held.current = false; if (set) timer.current = window.setTimeout(() => { held.current = true; onClear(); }, 650); }}
      onPointerUp={cancel} onPointerLeave={cancel}
      onClick={() => { if (held.current) return; if (set) onJump(); else onSet(); }}
      onContextMenu={(e) => { e.preventDefault(); if (set) onClear(); }}
      title={set
        ? (name ? tr`${index + 1}. ${name}: ${fmtFine(sec)}. Нажмите, чтобы перейти. Правая кнопка мыши или долгое нажатие стирает метку` : tr`Метка ${index + 1}: ${fmtFine(sec)}. Нажмите, чтобы перейти. Правая кнопка мыши или долгое нажатие стирает метку`)
        : (name ? tr`${index + 1}. ${name}: поставить на текущее место` : tr`Метка ${index + 1}: поставить на текущее место`)}
      aria-label={set ? (name ? tr`Перейти к метке ${index + 1}: ${name}` : tr`Перейти к метке ${index + 1}`) : tr`Поставить метку ${index + 1}`}>
      {index + 1}
    </button>
  );
}

/**
 * The level a deck sends out: the track's own peaks at the playhead × deck volume × crossfader, as a function of time,
 * so the meter can work out its course ahead and leave it to the GPU (motion.ts). The fantasy theme shows it as a vial,
 * the studio one as a column of LEDs.
 */
function DeckMeter({ v, gain }: { v: DeckView; gain: number }) {
  const fantasy = useFantasy();
  const peaks = usePeaks(v.trackId);
  const playhead = usePlayhead(v);
  const volume = v.volume;
  const levelAt = useMemo(() => {
    if (!playhead || !peaks || volume * gain <= 0) return null;
    return (ms: number) => peakGlide(peaks, playhead(ms)) * volume * gain;
  }, [playhead, peaks, volume, gain]);
  const label = tr`Уровень деки ${v.id}`;
  return fantasy ? <Vial levelAt={levelAt} on={levelAt !== null} label={label} /> : <LedMeter levelAt={levelAt} label={label} />;
}

/** Where a playing deck is at a moment (`Date.now()` time), for what the GPU moves; null while it does not move. */
export function usePlayhead(v: DeckView | null) {
  const skew = useStore((s) => s.clockSkew);
  const { status, offset, since, loop, duration, loopRegion } = v ?? {};
  return useMemo(() => {
    if (!v || status !== 'playing') return null;
    const at: DeckView = { ...v, status, offset: offset!, since: since!, loop: loop!, duration: duration!, loopRegion: loopRegion ?? null };
    return (ms: number) => deckPosition(at, ms + skew);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only what moves the playhead
  }, [status, offset, since, loop, duration, loopRegion?.start, loopRegion?.end, skew]);
}

/** How much of the track has played at a moment, for a jog's ring; null while it does not move. */
export function useProgressAt(playhead: ((ms: number) => number) | null, duration: number | null | undefined) {
  return useMemo(() => (playhead && duration ? (ms: number) => playhead(ms) / duration : null), [playhead, duration]);
}

/**
 * A deck. It redraws once a second while it plays (the time left); the jog's ring, the waveform's playhead and the
 * level meter move on the GPU (motion.ts).
 */
const Deck = memo(function Deck({ v, gain }: { v: DeckView; gain: number }) {
  const send = useStore((s) => s.send);
  const skew = useStore((s) => s.clockSkew);
  const now = useNow(v.status === 'playing' ? 1000 : 60_000);
  const serverNow = now + skew;
  const playhead = usePlayhead(v);
  const progressAt = useProgressAt(playhead, v.duration);
  const track = useStore((s) => s.tracks.find((t) => t.id === v.trackId));
  const volume = useThrottledSlider(v.volume, (x) => send({ type: 'cmd.deck.volume', deck: v.id, volume: x }));
  const [editing, setEditing] = useState(false);
  const [dropping, setDropping] = useState(false);
  const pal = usePalette();
  const studio = useStudio();
  const rift = useRift();
  const color = pal.deck[v.id];
  const pos = deckPosition(v, serverNow);
  const idle = v.status === 'idle';
  const playing = v.status === 'playing';
  const silent = playing && gain < 0.05;
  const cues = track?.hotCues ?? [];
  const setCue = (i: number, sec: number | null) => {
    if (!track) return;
    const next = [0, 1, 2, 3].map((k) => (k === i ? sec : cues[k] ?? null));
    void api.patchTrack(track.id, { hotCues: next }).catch(fail);
  };
  const remaining = v.duration ? Math.max(0, v.duration - pos) : null;
  const clock = idle ? '-:--' : v.status === 'cued' ? fmtTime(v.duration) : `-${fmtTime(remaining)}`;
  const cap = idle ? tr('Время') : v.status === 'cued' ? tr('Длина') : tr('Осталось');
  const sub = [track?.album || track?.relDir.split('/').pop() || '', v.cueStartSec > 0 ? tr`старт ${fmtTime(v.cueStartSec)}` : ''].filter(Boolean).join(' · ');
  return (
    <section className={`st-module st-deck ${dropping ? 'is-drop' : ''} is-${v.status}`} style={{ ['--c' as string]: color }} aria-label={tr`Дека ${v.id}`}
      onDragOver={(e) => { if (carriesTracks(e)) { e.preventDefault(); setDropping(true); } }} onDragLeave={() => setDropping(false)}
      onDrop={(e) => { e.preventDefault(); setDropping(false); const [id] = droppedTracks(e); if (id) send({ type: 'cmd.deck.load', deck: v.id, trackId: id }); }}>
      {rift && <DeckRift v={v} />}
      <Screws />
      <div className="st-deck-grid">
        <div className="st-jog" title={v.duration ? tr`Прошло ${fmtTime(pos)} из ${fmtTime(v.duration)}` : undefined}>
          <Jog color={color} progress={v.duration ? pos / v.duration : 0} progressAt={progressAt} playing={playing} letter={v.id} cover={track?.hasCover ? coverSrc(track) : null} />
        </div>
        <div className="st-display">
          <div className="st-dhead">
            {track?.hasCover && <Cover t={track} px={40} className="st-dcover" />}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="st-dtitle">{v.title ?? tr`Дека ${v.id} свободна`}</div>
              <div className="st-dsub">
                <span className={`st-state ${playing && !silent ? 'on' : ''}`} title={silent ? tr('Кроссфейдер закрыт: игроки не слышат эту деку') : undefined}>{silent ? tr('Не слышно') : STATE[v.status]}</span>
                <span>{idle ? tr`Перетащите сюда трек или нажмите «${v.id}» у трека в библиотеке` : sub}</span>
              </div>
            </div>
            <div className="st-time"><div className="st-cap">{cap}</div><Seg text={clock} /></div>
          </div>
          <div className="st-dwave">
            {v.trackId && v.duration
              ? <Waveform trackId={v.trackId} duration={v.duration} position={pos} playhead={playhead} cue={v.cueStartSec} hotCues={cues} cueNames={track?.cueNames} region={v.loopRegion} accent={color} rest={pal.deckRest[v.id]} bare height={50}
                  onSeek={(sec) => send({ type: 'cmd.deck.seek', deck: v.id, sec })} onLoop={(start, end) => send({ type: 'cmd.deck.loopRegion', deck: v.id, start, end })} />
              : <div className="st-dempty">{idle ? tr('Нет трека') : ''}</div>}
            {v.loopRegion && (
              <button type="button" className="st-loopchip" onClick={() => send({ type: 'cmd.deck.loopRegion', deck: v.id, start: null })}
                title={tr('Отпустить петлю (клавиша L). Трек играет дальше с того же места')}>
                ⟲ {fmtTime(v.loopRegion.start)}–{fmtTime(v.loopRegion.end)} <span>{tr('· отпустить')}</span>
              </button>
            )}
            {track && !idle && (
              <button type="button" className="st-wedit" onClick={() => setEditing(true)} title={tr('Точная правка меток и петли')} aria-label={tr('Точная правка меток и петли')}><Ico d={PATH.edit} /></button>
            )}
          </div>
        </div>
        <div className="st-strip">
          <VFader s={volume} color={color} lit={playing} label={tr`Громкость деки ${v.id}`} height={156} />
          {studio && <DeckMeter v={v} gain={gain} />}
        </div>
        <div className="st-controls">
          <div className="st-grp">
            <Bracket>{tr('Транспорт')}</Bracket>
            <div className="st-row st-transport">
              <button type="button" className="st-round cue" disabled={idle || v.status === 'cued'} onClick={() => send({ type: 'cmd.deck.stop', deck: v.id })}
                title={tr('CUE: стоп и назад к точке старта')} aria-label={tr`Стоп деки ${v.id} и назад к точке старта`}><span className="t">CUE</span></button>
              {playing
                ? <button type="button" className="st-round play on" onClick={() => send({ type: 'cmd.deck.pause', deck: v.id })} title={tr('Пауза')} aria-label={tr`Пауза деки ${v.id}`}><Ico d={PATH.pause} /></button>
                : <button type="button" className="st-round play" disabled={idle} onClick={() => send({ type: 'cmd.deck.play', deck: v.id })} title={tr('Играть (без перехода)')} aria-label={tr`Играть деку ${v.id}`}><Ico d={PATH.play} /></button>}
              <button type="button" className="st-btn sq" disabled={idle} aria-pressed={v.loop} onClick={() => send({ type: 'cmd.deck.loop', deck: v.id, loop: !v.loop })}
                title={v.loop ? tr('Трек повторяется. Нажмите, чтобы он играл один раз') : tr('Трек играет один раз. Нажмите, чтобы он повторялся')} aria-label={tr('По кругу')}><Ico d={PATH.loop} /></button>
              <button type="button" className="st-btn sq" disabled={idle} onClick={() => send({ type: 'cmd.deck.eject', deck: v.id })} title={tr('Убрать трек с деки')} aria-label={tr`Освободить деку ${v.id}`}><Ico d={PATH.eject} /></button>
            </div>
          </div>
          <div className="st-grp st-grp-cues">
            <Bracket>{tr('Метки')}</Bracket>
            <div className="st-row">
              {[0, 1, 2, 3].map((i) => (
                <HotCue key={i} index={i} sec={cues[i] ?? null} name={track?.cueNames?.[i]} disabled={!track || idle}
                  onSet={() => setCue(i, Math.round(pos * 100) / 100)} onJump={() => send({ type: 'cmd.deck.seek', deck: v.id, sec: cues[i]! })} onClear={() => setCue(i, null)} />
              ))}
            </div>
          </div>
        </div>
      </div>
      {editing && track && <CueEditor deck={v.id} track={track} onClose={() => setEditing(false)} />}
    </section>
  );
});

function Queue({ q, serverNow }: { q: QueueView; serverNow: number }) {
  const send = useStore((s) => s.send);
  const autoIn = q.autoAt ? Math.max(0, Math.round((q.autoAt - serverNow) / 1000)) : null;
  return (
    <section className="st-module st-queue" aria-label={tr('Плейлист на деках')}>
      <div className="st-recess scr">
        <span className={`st-led ${q.active ? '' : 'off'}`} />
        <div style={{ minWidth: 0 }}>
          <div className="t">{tr`Плейлист «${q.name}» · ${q.index + 1}/${q.total} · ${q.mode === 'auto' ? tr('автомикс') : tr('вручную')}`}{!q.active && (q.finished ? tr(' · закончился') : tr(' · на паузе'))}</div>
          <div className="d">{q.next ? tr`Далее: ${q.next.title}` : tr('Дальше треков нет')}{autoIn !== null && q.active ? tr` · переход через ${fmtTime(autoIn)}` : ''}</div>
        </div>
      </div>
      {q.active && <button type="button" className="st-btn" disabled={!q.next} onClick={() => send({ type: 'cmd.queue.next' })} title={tr('Перейти к следующему треку плейлиста (N)')}>{tr('Следующий')}</button>}
      {q.active && <button type="button" className="st-btn" onClick={() => send({ type: 'cmd.queue.stop' })} title={tr('Плейлист отпускает деки. Музыка играет дальше')}>{tr('Отпустить')}</button>}
      {!q.active && !q.finished && <button type="button" className="st-btn" onClick={() => send({ type: 'cmd.queue.resume' })} title={tr('Плейлист снова ведёт деки')}>{tr('Продолжить')}</button>}
      {q.finished && <button type="button" className="st-btn" onClick={() => send({ type: 'cmd.queue.start', playlistId: q.playlistId })}>{tr('Сначала')}</button>}
    </section>
  );
}

export function Decks() {
  const { pb, serverNow, x } = useMix();
  if (!pb) return null;
  return (
    <>
      {DECKS.map((d) => <Deck key={d} v={pb.decks[d]} gain={xfadeGain(d, x)} />)}
      {pb.queue && <Queue q={pb.queue} serverNow={serverNow} />}
    </>
  );
}

/** One playing layer or sound: on the console, and in the rooms. */
export function LayerRow({ p, serverNow }: { p: PlayingView; serverNow: number }) {
  const send = useStore((s) => s.send);
  const openMenu = useMenu((s) => s.open);
  const list = usePeople();
  const vol = useThrottledSlider(p.volume, (v) => send({ type: 'cmd.volume', id: p.id, volume: v }));
  let pos = p.offset + Math.max(0, serverNow - p.since) / 1000;
  if (p.loop && p.duration) pos %= p.duration;
  const color = usePalette().bus[p.bus];
  // The progress of a sound is played by the GPU (motion.ts); the time beside it changes once a second.
  const skew = useStore((s) => s.clockSkew);
  const bar = useRef<HTMLElement>(null);
  const { offset, since, duration, loop } = p;
  const parts = useMemo((): Part[] | null => (loop || !duration ? null : [{
    ref: bar,
    at: (ms) => [Math.min(1, (offset + Math.max(0, ms + skew - since) / 1000) / duration)],
    css: ([f]) => ({ transform: `scaleX(${f!.toFixed(4)})` }),
  }]), [offset, since, duration, loop, skew]);
  usePlannedMotion(parts, true);
  // Music outside the decks: a room's music, or the stinger of a transition at the table.
  const kind = p.kind === 'ambience' ? tr('слой') : p.kind === 'sfx' ? tr('звук') : p.room ? tr('музыка') : tr('стингер');
  const whisper = p.to ? ` ${whisperLabel(list, p.to)}` : '';
  return (
    <div className="st-layer" onContextMenu={(e) => openMenu(e, p.title, layerMenu(p.id))}>
      <span className="st-led" style={{ ['--l' as string]: color }} />
      <span className="nm" title={`${p.title}${whisper}`}>{p.title}<small>{kind}{whisper}{p.loop ? '' : `, ${fmtTime(pos)}${p.duration ? ` / ${fmtTime(p.duration)}` : ''}`}{p.duck ? tr(', приглушает') : ''}</small></span>
      {p.loop
        ? <LevelBar s={vol} color={color} max={1.5} label={tr`Громкость: ${p.title}`} />
        : <div className="st-prog" style={{ ['--k' as string]: color } as CSSProperties}><i ref={bar} /></div>}
      <span className="st-db">{p.loop ? fmtDb(vol.value) : ''}</span>
      <button type="button" className="st-x" onClick={() => send({ type: 'cmd.stop', id: p.id })}
        title={p.kind === 'ambience' ? tr('Убрать слой') : tr('Остановить звук')} aria-label={`${p.kind === 'ambience' ? tr('Убрать') : tr('Остановить')}: ${p.title}`}>
        <span><Ico d={p.loop ? PATH.x : PATH.stop} /></span>
      </button>
    </div>
  );
}

export function Layers() {
  const playing = useStore((s) => s.playback?.playing);
  const skew = useStore((s) => s.clockSkew);
  const now = useNow(1000);
  // The table's layers and sounds, and whispers; what plays in the rooms is shown with the rooms.
  const layers = (playing ?? []).filter((p) => !p.deck && !p.room);
  const ambience = layers.filter((p) => p.bus === 'environment' && !p.to).length;
  const inRooms = (playing ?? []).filter((p) => p.room).length;
  return (
    <section className="st-module st-layers" aria-label={tr('Эмбиент и звуки')}>
      <Screws />
      <div className="st-lhead">
        <span className="st-silk">{tr('Эмбиент и звуки')}</span>
        {ambience > 0 && <span className="st-silk" style={{ letterSpacing: '.1em' }}>{tr`слоёв ${ambience} из ${MAX_LAYERS}`}</span>}
      </div>
      <div className="st-recess st-lscreen">
        {layers.length
          ? layers.map((p) => <LayerRow key={p.id} p={p} serverNow={now + skew} />)
          : <p className="st-lempty">{tr('Тишина. Чтобы включить слой или звук, нажмите на пэд. В библиотеке есть кнопки «Слой» и «Звук».')}</p>}
        {inRooms > 0 && (
          <button type="button" className="st-lempty st-rooms-note" onClick={showRooms}>
            {tr`В комнатах звучит ещё: ${inRooms}. Открыть комнаты`}
          </button>
        )}
      </div>
    </section>
  );
}

export function Mixer() {
  const { pb, send, serverNow, fader, x } = useMix();
  const tracks = useStore((s) => s.tracks);
  const pal = usePalette();
  if (!pb) return null;
  const { settings, transition } = pb.mix;
  const live = liveDeck(pb, x);
  const target: DeckId | null = live ? otherDeck(live) : DECKS.find((d) => pb.decks[d].status !== 'idle') ?? null;
  const ready = !!target && pb.decks[target].status !== 'idle';
  const canMix = ready && !transition;
  const progress = transition ? Math.min(1, (serverNow - transition.since) / transition.ms) : 0;
  const stingers = tracks.filter((t) => t.kind === 'sfx' && t.cacheStatus === 'ready' && !t.missing);
  const setSettings = (p: Partial<typeof settings>) => send({ type: 'cmd.mix.settings', settings: p });
  const cut = settings.preset === 'impact_cut';
  const keyDeck = transition?.to ?? target;
  let label = tr('Загрузите трек во вторую деку');
  let small = '';
  if (transition) label = tr`Переход на ${transition.to}`;
  else if (ready && live) { label = tr`Переход на ${target}`; small = cut ? tr('кат') : tr`${settings.autoMixMs / 1000} с`; }
  else if (ready) label = tr`Запустить деку ${target}`;
  return (
    <section className="st-module st-mixer" aria-label={tr('Микшер')}>
      <Screws />
      <XFader s={{ value: x, onChange: fader.onChange, onRelease: fader.onRelease }} liveA={live === 'A'} liveB={live === 'B'} />
      <div className="st-mixrow">
        <div>
          <Bracket>{tr('Вид перехода')}</Bracket>
          <div className="st-sel" role="group" aria-label={tr('Вид перехода')}>
            {TRANSITIONS_INFO.map((p) => (
              <button key={p.id} type="button" className="st-btn" title={p.hint} aria-pressed={settings.preset === p.id} onClick={() => setSettings({ preset: p.id })}><i /><span>{p.label}</span></button>
            ))}
          </div>
        </div>
        <div>
          <Bracket>{cut ? tr('Стингер') : tr('Длительность')}</Bracket>
          {cut
            ? (
              <select value={settings.stingerId ?? ''} onChange={(e) => setSettings({ stingerId: e.target.value || null })} aria-label={tr('Стингер')} className="st-select st-stinger"
                title={stingers.length ? tr('Стингер: короткий звук на стыке (удар, гонг)') : tr('Отметьте короткий трек как «Звук», чтобы выбрать его стингером')}>
                <option value="">{stingers.length ? tr('Без стингера') : tr('Стингеров нет')}</option>
                {stingers.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            )
            : (
              <div className="st-sel" role="group" aria-label={tr('Длительность перехода')}>
                {AUTOMIX_SECONDS.map((sec) => (
                  <button key={sec} type="button" className="st-btn" aria-pressed={settings.autoMixMs === sec * 1000} onClick={() => setSettings({ autoMixMs: sec * 1000 })}><i /><span>{tr`${sec} с`}</span></button>
                ))}
              </div>
            )}
        </div>
      </div>
      <div className="st-takewell">
        <button type="button" className={`st-take ${transition ? 'busy' : ''}`} disabled={!canMix} onClick={() => send({ type: 'cmd.transition' })} title={tr('Переход на другую деку (пробел)')}
          style={keyDeck && (canMix || transition) ? { ['--t' as string]: pal.deck[keyDeck] } : undefined}>
          <span className="face">
            {transition && <span className="prog" style={{ width: `${progress * 100}%` }} />}
            <span className="lbl">{label}</span>{small && <small>{small}</small>}
          </span>
        </button>
      </div>
    </section>
  );
}
