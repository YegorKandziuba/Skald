// A Studio pad: soft rubber in its own well, lit from inside through a translucent edge; it goes down when pressed.
// A playing layer shows its volume along the bottom edge, and the mouse wheel over it turns that volume.
import type { Pad, PadType, PlayingView } from '@skald/shared';
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import type { PadStatus } from '../padState.ts';
import { LAYER_MAX, usePadVolume } from '../padVolume.ts';
import { fmtDb } from './controls.tsx';
import { dragPad } from '../dnd.ts';
import { tr } from '../i18n.ts';

const SHORT: Record<PadType, string> = { track: tr('Трек'), tag_pool: tr('Пул'), playlist: tr('Плейлист'), ambience_layer: tr('Слой'), ambience_scene: tr('Сцена'), sfx: tr('Звук') };
const MUSIC = '#e5484d', AMBIENCE = '#2fbf75', SFX = '#f0b93a';

/** «По типу»: the colour of what the pad plays, the same as the master knobs. */
export function studioPadColor(pad: Pad) {
  if (pad.color) return pad.color;
  switch (pad.type) {
    case 'track': case 'playlist': return MUSIC;
    case 'ambience_layer': case 'ambience_scene': return AMBIENCE;
    case 'sfx': return SFX;
    case 'tag_pool': return pad.config.kind === 'ambience' ? AMBIENCE : pad.config.kind === 'sfx' ? SFX : MUSIC;
  }
}

export function StudioPad({ pad, status, subtitle, missing, editing, sound, onPress, onNext, onMenu }: {
  pad: Pad; status: PadStatus; subtitle: string; missing: boolean; editing: boolean; sound: PlayingView | null; onPress: () => void; onNext: () => void;
  onMenu: (e: MouseEvent) => void;
}) {
  const on = status === 'on';
  const vol = usePadVolume(sound, !editing);
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress(); } };
  const lit = vol.value === null ? 0 : Math.round((vol.value / LAYER_MAX) * 12);
  return (
    <div ref={vol.wheelRef} role="button" tabIndex={0} onClick={onPress} onContextMenu={onMenu} onKeyDown={key} aria-pressed={on}
      title={`${SHORT[pad.type]}: ${pad.label}${editing ? tr(' — изменить') : ''}${vol.value !== null ? tr`. Громкость ${fmtDb(vol.value)}, крутите колёсиком` : ''}`}
      draggable onDragStart={(e) => { if (editing) { e.dataTransfer.setData('text/plain', String(pad.id)); e.dataTransfer.effectAllowed = 'move'; } else dragPad(e, pad.id, pad.label); }}
      className={`st-pad ${on ? 'on' : ''} ${status === 'cued' ? 'cued' : ''} ${missing ? 'missing' : ''} ${vol.value !== null ? 'withvol' : ''}`}
      style={{ '--k': studioPadColor(pad) } as CSSProperties}>
      <span className="t" style={pad.type === 'tag_pool' && !editing ? { paddingRight: 24 } : undefined}>{on ? '● ' : ''}{status === 'cued' ? tr('в деке') : SHORT[pad.type]}</span>
      <span className="n">{pad.label}</span>
      <span className="s">{missing ? tr('трек не найден') : subtitle}</span>
      {vol.value !== null && <span className="vol" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <b key={i} className={i < lit ? 'l' : ''} />)}</span>}
      {pad.type === 'tag_pool' && !editing && (
        <button type="button" className="nx" onClick={(e) => { e.stopPropagation(); onNext(); }} aria-label={tr`Следующий трек: ${pad.label}`} title={tr('Следующий трек из пула')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 6l8.5 6L6 18zm9 0h2v12h-2z" /></svg>
        </button>
      )}
    </div>
  );
}
