// Shared bits of the console UI: icons, track kind labels and tag chips.
import { useEffect, useState, type CSSProperties } from 'react';
import type { Tag, Track, TrackKind, TransitionPreset } from '@skald/shared';
import { api } from './api.ts';
import { tr } from './i18n.ts';

export const KIND_LABEL: Record<TrackKind, string> = { music: tr('Музыка'), ambience: tr('Эмбиент'), sfx: tr('Звук') };
export const KIND_CLASS: Record<TrackKind, string> = {
  music: 'bg-music/25 text-[#f0b4ad] border-music/60',
  ambience: 'bg-ambience/25 text-[#a9d8b6] border-ambience/60',
  sfx: 'bg-sfx/25 text-[#efcf8f] border-sfx/60',
};
export const KIND_DOT: Record<TrackKind, string> = { music: 'bg-music', ambience: 'bg-ambience', sfx: 'bg-sfx' };

const PATHS = {
  play: 'M8 5v14l11-7z',
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  note: 'M9 18a3 3 0 1 1-2-2.83V5l12-2v11a3 3 0 1 1-2-2.83V6.36L9 7.7z',
  search: 'M10 4a6 6 0 1 0 3.75 10.68l4.29 4.28 1.41-1.41-4.28-4.29A6 6 0 0 0 10 4m0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8',
  flag: 'M5 3h2v18H5zm3 1h10l-2 4 2 4H8z',
  folder: 'M3 5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  grid: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z',
  list: 'M4 5h16v3H4zm0 5.5h16v3H4zM4 16h16v3H4z',
  headphones: 'M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h2v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h2a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9',
  tag: 'M3 3h8l10 10-8 8L3 11zm4.5 2.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
  close: 'M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7l-1.4-1.4L9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3z',
  back: 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z',
  edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'size-4' }: { name: IconName; className?: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className={className}><path d={PATHS[name]} fill="currentColor" /></svg>;
}

export const fmt = (sec: number | null | undefined) => {
  if (sec == null || !Number.isFinite(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Calm colours that read on the dark theme; a tag without a colour stays neutral. */
export const TAG_COLORS = ['#6e9bd8', '#d49a5e', '#4fb37a', '#c46a8a', '#9a7fd1', '#c9b458', '#5fb3b3', '#c0574c'];

export function tagStyle(color: string | null | undefined): CSSProperties {
  if (!color) return {};
  return { borderColor: `${color}99`, background: `${color}26` };
}

export function TagChip({ name, tags, onRemove, small }: { name: string; tags: Tag[]; onRemove?: () => void; small?: boolean }) {
  const color = tags.find((t) => t.name === name)?.color;
  return (
    <span style={tagStyle(color)} className={`inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-panel-2 text-ink-2 ${small ? 'px-1.5 py-px text-xs' : 'px-2 py-0.5 text-xs'}`}>
      <span className="truncate">{name}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={tr`Снять тег ${name}`} className="-mr-0.5 rounded-full text-ink-3 hover:text-ink">
          <Icon name="close" className="size-3" />
        </button>
      )}
    </span>
  );
}

/** A stable number for a string, so the same album always gets the same placeholder colours. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Up to two letters for a placeholder: first letters of the first two words. */
function initials(s: string) {
  const words = s.replace(/[\[\](){}_.-]+/g, ' ').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '♪').slice(0, 2)).toUpperCase();
}

/** A cover stand-in: a calm two-colour gradient picked by the album (or folder), with its initials. */
export function Placeholder({ seed, label, className = '' }: { seed: string; label: string; className?: string }) {
  const h = hash(seed);
  const hue = h % 360;
  const hue2 = (hue + 35 + (h >> 9) % 50) % 360;
  return (
    <div className={`${className} relative grid place-items-center overflow-hidden`} aria-hidden="true"
      style={{ background: `linear-gradient(135deg, hsl(${hue} 32% 28%), hsl(${hue2} 38% 16%))`, containerType: 'inline-size' }}>
      <span className="font-display font-semibold tracking-wide text-white/70" style={{ fontSize: 'clamp(10px, 30cqi, 44px)' }}>{initials(label)}</span>
    </div>
  );
}

/**
 * A track's cover at the size it is shown: the server keeps 96/192/320/480 px thumbnails, so the browser never
 * shrinks a big image on the fly (that is what made covers look jagged, especially on hover).
 * `px` is the largest CSS width the cover takes; the screen's pixel density is accounted for.
 */
export function Cover({ t, px, className = '' }: { t: Pick<Track, 'id' | 'hasCover' | 'title' | 'album' | 'relDir'> & { updatedAt?: string }; px: number; className?: string }) {
  const [ok, setOk] = useState(t.hasCover);
  useEffect(() => setOk(t.hasCover), [t.id, t.hasCover]);
  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
  if (!ok) {
    const album = t.album || t.relDir.split('/').pop() || t.title;
    return <Placeholder seed={album} label={album} className={className} />;
  }
  return <img src={api.coverUrl(t.id, Math.round(px * dpr), t.updatedAt)} alt="" loading="lazy" decoding="async" draggable={false}
    className={`${className} object-cover`} onError={() => setOk(false)} />;
}

/** Transitions by their usual DJ names, with one line on what each does. */
export const TRANSITIONS_INFO: { id: TransitionPreset; label: string; hint: string }[] = [
  { id: 'smooth', label: tr('Кроссфейд'), hint: tr('Одна музыка затихает, другая в это же время нарастает.') },
  { id: 'filter_wash', label: tr('Фильтр'), hint: tr('Уходящая музыка теряет верхние частоты и глохнет, новая вступает чисто.') },
  { id: 'impact_cut', label: tr('Кат'), hint: tr('Резкая смена: старая музыка обрывается, новая вступает сразу. Можно со стингером — коротким звуком на стыке.') },
];
export const TRANSITION_LABEL = Object.fromEntries(TRANSITIONS_INFO.map((p) => [p.id, p.label])) as Record<TransitionPreset, string>;
