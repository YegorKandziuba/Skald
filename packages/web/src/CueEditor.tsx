// Precise editing of a deck's jump marks and loop: a large zoomable waveform, times to the hundredth of a second,
// nudge buttons, "here" (the current place) and "listen from here". Made for long tracks where a tap on the
// small deck waveform is too coarse.
import { useEffect, useMemo, useState } from 'react';
import { CUE_NAME_MAX, type DeckId, type Track } from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { Icon } from './ui.tsx';
import { useNow } from './util.ts';
import { CUE_COLORS, Waveform } from './Waveform.tsx';
import { tr } from './i18n.ts';

const DECK_COLOR: Record<DeckId, string> = { A: '#6e9bd8', B: '#d49a5e' };
const NUDGES = [-1, -0.1, -0.01, 0.01, 0.1, 1];
const SMOOTH = [[50, tr('Резко')], [250, tr('Мягко')], [600, tr('Плавно')], [1500, tr('Очень плавно')]] as const;
const MIN_LOOP = 0.5;

/** 83.456 → "1:23.46" */
export const fmtFine = (sec: number) => {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
};
/** "1:23.46", "83.46" or "83,46" → seconds, or null. */
const parseFine = (text: string): number | null => {
  const t = text.trim().replace(',', '.');
  const m = /^(?:(\d+):)?(\d+(?:\.\d*)?)$/.exec(t);
  if (!m) return null;
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
};

function TimeField({ value, onChange, disabled }: { value: number | null; onChange: (v: number) => void; disabled?: boolean }) {
  const [text, setText] = useState(value === null ? '' : fmtFine(value));
  useEffect(() => { setText(value === null ? '' : fmtFine(value)); }, [value]);
  return (
    <input value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} placeholder="—" aria-label={tr('Время')}
      onBlur={() => { const v = parseFine(text); if (v !== null) onChange(v); else setText(value === null ? '' : fmtFine(value)); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className="w-24 rounded-md border border-line bg-bg px-2 py-1 text-center font-mono text-sm tabular-nums outline-none focus:border-ink-3 disabled:opacity-40" />
  );
}

export function CueEditor({ deck, track, onClose }: { deck: DeckId; track: Track; onClose: () => void }) {
  const v = useStore((s) => s.playback?.decks[deck]);
  const send = useStore((s) => s.send);
  const skew = useStore((s) => s.clockSkew);
  const smooth = useStore((s) => s.playback?.mix.settings.loopSmoothMs ?? 600);
  const now = useNow(100);
  const dur = track.durationSec ?? v?.duration ?? 0;
  const live = v?.trackId === track.id;
  const position = useMemo(() => {
    if (!v || !live) return 0;
    if (v.status !== 'playing') return v.offset;
    let p = v.offset + Math.max(0, now + skew - v.since) / 1000;
    const r = v.loopRegion;
    if (r && v.offset < r.end && p >= r.end) p = r.start + ((p - r.start) % (r.end - r.start));
    else if (v.loop && dur) p %= dur;
    return p;
  }, [v, live, now, skew, dur]);

  const [cues, setCues] = useState<(number | null)[]>(() => [0, 1, 2, 3].map((i) => track.hotCues[i] ?? null));
  const savedNames = [0, 1, 2, 3].map((i) => track.cueNames?.[i] ?? '');
  const [names, setNames] = useState<string[]>(savedNames);
  const [loop, setLoop] = useState<{ start: number; end: number } | null>(() => (live ? v?.loopRegion ?? null : null));
  const [sel, setSel] = useState('c0');
  const [view, setView] = useState(() => {
    const span = Math.min(dur, 30);
    const start = Math.max(0, Math.min(dur - span, position - span / 2));
    return { start, end: start + span };
  });
  const [saving, setSaving] = useState(false);
  /** Marks are saved with a button: closing with unsaved marks asks first. */
  const dirty = JSON.stringify(cues) !== JSON.stringify([0, 1, 2, 3].map((i) => track.hotCues[i] ?? null))
    || names.some((n, i) => n.trim() !== savedNames[i]);
  const loopOn = !!live && !!v?.loopRegion;
  const long = dur > 600;

  const clampT = (t: number) => Math.max(0, Math.min(dur, t));
  const valueOf = (key: string): number | null => {
    if (key.startsWith('c')) return cues[Number(key[1])] ?? null;
    if (!loop) return null;
    return key === 'ls' ? loop.start : loop.end;
  };
  const setValue = (key: string, t: number) => {
    const x = Math.round(clampT(t) * 100) / 100;
    if (key.startsWith('c')) { setCues(cues.map((c, i) => (i === Number(key[1]) ? x : c))); return; }
    if (key === 'ls') setLoop(loop ? { start: Math.min(x, loop.end - MIN_LOOP), end: loop.end } : { start: x, end: clampT(x + 8) });
    else setLoop(loop ? { start: loop.start, end: Math.max(x, loop.start + MIN_LOOP) } : { start: clampT(x - 8), end: x });
  };
  const show = (t: number) => {
    const span = view.end - view.start;
    if (t >= view.start && t <= view.end) return;
    const start = Math.max(0, Math.min(dur - span, t - span / 2));
    setView({ start, end: start + span });
  };
  const zoom = (factor: number, at: number) => {
    const span = Math.max(2, Math.min(dur, (view.end - view.start) * factor));
    const k = (at - view.start) / (view.end - view.start || 1);
    const start = Math.max(0, Math.min(dur - span, at - span * k));
    setView({ start, end: start + span });
  };
  const listen = (t: number | null) => { if (t !== null && live) send({ type: 'cmd.deck.seek', deck, sec: t }); };
  const saveCues = async () => {
    setSaving(true);
    try { await api.patchTrack(track.id, { hotCues: cues, cueNames: names }); useStore.setState({ notice: tr('Метки сохранены') }); } catch (e) { useStore.setState({ lastError: (e as Error).message }); } finally { setSaving(false); }
  };
  const applyLoop = () => { if (loop && live) send({ type: 'cmd.deck.loopRegion', deck, start: loop.start, end: loop.end }); };

  const row = (key: string, label: string, color: string) => {
    const val = valueOf(key);
    const nudgeBtn = 'h-7 rounded-md border border-line px-1.5 text-xs tabular-nums text-ink-3 hover:text-ink disabled:opacity-30';
    // A mark gets the game master's own name ("Chorus", "Fight starts"); the loop's ends are just what they are.
    const slot = key.startsWith('c') ? Number(key[1]) : null;
    return (
      <div key={key} onClick={() => { setSel(key); if (val !== null) show(val); }}
        className={`flex flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5 ${sel === key ? 'border-ink-3 bg-panel-2' : 'border-transparent'}`}>
        {slot === null
          ? <span className="flex w-40 items-center gap-2 text-sm"><span className="size-3 rounded-sm" style={{ background: color }} />{label}</span>
          : (
            <span className="flex w-40 items-center gap-2 text-sm">
              <span className="size-3 shrink-0 rounded-sm" style={{ background: color }} />
              <input value={names[slot]} placeholder={label} maxLength={CUE_NAME_MAX} aria-label={tr`Название: ${label}`} title={tr('Название метки: его видно на волне и в подсказке кнопки на деке')}
                onFocus={() => setSel(key)} onChange={(e) => setNames(names.map((n, i) => (i === slot ? e.target.value : n)))}
                className="h-7 min-w-0 flex-1 rounded-md border border-line/70 bg-transparent px-1.5 text-sm text-ink outline-none placeholder:text-ink-2 hover:border-ink-3 focus:border-ink-3 focus:bg-bg" />
            </span>
          )}
        <TimeField value={val} onChange={(t) => setValue(key, t)} />
        {NUDGES.map((d) => (
          <button key={d} type="button" className={nudgeBtn} disabled={val === null} onClick={(e) => { e.stopPropagation(); setSel(key); setValue(key, (val ?? 0) + d); }}>
            {d > 0 ? '+' : '−'}{Math.abs(d)}
          </button>
        ))}
        <button type="button" className={nudgeBtn} disabled={!live} onClick={(e) => { e.stopPropagation(); setSel(key); setValue(key, position); }} title={tr('Поставить на текущее место деки')}>{tr('здесь')}</button>
        <button type="button" className={nudgeBtn} disabled={!live || val === null} onClick={(e) => { e.stopPropagation(); listen(val); }} title={tr('Прослушать с этого места (дека перейдёт туда)')}>▶</button>
        {key.startsWith('c') && <button type="button" className={nudgeBtn} disabled={val === null} onClick={(e) => { e.stopPropagation(); setCues(cues.map((c, i) => (i === Number(key[1]) ? null : c))); }} aria-label={tr('Стереть метку')}>✕</button>}
      </div>
    );
  };

  return (
    <Dialog onClose={onClose} dirty={dirty} labelledBy="cue-title" panelClass="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 id="cue-title" className="min-w-0 truncate text-sm font-semibold uppercase tracking-wider text-ink-2">{tr('Метки и петля · дека')} {deck} · {track.title}</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
        </div>
        <div className="min-h-0 space-y-3 overflow-y-auto px-4 py-4">
          <Waveform trackId={track.id} duration={dur} position={position} cue={track.cueStartSec} hotCues={cues} cueNames={names} region={loop} accent={DECK_COLOR[deck]}
            view={view} hi selected={sel} height={120}
            onSeek={(t) => setValue(sel, t)} onLoop={(a, b) => { setLoop({ start: a, end: Math.max(b, a + MIN_LOOP) }); setSel('ls'); }}
            onZoom={(delta, at) => zoom(delta > 0 ? 1.25 : 0.8, at)} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
            <button type="button" onClick={() => zoom(0.5, (view.start + view.end) / 2)} className="rounded-md border border-line px-2 py-1 hover:text-ink">{tr('Крупнее')}</button>
            <button type="button" onClick={() => zoom(2, (view.start + view.end) / 2)} className="rounded-md border border-line px-2 py-1 hover:text-ink">{tr('Мельче')}</button>
            <button type="button" onClick={() => setView({ start: 0, end: dur })} className="rounded-md border border-line px-2 py-1 hover:text-ink">{tr('Весь трек')}</button>
            <button type="button" disabled={!live} onClick={() => show(position)} className="rounded-md border border-line px-2 py-1 hover:text-ink disabled:opacity-40">{tr('К позиции деки')}</button>
            <input type="range" min={0} max={Math.max(0, dur - (view.end - view.start))} step={0.01} value={view.start} aria-label={tr('Прокрутка волны')}
              onChange={(e) => { const s = Number(e.target.value); setView({ start: s, end: s + (view.end - view.start) }); }} className="min-w-32 flex-1 accent-[#a9b3be]" />
            <span className="tabular-nums">{fmtFine(view.start)} – {fmtFine(view.end)}</span>
          </div>
          <p className="text-xs text-ink-3">{tr('Выберите строку ниже, затем нажмите по волне — точка встанет туда. Протяжка по волне задаёт петлю. Колесо мыши над волной меняет масштаб. Метке можно дать название: нажмите на «Метка 1» и впишите своё.')}</p>

          <section className="space-y-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-2">{tr('Метки')}</h3>
            {[0, 1, 2, 3].map((i) => row(`c${i}`, tr`Метка ${i + 1}`, CUE_COLORS[i]!))}
          </section>

          <section className="space-y-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-2">{tr('Петля')} {loop ? tr`· длина ${fmtFine(loop.end - loop.start)}` : ''}</h3>
            {long && <p className="text-xs text-ink-3">{tr('Трек длиннее 10 минут: петлю сервер сначала вырежет в отдельный кусочек, она включится примерно через секунду.')}</p>}
            {row('ls', tr('Начало'), DECK_COLOR[deck])}
            {row('le', tr('Конец'), DECK_COLOR[deck])}
            <div className="flex flex-wrap items-center gap-1.5 px-2 pt-1 text-xs text-ink-3">
              {tr('Стык петли')}
              {SMOOTH.map(([ms, label]) => (
                <button key={ms} type="button" aria-pressed={smooth === ms} onClick={() => send({ type: 'cmd.mix.settings', settings: { loopSmoothMs: ms } })}
                  className={`rounded-md border px-2 py-1 ${smooth === ms ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line hover:text-ink-2'}`}>{label}</button>
              ))}
              <span className="text-xs">{tr('— как долго конец петли перетекает в её начало')}</span>
            </div>
          </section>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          <button type="button" disabled={!loop || !live} onClick={applyLoop} className="rounded-md border border-line px-3 py-2 text-sm text-ink-2 hover:text-ink disabled:opacity-40">
            {loopOn ? tr('Обновить петлю') : tr('Включить петлю')}
          </button>
          {loopOn && <button type="button" onClick={() => { send({ type: 'cmd.deck.loopRegion', deck, start: null }); setLoop(null); }} className="rounded-md border border-line px-3 py-2 text-sm text-ink-2 hover:text-ink">{tr('Отпустить петлю')}</button>}
          <button type="button" onClick={onClose} className="ml-auto rounded-md border border-line px-4 py-2 text-sm text-ink-2 hover:text-ink">{tr('Закрыть')}</button>
          <button type="button" disabled={saving} onClick={() => void saveCues()} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40">{saving ? tr('Сохраняю…') : tr('Сохранить метки')}</button>
        </div>
    </Dialog>
  );
}
