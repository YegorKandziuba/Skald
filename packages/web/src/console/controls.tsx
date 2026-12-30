// Controls of the console, drawn for each theme: screws, silk-screen brackets, knobs, faders, level meters, the crossfader,
// the jog wheel and the segment clock. Every control answers a drag (also with a finger), the mouse wheel, the
// arrow keys and a double click that sets it back; Shift makes any move finer.
// The Studio, the Fantasy and the Rift share the hardware parts: grey metal, brass and leather (the jog is an astrolabe), black
// stone (the jog is a broken disc).
import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useFantasy, useRift, useStudio } from '../theme.ts';
import { runeOnRing } from './runes.ts';
import { usePlannedMotion, type Part } from '../motion.ts';
import { holdPointer, useWheel } from '../util.ts';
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

/** Screws hold the Studio's metal panels, small brass corners the Fantasy leather, the Rift's slabs have their corners knocked off; the classic look has none. */
export function Screws() {
  const studio = useStudio();
  const fantasy = useFantasy();
  const rift = useRift();
  if (!studio) return null;
  if (rift) return <>{['tl', 'tr', 'bl', 'br'].map((c) => <span key={c} className={`st-chip ${c}`} aria-hidden="true" />)}</>;
  if (fantasy) {
    return (
      <>
        <span className="st-orn tl" aria-hidden="true" /><span className="st-orn tr" aria-hidden="true" />
        <span className="st-orn bl" aria-hidden="true" /><span className="st-orn br" aria-hidden="true" />
      </>
    );
  }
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

/** Digits on a segment display; the unlit segments show through like on a real one. Fantasy and the Rift set
 *  them in type, with true minus signs, which stand at the height of the figures. */
export function Seg({ text }: { text: string }) {
  const typed = [useFantasy(), useRift()].includes(true);
  return <span className="st-seg" data-ghost={text.replace(/[0-9-]/g, '8')}>{!typed ? text : text === '-:--' ? '0:00' : text.replace(/-/g, '−')}</span>;
}

/** A rotary knob: drag up or down, wheel, arrows; double click — back to `reset`. */
export function Knob({ label, s, color, max = 1, reset = 1, format = fmtDb }: {
  label: string; s: Slider; color: string; max?: number; reset?: number; format?: (v: number) => string;
}) {
  const n = useNudge(s, max, reset, 0.025);
  const studio = useStudio();
  const fantasy = useFantasy();
  const rift = useRift();
  const metal = studio && !fantasy && !rift;
  // Studio: grey metal with white marks. Fantasy: a brass knob on leather, quiet marks, a cream pointer.
  const ink = fantasy ? { tick: '#5a4a3c', off: '#170f0c', rim: 'rgba(255,230,190,.12)', hand: '#f3e6c8' } : { tick: '#6a727b', off: '#15181b', rim: 'rgba(255,255,255,.08)', hand: '#fff' };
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
    holdPointer(e);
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
        <title>{tr`${label}: ${format(s.value)}. Тяните вверх или вниз, или крутите колесо мыши. Двойное нажатие: ${format(reset)}`}</title>
        {!studio && (
          // Classic: a flat dial, the scale as a groove and the value as a coloured arc over it.
          <>
            <path d={knobArc(0, 1, 20)} fill="none" stroke="#26313d" strokeWidth={4} strokeLinecap="round" />
            {v > 0.004 && <path d={knobArc(0, v, 20)} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" />}
            <circle cx={c} cy={c} r={13.5} fill="#1e2731" stroke="#445366" />
            <line x1={qx} y1={qy} x2={px} y2={py} stroke="#eef1f5" strokeWidth={2.2} strokeLinecap="round" />
          </>
        )}
        {fantasy && (
          // Fantasy: the knob is a cut gem in a brass collet. It turns with the value and burns brighter the louder
          // the bus is; a cream mark on the collet shows where it points. Round it, eleven cabochons light up.
          <>
            {Array.from({ length: 11 }, (_, i) => {
              const [x, y] = at(i / 10, 21.4);
              const on = i / 10 <= v + 1e-6 && v > 0;
              return <Cabochon key={`l${i}`} x={x} y={y} r={1.9} color={color} on={on} />;
            })}
            <g style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.8))' }}>
              <circle cx={c} cy={c} r={16.4} fill="url(#st-knob-rim)" stroke="#120a04" strokeWidth={0.8} />
              <circle cx={c} cy={c} r={14.2} fill="#0a0605" />
            </g>
            <Gem cx={c} cy={c} r={13.6} color={color} turn={a0 + sweep * v} glow={clamp(s.value, 0, 1.4)} />
            {[45, 135, 225, 315].map((d) => {
              const a = (d * Math.PI) / 180;
              return <circle key={d} cx={c + Math.cos(a) * 13.9} cy={c + Math.sin(a) * 13.9} r={1.5} fill="url(#st-cap)" stroke="#2a1808" strokeWidth={0.4} />;
            })}
            <circle cx={at(v, 15.3)[0]} cy={at(v, 15.3)[1]} r={1.25} fill={ink.hand} stroke="#2a1808" strokeWidth={0.5} />
          </>
        )}
        {rift && <StoneKnob color={color} v={v} at={at} turn={a0 + sweep * v} />}
        {metal && Array.from({ length: 11 }, (_, i) => {
          const [x, y] = at(i / 10, 24);
          return <circle key={`t${i}`} cx={x} cy={y} r={i % 5 === 0 ? 1.1 : 0.7} fill={ink.tick} />;
        })}
        {metal && Array.from({ length: 11 }, (_, i) => {
          const [x, y] = at(i / 10, 19.5);
          const on = i / 10 <= v + 1e-6 && v > 0;
          return <circle key={`l${i}`} cx={x} cy={y} r={1.5} fill={on ? color : ink.off} style={on ? { filter: `drop-shadow(0 0 2px ${color})` } : undefined} />;
        })}
        {metal && (
          <g style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.8))' }}>
            <circle cx={c} cy={c} r={14} fill="url(#st-knob-rim)" stroke="#050607" />
            <circle cx={c} cy={c} r={10.5} fill="url(#st-knob-top)" />
            <circle cx={c} cy={c} r={10.5} fill="none" stroke={ink.rim} />
            <line x1={qx} y1={qy} x2={px} y2={py} stroke={ink.hand} strokeWidth={2.2} strokeLinecap="round" />
          </g>
        )}
      </svg>
      <span className="st-silk">{active || hover ? format(s.value) : label}</span>
    </div>
  );
}

/** Mixes two #rrggbb colours: t = 0 gives a, t = 1 gives b. */
function mixHex(a: string, b: string, t: number) {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * clamp(t, 0, 1)).toString(16).padStart(2, '0')).join('')}`;
}
const gemColour = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? color : '#d8b25e');

/**
 * A round cut gem seen from above, lit from the top left: an octagonal table in the middle, star facets round it and
 * kite facets out to the girdle. turn rotates the cut (in degrees, the light stays put); glow 0..1 is how bright it
 * burns: dark glass at 0, its full colour and a halo at 1.
 */
function Gem({ cx, cy, r, color, turn = 0, glow = 1 }: { cx: number; cy: number; r: number; color: string; turn?: number; glow?: number }) {
  const lit = clamp(glow, 0, 1);
  // A little deeper than the bus colour, as a stone is.
  const base = mixHex('#140c09', mixHex(gemColour(color), '#000000', 0.12), 0.42 + 0.58 * lit);
  const P = (rad: number, deg: number) => {
    const a = ((deg + turn) * Math.PI) / 180;
    return `${(cx + Math.cos(a) * rad).toFixed(2)},${(cy + Math.sin(a) * rad).toFixed(2)}`;
  };
  const T = (k: number) => P(r * 0.5, k * 45), G = (j: number) => P(r, j * 22.5);
  // A facet facing the light (the top left) is pale, one facing away is dark.
  const shade = (deg: number, lift = 0) => {
    const s = Math.cos(((deg + turn + 135) * Math.PI) / 180) + lift;
    return s > 0 ? mixHex(base, '#ffffff', Math.min(0.42, 0.3 * s)) : mixHex(base, '#000000', Math.min(0.78, -0.62 * s));
  };
  const facets: { pts: string; fill: string }[] = [];
  for (let k = 0; k < 8; k++) {
    facets.push({ pts: [T(k), G(2 * k - 1), G(2 * k), G(2 * k + 1)].join(' '), fill: shade(k * 45) });
    facets.push({ pts: [T(k), T(k + 1), G(2 * k + 1)].join(' '), fill: shade(k * 45 + 22.5, 0.2) });
  }
  const halo = lit > 0.05 ? `drop-shadow(0 0 ${(1 + 4 * lit).toFixed(1)}px ${gemColour(color)}${Math.round(90 + 120 * lit).toString(16)})` : undefined;
  return (
    <g style={halo ? { filter: halo } : undefined}>
      {facets.map((f, i) => <polygon key={i} points={f.pts} fill={f.fill} stroke={mixHex(base, '#000000', 0.45)} strokeWidth={0.3} strokeLinejoin="round" />)}
      <polygon points={Array.from({ length: 8 }, (_, k) => T(k)).join(' ')} fill={mixHex(base, '#ffffff', 0.1)} stroke={mixHex(base, '#ffffff', 0.35)} strokeWidth={0.35} />
      <ellipse cx={cx - r * 0.32} cy={cy - r * 0.38} rx={r * 0.2} ry={r * 0.09} transform={`rotate(-35 ${cx - r * 0.32} ${cy - r * 0.38})`} fill="#fff" opacity={0.35 + 0.45 * lit} />
      <circle cx={cx + r * 0.3} cy={cy + r * 0.34} r={r * 0.05} fill="#fff" opacity={0.5 * lit} />
    </g>
  );
}

/** A small round cabochon: lit in its colour with a glint, or dark coloured glass. */
function Cabochon({ x, y, r, color, on }: { x: number; y: number; r: number; color: string; on: boolean }) {
  const col = gemColour(color);
  return (
    <g style={on ? { filter: `drop-shadow(0 0 2px ${col})` } : undefined}>
      <circle cx={x} cy={y} r={r + 0.5} fill="#2a1808" />
      <circle cx={x} cy={y} r={r} fill={on ? col : mixHex('#0c0806', col, 0.28)} />
      <circle cx={x - r * 0.35} cy={y - r * 0.38} r={r * 0.32} fill="#fff" opacity={on ? 0.85 : 0.22} />
    </g>
  );
}

/** The outline of a hewn stone, eleven corners, each a little off the circle; the same for the knob's rim and its top. */
const HEWN = [0, 34, 61, 98, 127, 163, 196, 226, 262, 291, 330].map((deg, i) => [deg, [1, 0.94, 1.02, 0.95, 1, 0.93, 1.01, 0.96, 1.03, 0.94, 0.98][i]!] as const);

/**
 * The Rift's knob: a stone hewn round, its facets lit from the upper left, with a cut from the middle to the edge
 * that shows where it points and burns the brighter the louder the bus is. Round it, eleven splinters light up.
 */
function StoneKnob({ color, v, at, turn }: { color: string; v: number; at: (share: number, r: number) => readonly [number, number]; turn: number }) {
  const c = 26;
  const P = (r: number, deg: number) => {
    const a = ((deg + turn) * Math.PI) / 180;
    return `${(c + Math.cos(a) * r).toFixed(2)},${(c + Math.sin(a) * r).toFixed(2)}`;
  };
  const lit = v > 0.004;
  // A straight cut from the middle to the edge: where the knob points must be read at a glance.
  const way = [P(3.4, 0), P(14.9, 0)].join(' ');
  return (
    <>
      {Array.from({ length: 11 }, (_, i) => {
        const [x, y] = at(i / 10, 21.4);
        const on = i / 10 <= v + 1e-6 && v > 0;
        return <path key={i} d="M0-2.9L1.25-.2L.3 2.7L-1.2.5Z" transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${225 + 27 * i})`} fill={on ? color : '#1b2229'} style={on ? { filter: `drop-shadow(0 0 2px ${color})` } : undefined} />;
      })}
      <g style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.9))' }}>
        {HEWN.map(([deg, k], i) => {
          const [deg2, k2] = HEWN[(i + 1) % HEWN.length]!;
          const mid = deg + ((deg2 - deg + 360) % 360) / 2;
          const light = Math.cos(((mid + turn + 135) * Math.PI) / 180);
          return <polygon key={deg} points={[P(15.2 * k, deg), P(15.2 * k2, deg2), P(10.4 * k2, deg2 + 4), P(10.4 * k, deg + 4)].join(' ')} fill={light > 0 ? mixHex('#11161b', '#46545f', light * 0.9) : mixHex('#11161b', '#030405', -light)} stroke="#020304" strokeWidth={0.4} strokeLinejoin="round" />;
        })}
        <polygon points={HEWN.map(([deg, k]) => P(10.4 * k, deg + 4)).join(' ')} fill="url(#st-knob-top)" stroke="#020304" strokeWidth={0.3} />
      </g>
      <polyline points={way} fill="none" stroke={lit ? color : '#05070a'} strokeWidth={3.6} strokeLinejoin="round" strokeLinecap="round" opacity={lit ? 0.35 + 0.65 * v : 1} style={lit ? { filter: `drop-shadow(0 0 ${(1.5 + 2.5 * v).toFixed(1)}px ${color})` } : undefined} />
      <polyline points={way} fill="none" stroke={lit ? mixHex(gemColour(color), '#ffffff', 0.72) : '#6d7f8c'} strokeWidth={1.7} strokeLinejoin="round" strokeLinecap="round" />
    </>
  );
}

/** Gradients shared by all knobs and fader caps; put once on the page. */
export function KnobDefs() {
  const rift = useRift();
  const fantasy = useFantasy();
  if (rift) {
    return (
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <radialGradient id="st-knob-top" cx="38%" cy="28%" r="85%"><stop offset="0" stopColor="#232b32" /><stop offset="1" stopColor="#0a0d10" /></radialGradient>
          <linearGradient id="st-cap" x1="0" y1="0" x2=".25" y2="1"><stop offset="0" stopColor="#3a4650" /><stop offset=".3" stopColor="#1c232a" /><stop offset="1" stopColor="#0b0e11" /></linearGradient>
          <linearGradient id="st-shard" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stopColor="#333f49" /><stop offset=".5" stopColor="#141a1f" /><stop offset="1" stopColor="#07090b" /></linearGradient>
        </defs>
      </svg>
    );
  }
  if (fantasy) {
    return (
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <linearGradient id="st-knob-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e0bf78" /><stop offset=".5" stopColor="#7e5e28" /><stop offset="1" stopColor="#3a2810" /></linearGradient>
          <radialGradient id="st-knob-top" cx="45%" cy="30%" r="80%"><stop offset="0" stopColor="#33241b" /><stop offset="1" stopColor="#110a07" /></radialGradient>
          <linearGradient id="st-cap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ecd08e" /><stop offset=".45" stopColor="#ad8540" /><stop offset="1" stopColor="#5a4019" /></linearGradient>
          <linearGradient id="st-brass-plate" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#4e3712" /><stop offset=".1" stopColor="#c49e58" /><stop offset=".24" stopColor="#7e5e2a" /><stop offset=".76" stopColor="#6e5224" /><stop offset=".9" stopColor="#a47c3c" /><stop offset="1" stopColor="#3a2810" />
          </linearGradient>
          <linearGradient id="st-brass-band" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#6e5224" /><stop offset=".3" stopColor="#f0d699" /><stop offset=".6" stopColor="#ad8540" /><stop offset="1" stopColor="#4a3412" />
          </linearGradient>
          <radialGradient id="st-garnet" cx="38%" cy="32%" r="75%"><stop offset="0" stopColor="#ff9aa6" /><stop offset=".35" stopColor="#d0283f" /><stop offset="1" stopColor="#4a0610" /></radialGradient>
          <radialGradient id="st-topaz" cx="38%" cy="32%" r="75%"><stop offset="0" stopColor="#fff0b8" /><stop offset=".35" stopColor="#e3a52c" /><stop offset="1" stopColor="#5a3606" /></radialGradient>
        </defs>
      </svg>
    );
  }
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
    holdPointer(e);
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
  const fantasy = useFantasy();
  const rift = useRift();
  const w = studio ? 50 : 24;
  const ink = rift
    ? { mark: '#3b4852', text: '#8897a3', font: '"Geologica Variable", sans-serif', size: 7.5, weight: 500, slot: '#010203', line: lit ? color : '#5d6d79', hi: 'rgba(190,220,240,.28)' }
    : fantasy
    ? { mark: '#5a4a3c', text: '#a59784', font: '"Alegreya Sans", sans-serif', size: 8.5, weight: 500, slot: '#060404', line: '#2b1d0c', hi: 'rgba(255,240,200,.4)' }
    : { mark: '#5a616a', text: '#7a838d', font: 'Tektur Variable, sans-serif', size: 7.5, weight: 600, slot: '#030304', line: '#eef1f4', hi: 'rgba(255,255,255,.18)' };
  return (
    <svg ref={n.wheelRef} className="st-fader" viewBox={`0 0 ${w} ${height}`} width={w} height={height} role="slider" tabIndex={0}
      aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={Math.round(v * 100) / 100} aria-valuetext={fmtDb(v)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={n.onKeyDown} onDoubleClick={n.onDoubleClick}>
      <title>{tr`${label}: ${fmtDb(v)}. Тяните или крутите колесо мыши. Двойное нажатие: 0 дБ`}</title>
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
            <rect x={21} y={y - 0.5} width={5} height={1} fill={ink.mark} />
            <text x={18} y={y + 2.8} textAnchor="end" fontFamily={ink.font} fontSize={ink.size} fontWeight={ink.weight} fill={ink.text}>{t}</text>
          </g>
        );
      })}
      {studio && (
        <>
          <rect x={31} y={top} width={6} height={len} rx={3} fill={ink.slot} stroke="#000" />
          <rect x={31} y={top + len - 1} width={6} height={1} fill="rgba(255,255,255,.06)" />
          <rect x={33} y={capY + cap / 2} width={2} height={Math.max(0, top + len - capY - cap / 2 - 2)} rx={1} fill={color} opacity={lit ? 0.75 : 0.35} />
          <g transform={`translate(0 ${capY})`} style={{ filter: 'drop-shadow(0 3px 2px rgba(0,0,0,.8))' }}>
            <rect x={23} y={0} width={22} height={cap} rx={2.5} fill="url(#st-cap)" stroke="#050607" />
            <rect x={24} y={1} width={20} height={1} fill={ink.hi} />
            <rect x={24} y={cap / 2 - 0.8} width={20} height={1.6} fill={ink.line} />
          </g>
        </>
      )}
    </svg>
  );
}

/** Where the scale of the fantasy level meter stands: −40 dB at y 164 (the bottom of the tube), 0 dB at y 18. */
const vialY = (dB: number) => 164 - ((dB + 40) / 40) * 146;

/** The brass plate behind the tube, with the scale engraved on both sides: a short mark every 2 dB, a long one every 10. */
const VIAL_BACK = (
  <svg className="back" viewBox="0 0 22 184" width={22} height={184} aria-hidden="true">
    <path d="M1 14H21V167Q21 171 17.5 173L11 180.5L4.5 173Q1 171 1 167Z" fill="url(#st-brass-plate)" stroke="#1a0e05" strokeWidth={0.6} />
    {Array.from({ length: 21 }, (_, i) => {
      const y = vialY(-i * 2), long = i % 5 === 0, w = long ? 4.2 : 2.6;
      return (
        <g key={i}>
          <path d={`M${6 - w} ${y}H6M16 ${y}H${16 + w}`} stroke="#2a1806" strokeWidth={long ? 0.9 : 0.7} />
          <path d={`M${6 - w} ${y + 0.75}H6M16 ${y + 0.75}H${16 + w}`} stroke="#fbe6b4" strokeOpacity={0.35} strokeWidth={0.5} />
        </g>
      );
    })}
  </svg>
);

/** Over the tube: the glass's edge and gleam, brass bands at −9 and −3 dB with a topaz and a ruby, the stopper, and a garnet at the foot. */
const VIAL_FRONT = (
  <svg className="front" viewBox="0 0 22 184" width={22} height={184} aria-hidden="true">
    <path d="M6 14V165A5 5 0 0 0 16 165V14" fill="none" stroke="rgba(255,240,215,.4)" strokeWidth={0.7} />
    <line x1={8.1} y1={20} x2={8.1} y2={162} stroke="#fff" strokeOpacity={0.24} strokeWidth={1.2} strokeLinecap="round" />
    <line x1={14.3} y1={24} x2={14.3} y2={158} stroke="#fff" strokeOpacity={0.08} strokeWidth={0.8} strokeLinecap="round" />
    {([[-9, 'st-topaz'], [-3, 'st-garnet']] as const).map(([d, gem]) => (
      <g key={d}>
        <rect x={4.6} y={vialY(d) - 1.1} width={12.8} height={2.2} rx={0.6} fill="url(#st-brass-band)" stroke="#1a0e05" strokeWidth={0.35} />
        <circle cx={19} cy={vialY(d)} r={1.45} fill={`url(#${gem})`} stroke="#2a1806" strokeWidth={0.35} />
      </g>
    ))}
    <rect x={3.8} y={11} width={14.4} height={4.2} rx={1} fill="url(#st-brass-band)" stroke="#1a0e05" strokeWidth={0.4} />
    <path d="M5.4 11Q5.6 6.6 11 6.2Q16.4 6.6 16.6 11Z" fill="url(#st-cap)" stroke="#1a0e05" strokeWidth={0.4} />
    <rect x={10.2} y={3.6} width={1.6} height={3} fill="#8a6a32" />
    <circle cx={11} cy={3} r={2} fill="url(#st-cap)" stroke="#1a0e05" strokeWidth={0.4} />
    <circle cx={11} cy={175.6} r={2.1} fill="url(#st-garnet)" stroke="#2a1806" strokeWidth={0.4} />
  </svg>
);

/** A level, 0..1 linear amplitude, in decibels from −40 (silence) to 0. */
const dbOf = (level: number) => clamp(level > 0 ? 20 * Math.log10(level) : -40, -40, 0);

/**
 * The fantasy theme's level meter: a graduated tube of potion on a brass plate. The potion stands at the level (−40…0 dB,
 * the same scale as the other themes' meters) and takes the colour of its zone: violet mana, amber elixir from −9 dB,
 * crimson from −3 dB; a little always rests in the round bottom. The level of a deck is known ahead (the track's peaks
 * at the playhead × volume), so the potion's course and its amber and crimson layers are played by the GPU (motion.ts).
 * The brass and the glass are painted once.
 */
export function Vial({ levelAt, on, label }: { levelAt: ((ms: number) => number) | null; on: boolean; label: string }) {
  const liq = useRef<HTMLDivElement>(null);
  const amber = useRef<HTMLElement>(null);
  const red = useRef<HTMLElement>(null);
  const parts = useMemo((): Part[] => {
    const db = (ms: number) => dbOf(levelAt ? levelAt(ms) : 0);
    return [
      { ref: liq, at: (ms) => [vialY(db(ms)) - 14], css: ([y]) => ({ transform: `translateY(${y!.toFixed(1)}px)` }) },
      { ref: amber, at: (ms) => [db(ms) > -9 ? 1 : 0], css: ([o]) => ({ opacity: String(o) }), steps: true },
      { ref: red, at: (ms) => [db(ms) > -3 ? 1 : 0], css: ([o]) => ({ opacity: String(o) }), steps: true },
    ];
  }, [levelAt]);
  usePlannedMotion(parts, levelAt !== null);
  return (
    <div className={`st-meter st-glass ${on ? 'on' : ''}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={1}>
      {VIAL_BACK}
      <div className="tube"><div ref={liq} className="liq"><i ref={amber} className="y" /><i ref={red} className="r" /></div></div>
      {VIAL_FRONT}
    </div>
  );
}

/** How tall one LED of the hardware meter is with the gap above it (px): see .st-meter in console.css. */
const LED_PITCH = 6.6 + 2.6;

/**
 * The hardware console's peak meter: a column of LEDs, 40 dB tall; amber from −9, red from −3 dB. The lit LEDs are a
 * copy of the column over the dark one, shown through a window that moves a whole LED at a time; the GPU plays its
 * course (motion.ts), so a playing deck does not redraw the meter at all.
 */
export function LedMeter({ levelAt, label, segments = 16 }: { levelAt: ((ms: number) => number) | null; label: string; segments?: number }) {
  const win = useRef<HTMLDivElement>(null);
  const col = useRef<HTMLDivElement>(null);
  const parts = useMemo((): Part[] => {
    const dark = (ms: number) => {
      const db = levelAt ? 20 * Math.log10(Math.max(1e-9, levelAt(ms))) : -Infinity;
      let lit = 0;
      while (lit < segments && db > -40 + (40 * lit) / segments) lit++;
      return (segments - lit) * LED_PITCH;
    };
    return [
      { ref: win, at: (ms) => [dark(ms)], css: ([d]) => ({ transform: `translateY(${d}px)` }), steps: true },
      { ref: col, at: (ms) => [-dark(ms)], css: ([d]) => ({ transform: `translateY(${d}px)` }), steps: true },
    ];
  }, [levelAt, segments]);
  usePlannedMotion(parts, levelAt !== null);
  const leds = (lit: boolean) => Array.from({ length: segments }, (_, i) => {
    const tone = i >= segments - 2 ? 'r' : i >= segments - 5 ? 'y' : 'g';
    return <b key={i} className={lit ? tone : ''} data-t={tone} />;
  });
  return (
    <div className="st-meter st-leds" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={1}>
      {leds(false)}
      <div ref={win} className="st-lit" aria-hidden="true"><div ref={col} className="st-meter">{leds(true)}</div></div>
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
    holdPointer(e);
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
      title={tr('Кроссфейдер: влево — дека A, вправо — дека B. Тяните, крутите колесо мыши или нажимайте ← →')}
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
      title={tr`${label}: ${fmtDb(s.value)}. Нажмите на шкалу или крутите колесо мыши. Двойное нажатие: 0 дБ`}
      onPointerDown={(e) => { if (e.button !== 0) return; holdPointer(e); dragging.current = true; at(e); }}
      onPointerMove={(e) => { if (dragging.current) at(e); }}
      onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}
      onKeyDown={n.onKeyDown} onDoubleClick={n.onDoubleClick}>
      {Array.from({ length: segments }, (_, i) => <b key={i} className={i < lit ? 'l' : ''} />)}
    </div>
  );
}

/**
 * The track's progress round a jog: a lit ring from twelve o'clock to the playhead, with a mark at its head. The
 * ring is drawn once, whole; two halves of it turn into view (each in its own window, one for each side of the
 * dial), and the head turns with them. Only rotations, so while the track plays the GPU turns them (motion.ts) and
 * the jog is not redrawn at all.
 */
function ProgressRing({ id, progress, progressAt, ring, head, dim }: {
  id: string; progress: number; progressAt: ((ms: number) => number) | null;
  /** The whole lit ring and the head mark (at twelve o'clock), in a 100 × 100 box. */
  ring: ReactNode; head: ReactNode; dim: boolean;
}) {
  const right = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const parts = useMemo((): Part[] => {
    const deg = (ms: number) => 360 * clamp(progressAt ? progressAt(ms) : progress, 0, 1);
    const turn = ([d]: number[]) => ({ transform: `rotate(${d!.toFixed(2)}deg)` });
    return [
      { ref: right, at: (ms) => [Math.min(180, deg(ms))], css: turn, jump: 90 },
      { ref: left, at: (ms) => [Math.max(0, deg(ms) - 180)], css: turn, jump: 90 },
      { ref: tip, at: (ms) => [deg(ms)], css: turn, jump: 90 },
    ];
  }, [progress, progressAt]);
  usePlannedMotion(parts, progressAt !== null);
  if (!progressAt && progress <= 0) return null;
  // Each window shows one side of the dial; the half of the ring turning into it starts on the other side.
  const half = (side: 'l' | 'r') => (
    <svg viewBox="0 0 100 100">
      <defs><clipPath id={`h${side}${id}`}><rect x={side === 'l' ? -10 : 50} y={-10} width={60} height={120} /></clipPath></defs>
      <g clipPath={`url(#h${side}${id})`}>{ring}</g>
    </svg>
  );
  return (
    <div className="st-ring" style={{ opacity: dim ? 0.6 : 1 }}>
      <div className="h r"><div ref={right} className="t">{half('l')}</div></div>
      <div className="h l"><div ref={left} className="t">{half('r')}</div></div>
      <div ref={tip} className="t"><svg viewBox="0 0 100 100">{head}</svg></div>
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
export function Jog({ color, progress, progressAt = null, playing, letter, cover }: {
  color: string; progress: number;
  /** While the track plays: how much of it has played at a moment (`Date.now()` time), for the GPU to follow. */
  progressAt?: ((ms: number) => number) | null;
  playing: boolean; letter: string; cover?: string | null;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const studio = useStudio();
  const fantasy = useFantasy();
  const [broken, setBroken] = useState<string | null>(null);
  const rift = useRift();
  const art = cover && broken !== cover ? cover : null;
  if (rift) return <BrokenDisc id={id} color={color} progress={progress} progressAt={progressAt} playing={playing} letter={letter} art={art} onBroken={setBroken} />;
  if (fantasy) return <Astrolabe id={id} color={color} progress={progress} progressAt={progressAt} playing={playing} letter={letter} art={art} onBroken={setBroken} />;
  if (!studio) {
    return (
      <div className={`st-tile ${art ? 'art' : ''}`} style={{ ['--c' as string]: color }} aria-hidden="true">
        {art ? <img src={art} alt="" onError={() => setBroken(art)} /> : null}
        <span>{letter}</span>
      </div>
    );
  }
  const c = 50, r = 40;
  const glow = playing ? `url(#gl${id})` : undefined;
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
        <circle cx={c} cy={c} r={35} fill={`url(#pl${id})`} stroke="#050607" />
        <circle cx={c} cy={c} r={34} fill="none" stroke="rgba(255,255,255,.06)" />
      </svg>
      <ProgressRing id={id} progress={progress} progressAt={progressAt} dim={!playing}
        ring={<circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={4} filter={glow} />}
        head={<circle cx={c} cy={c - r} r={2.8} fill="#fff" filter={glow} />} />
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

/**
 * The Fantasy jog: an astrolabe. A brass rim with engraved hours, the track's progress as a lit arc on a dark track,
 * an obsidian plate with a magic circle that turns slowly while the music plays, and a brass boss with the letter
 * (or the cover in the middle, held by a small boss). Same three layers as the Studio jog: only the circle turns.
 */
function Astrolabe({ id, color, progress, progressAt, playing, letter, art, onBroken }: {
  id: string; color: string; progress: number; progressAt: ((ms: number) => number) | null; playing: boolean; letter: string; art: string | null; onBroken: (src: string) => void;
}) {
  const c = 50, r = 40;
  const pt = (rad: number, a: number) => [c + Math.cos(a) * rad, c + Math.sin(a) * rad] as const;
  // The magic circle: a ring of runes between two circles, and inside it a seven-pointed star (every third point of
  // seven, drawn in one line). Each deck has its own runes.
  const star = Array.from({ length: 7 }, (_, i) => pt(25.4, -Math.PI / 2 + (i * 3 * 2 * Math.PI) / 7).join(',')).join(' ');
  const seed = letter.charCodeAt(0) * 5;
  const glow = playing ? `url(#gl${id})` : undefined;
  const ey = c - r;
  return (
    <div className="st-jogw" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="st-jogbody">
        <defs>
          <linearGradient id={`br${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ead08e" /><stop offset=".35" stopColor="#a47c38" /><stop offset=".6" stopColor="#5e4318" /><stop offset=".85" stopColor="#c9a25c" /><stop offset="1" stopColor="#4a3412" />
          </linearGradient>
          <radialGradient id={`ob${id}`} cx="50%" cy="35%" r="70%"><stop offset="0" stopColor="#241a20" /><stop offset=".65" stopColor="#0f0b0e" /><stop offset="1" stopColor="#070507" /></radialGradient>
          <filter id={`gl${id}`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        <circle cx={c} cy={c} r={49.6} fill="#0a0705" />
        <circle cx={c} cy={c} r={48.8} fill={`url(#br${id})`} />
        <circle cx={c} cy={c} r={45.4} fill={`url(#br${id})`} transform={`rotate(180 ${c} ${c})`} />
        {Array.from({ length: 60 }, (_, i) => {
          const a = (i / 60) * Math.PI * 2;
          const [x1, y1] = pt(i % 5 ? 46.4 : 45.6, a), [x2, y2] = pt(48.3, a);
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#3a2a10" strokeWidth={i % 5 ? 0.7 : 1.1} />;
        })}
        <circle cx={c} cy={c} r={44.4} fill="#07050a" />
        <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeOpacity={0.12} strokeWidth={4} />
        <circle cx={c} cy={c} r={35.4} fill={`url(#ob${id})`} stroke="#6e5224" strokeWidth={0.8} />
      </svg>
      <ProgressRing id={id} progress={progress} progressAt={progressAt} dim={!playing}
        ring={<circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={3.6} filter={glow} />}
        head={<path d={`M${c} ${ey - 3.6} L${c + 3} ${ey} L${c} ${ey + 3.6} L${c - 3} ${ey} Z`} fill={color} stroke="#fff6dc" strokeWidth={0.7} filter={glow} />} />
      <div className={`st-spin ${playing ? 'on' : ''}`}>
        <svg viewBox="0 0 100 100">
          <defs><filter id={`rg${id}`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.9" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
          {art ? (
            // Round the cover: a thin ring of small runes.
            <g fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round" opacity={playing ? 0.8 : 0.4} filter={playing ? `url(#rg${id})` : undefined}>
              {Array.from({ length: 18 }, (_, i) => {
                const r = runeOnRing(seed + i * 3, c, 33, (i / 18) * Math.PI * 2, 4.2);
                return <path key={i} d={r.d} transform={r.transform} strokeWidth={1.6} />;
              })}
            </g>
          ) : (
            <g fill="none" stroke={color} strokeWidth={0.7} strokeLinecap="round" strokeLinejoin="round" opacity={playing ? 0.75 : 0.35} filter={playing ? `url(#rg${id})` : undefined}>
              <circle cx={c} cy={c} r={34} />
              <circle cx={c} cy={c} r={26.4} />
              {Array.from({ length: 15 }, (_, i) => {
                const r = runeOnRing(seed + i * 3, c, 30.2, (i / 15) * Math.PI * 2, 5.4);
                return <path key={i} d={r.d} transform={r.transform} strokeWidth={1.35} />;
              })}
              <polygon points={star} strokeWidth={0.6} />
              <circle cx={c} cy={c} r={18.6} strokeDasharray="1 2.2" />
              {Array.from({ length: 7 }, (_, i) => {
                const [x, y] = pt(26.4, -Math.PI / 2 + (i * 2 * Math.PI) / 7);
                return <circle key={i} cx={x} cy={y} r={1.4} fill={color} stroke="none" />;
              })}
            </g>
          )}
        </svg>
      </div>
      <svg viewBox="0 0 100 100">
        <defs><clipPath id={`cv${id}`}><circle cx={c} cy={c} r={30} /></clipPath></defs>
        {art ? (
          <>
            <circle cx={c} cy={c} r={31} fill="#050307" />
            <image href={art} x={c - 30} y={c - 30} width={60} height={60} preserveAspectRatio="xMidYMid slice" clipPath={`url(#cv${id})`}
              opacity={playing ? 1 : 0.75} onError={() => onBroken(art)} />
            <circle cx={c} cy={c} r={30.6} fill="none" stroke={`url(#br${id})`} strokeWidth={1.6} />
            <circle cx={c} cy={c} r={8} fill={`url(#ob${id})`} stroke={`url(#br${id})`} strokeWidth={1.4} />
            <text x={c} y={c + 3.6} textAnchor="middle" fontFamily="Forum, serif" fontSize={11} fill={color} opacity={playing ? 1 : 0.75}>{letter}</text>
          </>
        ) : (
          <>
            <circle cx={c} cy={c} r={14.8} fill="#0a0705" />
            <circle cx={c} cy={c} r={14} fill={`url(#br${id})`} />
            <circle cx={c} cy={c} r={11.2} fill={`url(#ob${id})`} />
            <text x={c} y={c + 5.6} textAnchor="middle" fontFamily="Forum, serif" fontSize={16} fill={color} opacity={playing ? 1 : 0.7}>{letter}</text>
          </>
        )}
      </svg>
    </div>
  );
}

/** Uneven numbers that are the same every time: the Rift's disc is broken once. */
const uneven = (i: number) => { const x = Math.sin(i * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };
const polar = (r: number, deg: number) => [50 + Math.cos((deg * Math.PI) / 180) * r, 50 + Math.sin((deg * Math.PI) / 180) * r] as const;
const shape = (pts: (readonly [number, number])[]) => `M${pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;

/** The rim of the disc in eleven pieces with gaps between them, and how much each catches the light from the upper left. */
const RIM = Array.from({ length: 11 }, (_, i) => {
  const from = (i * 360) / 11 + uneven(i) * 9 + 1.6, to = ((i + 1) * 360) / 11 + uneven(i + 1) * 9 - 1.6;
  const at = (k: number) => from + ((to - from) * k) / 4;
  const outer = [0, 1, 2, 3, 4].map((k) => polar(49.7 - uneven(i * 9 + k) * 1.5, at(k)));
  const inner = [4, 2.4, 1.1, 0].map((k, j) => polar(43.2 + uneven(i * 7 + j) * 1.3, at(k)));
  return { d: shape([...outer, ...inner]), light: Math.cos((((from + to) / 2 + 135) * Math.PI) / 180) };
});
/** The breaks across the plate: from the core outwards, never straight. */
const BREAKS = Array.from({ length: 7 }, (_, i) => {
  const deg = (i * 360) / 7 + uneven(i + 40) * 20;
  const way = [[12, 0], [17.5, 7], [22, -5], [27, 6], [31, -2], [35.4, 3]].map(([r, d]) => polar(r!, deg + d! * (0.5 + uneven(i * 5 + r!))));
  const [bx, by] = way[3]!;
  const [ex, ey] = polar(34, deg + (uneven(i + 60) < 0.5 ? -20 : 20));
  return `M${way.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}M${bx.toFixed(2)} ${by.toFixed(2)}L${((bx + ex) / 2 + 1).toFixed(2)} ${((by + ey) / 2 - 1).toFixed(2)}L${ex.toFixed(2)} ${ey.toFixed(2)}`;
}).join('');
/** Splinters that circle a cover, with nothing holding them. */
const SPLINTERS = Array.from({ length: 13 }, (_, i) => {
  const deg = (i * 360) / 13 + uneven(i + 80) * 12, w = 3.5 + uneven(i + 90) * 6;
  return shape([polar(34.9, deg), polar(34.6 - uneven(i) * 0.6, deg + w), polar(32.2, deg + w * 0.8), polar(31.7 + uneven(i + 3) * 0.7, deg + w * 0.3)]);
});

/**
 * The Rift's jog: a stone disc broken to pieces that something still holds together. The pieces of the rim stand apart
 * and the deck's light comes through between them; inside, the plate turns with its breaks lit while the music plays,
 * round a core with the deck's letter (or round the cover, with splinters circling it). The same three layers as the
 * other jogs: only the breaks turn.
 */
function BrokenDisc({ id, color, progress, progressAt, playing, letter, art, onBroken }: {
  id: string; color: string; progress: number; progressAt: ((ms: number) => number) | null; playing: boolean; letter: string; art: string | null; onBroken: (src: string) => void;
}) {
  const c = 50, r = 39.2;
  const glow = playing ? `url(#gl${id})` : undefined;
  const hot = mixHex(gemColour(color), '#ffffff', 0.7);
  return (
    <div className="st-jogw" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="st-jogbody">
        <defs><filter id={`gl${id}`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
        <circle cx={c} cy={c} r={48.5} fill="#020304" />
        <circle cx={c} cy={c} r={46.2} fill="none" stroke={color} strokeWidth={5} opacity={playing ? 0.95 : 0.07} filter={glow} />
        {RIM.map((p, i) => <path key={i} d={p.d} fill={p.light > 0 ? mixHex('#12171c', '#34414b', p.light * 0.85) : mixHex('#12171c', '#050708', -p.light)} stroke="#030405" strokeWidth={0.5} strokeLinejoin="round" />)}
        <circle cx={c} cy={c} r={42.6} fill="#020304" />
        <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeOpacity={0.1} strokeWidth={3.4} />
        <circle cx={c} cy={c} r={35.6} fill="url(#st-knob-top)" stroke="#000" strokeWidth={0.8} />
      </svg>
      <ProgressRing id={id} progress={progress} progressAt={progressAt} dim={!playing}
        ring={<circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={3.2} filter={glow} />}
        head={<path d={`M${c} ${c - r - 4.4}L${c + 2.4} ${c - r - 0.6}L${c + 0.6} ${c - r + 4.2}L${c - 2.2} ${c - r + 0.8}Z`} fill={hot} filter={glow} />} />
      <div className={`st-spin ${playing ? 'on' : ''}`}>
        <svg viewBox="0 0 100 100">
          {art
            ? SPLINTERS.map((d, i) => <path key={i} d={d} fill={playing ? mixHex('#10151a', gemColour(color), i % 3 ? 0.35 : 0.8) : 'url(#st-shard)'} stroke="#010203" strokeWidth={0.4} />)
            : (
              <g fill="none" strokeLinejoin="round" strokeLinecap="round">
                <path d={BREAKS} stroke={playing ? color : '#010203'} strokeWidth={playing ? 2 : 1.5} filter={glow} />
                {playing && <path d={BREAKS} stroke={hot} strokeWidth={0.7} />}
              </g>
            )}
        </svg>
      </div>
      <svg viewBox="0 0 100 100">
        <defs><clipPath id={`cv${id}`}><circle cx={c} cy={c} r={30} /></clipPath></defs>
        {art ? (
          <>
            <circle cx={c} cy={c} r={31} fill="#010203" />
            <image href={art} x={c - 30} y={c - 30} width={60} height={60} preserveAspectRatio="xMidYMid slice" clipPath={`url(#cv${id})`}
              opacity={playing ? 1 : 0.7} onError={() => onBroken(art)} />
            <circle cx={c} cy={c} r={30.4} fill="none" stroke={playing ? color : '#26303a'} strokeOpacity={playing ? 0.8 : 1} strokeWidth={0.9} />
          </>
        ) : null}
        <polygon points={HEWN.map(([deg, k]) => polar((art ? 8.6 : 14.4) * k, deg - 20).map((x) => x.toFixed(2)).join(',')).join(' ')} fill="#07090b" stroke={color} strokeOpacity={playing ? 0.9 : 0.35} strokeWidth={art ? 0.9 : 1.1} strokeLinejoin="round" />
        <text x={c} y={c + (art ? 3.7 : 5.7)} textAnchor="middle" fontFamily='"Geologica Variable", sans-serif' fontWeight={800} fontSize={art ? 10.4 : 16} fill={playing ? hot : color} opacity={playing ? 1 : 0.75}
          style={{ fontVariationSettings: '"SHRP" 100' }}>{letter}</text>
      </svg>
    </div>
  );
}
