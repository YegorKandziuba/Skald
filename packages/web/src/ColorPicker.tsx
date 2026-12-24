// The colour of a tag or a category: a round button that opens the ready colours, a palette for any other one, and
// fields for its code (#rrggbb) and for R, G, B.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { hsvToRgb, parseColor, rgbToHsv, toHex, toRgb, type Hsv } from './color.ts';
import { Popover } from './Popover.tsx';
import { TAG_COLORS } from './ui.tsx';
import { tr } from './i18n.ts';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** An area to drag a mark over with the mouse or a finger; the arrow keys move it too. */
function Drag({ label, x, y = 0.5, onMove, onEnd, className, style, children }: {
  label: string; x: number; y?: number; onMove: (x: number, y: number) => void; onEnd: () => void; className: string; style?: React.CSSProperties; children?: ReactNode;
}) {
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onMove(clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
    if (!dx && !dy) return;
    e.preventDefault();
    onMove(clamp01(x + dx!), clamp01(y + dy!));
  };
  return (
    <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x * 100)}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e); }}
      onPointerUp={onEnd} onPointerCancel={onEnd} onKeyDown={key} onKeyUp={(e) => { if (e.key.startsWith('Arrow')) onEnd(); }}
      className={`relative touch-none select-none ${className}`} style={style}>
      {children}
      <span className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,.6)]" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
    </div>
  );
}

const field = 'h-8 w-full min-w-0 rounded-md border border-line bg-bg px-1 text-center text-xs tabular-nums text-ink outline-none focus:border-ink-3';

/** A field that takes its value on Enter or on leaving; nonsense puts the old one back. */
function Field({ value, label, onValue, className = '' }: { value: string; label: string; onValue: (text: string) => boolean; className?: string }) {
  const [text, setText] = useState(value);
  const entered = useRef(false);
  useEffect(() => setText(value), [value]);
  return (
    <label className={`block min-w-0 ${className}`}>
      {/* The first click takes the whole value, to type or paste over it; the next one puts the caret. */}
      <input value={text} aria-label={label} spellCheck={false} onChange={(e) => setText(e.target.value)} onFocus={(e) => { entered.current = true; e.target.select(); }}
        onClick={(e) => { if (entered.current) e.currentTarget.select(); entered.current = false; }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={() => { if (text !== value && !onValue(text)) setText(value); }} className={field} />
      <span className="mt-0.5 block text-center text-[11px] text-ink-3">{label}</span>
    </label>
  );
}

function Palette({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  // Kept as hue, saturation and value: black and grey have no hue of their own, and the slider must not jump.
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(toRgb(value)));
  const latest = useRef(hsv);
  const hex = toHex(hsvToRgb(hsv));
  useEffect(() => {
    if (toHex(hsvToRgb(latest.current)) === value) return;
    latest.current = rgbToHsv(toRgb(value));
    setHsv(latest.current);
  }, [value]);
  const move = (next: Hsv) => { latest.current = next; setHsv(next); };
  const commit = () => onChange(toHex(hsvToRgb(latest.current)));
  const take = (c: string | null) => { if (c) onChange(c); return !!c; };
  const rgb = toRgb(hex);
  return (
    <div className="space-y-2.5">
      <Drag label={tr('Насыщенность и яркость')} x={hsv[1]} y={1 - hsv[2]} onMove={(x, y) => move([hsv[0], x, 1 - y])} onEnd={commit}
        className="h-32 w-full cursor-crosshair rounded-lg" style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${hsv[0]} 100% 50%)` }} />
      <Drag label={tr('Оттенок')} x={hsv[0] / 360} onMove={(x) => move([Math.min(359.9, x * 360), hsv[1], hsv[2]])} onEnd={commit}
        className="h-4 w-full cursor-ew-resize rounded-full" style={{ background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }} />
      <div className="flex items-start gap-1.5">
        <span className="size-8 shrink-0 rounded-md border border-line" style={{ background: hex }} />
        <Field label={tr('Код')} value={hex} onValue={(t) => take(parseColor(t))} className="w-20 shrink-0" />
        {(['R', 'G', 'B'] as const).map((n, i) => (
          <Field key={n} label={n} value={String(rgb[i])} className="flex-1" onValue={(t) => {
            // "161, 178, 195" pasted into one of the three fills all of them.
            const whole = /[\s,;]/.test(t.trim()) ? parseColor(t) : null;
            if (whole) return take(whole);
            const v = Number(t);
            return take(t.trim() !== '' && Number.isInteger(v) && v >= 0 && v <= 255 ? toHex(rgb.map((x, j) => (j === i ? v : x)) as typeof rgb) : null);
          }} />
        ))}
      </div>
    </div>
  );
}

/**
 * `value`: the own colour, null when there is none. `inherited` is what shows then (a tag takes its category's colour);
 * `none` names that choice.
 */
export function ColorButton({ value, inherited = null, none, label, onChange, className = 'size-6' }: {
  value: string | null; inherited?: string | null; none: string; label: string; onChange: (color: string | null) => void; className?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const shown = value ?? inherited;
  const chosen = 'border-ink';
  return (
    <>
      <button type="button" onClick={(e) => setAnchor(e.currentTarget)} aria-haspopup="dialog" aria-expanded={!!anchor} aria-label={label} title={label}
        className={`shrink-0 rounded-full border ${value ? 'border-line' : 'border-dashed border-ink-3'} ${className}`} style={{ background: shown ?? 'transparent' }} />
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} label={label} className="w-72 space-y-3 p-3">
          <div className="grid grid-cols-8 gap-1.5" role="group" aria-label={tr('Готовые цвета')}>
            {TAG_COLORS.map((c) => (
              <button key={c} type="button" aria-pressed={value === c} aria-label={tr`Цвет ${c}`} onClick={() => { onChange(c); setAnchor(null); }}
                className={`aspect-square rounded-full border-2 ${value === c ? chosen : 'border-transparent'}`} style={{ background: c }} />
            ))}
          </div>
          <Palette value={shown ?? TAG_COLORS[0]!} onChange={onChange} />
          <button type="button" aria-pressed={value === null} onClick={() => { onChange(null); setAnchor(null); }}
            className={`flex h-8 w-full items-center gap-2 rounded-md border px-2 text-xs ${value === null ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-2 hover:text-ink'}`}>
            <span className="size-3.5 rounded-full border border-dashed border-ink-3" style={{ background: inherited ?? 'transparent' }} />{none}
          </button>
        </Popover>
      )}
    </>
  );
}
