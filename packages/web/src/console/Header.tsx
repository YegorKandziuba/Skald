// The top panel: the name, the link to Foundry, the master section (three bus knobs and «Голос мастера»)
// and the two stops, which silence everything (the decks too), so they live here and not under the layers.
// On a phone the master section and the stops move to the top of the console screen (MasterPanel).
import { newerVersion, type BusId } from '@skald/shared';
import { desktop } from '../desktop.ts';
import { useLinkState } from '../linkState.ts';
import { BUS_LABEL } from '../mix.ts';
import { useStore } from '../store.ts';
import { useFantasy, usePalette, useRift, useStudio } from '../theme.ts';
import { useNewerRelease } from '../updates.ts';
import { useThrottledSlider } from '../util.ts';
import { Icon } from '../ui.tsx';
import { Bracket, Knob, Screws } from './controls.tsx';
import { HeadRift } from './Rift.tsx';
import { tr } from '../i18n.ts';

function BusKnob({ bus }: { bus: BusId }) {
  const send = useStore((s) => s.send);
  const volume = useStore((s) => s.playback?.buses[bus]?.volume ?? 1);
  const f = useThrottledSlider(volume, (v) => send({ type: 'cmd.bus', bus, volume: v }));
  return <Knob label={BUS_LABEL[bus]} s={f} color={usePalette().bus[bus]} />;
}

function TalkButton() {
  const send = useStore((s) => s.send);
  const talk = useStore((s) => !!s.playback?.mix.talk);
  const ok = usePalette().tone.ok;
  return (
    <button type="button" className="st-btn st-talk" aria-pressed={talk} onClick={() => send({ type: 'cmd.talk', on: !talk })} style={{ ['--d' as string]: ok }}
      title={tr('Пока включено, музыка и эмбиент звучат тише, чтобы вас было хорошо слышно (клавиша V)')}>
      <span className="st-dot" />
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3m5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11z" /></svg>
      <span className="st-wide">{tr('Голос мастера')}</span>
    </button>
  );
}

function Stops() {
  const send = useStore((s) => s.send);
  const err = usePalette().tone.err;
  return (
    <div className="st-stops">
      <button type="button" className="st-btn st-soft" onClick={() => send({ type: 'cmd.fadeOutAll', fadeMs: 2500 })}
        title={tr('Плавно заглушить всё: деки, эмбиент и звуки (Shift+S)')}>
        {tr('Плавный стоп')}<small>{tr('затухание 2,5 с')}</small>
      </button>
      <div className="st-guard">
        <button type="button" className="st-panic" onClick={() => send({ type: 'cmd.hardStop' })} title={tr('Сразу выключить весь звук у всех')}>
          <span className="st-led" style={{ ['--l' as string]: err }} />
          <span>{tr('Аварийный стоп')}<small>{tr('сразу тишина')}</small></span>
        </button>
      </div>
    </div>
  );
}

const Knobs = () => <div className="row">{(['music', 'environment', 'interface'] as const).map((b) => <BusKnob key={b} bus={b} />)}</div>;

/** The master section and the stops at the top of the console screen on a phone. */
export function MasterPanel() {
  return (
    <section className="st-module st-mastermod st-phone">
      <Screws />
      <div className="st-master"><Bracket>{tr('Мастер')}</Bracket><Knobs /></div>
      <TalkButton />
      <Stops />
    </section>
  );
}

/** The product's name: engraved letters on the Studio panel, brass letters on the Fantasy leather, hewn ones in the Rift's stone, the app's mark and name in the classic look. */
function Brand() {
  const studio = useStudio();
  const fantasy = useFantasy();
  if (fantasy) return <div className="st-wordmark">Skald</div>;
  if (studio) return <div className="st-wordmark">SKALD</div>;
  return (
    <div className="st-brand">
      <span className="ic"><Icon name="note" className="size-5" /></span>
      <span className="nm st-desk"><b>Skald</b><small>Foundry Audio Deck</small></span>
    </div>
  );
}

export function ConsoleHeader({ onSettings, onHelp }: { onSettings: () => void; onHelp: () => void }) {
  const link = useLinkState();
  const tone = usePalette().tone;
  const studio = useStudio();
  const rift = useRift();
  const scan = useStore((s) => s.scan);
  const upload = useStore((s) => s.upload);
  const problems = useStore((s) => s.info?.problems.length ?? 0);
  const version = useStore((s) => s.info?.version);
  const newer = useNewerRelease(version);
  const moduleVersion = useStore((s) => s.foundry.module);
  const oldModule = !!(version && moduleVersion && newerVersion(version, moduleVersion));
  const busy = scan && (scan.processing || scan.queued);
  const notes = [
    oldModule ? tr`модуль в Foundry ${moduleVersion} старше программы, обновите его` : '',
    busy ? tr`Конвертация: в работе ${scan.processing}, в очереди ${scan.queued}` : '',
    upload && (upload.pending > 0 || upload.failed > 0)
      ? tr`В Foundry: ${upload.ready ? tr`загружается ${upload.pending}` : tr`ждут загрузки ${upload.pending}`}${upload.failed ? tr`, не загрузилось ${upload.failed}` : ''}`
      : '',
  ].filter(Boolean);
  return (
    <header className="st-module st-header">
      <Brand />
      <div className={`st-recess st-link ${link.tone}`} role={link.tone === 'ok' ? undefined : 'status'}
        title={link.tone === 'ok' ? tr`Мир «${link.world}», ${link.user}` : link.detail}>
        <span className="st-led" style={{ ['--l' as string]: tone[link.tone] }} />
        <div style={{ minWidth: 0 }}>
          {link.tone === 'ok'
            ? <div className="t">Foundry: <b>«{link.world}»</b> {link.players ? tr`слышат ${link.heard} из ${link.players}` : tr('игроков нет')}</div>
            : <><div className="t">{link.title}</div><div className="d st-wide">{link.detail}</div></>}
          {notes.length > 0 && link.tone === 'ok' && <div className="d">{notes.join(' · ')}</div>}
        </div>
      </div>
      {newer && (
        <button type="button" className="st-btn st-newer st-desk"
          onClick={() => (desktop?.update ? useStore.setState({ updateOpen: true }) : desktop ? void desktop.openExternal(newer.url) : window.open(newer.url, '_blank', 'noopener'))}
          title={desktop?.update ? tr('Вышла новая версия: обновить Skald') : tr('Открыть страницу новой версии на GitHub')}>
          <span className="st-led" style={{ ['--l' as string]: tone.ok }} />{tr('Версия')} {newer.version}
        </button>
      )}
      <div className="st-fill">{rift && <HeadRift />}</div>
      <div className="st-master st-desk"><Bracket>{tr('Мастер')}</Bracket><Knobs /></div>
      <div className="st-desk"><TalkButton /></div>
      <div className="st-vsep st-desk" />
      <div className="st-desk"><Stops /></div>
      <div className="st-vsep st-desk" />
      <button type="button" className="st-btn st-icon st-help" onClick={onHelp} aria-label={tr('Инструкция')} title={tr('Инструкция и горячие клавиши (?)')}>
        {studio ? '?' : <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21 4H3a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h7a2 2 0 0 1 2 2 2 2 0 0 1 2-2h7a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1M11 17.5A3.9 3.9 0 0 0 9 17H4V6h5a2 2 0 0 1 2 2zm9-.5h-5c-.7 0-1.4.2-2 .5V8a2 2 0 0 1 2-2h5z" /></svg>}
      </button>
      <button type="button" className="st-btn st-icon" onClick={onSettings} aria-label={tr('Настройки')} title={tr('Настройки')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.5 7.5 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.5 7.5 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.5 7.5 0 0 0 1.7 1L11 21h4l.4-2.9a7.5 7.5 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5A3.5 3.5 0 1 1 13 8.5a3.5 3.5 0 0 1 0 7z" /></svg>
        {problems ? <span className="st-badge" /> : null}
      </button>
      <Screws />
    </header>
  );
}
