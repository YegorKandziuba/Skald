// Controls of the console, drawn for each theme: screws, silk-screen brackets, knobs, faders, level meters, the crossfader,
// the jog wheel and the segment clock. Every control answers a drag (also with a finger), the mouse wheel, the
// arrow keys and a double click that sets it back; Shift makes any move finer.
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useStudio } from '../theme.ts';
import { useWheel } from '../util.ts';
import { decimal, tr } from '../i18n.ts';

/** A value the user moves: shown locally while moving, sent on (throttled) and settled on release. */
export interface Slider { value: number; onChange: (v: number) => void; onRelease: () => void }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Gain as decibels, the way a mixer prints them. */
export function fmtDb(v: number) {
  if (v <= 0.0001) return tr('−∞ дБ');
  const db = 20 * Math.log10(v);
  const r = Math.abs(db) < 0.05 ? 0 : db;
  return tr`${r > 0 ? '+' : ''}${decimal(r, 1).replace('-', '−')} дБ`;
}

/** Wheel, keys and double click, the same for every control. `step` is a share of the range per notch or key. */
function useNudge(s: Slider, max: number, reset: number | undefined, step: number) {
  const latest = useRef(s);
  latest.current = s;
  const timer = useRef<number | null>(null);
  const settle = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { timer.current = null; latest.current.onRelease(); }, 300);
  };
  const set = (v: number) => {
    const next = clamp(v, 0, max);
    latest.current.onChange(next);
    // Several wheel notches can come before the next render: count from the value just set.
    latest.current = { ...latest.current, value: next };
    settle();
  };
  const wheelRef = useWheel<Element>((notches, e) => set(latest.current.value + notches * step * max * (e.shiftKey ? 0.25 : 1)));
  const onKeyDown = (e: KeyboardEvent) => {
    const fine = e.shiftKey ? 0.25 : 1;
    const v = latest.current.value;
    let next: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = v + step * max * fine;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = v - step * max * fine;
    else if (e.key === 'PageUp') next = v + 0.1 * max;
    else if (e.key === 'PageDown') next = v - 0.1 * max;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = max;
    if (next === null) return;
    // The arrows also move the crossfader from anywhere: on a focused control they belong to it.
    e.preventDefault();
    e.stopPropagation();
    set(next);
  };
  const onDoubleClick = () => { if (reset !== undefined) set(reset); };
  return { wheelRef, onKeyDown, onDoubleClick, set };
}

/** An arc of a knob's scale, from share `a` to share `b` of the 270° sweep. */
function knobArc(a: number, b: number, r: number, c = 26) {
  const point = (share: number) => {
    const ang = ((135 + 270 * share) * Math.PI) / 180;
    return `${(c + Math.cos(ang) * r).toFixed(2)} ${(c + Math.sin(ang) * r).toFixed(2)}`;
  };
  return `M ${point(a)} A ${r} ${r} 0 ${(b - a) * 270 > 180 ? 1 : 0} 1 ${point(b)}`;
}

/** Screws hold the Studio's metal panels; the classic look has none. */
export function Screws() {
  const studio = useStudio();
  if (!studio) return null;
  // A turned screw head is never straight: each gets its own angle.
  return (
    <>
      <span className="st-screw tl" style={{ rotate: '12deg' }} aria-hidden="true" />
      <span className="st-screw tr" style={{ rotate: '40deg' }} aria-hidden="true" />
      <span className="st-screw bl" style={{ rotate: '71deg' }} aria-hidden="true" />
      <span className="st-screw br" style={{ rotate: '25deg' }} aria-hidden="true" />
    </>
  );
}

/** A silk-screen bracket over a group of controls. */
export function Bracket({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div className="st-bracket" style={style}><span>{children}</span></div>;
}

/** Digits on a segment display; the unlit segments show through like on a real one. */
export function Seg({ text }: { text: string }) {
  return <span className="st-seg" data-ghost={text.replace(/[0-9-]/g, '8')}>{text}</span>;
}

/** A rotary knob: drag up or down, wheel, arrows; double click — back to `reset`. */
export function Knob({ label, s, color, max = 1, reset = 1, format = fmtDb }: {
  label: string; s: Slider; color: string; max?: number; reset?: number; format?: (v: number) => string;
}) {
  const n = useNudge(s, max, reset, 0.025);
  const studio = useStudio();
  const drag = useRef<{ y: number; v: number } | null>(null);
  const [active, setActive] = useState(false);
  const [hover, setHover] = useState(false);
  const v = clamp(s.value / max, 0, 1);
  const a0 = 135, sweep = 270, c = 26;
  const at = (share: number, r: number) => {
    const a = ((a0 + sweep * share) * Math.PI) / 180;
    return [c + Math.cos(a) * r, c + Math.sin(a) * r] as const;
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, v: s.value };
    setActive(true);
  };
  const move = (e: PointerEvent) => {
    if (!drag.current) return;
    n.set(drag.current.v + ((drag.current.y - e.clientY) / (e.shiftKey ? 640 : 160)) * max);
  };
  const up = () => { if (!drag.current) return; drag.current = null; setActive(false); };
  const [px, py] = at(v, 13);
  const [qx, qy] = at(v, 3);
  return (
    <div className={`st-knob ${active || hover ? 'active' : ''}`}>
      <svg ref={n.wheelRef} viewBox="0 0 52 52" width={studio ? 52 : 46} height={studio ? 52 : 46} role="slider" tabIndex={0}
        aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(s.value * 100) / 100} aria-valuetext={format(s.value)}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={n.onKeyDown} onDoubleClick={n.onDoubleClick}
        onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
        <title>{tr`${label}: ${format(s.value)}. Тяните вверх-вниз или крутите колёсиком; двойной щелчок — ${format(reset)}`}</title>
        {!studio && (
          // Classic: a flat dial, the scale as a groove and the value as a coloured arc over it.
          <>
            <path d={knobArc(0, 1, 20)} fill="none" stroke="#26313d" strokeWidth={4} strokeLinecap="round" />
            {v > 0.004 && <path d={knobArc(0, v, 20)} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" />}
            <circle cx={c} cy={c} r={13.5} fill="#1e2731" stroke="#445366" />
            <line x1={qx} y1={qy} x2={px} y2={py} stroke="#eef1f5" strokeWidth={2.2} strokeLinecap="round" />
          </>
        )}
        {studio && Array.from({ length: 11 }, (_, i) => {
          const [x, y] = at(i / 10, 24);
          return <circle key={`t${i}`} cx={x} cy={y} r={i % 5 === 0 ? 1.1 : 0.7} fill="#6a727b" />;
        })}
        {studio && Array.from({ length: 11 }, (_, i) => {
          const [x, y] = at(i / 10, 19.5);
          const on = i / 10 <= v + 1e-6 && v > 0;
          return <circle key={`l${i}`} cx={x} cy={y} r={1.5} fill={on ? color : '#15181b'} style={on ? { filter: `drop-shadow(0 0 2px ${color})` } : undefined} />;
        })}
        {studio && (
          <g style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.8))' }}>
            <circle cx={c} cy={c} r={14} fill="url(#st-knob-rim)" stroke="#050607" />
            <circle cx={c} cy={c} r={10.5} fill="url(#st-knob-top)" />
            <circle cx={c} cy={c} r={10.5} fill="none" stroke="rgba(255,255,255,.08)" />
            <line x1={qx} y1={qy} x2={px} y2={py} stroke="#fff" strokeWidth={2.2} strokeLinecap="round" />
          </g>
        )}
      </svg>
      <span className="st-silk">{active || hover ? format(s.value) : label}</span>
    </div>
  );
}

/** Gradients shared by all knobs and fader caps; put once on the page. */
export function KnobDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <linearGradient id="st-knob-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6a7078" /><stop offset=".45" stopColor="#2a2e33" /><stop offset="1" stopColor="#121417" /></linearGradient>
        <radialGradient id="st-knob-top" cx="45%" cy="30%" r="80%"><stop offset="0" stopColor="#3c4148" /><stop offset="1" stopColor="#1a1c20" /></radialGradient>
        <linearGradient id="st-cap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#555b63" /><stop offset=".5" stopColor="#2e3238" /><stop offset="1" stopColor="#1b1e22" /></linearGradient>
      </defs>
    </svg>
  );
}

/** Where the dB marks of a gain fader stand (the fader itself is linear in gain). */
const FADER_MARKS: [string, number][] = [['0', 1], ['−6', 0.501], ['−12', 0.251], ['−24', 0.063], ['−∞', 0]];

/** A channel fader with its dB scale. Grab the cap and move it, or click on the slot to put it there. */
export function VFader({ s, color, lit, label, height = 150 }: { s: Slider; color: string; lit: boolean; label: string; height?: number }) {
  const n = useNudge(s, 1, 1, 0.02);
  const drag = useRef<{ y: number; v: number } | null>(null);
  const top = 6, cap = 18, len = height - 12;
  const travel = len - cap;
  const v = clamp(s.value, 0, 1);
  const capY = top + (1 - v) * travel;
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - r.top;
    e.currentTarget.setPointerCapture(e.pointerId);
    let start = s.value;
    if (y < capY || y > capY + cap) {
      start = clamp(1 - (y - top - cap / 2) / travel, 0, 1);
      n.set(start);
    }
    drag.current = { y: e.clientY, v: start };
  };
  const move = (e: PointerEvent) => {
    if (!drag.current) return;
    n.set(drag.current.v + (drag.current.y - e.clientY) / (travel * (e.shiftKey ? 4 : 1)));
  };
  const up = () => { drag.current = null; };
  const studio = useStudio();
  const w = studio ? 50 : 24;
  return (
    <svg ref={n.wheelRef} className="st-fader" viewBox={`0 0 ${w} ${height}`} width={w} height={height} role="slider" tabIndex={0}
      aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={Math.round(v * 100) / 100} aria-valuetext={fmtDb(v)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={n.onKeyDown} onDoubleClick={n.onDoubleClick}>
      <title>{tr`${label}: ${fmtDb(v)}. Тяните, крутите колёсиком; двойной щелчок — 0 дБ`}</title>
      {!studio && (
        <>
          <rect x={10} y={top} width={4} height={len} rx={2} fill="#26313d" />
          <rect x={10} y={capY + cap / 2} width={4} height={Math.max(0, top + len - capY - cap / 2)} rx={2} fill={color} opacity={lit ? 0.9 : 0.5} />
          <rect x={3} y={capY + 3} width={18} height={12} rx={6} fill="#eef1f5" stroke="#0b0f14" />
        </>
      )}
      {studio && FADER_MARKS.map(([t, g]) => {
        const y = top + cap / 2 + (1 - g) * travel;
        return (
          <g key={t}>
            <rect x={21} y={y - 0.5} width={5} height={1} fill="#5a616a" />
            <text x={18} y={y + 2.8} textAnchor="end" fontFamily="Tektur Variable, sans-serif" fontSize={7.5} fontWeight={600} fill="#7a838d">{t}</text>
          </g>
        );
      })}
      {studio && (
        <>
          <rect x={31} y={top} width={6} height={len} rx={3} fill="#030304" stroke="#000" />
          <rect x={31} y={top + len - 1} width={6} height={1} fill="rgba(255,255,255,.06)" />
          <rect x={33} y={capY + cap / 2} width={2} height={Math.max(0, top + len - capY - cap / 2 - 2)} rx={1} fill={color} opacity={lit ? 0.75 : 0.35} />
          <g transform={`translate(0 ${capY})`} style={{ filter: 'drop-shadow(0 3px 2px rgba(0,0,0,.8))' }}>
            <rect x={23} y={0} width={22} height={cap} rx={2.5} fill="url(#st-cap)" stroke="#050607" />
            <rect x={24} y={1} width={20} height={1} fill="rgba(255,255,255,.18)" />
            <rect x={24} y={cap / 2 - 0.8} width={20} height={1.6} fill="#eef1f4" />
          </g>
        </>
      )}
    </svg>
  );
}

/** A peak meter: 0..1 linear amplitude, 40 dB tall; amber from −9, red from −3 dB. */
export function Meter({ level, segments = 16, label }: { level: number; segments?: number; label: string }) {
  const db = level > 0 ? 20 * Math.log10(level) : -Infinity;
  return (
    <div className="st-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={Math.round(level * 100) / 100}>
      {Array.from({ length: segments }, (_, i) => {
        const at = -40 + (40 * i) / segments;
        const on = db > at;
        const tone = i >= segments - 2 ? 'r' : i >= segments - 5 ? 'y' : 'g';
        return <b key={i} className={on ? tone : ''} />;
      })}
    </div>
  );
}

/** The crossfader: grab the cap, or click on the rail to put it there. Centre mark in the middle. */
export function XFader({ s, liveA, liveB }: { s: Slider; liveA: boolean; liveB: boolean }) {
  const n = useNudge(s, 1, undefined, 0.05);
  const rail = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; v: number; w: number } | null>(null);
  const v = clamp(s.value, 0, 1);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !rail.current) return;
    const r = rail.current.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const onCap = Math.abs(e.clientX - (r.left + v * r.width)) <= 18;
    const start = onCap ? s.value : clamp((e.clientX - r.left) / r.width, 0, 1);
    if (!onCap) n.set(start);
    drag.current = { x: e.clientX, v: start, w: r.width };
  };
  const move = (e: PointerEvent) => {
    if (!drag.current) return;
    n.set(drag.current.v + (e.clientX - drag.current.x) / (drag.current.w * (e.shiftKey ? 4 : 1)));
  };
  const up = () => { drag.current = null; };
  return (
    <div ref={(el) => { n.wheelRef(el); }} className="st-xfader" role="slider" tabIndex={0}
      aria-label={tr('Кроссфейдер')} aria-valuemin={0} aria-valuemax={1} aria-valuenow={Math.round(v * 100) / 100}
      aria-valuetext={v < 0.02 ? tr('Только дека A') : v > 0.98 ? tr('Только дека B') : `A ${Math.round((1 - v) * 100)} % · B ${Math.round(v * 100)} %`}
      title={tr('Кроссфейдер: влево — дека A, вправо — дека B. Тяните, крутите колёсиком или стрелками ← →')}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={n.onKeyDown}>
      <span className={`lt a ${liveA ? 'live' : ''}`} aria-hidden="true">A</span>
      <span className={`lt b ${liveB ? 'live' : ''}`} aria-hidden="true">B</span>
      <div ref={rail} className="rail">
        {Array.from({ length: 21 }, (_, i) => (
          <span key={i} className={`tick ${i === 10 ? 'c' : i % 5 === 0 ? 'm' : ''}`} style={{ left: `${i * 5}%` }} />
        ))}
        <div className="slot" />
        <div className="fill" style={{ left: 0, width: `${v * 100}%`, background: 'var(--color-deck-a)', opacity: liveA ? 0.6 : 0.25 }} />
        <div className="fill" style={{ left: `${v * 100}%`, right: 0, background: 'var(--color-deck-b)', opacity: liveB ? 0.6 : 0.25 }} />
        <div className="cap" style={{ left: `${v * 100}%` }} />
      </div>
    </div>
  );
}

/** A row of light segments that is also a slider: click or drag along it, wheel, arrows; double click — 0 dB. */
export function LevelBar({ s, color, max, label, segments = 20 }: { s: Slider; color: string; max: number; label: string; segments?: number }) {
  const n = useNudge(s, max, 1, 0.02);
  const dragging = useRef(false);
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    n.set(clamp((e.clientX - r.left) / r.width, 0, 1) * max);
  };
  const lit = Math.round((clamp(s.value, 0, max) / max) * segments);
  return (
    <div ref={(el) => { n.wheelRef(el); }} className="st-lvl" style={{ '--k': color } as CSSProperties} role="slider" tabIndex={0}
      aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(s.value * 100) / 100} aria-valuetext={fmtDb(s.value)}
      title={tr`${label}: ${fmtDb(s.value)}. Нажмите или протяните по шкале, крутите колёсиком; двойной щелчок — 0 дБ`}
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); dragging.current = true; at(e); }}
      onPointerMove={(e) => { if (dragging.current) at(e); }}
      onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}
      onKeyDown={n.onKeyDown} onDoubleClick={n.onDoubleClick}>
      {Array.from({ length: segments }, (_, i) => <b key={i} className={i < lit ? 'l' : ''} />)}
    </div>
  );
}

/**
 * The jog wheel: the ring shows how much of the track has played, the platter turns while it plays.
 * With a cover (`cover`: its address) the track's art sits in the middle like a record's label, held by a small
 * hub with the deck's letter; it stays still so it can be read, only the strobe ring turns around it.
 *
 * Three stacked layers: the still body, the turning strobe ring and the label on top. Only the ring's own small
 * layer turns (the graphics card rotates it, in 25 steps a second), so nothing else is redrawn while a track plays.
 */
export function Jog({ color, progress, playing, letter, cover }: {
  color: string; progress: number; playing: boolean; letter: string; cover?: string | null;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const studio = useStudio();
  const [broken, setBroken] = useState<string | null>(null);
  const art = cover && broken !== cover ? cover : null;
  if (!studio) {
    return (
      <div className={`st-tile ${art ? 'art' : ''}`} style={{ ['--c' as string]: color }} aria-hidden="true">
        {art ? <img src={art} alt="" onError={() => setBroken(art)} /> : null}
        <span>{letter}</span>
      </div>
    );
  }
  const c = 50, r = 40, C = 2 * Math.PI * r;
  const p = clamp(progress, 0, 1);
  const end = -Math.PI / 2 + p * Math.PI * 2;
  return (
    <div className="st-jogw" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="st-jogbody">
        <defs>
          <radialGradient id={`pl${id}`} cx="50%" cy="30%" r="70%"><stop offset="0" stopColor="#3a3f46" /><stop offset=".65" stopColor="#191b1e" /><stop offset="1" stopColor="#0e0f11" /></radialGradient>
          <linearGradient id={`rim${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4a5058" /><stop offset=".5" stopColor="#1a1c1f" /><stop offset="1" stopColor="#0b0c0e" /></linearGradient>
          <filter id={`gl${id}`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        <circle cx={c} cy={c} r={49.5} fill={`url(#rim${id})`} />
        <circle cx={c} cy={c} r={48.6} fill="#0d0e10" />
        {Array.from({ length: 72 }, (_, i) => {
          const a = (i / 72) * Math.PI * 2;
          return <line key={i} x1={c + Math.cos(a) * 44.5} y1={c + Math.sin(a) * 44.5} x2={c + Math.cos(a) * 48.5} y2={c + Math.sin(a) * 48.5} stroke="#30343a" strokeWidth={1.3} />;
        })}
        <circle cx={c} cy={c} r={r} fill="none" stroke="#060708" strokeWidth={6} />
        <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeOpacity={0.14} strokeWidth={4} />
        {p > 0 && (
          <>
            <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" strokeDasharray={`${C * p} ${C}`}
              transform={`rotate(-90 ${c} ${c})`} filter={playing ? `url(#gl${id})` : undefined} opacity={playing ? 1 : 0.6} />
            <circle cx={c + Math.cos(end) * r} cy={c + Math.sin(end) * r} r={2.8} fill="#fff" filter={playing ? `url(#gl${id})` : undefined} opacity={playing ? 1 : 0.6} />
          </>
        )}
        <circle cx={c} cy={c} r={35} fill={`url(#pl${id})`} stroke="#050607" />
        <circle cx={c} cy={c} r={34} fill="none" stroke="rgba(255,255,255,.06)" />
      </svg>
      <div className={`st-spin ${playing ? 'on' : ''}`}>
        <svg viewBox="0 0 100 100">
          {Array.from({ length: 20 }, (_, i) => {
            const a = (i / 20) * Math.PI * 2;
            return <circle key={i} cx={c + Math.cos(a) * (art ? 32.6 : 29)} cy={c + Math.sin(a) * (art ? 32.6 : 29)} r={art ? 0.9 : 1.1} fill={i % 5 === 0 ? '#5d646d' : '#32373e'} />;
          })}
          <rect x={c - 1.2} y={art ? 15.6 : 16} width={2.4} height={art ? 3.8 : 12} rx={1.2} fill={playing ? '#f4f6f8' : '#6c757f'} />
        </svg>
      </div>
      <svg viewBox="0 0 100 100">
        <defs>
          <radialGradient id={`gloss${id}`} cx="35%" cy="25%" r="80%">
            <stop offset="0" stopColor="#fff" stopOpacity=".16" /><stop offset=".45" stopColor="#fff" stopOpacity="0" />
            <stop offset=".88" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".3" />
          </radialGradient>
          <clipPath id={`cv${id}`}><circle cx={c} cy={c} r={30} /></clipPath>
        </defs>
        {art ? (
          <>
            <circle cx={c} cy={c} r={31} fill="#050607" />
            <image href={art} x={c - 30} y={c - 30} width={60} height={60} preserveAspectRatio="xMidYMid slice" clipPath={`url(#cv${id})`}
              opacity={playing ? 1 : 0.78} onError={() => setBroken(art)} />
            <circle cx={c} cy={c} r={30} fill={`url(#gloss${id})`} />
            <circle cx={c} cy={c} r={30.6} fill="none" stroke={color} strokeOpacity={playing ? 0.9 : 0.45} strokeWidth={1.2} />
            <circle cx={c} cy={c} r={7.6} fill="#08090b" stroke={color} strokeOpacity={playing ? 0.95 : 0.55} strokeWidth={1.2} />
            <text x={c} y={c + 3.4} textAnchor="middle" fontFamily="Tektur Variable, sans-serif" fontWeight={800} fontSize={9.5} fill={color} opacity={playing ? 1 : 0.75}>{letter}</text>
          </>
        ) : (
          <>
            <circle cx={c} cy={c} r={16} fill="#08090b" stroke="#3a3f46" />
            <circle cx={c} cy={c} r={12.5} fill="none" stroke={color} strokeOpacity={playing ? 0.95 : 0.5} strokeWidth={1.4} />
            <text x={c} y={c + 5.5} textAnchor="middle" fontFamily="Tektur Variable, sans-serif" fontWeight={800} fontSize={16} fill={color} opacity={playing ? 1 : 0.7}>{letter}</text>
          </>
        )}
      </svg>
    </div>
  );
}
