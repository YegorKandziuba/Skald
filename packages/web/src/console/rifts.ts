/**
 * The pictures of the «Разлом» theme: black stone broken into slabs, and the breaks in it. Everything is grown from a seed,
 * so it looks broken and not drawn, and is the same every time.
 *
 * A break is wide and rough: its two lips do not match, it opens into hollows and closes to a hair, and only hair cracks
 * leave it, which never light up. The light is not spread along it: it stands in a few places, as if something burned
 * deep below, and dies away between them. Each break comes as three pictures, put into CSS variables once, when the theme
 * is first shown (theme.ts):
 *   --rf-<name>        the stone round it: tilted slabs, the dark break, a faint light on its lower lip;
 *   --rf-<name>-core   the hot middle of the light, a mask;
 *   --rf-<name>-glow   the light it throws on the stone, blurred, with sparks, a mask.
 * The blur is inside the picture, so the browser paints it once; the theme only changes the opacity of what lies under
 * the masks (rift.css, Rift.tsx), and the graphics card does that.
 */
type Pt = readonly [number, number];

/** A small random generator with a seed (mulberry32): the same stone on every start. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Random = () => number;

const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
const path = (pts: readonly Pt[], closed = true) => `M${pts.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L')}${closed ? 'Z' : ''}`;
const svg = (w: number, h: number, body: string) =>
  `url("data:image/svg+xml,${`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' width='${w}' height='${h}'>${body}</svg>`.replace(/[%#<>]/g, encodeURIComponent)}")`;

/** The way through some points, broken into uneven steps that turn each time. `step`: how long a straight piece is. */
function jagged(rnd: Random, through: readonly Pt[], step: number, stray: number): Pt[] {
  const out: Pt[] = [through[0]!];
  let turn = rnd() < 0.5 ? -1 : 1;
  for (let i = 1; i < through.length; i++) {
    const [ax, ay] = through[i - 1]!, [bx, by] = through[i]!;
    const len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(len / step));
    for (let k = 1; k < n; k++) {
      const t = (k + (rnd() - 0.5) * 0.55) / n, off = turn * (0.25 + rnd() * 0.85) * stray;
      // Mostly back and forth, now and then twice the same way: a saw has equal teeth, a break has not.
      if (rnd() < 0.68) turn = -turn;
      out.push([ax + (bx - ax) * t - ((by - ay) / len) * off, ay + (by - ay) * t + ((bx - ax) / len) * off]);
    }
    out.push([bx, by]);
  }
  return out;
}

export interface Break {
  /** The way it takes. */
  through: Pt[];
  /** How wide it opens. */
  width: number;
  /** Where it burns: how far along the way (0…1), and how far the light reaches (px). */
  fire: [number, number][];
}

/** A break as closed shapes: the opening, and the narrower hot middle. */
function open(rnd: Random, b: Break) {
  const way = jagged(rnd, b.through, 26, 7);
  const n = way.length - 1;
  const lip = (s: number, k: number, rough: number[]) => way.map(([x, y], i): Pt => {
    const [ax, ay] = way[Math.max(0, i - 1)]!, [bx, by] = way[Math.min(n, i + 1)]!;
    const l = Math.hypot(bx - ax, by - ay) || 1;
    return [x - ((by - ay) / l) * rough[i]! * s * k, y + ((bx - ax) / l) * rough[i]! * s * k];
  });
  // Each lip on its own: hollows here, almost closed there; at a loose end it runs out.
  const profile = () => way.map((_, i) => b.width * 0.5 * (rnd() < 0.26 ? 1.25 + rnd() * 0.75 : 0.35 + rnd() * 0.6) * Math.min(1, 0.25 + Math.min(i, n - i) * 0.5));
  const [l, r] = [profile(), profile()];
  const spots = b.fire.map(([at, reach]) => ({ at: way[Math.round(at * n)]!, reach }));
  return {
    way, spots,
    shape: path([...lip(1, 1, l), ...lip(-1, 1, r).reverse()]),
    hot: path([...lip(1, 0.42, l), ...lip(-1, 0.42, r).reverse()]),
  };
}

/** Hair cracks that leave a break: thin, dark, never lit. */
function hairs(rnd: Random, way: readonly Pt[], count: number, size: number) {
  return Array.from({ length: count }, () => {
    const i = 1 + Math.floor(rnd() * (way.length - 2));
    const [x, y] = way[i]!, [ax, ay] = way[i - 1]!;
    const a = Math.atan2(y - ay, x - ax) + (rnd() < 0.5 ? -1 : 1) * (0.7 + rnd() * 0.8), l = size * (0.4 + rnd() * 0.6);
    return path(jagged(rnd, [[x, y], [x + Math.cos(a) * l, y + Math.sin(a) * l]], 13, 3), false);
  }).join('');
}

/** Slabs: the picture cut into uneven many-sided plates (the nearest-seed cells), each tilted a little its own way. */
function slabs(rnd: Random, w: number, h: number, count: number, depth: number) {
  const seeds = Array.from({ length: count }, (): Pt => [rnd() * w, rnd() * h]);
  return seeds.map(([sx, sy], i) => {
    let cell: Pt[] = [[-2, -2], [w + 2, -2], [w + 2, h + 2], [-2, h + 2]];
    seeds.forEach(([ox, oy], k) => {
      if (k === i || !cell.length) return;
      // Keep the side of the middle line that is nearer to this seed.
      const mx = (sx + ox) / 2, my = (sy + oy) / 2, dx = ox - sx, dy = oy - sy;
      const side = ([x, y]: Pt) => (x - mx) * dx + (y - my) * dy;
      cell = cell.flatMap((p, j): Pt[] => {
        const q = cell[(j + 1) % cell.length]!, a = side(p), b = side(q);
        const cut: Pt = [p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)];
        return a <= 0 ? (b <= 0 ? [q] : [cut]) : b <= 0 ? [cut, q] : [];
      });
    });
    if (cell.length < 3) return '';
    const tilt = rnd() * 2 - 1;
    const d = path(cell);
    return `<path d='${d}' fill='${tilt > 0 ? '#b7d0df' : '#000'}' fill-opacity='${(tilt > 0 ? tilt * depth : -tilt * depth * 5).toFixed(3)}'/>`
      + `<path d='${d}' fill='none' stroke='#000' stroke-opacity='.5' stroke-width='1.1'/><path d='${d}' fill='none' stroke='#b7d0df' stroke-opacity='.05' stroke-width='.8' transform='translate(.8 .9)'/>`;
  }).join('');
}

interface Scene { w: number; h: number; seed: number; breaks: Break[]; /** How many slabs, and how much they differ. */ plates: number; depth: number; /** How far the light spreads. */ blur: number; sparks: number; hairs: number }

function scene(s: Scene) {
  const rnd = random(s.seed);
  const plates = slabs(random(s.seed * 7 + 1), s.w, s.h, s.plates, s.depth);
  const all = s.breaks.map((b) => open(rnd, b));
  const shape = all.map((b) => b.shape).join(''), hot = all.map((b) => b.hot).join('');
  const thin = all.map((b) => hairs(rnd, b.way, s.hairs, s.h * 0.34)).join('');
  const spots = all.flatMap((b) => b.spots);
  const fire = `<defs>${spots.map((f, i) => `<radialGradient id='f${i}' gradientUnits='userSpaceOnUse' cx='${n1(f.at[0])}' cy='${n1(f.at[1])}' r='${f.reach}'><stop offset='0' stop-color='#fff'/><stop offset='.45' stop-color='#fff' stop-opacity='.62'/><stop offset='1' stop-color='#fff' stop-opacity='0'/></radialGradient>`).join('')}`
    + `<mask id='m' maskUnits='userSpaceOnUse' x='-50' y='-50' width='${s.w + 100}' height='${s.h + 100}'><rect x='-50' y='-50' width='${s.w + 100}' height='${s.h + 100}' fill='#fff' fill-opacity='.1'/>${spots.map((f, i) => `<circle cx='${n1(f.at[0])}' cy='${n1(f.at[1])}' r='${f.reach}' fill='url(#f${i})'/>`).join('')}</mask>`;
  // Sparks rise from where it burns, more of them close by.
  const dust = spots.length ? Array.from({ length: s.sparks }, (_, i) => {
    const f = spots[i % spots.length]!, a = rnd() * Math.PI * 2, r = rnd() ** 1.7 * f.reach * 0.8;
    return `<circle cx='${n1(f.at[0] + Math.cos(a) * r)}' cy='${n1(f.at[1] + Math.sin(a) * r * 0.6 - rnd() * f.reach * 0.35)}' r='${(0.4 + rnd() ** 3 * 1.1).toFixed(2)}' opacity='${(0.3 + rnd() * 0.6).toFixed(2)}'/>`;
  }).join('') : '';
  const soft = (id: string, by: number) => `<filter id='${id}' x='-30%' y='-60%' width='160%' height='220%'><feGaussianBlur stdDeviation='${by}'/></filter>`;
  return {
    stone: svg(s.w, s.h, `${plates}<path d='${thin}' fill='none' stroke='#010203' stroke-width='1.2'/><path d='${thin}' fill='none' stroke='#b7d0df' stroke-opacity='.09' stroke-width='.7' transform='translate(.7 .9)'/>`
      + `<path d='${shape}' transform='translate(.7 1.5)' fill='#c4dbe8' fill-opacity='.3'/><path d='${shape}' transform='translate(-.5 -.9)' fill='#000' fill-opacity='.7'/><path d='${shape}' fill='#010203'/>`),
    core: svg(s.w, s.h, `${fire}</defs><path d='${hot}' mask='url(#m)'/>`),
    glow: svg(s.w, s.h, `${fire}${soft('a', s.blur)}${soft('b', s.blur * 0.3)}</defs><g mask='url(#m)'><path d='${shape}' filter='url(#a)' opacity='.85'/><path d='${shape}' filter='url(#b)' opacity='.8'/></g>${spots.map((f, i) => `<circle cx='${n1(f.at[0])}' cy='${n1(f.at[1])}' r='${f.reach}' fill='url(#f${i})' opacity='.27'/>`).join('')}${dust}`),
  };
}

/** The roughness of stone, a tile to lay over a colour: lit from the upper left, it only darkens what is turned away. */
function rough(size: number, seed: number, scale: number, grain: string, depth: number) {
  return svg(size, size, `<filter id='s' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='${grain}' numOctaves='5' seed='${seed}' stitchTiles='stitch'/>`
    + `<feDiffuseLighting surfaceScale='${scale}' diffuseConstant='1' lighting-color='#fff'><feDistantLight azimuth='235' elevation='52'/></feDiffuseLighting><feColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${-depth} 0 0 0 ${(depth * 0.9).toFixed(2)}'/></filter><rect width='${size}' height='${size}' filter='url(#s)'/>`);
}

/** A corner knocked off a slab: a bite out of it and the light on the fresh edge. Each is broken its own way. */
function chip(seed: number, w: number, h: number) {
  const rnd = random(seed);
  const edge = jagged(rnd, [[w, 0], [w * (0.45 + rnd() * 0.2), h * (0.4 + rnd() * 0.2)], [0, h]], 8, 2.4);
  return svg(w, h, `<path d='${path([[0, 0], ...edge])}' fill='#030405'/><path d='${path(edge, false)}' fill='none' stroke='#b7d0df' stroke-opacity='.3' stroke-width='1'/>`);
}

/** All the pictures as CSS variables of the theme. */
export function riftArt() {
  const vars: Record<string, string> = {
    rough: rough(420, 7, 3.4, '.013 .019', 2.8),
    // Bare stone, for the large quiet places.
    slabs: svg(1300, 900, slabs(random(90), 1300, 900, 15, 0.034)),
  };
  const add = (name: string, s: Scene) => { const p = scene(s); vars[name] = p.stone; vars[`${name}-core`] = p.core; vars[`${name}-glow`] = p.glow; };
  // A deck's slab. The break opens in the free place between the transport and the cues (the middle of the lower edge) and
  // runs behind the display to a corner; along the edge it goes under the keys. Nothing to read lies on its way.
  add('deck-a', { w: 700, h: 230, seed: 41, plates: 10, depth: 0.04, blur: 8, sparks: 16, hairs: 3, breaks: [
    { through: [[352, 236], [318, 176], [250, 120], [128, 40], [58, -6]], width: 17, fire: [[0.12, 120], [0.86, 95]] },
    { through: [[352, 236], [400, 210], [470, 219], [560, 212], [646, 236]], width: 9, fire: [[0.2, 80], [0.8, 70]] },
  ] });
  add('deck-b', { w: 700, h: 230, seed: 118, plates: 10, depth: 0.04, blur: 8, sparks: 16, hairs: 3, breaks: [
    { through: [[300, 236], [330, 182], [404, 120], [470, 40], [500, -6]], width: 17, fire: [[0.12, 120], [0.95, 90]] },
    { through: [[300, 236], [250, 212], [170, 220], [90, 211], [-6, 224]], width: 9, fire: [[0.2, 80], [0.92, 80]] },
  ] });
  // The head: one break across the empty place between the link and the master section.
  add('head', { w: 620, h: 84, seed: 12, plates: 6, depth: 0.03, blur: 7, sparks: 14, hairs: 4, breaks: [
    { through: [[40, 90], [150, 58], [300, 46], [420, 30], [560, -6]], width: 11, fire: [[0.3, 90], [0.72, 80]] },
  ] });
  // The transition key: the break runs round the words.
  add('take', { w: 660, h: 54, seed: 29, plates: 7, depth: 0.05, blur: 6, sparks: 8, hairs: 3, breaks: [
    { through: [[-6, 14], [60, 30], [130, 24], [214, 48], [262, 60]], width: 10, fire: [[0.3, 80]] },
    { through: [[666, 36], [596, 22], [520, 32], [446, 8], [410, -6]], width: 10, fire: [[0.32, 80]] },
  ] });
  // The pads: the break keeps to the right side, the words stand on the left. Six of them, so neighbours differ.
  const pads: [number, Pt[], [number, number][]][] = [
    [5, [[166, 18], [138, 44], [146, 78], [118, 126]], [[0.25, 46], [0.8, 34]]],
    [17, [[120, -6], [134, 30], [122, 66], [166, 96]], [[0.35, 48], [0.9, 30]]],
    [33, [[166, 62], [130, 70], [120, 96], [92, 126]], [[0.2, 46], [0.75, 36]]],
    [58, [[104, -6], [126, 22], [166, 40]], [[0.5, 50]]],
    [71, [[166, 104], [140, 88], [146, 52], [126, 20], [132, -6]], [[0.3, 46], [0.8, 32]]],
    [96, [[166, 34], [132, 52], [136, 90], [160, 126]], [[0.35, 50]]],
  ];
  pads.forEach(([seed, through, fire], i) => add(`pad-${i + 1}`, { w: 160, h: 120, seed, plates: 4, depth: 0.05, blur: 6, sparks: 5, hairs: 2, breaks: [{ through, width: 11, fire }] }));
  // Under the cover of a playlist, from the foot of the page.
  add('root', { w: 320, h: 190, seed: 64, plates: 6, depth: 0.035, blur: 8, sparks: 12, hairs: 4, breaks: [
    { through: [[250, 196], [206, 132], [150, 104], [96, 40], [40, 22]], width: 13, fire: [[0.12, 90], [0.62, 60]] },
  ] });
  for (let i = 0; i < 4; i++) vars[`chip-${i + 1}`] = chip(101 + i * 17, 30, 22);
  return `[data-theme="rift"]{${Object.entries(vars).map(([k, v]) => `--rf-${k}:${v}`).join(';')}}`;
}
