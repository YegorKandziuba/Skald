// Colours typed or picked by the user: #rrggbb, "r, g, b", and hue / saturation / value for the palette.
export type Rgb = [number, number, number];
/** Hue 0..360, saturation and value 0..1. */
export type Hsv = [number, number, number];

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
export const toHex = (c: Rgb) => `#${c.map((v) => byte(v).toString(16).padStart(2, '0')).join('')}`;
export const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** What people type or paste for a colour: "#a1b2c3", "a1b2c3", "#abc", "161, 178, 195", "rgb(161 178 195)". */
export function parseColor(text: string): string | null {
  const s = text.trim().toLowerCase();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s)?.[1];
  if (hex) return `#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`;
  const rgb = /^(?:rgb\()?\s*(\d{1,3})[\s,;]+(\d{1,3})[\s,;]+(\d{1,3})\s*\)?$/.exec(s);
  const parts = rgb?.slice(1).map(Number);
  return parts?.every((v) => v <= 255) ? toHex(parts as Rgb) : null;
}

export function rgbToHsv([r, g, b]: Rgb): Hsv {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max / 255];
}

/** The colour as it is drawn on the dark console: near-black ones are lifted until they can be seen. */
export function onDark(hex: string): string {
  const [h, s, v] = rgbToHsv(toRgb(hex));
  return v >= 0.5 ? hex : toHex(hsvToRgb([h, s, 0.5]));
}

export function hsvToRgb([h, s, v]: Hsv): Rgb {
  const f = (n: number) => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); };
  return [f(5), f(3), f(1)];
}
