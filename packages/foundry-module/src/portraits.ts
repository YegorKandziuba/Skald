// Small portraits of the players for the console's rooms: the token of their character, else their avatar.
// Drawn here, in the game master's Foundry, into a 96 px picture sent as a data: URL. So the console shows them
// wherever it runs (a phone, a Foundry on The Forge) without reaching Foundry's files itself.

interface PortraitUser {
  avatar?: string | null;
  character?: { img?: string | null; prototypeToken?: { texture?: { src?: string | null } } } | null;
}

const SIZE = 96;
const WAIT_MS = 4000;
/** Foundry's placeholder for a user without a picture: initials look better than a grey silhouette. */
const PLACEHOLDER = /^icons\/svg\/mystery-man/;

const drawn = new Map<string, string | null>();
const drawing = new Map<string, Promise<string | null>>();

/** Which picture stands for a user: the character's token, the character's portrait, the user's avatar. */
export function portraitSrc(u: PortraitUser): string | null {
  const ch = u.character;
  for (const src of [ch?.prototypeToken?.texture?.src, ch?.img, u.avatar]) {
    if (typeof src === 'string' && src && !PLACEHOLDER.test(src)) return src;
  }
  return null;
}

/** The portrait if it is ready; undefined while it is being drawn (or not asked for yet). */
export function portraitNow(src: string | null): string | null | undefined {
  return src ? drawn.get(src) : null;
}

/** Draw the portrait (once per picture); null when it cannot be read. */
export function portrait(src: string): Promise<string | null> {
  if (drawn.has(src)) return Promise.resolve(drawn.get(src)!);
  let p = drawing.get(src);
  if (!p) {
    p = draw(src).catch(() => null).then((v) => { drawn.set(src, v); drawing.delete(src); return v; });
    drawing.set(src, p);
  }
  return p;
}

function timeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), WAIT_MS))]);
}

async function source(url: string): Promise<{ el: CanvasImageSource; w: number; h: number }> {
  if (/\.(webm|mp4|m4v|ogv)(\?|#|$)/i.test(url)) {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.preload = 'auto';
    const ready = new Promise<void>((resolve, reject) => { v.onloadeddata = () => resolve(); v.onerror = () => reject(new Error('video')); });
    v.src = url;
    await timeout(ready);
    return { el: v, w: v.videoWidth, h: v.videoHeight };
  }
  const img = new Image();
  // Pictures on another host (The Forge's storage) can be drawn only when fetched for CORS, as Foundry fetches tokens.
  img.crossOrigin = 'anonymous';
  img.src = url;
  await timeout(img.decode());
  return { el: img, w: img.naturalWidth, h: img.naturalHeight };
}

async function draw(src: string): Promise<string | null> {
  const { el, w, h } = await source(new URL(src, document.baseURI).href);
  if (!w || !h) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // The middle square: a token has its figure in the centre.
  const s = Math.min(w, h);
  ctx.drawImage(el, (w - s) / 2, (h - s) / 2, s, s, 0, 0, SIZE, SIZE);
  let url = canvas.toDataURL('image/webp', 0.82);
  // A browser that cannot write WebP gives PNG, too big for a few dozen of them: JPEG on a dark ground instead.
  if (!url.startsWith('data:image/webp')) {
    const flat = document.createElement('canvas');
    flat.width = flat.height = SIZE;
    const f = flat.getContext('2d')!;
    f.fillStyle = '#1b1e22';
    f.fillRect(0, 0, SIZE, SIZE);
    f.drawImage(canvas, 0, 0);
    url = flat.toDataURL('image/jpeg', 0.82);
  }
  return url.length < 45_000 ? url : null;
}
