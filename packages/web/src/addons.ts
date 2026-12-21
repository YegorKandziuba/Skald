// Community themes and languages in the console: the list from the app, putting a theme on the page (its colours,
// CSS and fonts over its base theme), a language's fonts, and installing a .zip or a folder the user picked.
// A saved file of the theme or language in use shows at once: the app tells every console (addons.changed).
import { create } from 'zustand';
import { ADDON_ID, THEME_COLORS, type AddonFile, type AddonFont, type AddonKind, type AddonList, type ThemeInfo } from '@skald/shared';
import { lang, pack, tr } from './i18n.ts';

export const useAddons = create<{ list: AddonList | null; error: string | null; refresh: () => Promise<void> }>((set) => ({
  list: null,
  error: null,
  refresh: async () => {
    try {
      const r = await fetch('/api/addons');
      // An app older than 0.16.1 has no add-ons: the settings then just show the built-in themes and languages.
      set({ list: r.ok ? ((await r.json()) as AddonList) : null, error: null });
    } catch { set({ error: tr('Нет связи с сервером') }); }
  },
}));

const fileUrl = (kind: AddonKind, id: string, rel: string, stamp: number) =>
  `/addons/${kind}/${encodeURIComponent(id)}/${rel.split('/').map(encodeURIComponent).join('/')}?v=${stamp}`;

const face = (family: string, url: string, f: AddonFont) =>
  `@font-face{font-family:"${family}";src:url("${url}");font-display:swap;${f.weight ? `font-weight:${f.weight};` : ''}${f.style ? `font-style:${f.style};` : ''}${f.unicodeRange ? `unicode-range:${f.unicodeRange};` : ''}}`;

function styleTag(id: string) {
  let el = document.getElementById(id) as HTMLStyleElement | null;
  if (!el) { el = document.createElement('style'); el.id = id; document.head.append(el); }
  return el;
}

// ── The language's own fonts ─────────────────────────────────────────────────────────────────────────────────────
// They go first in the text fonts of every theme: with unicodeRange only for those characters, without it for all.
const LANG_FAMILY = 'Skald Language';
const FONT_VARS = ['--font-sans', '--font-display'];
if (pack?.info.fonts.length) {
  styleTag('skald-lang-fonts').textContent = pack.info.fonts.map((f) => face(LANG_FAMILY, fileUrl('languages', pack!.info.id, f.src, pack!.info.stamp), f)).join('\n');
}

/** Put the language's font in front of the theme's text fonts (again after every change of theme). */
export function refreshFontStack() {
  if (!pack?.info.fonts.length) return;
  const root = document.documentElement;
  for (const v of FONT_VARS) {
    root.style.removeProperty(v);
    const stack = getComputedStyle(root).getPropertyValue(v).trim();
    root.style.setProperty(v, `"${LANG_FAMILY}", ${stack || 'sans-serif'}`);
  }
}

// ── A community theme on the page ───────────────────────────────────────────────────────────────────────────────
/** Its colours, CSS and fonts; null takes them all off. The base theme (data-theme) is set by the caller. */
export function applySkin(skin: ThemeInfo | null) {
  const root = document.documentElement;
  for (const v of Object.values(THEME_COLORS)) root.style.removeProperty(v);
  let link = document.getElementById('skald-skin-css') as HTMLLinkElement | null;
  if (!skin) {
    delete root.dataset.skin;
    link?.remove();
    document.getElementById('skald-skin-fonts')?.remove();
    return;
  }
  root.dataset.skin = skin.id;
  for (const [k, c] of Object.entries(skin.colors)) root.style.setProperty(THEME_COLORS[k as keyof typeof THEME_COLORS], c);
  styleTag('skald-skin-fonts').textContent = skin.fonts.map((f) => face(f.family ?? skin.id, fileUrl('themes', skin.id, f.src, skin.stamp), f)).join('\n');
  if (skin.css) {
    if (!link) { link = document.createElement('link'); link.id = 'skald-skin-css'; link.rel = 'stylesheet'; document.head.append(link); }
    const href = fileUrl('themes', skin.id, skin.css, skin.stamp);
    if (link.getAttribute('href') !== href) link.href = href;
  } else link?.remove();
}

export async function fetchSkin(id: string): Promise<ThemeInfo | null | 'offline'> {
  try {
    const r = await fetch(`/api/addons/themes/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(3000) });
    return r.ok ? ((await r.json()) as ThemeInfo) : r.status === 404 ? null : 'offline';
  } catch { return 'offline'; }
}

/** The app says a theme or language changed: show it at once where it is in use, and refresh the list. */
export function addonsChanged(kind: AddonKind, id: string | null, skinId: string | null, reapply: (skin: ThemeInfo | null) => void) {
  void useAddons.getState().refresh();
  if (kind === 'languages' && pack && (id === null || id === lang)) location.reload();
  if (kind === 'themes' && skinId && (id === null || id === skinId)) {
    void fetchSkin(skinId).then((s) => { if (s !== 'offline') reapply(s); });
  }
}

// ── Installing ─────────────────────────────────────────────────────────────────────────────────────────────────
interface Picked { path: string; data: Uint8Array }

/** The files of a .zip (stored or deflated, as Windows, macOS and GitHub make them). */
export async function unzip(buf: ArrayBuffer): Promise<Picked[]> {
  const v = new DataView(buf);
  let end = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65_557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error(tr('Это не архив .zip'));
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const names = new TextDecoder();
  const out: Picked[] = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error(tr('Архив .zip повреждён'));
    const method = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true);
    const skip = nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = names.decode(new Uint8Array(buf, at + 46, nameLen));
    at += 46 + skip;
    if (name.endsWith('/')) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = new Uint8Array(buf, start, size);
    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else throw new Error(tr`Архив сжат способом, который Skald не знает (${method}). Запакуйте папку заново обычным .zip`);
    out.push({ path: name, data });
  }
  return out;
}

/** A folder picked in the browser (its files carry their path inside it). */
export async function readPicked(files: FileList): Promise<Picked[]> {
  return Promise.all([...files].map(async (f) => ({ path: f.webkitRelativePath || f.name, data: new Uint8Array(await f.arrayBuffer()) })));
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');

export interface Prepared { kind: AddonKind; id: string; name: string; files: AddonFile[] }

/** Find the theme or language in what was picked: the folder with theme.json / language.json, however deep. */
export function prepare(picked: Picked[], fallbackName: string): Prepared {
  const clean = picked
    .map((p) => ({ ...p, path: p.path.replace(/\\/g, '/').replace(/^\/+/, '') }))
    .filter((p) => !p.path.split('/').some((part) => part === '__MACOSX' || part.startsWith('.')));
  const manifests = clean.filter((p) => /(^|\/)(theme|language)\.json$/.test(p.path)).sort((a, b) => a.path.split('/').length - b.path.split('/').length);
  const top = manifests[0];
  if (!top) throw new Error(tr('Ни theme.json, ни language.json не найдено: это не тема и не перевод Skald'));
  const root = top.path.slice(0, top.path.lastIndexOf('/') + 1);
  const kind: AddonKind = top.path.endsWith('theme.json') ? 'themes' : 'languages';
  let name = '';
  try { name = String((JSON.parse(new TextDecoder().decode(top.data)) as { name?: unknown }).name ?? ''); } catch { /* the app will say what is wrong */ }
  const folder = root.split('/').filter(Boolean).pop() ?? fallbackName.replace(/\.zip$/i, '');
  let id = slug(folder);
  if (!ADDON_ID.test(id)) id = slug(name);
  if (!ADDON_ID.test(id)) id = kind === 'themes' ? 'my-theme' : 'my-language';
  const files = clean.filter((p) => p.path.startsWith(root)).map((p) => ({ path: p.path.slice(root.length), data: base64(p.data) }));
  return { kind, id, name: name || id, files };
}

function base64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function answer<T>(r: Response): Promise<T> {
  const body = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw Object.assign(new Error(body.error ?? r.statusText), { status: r.status });
  return body;
}

export const addonApi = {
  install: (p: Prepared, replace: boolean) =>
    fetch(`/api/addons/${p.kind}/install`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: p.id, replace, files: p.files }) }).then((r) => answer<{ id: string }>(r)),
  create: (kind: AddonKind, id: string, name: string) =>
    fetch(`/api/addons/${kind}/new`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, name }) }).then((r) => answer<{ id: string; dir: string }>(r)),
  remove: (kind: AddonKind, id: string) => fetch(`/api/addons/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' }).then((r) => answer<unknown>(r)),
};

export { slug as addonSlug };
