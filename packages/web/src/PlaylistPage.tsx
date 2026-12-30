// An open playlist: its cover, name and buttons, and its tracks with their covers. On a wide screen the cover and the
// buttons stand in a column beside the list; on a narrower one they are above it and scroll away with it, and a thin
// bar with the play button stays.
// The utility classes draw the calm look of the Classic; the pl-… names are what the Studio and the Fantasy restyle
// (studio.css, fantasy.css): the form is the same in all three.
import { memo, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { DECKS, type Playlist, type PlaylistPatch, type Track, type TransitionPreset } from '@skald/shared';
import { api } from './api.ts';
import { useMenu } from './ContextMenu.tsx';
import { carriesTracks, dragTracks, droppedTracks } from './dnd.ts';
import { plural, tr } from './i18n.ts';
import { notMusicInPlaylist } from './kindMenu.ts';
import { PlaylistBuilder } from './PlaylistBuilder.tsx';
import { playlistMenu, playlistTrackMenu } from './playlistMenus.ts';
import { placeAt, useOrder } from './playlistOrder.ts';
import { usePlaylistTree } from './PlaylistShelf.tsx';
import { optionLabel } from './playlistTree.ts';
import { Popover } from './Popover.tsx';
import { useStore } from './store.ts';
import { Cover, Equalizer, fmt, Icon, KIND_CLASS, KIND_LABEL, Mosaic, TRANSITION_LABEL, TRANSITIONS_INFO, type IconName } from './ui.tsx';
import { trackMatches } from './util.ts';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const tracksWord = (n: number) => `${n} ${plural(n, 'трек|трека|треков')}`;

function length(sec: number) {
  const min = Math.round(sec / 60);
  return min < 60 ? tr`${min} мин` : tr`${Math.floor(min / 60)} ч ${min % 60} мин`;
}

/** A menu opened by a button hangs under it (a key press has no pointer to open it at). */
function menuAt(e: MouseEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  return { clientX: r.left, clientY: r.bottom + 6, preventDefault: () => e.preventDefault() };
}

/** The cover's colours behind the top of the page. Drawn once, small, and stretched: a live blur would cost the GPU. */
function Glow({ t }: { t: Track | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const url = t ? api.coverUrl(t.id, 96, t.updatedAt) : null;
  useEffect(() => {
    setOn(false);
    if (!url) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      const g = ref.current?.getContext('2d');
      const few = document.createElement('canvas');
      const f = few.getContext('2d');
      if (!live || !g || !f) return;
      [few.width, few.height] = [5, 4];
      for (const c of [f, g]) c.imageSmoothingQuality = 'high';
      f.drawImage(img, 0, 0, few.width, few.height);
      g.drawImage(few, 0, 0, g.canvas.width, g.canvas.height);
      setOn(true);
    };
    img.src = url;
    return () => { live = false; };
  }, [url]);
  return (
    <canvas ref={ref} width={80} height={48} aria-hidden="true" style={{ maskImage: 'linear-gradient(#000, transparent)' }}
      className={`pl-glow pointer-events-none absolute inset-x-0 top-0 h-96 w-full transition-opacity duration-500 ${on ? 'on' : ''} ${on ? 'opacity-35' : 'opacity-0'}`} />
  );
}

function RoundButton({ icon, label, title = label, onClick, on, disabled }: {
  icon: IconName; label: string; title?: string; onClick: (e: MouseEvent<HTMLButtonElement>) => void; /** A switch: whether it is on. */ on?: boolean; disabled?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={title} aria-pressed={on}
      className={`pl-round relative grid size-10 shrink-0 place-items-center rounded-full transition disabled:opacity-35 ${on ? 'bg-ok/20 text-ok hover:bg-ok/30' : 'bg-ink/10 text-ink-2 hover:bg-ink/20 hover:text-ink'}`}>
      <Icon name={icon} className="size-[18px]" />
      {on && <span className="pl-lamp absolute bottom-1 size-1 rounded-full bg-ok" />}
    </button>
  );
}

/** Play, or pause and go on while this playlist leads the decks. */
function PlayButton({ state, small, disabled, title, onClick }: { state: 'playing' | 'paused' | 'off'; small?: boolean; disabled: boolean; title: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} data-state={state}
      aria-label={state === 'playing' ? tr('Пауза') : state === 'paused' ? tr('Продолжить') : tr('Играть')}
      className={`pl-play relative grid shrink-0 place-items-center rounded-full bg-ink text-bg transition hover:brightness-90 disabled:opacity-35 ${small ? 'size-9' : 'size-14'}`}>
      <Icon name={state === 'playing' ? 'pause' : 'play'} className={small ? 'size-5' : 'size-7'} />
    </button>
  );
}

function Title({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const cls = 'pl-name text-2xl leading-tight font-bold';
  if (editing) {
    return (
      <input autoFocus defaultValue={name} maxLength={80} aria-label={tr('Название плейлиста')} onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = name; e.currentTarget.blur(); } }}
        onBlur={(e) => { setEditing(false); const v = e.target.value.trim(); if (v && v !== name) onRename(v); }}
        className={`${cls} w-full min-w-0 rounded-md bg-bg/60 text-center outline-2 outline-ink-3 @md:text-left @[44rem]:text-center`} />
    );
  }
  return (
    <h2 className="max-w-full min-w-0">
      <button type="button" onClick={() => setEditing(true)} title={tr('Переименовать')} className={`${cls} max-w-full text-center @md:text-left @[44rem]:text-center`}>
        <span className="line-clamp-2 [overflow-wrap:anywhere]">{name}</span>
      </button>
    </h2>
  );
}

/** Which transition stands between the tracks, and how long. The button shows it, a small window changes it. */
function TransitionChoice({ playlist, patch }: { playlist: Playlist; patch: (p: PlaylistPatch) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const cut = playlist.preset === 'impact_cut';
  const name = playlist.preset ? TRANSITION_LABEL[playlist.preset] : tr('как на пульте');
  const sec = playlist.transitionMs / 1000;
  const kinds: { id: TransitionPreset | null; label: string; hint: string }[] = [{ id: null, label: tr('Как выбрано на пульте'), hint: tr('Тот же переход, что и у кнопки под деками.') }, ...TRANSITIONS_INFO];
  return (
    <>
      <button type="button" onClick={(e) => setAnchor(e.currentTarget)} aria-haspopup="dialog" title={tr('Переход между треками')}
        className="pl-readout inline-flex h-9 max-w-full min-w-0 items-center gap-1.5 rounded-full px-3 text-xs text-ink-2 hover:bg-ink/10 hover:text-ink">
        <span className="truncate">{cut ? tr`Переход: ${name}` : tr`Переход: ${name}, ${sec} с`}</span><span aria-hidden="true" className="text-ink-3">▾</span>
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} label={tr('Переход между треками')} className="w-80 p-3">
          <div role="radiogroup" aria-label={tr('Переход между треками')} className="space-y-1">
            {kinds.map((k) => {
              const on = playlist.preset === k.id;
              return (
                <button key={k.id ?? 'console'} type="button" role="radio" aria-checked={on} onClick={() => patch({ preset: k.id })}
                  className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left ${on ? 'bg-panel-2' : 'hover:bg-panel-2/60'}`}>
                  <span className={`mt-0.5 size-4 shrink-0 rounded-full border ${on ? 'border-[5px] border-ok' : 'border-ink-3'}`} />
                  <span className="min-w-0"><span className="block text-sm text-ink">{k.label}</span><span className="block text-xs font-normal text-ink-3">{k.hint}</span></span>
                </button>
              );
            })}
          </div>
          {!cut && (
            <div className="mt-3 border-t border-line pt-3">
              <p className="mb-1.5 text-xs text-ink-3">{tr('Длительность')}</p>
              <div className="flex gap-1.5">
                {[2, 4, 6, 8, 12].map((s) => (
                  <button key={s} type="button" aria-pressed={sec === s} onClick={() => patch({ transitionMs: s * 1000 })}
                    className={`h-8 flex-1 rounded-md border text-xs ${sec === s ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink'}`}>{s} {tr('с')}</button>
                ))}
              </div>
            </div>
          )}
        </Popover>
      )}
    </>
  );
}

const MODE_HINT = {
  manual: tr('Вручную: трек повторяется, пока вы не смените его. Следующий трек ждёт на свободной деке. Его включает «Следующий» под деками или кнопка перехода.'),
  auto: tr('Автомикс: каждый трек играет один раз. Перед концом Skald сам делает переход на следующий трек.'),
};

interface RowActions {
  play: (id: string) => void;
  preview: (t: Track) => void;
  menu: (at: { clientX: number; clientY: number; preventDefault: () => void }, t: Track) => void;
  remove: (id: string) => void;
  dragStart: (e: DragEvent, t: Track) => void;
  dragOver: (e: DragEvent, id: string) => void;
  dragLeave: (id: string) => void;
  drop: (e: DragEvent) => void;
  dragEnd: () => void;
}

/** One track. Drawn again only when something of its own changes: a playlist may hold hundreds. */
const Row = memo(function Row({ t, n, now, next, foundryOn, previewing, line, act }: {
  t: Track; n: number; now: 'playing' | 'paused' | null; next: boolean; foundryOn: boolean; previewing: boolean;
  /** Where a dragged track would land. */
  line: 'above' | 'below' | null;
  act: RowActions;
}) {
  const music = t.kind === 'music';
  const ready = t.cacheStatus === 'ready' && !t.missing;
  const small = 'grid size-8 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-ink/10 hover:text-ink disabled:opacity-30';
  /** These take no room until the pointer or the keyboard is on the row; on a touch screen "⋯" is there all the time. */
  const folded = 'flex w-0 shrink-0 items-center overflow-hidden group-focus-within/row:w-auto group-hover/row:w-auto';
  const skipped = tr`${KIND_LABEL[t.kind]}, пропускается`;
  const why = !music ? notMusicInPlaylist() : !ready ? tr('Трек ещё не готов') : !foundryOn ? tr('Foundry не подключён') : tr('Играть плейлист с этого трека');
  return (
    <li id={`pl-track-${t.id}`} draggable onDragStart={(e) => act.dragStart(e, t)} onDragOver={(e) => act.dragOver(e, t.id)} onDragLeave={() => act.dragLeave(t.id)} onDrop={act.drop} onDragEnd={act.dragEnd}
      onContextMenu={(e) => act.menu(e, t)} aria-current={now ? 'true' : undefined}
      className={`pl-row group/row relative flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 [contain-intrinsic-size:auto_56px] [content-visibility:auto] ${now ? 'bg-ok/10' : 'hover:bg-ink/5'} ${line === 'above' ? 'shadow-[inset_0_2px_0_var(--color-ok)]' : line === 'below' ? 'shadow-[inset_0_-2px_0_var(--color-ok)]' : ''}`}>
      <span className="pl-num hidden w-6 shrink-0 cursor-grab text-right text-xs text-ink-3 tabular-nums @md:block" title={tr('Перетащите, чтобы поменять порядок')}>{n}</span>
      <button type="button" disabled={!foundryOn || !ready || !music} onClick={() => act.play(t.id)} aria-label={tr`Играть с трека ${t.title}`} title={why}
        className="pl-art group/play relative size-11 shrink-0 overflow-hidden rounded-md">
        <Cover t={t} px={44} className={`size-11 ${music ? '' : 'opacity-50'}`} />
        {now && <span className="absolute inset-0 grid place-items-center bg-black/60 text-ok group-hover/row:opacity-0"><Equalizer still={now === 'paused'} /></span>}
        <span className="absolute inset-0 grid place-items-center bg-black/60 text-white opacity-0 transition-opacity group-enabled/play:group-hover/row:opacity-100 group-enabled/play:group-focus-visible/play:opacity-100"><Icon name="play" className="size-6" /></span>
      </button>
      <span className={`min-w-0 flex-1 ${music ? '' : 'opacity-60'}`} title={music ? undefined : notMusicInPlaylist()}>
        <span className={`pl-title block truncate text-sm font-semibold ${now ? 'text-ok' : ''}`}>{t.title}</span>
        <span className="pl-sub block truncate text-xs text-ink-3">
          {!music && <span className="@md:hidden @[44rem]:inline @[58rem]:hidden">{skipped}</span>}
          <span className={music ? '' : 'hidden @md:inline @[44rem]:hidden @[58rem]:inline'}>{[t.artist, t.album].filter(Boolean).join(' • ') || t.relDir}</span>
        </span>
      </span>
      {next && <span className="pl-next shrink-0 rounded-full bg-ink/10 px-2 py-0.5 text-xs text-ink-2">{tr('Далее')}</span>}
      {!music && <span className={`hidden shrink-0 rounded border px-1.5 py-0.5 text-xs @md:block @[44rem]:hidden @[58rem]:block ${KIND_CLASS[t.kind]}`}>{skipped}</span>}
      {!ready && <span className="shrink-0 text-xs text-warn">{t.missing ? tr('файл пропал') : tr('ещё не готов')}</span>}
      <span className="-mx-1 flex shrink-0 items-center">
        <span className={previewing ? 'flex' : `${folded} pointer-coarse:hidden`}>
          <button type="button" disabled={!ready} onClick={() => act.preview(t)} aria-label={tr('Прослушать у себя')} title={tr('Прослушать у себя')} className={`${small} ${previewing ? 'text-ok' : ''}`}><Icon name={previewing ? 'pause' : 'headphones'} /></button>
        </span>
        <span className={`${folded} pointer-coarse:hidden`}>
          <button type="button" onClick={() => act.remove(t.id)} aria-label={tr`Убрать ${t.title} из плейлиста`} title={tr('Убрать из плейлиста')} className={small}><Icon name="close" className="size-3.5" /></button>
        </span>
        <span className={`${folded} pointer-coarse:w-auto`}>
          <button type="button" onClick={(e) => act.menu(menuAt(e), t)} aria-haspopup="menu" aria-label={tr`Что сделать с треком ${t.title}`} title={tr('Ещё')} className={small}><Icon name="more" /></button>
        </span>
      </span>
      <span className="pl-time min-w-10 shrink-0 text-right text-xs text-ink-3 tabular-nums">{fmt(t.durationSec)}</span>
    </li>
  );
});

export function PlaylistPage({ playlist, previewId, previewing, onPreview, onBack, onDelete, panel, onPanel }: {
  playlist: Playlist; previewId: string | null; previewing: boolean; onPreview: (t: Track) => void; onBack: () => void; onDelete: () => void;
  /** The track list at the side, to drag from. */
  panel: boolean; onPanel: () => void;
}) {
  const tracks = useStore((s) => s.tracks);
  const tree = usePlaylistTree();
  const send = useStore((s) => s.send);
  const foundryOn = useStore((s) => s.foundry.connected);
  const queue = useStore((s) => (s.playback?.queue?.playlistId === playlist.id ? s.playback.queue : null));
  const currentId = queue && !queue.finished ? queue.current?.trackId ?? null : null;
  /** The deck this playlist plays on now. */
  const deck = useStore((s) => (queue?.active && currentId ? DECKS.find((d) => { const v = s.playback?.decks[d]; return v?.trackId === currentId && (v.status === 'playing' || v.status === 'paused'); }) ?? null : null));
  const sounding = useStore((s) => !!deck && s.playback?.decks[deck].status === 'playing');
  const openMenu = useMenu((s) => s.open);
  const [order, update] = useOrder(playlist.id);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [over, setOver] = useState<{ id: string | null; after: boolean } | null>(null);
  /** The row of this list being dragged. */
  const dragged = useRef<string | null>(null);

  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const items = useMemo(() => order.flatMap((id, i) => { const t = byId.get(id); return t ? [{ t, n: i + 1 }] : []; }), [order, byId]);
  const needle = q.trim().toLowerCase();
  const shown = needle ? items.filter(({ t }) => trackMatches(t, needle)) : items;
  const total = items.reduce((s, { t }) => s + (t.durationSec ?? 0), 0);
  const covered = items.find(({ t }) => t.hasCover)?.t;
  const canPlay = items.some(({ t }) => t.kind === 'music' && t.cacheStatus === 'ready' && !t.missing);
  const patch = (p: PlaylistPatch) => void api.updatePlaylist(playlist.id, p).catch(fail);

  // A narrow page scrolls as a whole: once the buttons are gone, a small bar with the play button stands at the top.
  // Neither it nor the search has a ground of its own, the cover's colours go on behind them: the rows fade out below instead.
  const scroller = useRef<HTMLDivElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setAway(!e!.isIntersecting), { root: scroller.current });
    seen.observe(buttons.current!);
    return () => seen.disconnect();
  }, []);

  const state = !deck ? 'off' : sounding ? 'playing' : 'paused';
  const play = {
    state, disabled: !foundryOn || (!deck && !canPlay),
    title: !foundryOn ? tr('Foundry не подключён')
      : state === 'playing' ? tr('Пауза')
      : state === 'paused' ? tr('Продолжить')
      : !canPlay ? tr('В плейлисте нет музыки, готовой для Foundry')
      : playlist.shuffle ? tr('Играть через деки вперемешку, начиная с любого трека')
      : tr('Играть через деки с первого трека'),
    onClick: () => send(deck ? { type: sounding ? 'cmd.deck.pause' : 'cmd.deck.play', deck } : { type: 'cmd.queue.start', playlistId: playlist.id }),
  } as const;

  // What a row does: one object for all of them, always the same one, so the rows are not drawn again for it.
  const latest = useRef<RowActions>(null!);
  latest.current = {
    play: (id) => send({ type: 'cmd.queue.start', playlistId: playlist.id, index: order.indexOf(id) }),
    preview: onPreview,
    menu: (at, t) => openMenu(at, t.title, playlistTrackMenu(playlist.id, t.id, order.indexOf(t.id), onPreview)),
    remove: (id) => update((cur) => cur.filter((x) => x !== id)),
    dragStart: (e, t) => { dragged.current = t.id; dragTracks(e, [t.id], t.title); e.dataTransfer.effectAllowed = 'copyMove'; },
    dragOver: (e, id) => {
      if (!carriesTracks(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = dragged.current ? 'move' : 'copy';
      const r = e.currentTarget.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      setOver((o) => (o?.id === id && o.after === after ? o : { id, after }));
    },
    dragLeave: (id) => setOver((o) => (o?.id === id ? null : o)),
    drop: (e) => {
      if (!carriesTracks(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const at = over?.id ? order.indexOf(over.id) + (over.after ? 1 : 0) : undefined;
      const own = dragged.current;
      dragged.current = null;
      setOver(null);
      if (own) return update((cur) => placeAt(cur, [own], at));
      const ids = droppedTracks(e);
      if (ids.length) void addAt(playlist.id, ids, at);
    },
    dragEnd: () => { dragged.current = null; setOver(null); },
  };
  const act = useMemo<RowActions>(() => ({
    play: (id) => latest.current.play(id), preview: (t) => latest.current.preview(t), menu: (at, t) => latest.current.menu(at, t), remove: (id) => latest.current.remove(id),
    dragStart: (e, t) => latest.current.dragStart(e, t), dragOver: (e, id) => latest.current.dragOver(e, id), dragLeave: (id) => latest.current.dragLeave(id), drop: (e) => latest.current.drop(e), dragEnd: () => latest.current.dragEnd(),
  }), []);
  /** Over the free space of the list: at the end. */
  const atEnd = {
    onDragOver: (e: DragEvent) => { if (carriesTracks(e)) { e.preventDefault(); setOver((o) => (o && o.id === null ? o : { id: null, after: true })); } },
    onDragLeave: () => setOver((o) => (o && o.id === null ? null : o)),
    onDrop: act.drop,
  };
  const more = (e: MouseEvent<HTMLElement>) => openMenu(menuAt(e), playlist.name, playlistMenu(playlist.id, { onDelete }));
  const showCurrent = () => { setQ(''); requestAnimationFrame(() => document.getElementById(`pl-track-${currentId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); };
  const mode = (m: Playlist['mode'], label: string): ReactNode => (
    <button type="button" aria-pressed={playlist.mode === m} onClick={() => patch({ mode: m })} title={MODE_HINT[m]}
      className={`pl-key h-7 rounded-full px-3.5 text-xs transition ${playlist.mode === m ? 'bg-ink text-bg' : 'text-ink-2 hover:text-ink'}`}>{label}</button>
  );

  /** Which track of how many plays: a click shows it in the list. */
  const where = queue?.active && currentId ? (
    <button type="button" onClick={showCurrent} title={tr('Показать играющий трек')} className="pl-where inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs text-ok hover:bg-ink/10">
      <Equalizer still />{tr`${queue.index + 1} из ${queue.total}`}
    </button>
  ) : null;

  return (
    <div className="pl-page @container relative flex min-h-0 min-w-0 flex-1 flex-col">
      <Glow t={covered} />
      {away && (
        <div className="pl-strip absolute inset-x-0 top-0 z-10 flex h-13 items-center gap-2.5 px-4 @[44rem]:hidden">
          <PlayButton {...play} small />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{playlist.name}</span>
          {where}
        </div>
      )}
      <div ref={scroller} className={`relative min-h-0 flex-1 scroll-pt-16 overflow-y-auto @[44rem]:flex @[44rem]:overflow-hidden ${away ? '@max-[44rem]:[mask-image:linear-gradient(transparent_3.25rem,#000_4rem)]' : ''}`}>
        <button type="button" onClick={onBack} aria-label={tr('К списку плейлистов')} title={tr('К списку плейлистов')}
          className="pl-round absolute top-3 left-3 z-10 grid size-10 place-items-center rounded-full bg-ink/10 text-ink-2 hover:text-ink md:hidden"><Icon name="back" className="size-5" /></button>

        <header className="pl-head flex flex-col items-center gap-4 px-4 pt-5 pb-3 @md:flex-row @md:gap-5 @[44rem]:w-76 @[44rem]:shrink-0 @[44rem]:flex-col @[44rem]:overflow-x-hidden @[44rem]:overflow-y-auto @[44rem]:px-5 @[44rem]:[scrollbar-width:thin]">
          <div className="pl-cover relative w-44 shrink-0 overflow-hidden rounded-xl shadow-[0_12px_32px_rgba(0,0,0,.45)] @[44rem]:w-full @[44rem]:max-w-60">
            <Mosaic ids={order} byId={byId} name={playlist.name} px={240} />
          </div>
          <div className="flex w-full min-w-0 flex-col items-center gap-3 @md:items-start @[44rem]:items-center">
            <div className="pl-label relative flex w-full min-w-0 flex-col items-center gap-1 @md:items-start @[44rem]:items-center">
              <Title key={playlist.name} name={playlist.name} onRename={(name) => patch({ name })} />
              <p className="pl-meta text-xs text-ink-2">{tracksWord(items.length)}{total ? ` • ${length(total)}` : ''}</p>
              <label className="pl-folder inline-flex max-w-full min-w-0 items-center gap-1 text-xs text-ink-3 hover:text-ink">
                <Icon name="folder" className="size-3.5 shrink-0" />
                <select value={playlist.folderId ?? ''} onChange={(e) => patch({ folderId: e.target.value ? Number(e.target.value) : null })} aria-label={tr('Папка')} title={tr('Папка')}
                  className="field-sizing-content max-w-full min-w-0 cursor-pointer truncate rounded bg-transparent py-0.5 font-medium [&>option]:bg-panel [&>option]:text-ink">
                  <option value="">{tr('без папки')}</option>
                  {tree.flat.map((n) => <option key={n.folder.id} value={n.folder.id}>{optionLabel(n)}</option>)}
                </select>
              </label>
            </div>
            <div ref={buttons} className="pl-buttons flex items-center gap-3">
              <RoundButton icon="plus" label={tr('Добавить треки')} title={tr('Добавить треки: плейлист слева, библиотека справа')} onClick={() => setAdding(true)} />
              <RoundButton icon="shuffle" label={tr('Вперемешку')} title={playlist.shuffle ? tr('Вперемешку: включено') : tr('Вперемешку: выключено')} on={playlist.shuffle} onClick={() => patch({ shuffle: !playlist.shuffle })} />
              <PlayButton {...play} />
              <RoundButton icon="repeat" label={tr('По кругу')} title={playlist.repeat ? tr('По кругу: после последнего трека плейлист начнётся сначала') : tr('По кругу: выключено, плейлист закончится на последнем треке')} on={playlist.repeat} onClick={() => patch({ repeat: !playlist.repeat })} />
              <RoundButton icon="more" label={tr('Ещё')} title={tr('Ещё: комнаты, копия, пэд, удаление')} onClick={more} />
            </div>
            <div className="flex max-w-full min-w-0 flex-wrap items-center justify-center gap-1 @md:justify-start @[44rem]:justify-center">
              <div role="group" aria-label={tr('Режим')} className="pl-mode flex rounded-full bg-ink/10 p-1">{mode('manual', tr('Вручную'))}{mode('auto', tr('Автомикс'))}</div>
              <TransitionChoice playlist={playlist} patch={patch} />
            </div>
            <p className="pl-hint hidden text-xs leading-relaxed text-ink-3 @[44rem]:block">{MODE_HINT[playlist.mode]}</p>
          </div>
          {/* The free place at the foot, for a theme to draw in (rift.css: a break that burns while the playlist plays). */}
          <div className="pl-foot hidden" aria-hidden="true"><i /><b /></div>
        </header>

        <div className="flex min-w-0 flex-1 flex-col" {...atEnd}>
          <div className="pl-bar flex min-w-0 shrink-0 items-center gap-2 px-4 pt-2 pb-1 @[44rem]:pt-4 @[44rem]:pb-2">
            <label className="pl-search flex min-w-0 flex-1 items-center gap-2 rounded-full bg-ink/10 px-3 text-ink-3 focus-within:outline-2 focus-within:outline-ink-3">
              <Icon name="search" className="size-4 shrink-0" />
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); } }} placeholder={tr('Найти в плейлисте')} aria-label={tr('Найти в плейлисте')}
                className="h-8 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
              {q && <button type="button" onClick={() => setQ('')} aria-label={tr('Очистить поиск')} className="text-ink-3 hover:text-ink"><Icon name="close" className="size-3" /></button>}
            </label>
            {where}
            <button type="button" onClick={onPanel} aria-pressed={panel} title={tr('Показать список треков, чтобы перетаскивать их сюда')}
              className={`pl-btn hidden h-8 shrink-0 items-center rounded-full px-3 text-xs lg:inline-flex ${panel ? 'bg-ink/15 text-ink' : 'text-ink-2 hover:bg-ink/10 hover:text-ink'}`}>{tr('Треки ⇆')}</button>
          </div>

          <div className="pl-well relative @[44rem]:flex @[44rem]:min-h-0 @[44rem]:flex-1 @[44rem]:flex-col">
            <div className="pl-list @[44rem]:min-h-0 @[44rem]:flex-1 @[44rem]:overflow-y-auto @[44rem]:[mask-image:linear-gradient(transparent,#000_1rem)]">
              <ol className="px-2 pt-1 @[44rem]:pt-2.5">
                {shown.map(({ t, n }) => (
                  <Row key={t.id} t={t} n={n} act={act} foundryOn={foundryOn} previewing={previewing && previewId === t.id}
                    now={currentId === t.id ? (sounding ? 'playing' : 'paused') : null} next={!!queue && !queue.finished && queue.next?.trackId === t.id && currentId !== t.id}
                    line={over?.id === t.id ? (over.after ? 'below' : 'above') : null} />
                ))}
              </ol>
              {needle && !shown.length && <p className="px-4 py-8 text-center text-sm text-ink-3">{tr('В плейлисте такого трека нет.')}</p>}
              {!items.length && <p className="px-6 pt-10 pb-2 text-center text-sm text-ink-3">{tr('Плейлист пуст. Добавьте в него треки или альбомы из библиотеки.')}</p>}
              {!needle && (
                <div className="px-4 pt-1 pb-4">
                  <button type="button" onClick={() => setAdding(true)}
                    className={`pl-add flex w-full items-center justify-center gap-2 rounded-lg border border-dashed py-3 text-xs ${over?.id === null ? 'border-ok text-ok' : 'border-line text-ink-3 hover:border-ink-3 hover:text-ink'}`}>
                    <Icon name="plus" className="size-4" />{tr('Добавить треки или перетащить их сюда')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {adding && <PlaylistBuilder playlistId={playlist.id} previewId={previewId} previewing={previewing} onPreview={onPreview} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Tracks dragged in from the library: into a playlist at a place (or at the end). */
async function addAt(id: number, trackIds: string[], position?: number) {
  try {
    const r = await api.addToPlaylist(id, trackIds, position);
    if (!r.added) useStore.setState({ notice: tr('Эти треки уже есть в плейлисте') });
  } catch (e) { fail(e); }
}
