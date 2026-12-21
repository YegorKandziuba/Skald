/**
 * The runes of the «Фэнтези» theme: twenty-four glyphs in the manner of the elder futhark, drawn as strokes in a box
 * 6 wide and 10 tall. The astrolabes ring their magic circles with them; the theme's stylesheet gets them as pictures
 * (an inscription tooled into the bronze leather, the seals of empty pad slots, the great circle under the pads)
 * through CSS variables that applyRuneArt() sets once on the page.
 */
export const RUNES: readonly string[] = [
  'M1 0V10M1 3L5 0M1 6L5 3', // fehu
  'M1 10V0L5 3V10', // uruz
  'M1 0V10M1 3L5 5L1 7', // thurisaz
  'M1 0V10M1 0L5 3M1 3L5 6', // ansuz
  'M1 10V0L5 2.5L1 5L5 10', // raido
  'M5 1L1 5L5 9', // kaun
  'M0.5 0.5L5.5 9.5M5.5 0.5L0.5 9.5', // gebo
  'M1 10V0L5 2.5L1 5', // wunjo
  'M1 0V10M5 0V10M1 3.5L5 6.5', // hagalaz
  'M3 0V10M0.5 3.5L5.5 6.5', // naudiz
  'M3 0V10', // isa
  'M3 1L0.5 3.5L3 6M3 4L5.5 6.5L3 9', // jera
  'M3 0V10M3 0L5.5 2.5M3 10L0.5 7.5', // eihwaz
  'M1 0V10M1 0L4 2.5L5.5 1M1 10L4 7.5L5.5 9', // perth
  'M3 10V0M3 4L0.5 1M3 4L5.5 1', // algiz
  'M5 0L1 4L5 6L1 10', // sowilo
  'M3 0V10M3 0L0.5 3M3 0L5.5 3', // tiwaz
  'M1 0V10M1 0L5 2.5L1 5L5 7.5L1 10', // berkano
  'M1 10V0L3 3L5 0V10', // ehwaz
  'M1 10V0L5 4M5 10V0L1 4', // mannaz
  'M1 10V0L5 3', // laguz
  'M3 1L5.5 5L3 9L0.5 5Z', // ingwaz
  'M0.5 0.5V9.5L5.5 0.5V9.5Z', // dagaz
  'M0.5 10L5.5 5L3 1.5L0.5 5L5.5 10', // othala
];

/** A rune standing on a circle of radius r round (c, c), its foot towards the centre, at angle a (radians from the top). */
export function runeOnRing(i: number, c: number, r: number, a: number, h: number) {
  const s = h / 10;
  return { d: RUNES[((i % RUNES.length) + RUNES.length) % RUNES.length]!, transform: `rotate(${(a * 180) / Math.PI} ${c} ${c}) translate(${c - 3 * s} ${c - r - h / 2}) scale(${s})` };
}

const svg = (w: number, h: number, body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' width='${w}' height='${h}'>${body}</svg>`)}")`;
const path = (d: string, attrs: string) => `<path d='${d}' fill='none' stroke-linecap='round' stroke-linejoin='round' ${attrs}/>`;

/** Runes in a row, tooled into leather: a dark cut with a light edge under it. */
function inscription(from: number, count: number) {
  const step = 11, w = count * step - 5;
  const row = (dy: number, attrs: string) => Array.from({ length: count }, (_, i) =>
    `<g transform='translate(${i * step} ${dy})'>${path(RUNES[(from + i) % RUNES.length]!, attrs)}</g>`
    + (i < count - 1 ? `<circle cx='${i * step + 8.5}' cy='${5 + dy}' r='.7' ${attrs.replace('stroke=', 'fill=')}/>` : '')).join('');
  return svg(w, 12, `<g transform='translate(0 1)'>${row(0.8, "stroke='rgba(255,228,186,.2)' stroke-width='1.1'")}${row(0, "stroke='rgba(42,18,4,.55)' stroke-width='1.1'")}</g>`);
}

/** The seal of an empty pad slot: a ring and a rune, as if pressed into the leather. */
function seal(i: number) {
  const ink = "stroke='rgba(232,214,184,.1)'";
  return svg(44, 44, `<circle cx='22' cy='22' r='18' fill='none' ${ink} stroke-width='1'/><circle cx='22' cy='22' r='15' fill='none' ${ink} stroke-width='.8' stroke-dasharray='1 2.6'/>`
    + `<g transform='translate(17.5 14.5) scale(1.5)'>${path(RUNES[(i * 5) % RUNES.length]!, `${ink} stroke-width='.9'`)}</g>`);
}

/** The great circle drawn under the pads: two rings with runes between them, a seven-pointed star, an inner ring. */
function circle() {
  const c = 100, ink = "stroke='rgba(222,186,110,.075)'";
  const pt = (r: number, a: number) => `${(c + Math.cos(a) * r).toFixed(2)},${(c + Math.sin(a) * r).toFixed(2)}`;
  const runes = Array.from({ length: 36 }, (_, i) => {
    const { d, transform } = runeOnRing(i * 7, c, 90.5, (i / 36) * Math.PI * 2, 6.5);
    return `<path d='${d}' transform='${transform}' fill='none' ${ink} stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round'/>`;
  }).join('');
  const star = Array.from({ length: 7 }, (_, i) => pt(85, -Math.PI / 2 + (i * 3 * 2 * Math.PI) / 7)).join(' ');
  const nodes = Array.from({ length: 7 }, (_, i) => {
    const [x, y] = pt(85, -Math.PI / 2 + (i * 2 * Math.PI) / 7).split(',');
    return `<circle cx='${x}' cy='${y}' r='3.2' fill='none' ${ink} stroke-width='.8'/>`;
  }).join('');
  return svg(200, 200, `<g fill='none' ${ink} stroke-width='.8'><circle cx='${c}' cy='${c}' r='97'/><circle cx='${c}' cy='${c}' r='85'/>`
    + `<circle cx='${c}' cy='${c}' r='52' stroke-dasharray='1.5 3'/><circle cx='${c}' cy='${c}' r='46'/><polygon points='${star}'/></g>${runes}${nodes}`);
}

/** Puts the rune pictures into CSS variables on the page; fantasy.css uses them, the other themes do not. */
export function applyRuneArt() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--fy-inscription-a', inscription(0, 9));
  root.setProperty('--fy-inscription-b', inscription(11, 9));
  root.setProperty('--fy-circle', circle());
  for (let i = 0; i < 6; i++) root.setProperty(`--fy-seal-${i}`, seal(i));
}
