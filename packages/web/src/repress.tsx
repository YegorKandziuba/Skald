// What pressing a pad does while what it started still plays: a default for each kind of pad (music, ambience,
// sounds), chosen in a window of its own, and a pad's own choice in the pad's window. The server decides (pads.ts), so
// a pad behaves the same on the console, on a phone and in Foundry.
import { PAD_FAMILIES, REPRESS, REPRESS_DEFAULTS, type PadFamily, type Repress } from '@skald/shared';
import { useStore } from './store.ts';
import { Dialog } from './Dialog.tsx';
import { Icon } from './ui.tsx';
import { tr } from './i18n.ts';

export const FAMILY_LABEL: Record<PadFamily, string> = {
  get music() { return tr('Музыка'); },
  get ambience() { return tr('Эмбиент'); },
  get sfx() { return tr('Звуки'); },
};

const FAMILY_HINT: Record<PadFamily, string> = {
  get music() { return tr('Треки, пулы музыки и плейлисты'); },
  get ambience() { return tr('Слои, сцены и пулы эмбиента'); },
  get sfx() { return tr('Звуковые эффекты и их пулы'); },
};

/** The short name of a choice, in the words of that kind of pad. */
export function repressLabel(f: PadFamily, r: Repress): string {
  if (r === 'again') return f === 'sfx' ? tr('Ещё раз') : tr('Заново');
  if (r === 'stop') return f === 'ambience' ? tr('Выключить') : tr('Остановить');
  return tr('Ничего');
}

/** What a choice does, for a tooltip. */
export function repressHint(f: PadFamily, r: Repress): string {
  if (r === 'again') {
    return f === 'music' ? tr('Трек начнётся сначала (через переход), пул выберет другой трек, плейлист пойдёт с первого трека')
      : f === 'ambience' ? tr('Слой начнётся сначала, сцена включится снова целиком')
      : tr('Звук прозвучит ещё раз поверх; зацикленный звук выключится');
  }
  if (r === 'stop') return tr('Пэд работает как выключатель: повторное нажатие плавно глушит то, что он включил');
  return tr('Повторное нажатие ничего не меняет: удобно, если боитесь сбить музыку случайным касанием');
}

/** The defaults in force now (the ones the server keeps). */
export function useRepressDefaults(): Record<PadFamily, Repress> {
  return useStore((s) => s.playback?.mix.settings.repress) ?? REPRESS_DEFAULTS;
}

/** In a pad's window: the pad's own choice, or the default for its kind (the window gives it its label). */
export function RepressSelect({ family, value, onChange, id, className }: {
  family: PadFamily; value: Repress | undefined; onChange: (r: Repress | undefined) => void; id: string; className: string;
}) {
  const defaults = useRepressDefaults();
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange((e.target.value || undefined) as Repress | undefined)} className={className}>
      <option value="">{tr`по умолчанию: ${repressLabel(family, defaults[family])}`}</option>
      {REPRESS.map((r) => <option key={r} value={r}>{repressLabel(family, r)}</option>)}
    </select>
  );
}

/** A row of three choices. */
export function RepressChoice({ family, value, onChange, label }: { family: PadFamily; value: Repress; onChange: (r: Repress) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-bg p-1">
      {REPRESS.map((r) => (
        <button key={r} type="button" role="radio" aria-checked={value === r} onClick={() => onChange(r)} title={repressHint(family, r)}
          className={`rounded-md px-2 py-1.5 text-sm ${value === r ? 'bg-panel-2 font-semibold text-ink shadow' : 'text-ink-3 hover:text-ink'}`}>
          {repressLabel(family, r)}
        </button>
      ))}
    </div>
  );
}

/** The window with the defaults for every kind of pad. */
export function RepressDialog({ onClose }: { onClose: () => void }) {
  const send = useStore((s) => s.send);
  const defaults = useRepressDefaults();
  const set = (f: PadFamily, r: Repress) => send({ type: 'cmd.mix.settings', settings: { repress: { ...defaults, [f]: r } } });
  return (
    <Dialog onClose={onClose} label={tr('Повторное нажатие пэда')} panelClass="w-full max-w-md rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-2">{tr('Повторное нажатие пэда')}</h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
      </div>
      <div className="space-y-4 p-4">
        <p className="text-xs text-ink-3">
          {tr('Что делает нажатие на пэд, который ещё играет. Это поведение по умолчанию для каждого вида пэдов; у любого пэда можно выбрать своё в его окне. Двойное касание (быстрее 0,4 с) пэд не выключает.')}
        </p>
        {PAD_FAMILIES.map((f) => (
          <div key={f} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-ink">{FAMILY_LABEL[f]}</span>
              <span className="truncate text-xs text-ink-3">{FAMILY_HINT[f]}</span>
            </div>
            <RepressChoice family={f} value={defaults[f]} onChange={(r) => set(f, r)} label={tr`Повторное нажатие: ${FAMILY_LABEL[f]}`} />
            <p className="text-xs text-ink-3">{repressHint(f, defaults[f])}</p>
          </div>
        ))}
        <div className="flex justify-between gap-2 pt-1">
          <button type="button" onClick={() => send({ type: 'cmd.mix.settings', settings: { repress: { ...REPRESS_DEFAULTS } } })}
            className="rounded-md px-3 py-2 text-xs text-ink-3 hover:text-ink">{tr('Как было изначально')}</button>
          <button type="button" onClick={onClose} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg">{tr('Готово')}</button>
        </div>
      </div>
    </Dialog>
  );
}
