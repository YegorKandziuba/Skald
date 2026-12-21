// A pad on the board (the Classic theme; Studio and Fantasy draw StudioPad). The pad editor shows one too,
// as a preview of the pad being made.
import type { KeyboardEvent, MouseEvent } from 'react';
import type { Pad, PlayingView } from '@skald/shared';
import { dragPad } from './dnd.ts';
import { tr } from './i18n.ts';
import { PAD_DEFAULT_COLOR, PAD_LABEL, type PadStatus } from './padState.ts';
import { LAYER_MAX, usePadVolume } from './padVolume.ts';
import { Icon } from './ui.tsx';

export function PadTile({ pad, status, subtitle, missing, editing, tall, sound, scenes, onPress, onNext, onMenu }: {
  pad: Pad; status: PadStatus; subtitle: string; missing: boolean; editing: boolean; tall: boolean; sound: PlayingView | null; onPress: () => void; onNext: () => void;
  onMenu: (e: MouseEvent) => void;
  /** The names of the Foundry scenes that start this pad. */
  scenes: string[];
}) {
  const vol = usePadVolume(sound, !editing);
  const color = pad.color ?? PAD_DEFAULT_COLOR[pad.type];
  const on = status === 'on';
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress(); } };
  return (
    <div ref={vol.wheelRef} role="button" tabIndex={0} onClick={onPress} onContextMenu={onMenu} onKeyDown={key} aria-pressed={on} title={`${PAD_LABEL[pad.type]}: ${pad.label}${editing ? tr(' — изменить') : ''}${vol.value !== null ? tr('. Колёсико — громкость слоя') : ''}`}
      draggable onDragStart={(e) => dragPad(e, pad.id, pad.label)}
      style={{ borderColor: on ? color : `${color}88`, background: on ? `${color}66` : `${color}22`, boxShadow: on ? `0 0 0 2px ${color}, 0 0 18px ${color}55` : undefined }}
      className={`group relative flex min-w-0 cursor-pointer select-none flex-col justify-between overflow-hidden rounded-xl border p-2 text-left outline-none transition active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ok ${tall ? 'min-h-[92px]' : 'min-h-[72px]'} ${missing ? 'opacity-50' : ''} ${status === 'cued' ? 'border-dashed' : ''}`}>
      <span className={`flex min-w-0 items-center gap-1 text-xs uppercase tracking-wide text-ink-2/80 ${pad.type === 'tag_pool' && !editing ? 'pr-7' : ''}`}>
        {on && <span className="live-dot size-1.5 shrink-0 rounded-full bg-ink" />}
        <span className="truncate">{status === 'cued' ? tr('в деке') : PAD_LABEL[pad.type]}</span>
        {scenes.length > 0 && (
          <span className="ml-auto shrink-0 text-ink-2/80" title={tr`Включается со сценой Foundry: ${scenes.join(', ')}`} aria-label={tr`Включается со сценой Foundry: ${scenes.join(', ')}`}>
            <Icon name="scene" className="size-3" />
          </span>
        )}
      </span>
      <span className="my-0.5 line-clamp-2 text-sm font-semibold leading-tight text-ink">{pad.label}</span>
      <span className="truncate text-xs text-ink-2/70">{missing ? tr('трек не найден') : subtitle}</span>
      {pad.type === 'tag_pool' && !editing && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onNext(); }} aria-label={tr`Следующий трек: ${pad.label}`} title={tr('Следующий трек из пула')}
          className="absolute right-1 top-1 grid size-7 place-items-center rounded-md bg-bg/60 text-ink-2 hover:text-ink">
          <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true"><path fill="currentColor" d="M6 6l8.5 6L6 18zm9 0h2v12h-2z" /></svg>
        </button>
      )}
      {editing && <span className="absolute right-1.5 top-1.5 text-ink-3"><Icon name="flag" className="size-3" /></span>}
      {vol.value !== null && (
        <span className="absolute inset-x-2 bottom-1 h-1 overflow-hidden rounded-full bg-bg/50" aria-hidden="true">
          <span className="block h-full rounded-full bg-ink/80" style={{ width: `${(vol.value / LAYER_MAX) * 100}%` }} />
        </span>
      )}
    </div>
  );
}
