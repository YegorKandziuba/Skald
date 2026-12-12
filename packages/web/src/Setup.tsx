// First run: three short steps — music folders, the Foundry Data folder (found by itself when Foundry runs on
// this computer), then the module in Foundry, with a live check that it has connected.
import { useEffect, useState } from 'react';
import type { Settings } from '@skald/shared';
import { api, type SetupDetect } from './api.ts';
import { desktop } from './desktop.ts';
import { Dialog } from './Dialog.tsx';
import { DeliveryChoice } from './Delivery.tsx';
import { useExamplePaths } from './examplePaths.ts';
import { useStore } from './store.ts';
import { tr, trx } from './i18n.ts';

const STEPS = [tr('Музыка'), 'Foundry', tr('Подключение')] as const;

export function Setup({ onClose, onGuide }: { onClose: () => void; onGuide: () => void }) {
  const [step, setStep] = useState(0);
  const [s, setS] = useState<Settings | null>(null);
  const [found, setFound] = useState<SetupDetect | null>(null);
  const [newDir, setNewDir] = useState('');
  const examples = useExamplePaths();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const foundry = useStore((x) => x.foundry);
  const upload = useStore((x) => x.upload);
  const link = useStore((x) => x.link);

  useEffect(() => {
    void Promise.all([api.settings(), api.setupDetect()]).then(([cur, det]) => {
      setFound(det);
      // No Foundry found on this computer: it most likely runs on a server.
      setS({ ...cur, foundryDataPath: cur.foundryDataPath || det.foundryData || '', delivery: cur.foundryDataPath || det.foundryData ? cur.delivery : 'upload' });
      if (!desktop && !cur.sourceDirs.length && det.musicGuess) setNewDir(det.musicGuess);
    }).catch((e) => setError((e as Error).message));
  }, []);
  // After saving, look again: the module may now be found in the chosen Data folder.
  useEffect(() => { if (saved && link === 'online') void api.setupDetect().then(setFound).catch(() => {}); }, [saved, link]);

  const btn = 'rounded-lg border border-line bg-panel-2 px-4 py-2 text-sm text-ink hover:border-ink-3 disabled:opacity-40';
  const primary = 'rounded-lg bg-ink px-4 py-2 text-sm font-bold text-bg hover:brightness-110 disabled:opacity-40';
  const field = 'min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3';

  const addDir = async () => {
    if (!s) return;
    const dir = desktop ? await desktop.pickFolder(tr('Папка с музыкой'), found?.musicGuess ?? undefined) : newDir.trim();
    if (!dir || s.sourceDirs.includes(dir)) return;
    setS({ ...s, sourceDirs: [...s.sourceDirs, dir] });
    setNewDir('');
  };
  const save = async () => {
    if (!s) return;
    setSaving(true);
    setError(null);
    try {
      await api.saveSettings(s);
      setSaved(true);
      setStep(2);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const dirty = !saved && !!s && (s.sourceDirs.length > 0 || step > 0);
  const close = () => { if (!dirty || window.confirm(tr('Закрыть без сохранения? Изменения пропадут.'))) onClose(); };

  return (
    <Dialog onClose={onClose} dirty={dirty} labelledBy="setup-title"
      panelClass="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="relative border-b border-line px-5 py-4">
        <button type="button" onClick={close} aria-label={tr('Закрыть')} title={tr('Закрыть (Esc). Мастер можно открыть снова в настройках')}
          className="absolute right-3 top-3 grid size-8 place-items-center rounded-md text-ink-3 hover:bg-panel-2 hover:text-ink">✕</button>
        <h2 id="setup-title" className="pr-10 font-display text-base font-semibold">{tr('Добро пожаловать в Skald')}</h2>
        <p className="mt-1 text-sm text-ink-3">{tr('Три шага — и музыка зазвучит у игроков в Foundry.')}</p>
        <ol className="mt-3 grid grid-cols-3 gap-2" aria-label={tr('Шаги')}>
          {STEPS.map((t, i) => (
            <li key={t} aria-current={i === step ? 'step' : undefined}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${i === step ? 'border-ok/70 bg-ok/15 text-ink' : i < step ? 'border-line text-ink-2' : 'border-line text-ink-3'}`}>
              {i < step ? '✓ ' : `${i + 1}. `}{t}
            </li>
          ))}
        </ol>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm">
        {error && <p className="mb-3 rounded-md border border-err/50 bg-err/10 px-3 py-2 text-[#f2a8a1]">{error}</p>}
        {!s ? <p className="text-ink-3">{tr('Загрузка…')}</p> : step === 0 ? (
          <div className="space-y-3">
            <p className="text-ink-2">{tr('Укажите папки, где лежит ваша музыка. Программа только читает их: файлы не меняются и никуда не переносятся. Новые треки в этих папках подхватываются сами.')}</p>
            <ul className="space-y-1.5">
              {s.sourceDirs.map((d) => (
                <li key={d} className="flex items-center gap-2 rounded-md border border-line bg-panel-2 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate" title={d}>{d}</span>
                  <button type="button" onClick={() => setS({ ...s, sourceDirs: s.sourceDirs.filter((x) => x !== d) })} className="text-xs text-ink-3 hover:text-err">{tr('Убрать')}</button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              {!desktop && <input value={newDir} onChange={(e) => setNewDir(e.target.value)} placeholder={examples.music} aria-label={tr('Путь к папке с музыкой')} className={field} />}
              <button type="button" onClick={addDir} className={btn}>{tr('Добавить папку…')}</button>
            </div>
          </div>
        ) : step === 1 ? (
          <div className="space-y-3">
            <p className="text-ink-2">{tr('Где работает ваш Foundry? От этого зависит, как музыка попадёт к игрокам.')}</p>
            {!found?.foundryData && s.delivery === 'local' && <p className="rounded-md border border-warn/50 bg-warn/10 px-3 py-2 text-[#ecd9ad]">{trx('Foundry на этом компьютере найти не получилось. Путь к данным пользователя виден в Foundry на стартовом экране, во вкладке «Конфигурация». Добавьте к нему {0}.', <code>{examples.dataSuffix}</code>)}</p>}
            <DeliveryChoice s={s} onChange={setS} found={found?.foundryData} />
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-ink-2">{tr('Настройки сохранены, треки начали готовиться — ход работы виден в шапке пульта. Осталось подключить Foundry:')}</p>
            <ol className="list-decimal space-y-2 pl-5 text-ink-2">
              <li>
                {s.delivery === 'local' && found?.moduleVersion
                  ? tr`Модуль Skald уже лежит в папке Data (версия ${found.moduleVersion}).`
                  : <>{tr('Установите модуль Skald в Foundry: «Дополнения» → «Установить модуль».')}</>}
              </li>
              <li>{tr('Включите его в мире: «Настройки игры» → «Управление модулями».')}</li>
              <li>{tr('Откройте мир под мастером')}{s.delivery === 'upload' ? tr(' в браузере на этом компьютере') : ''} {tr('— модуль подключится сам.')}</li>
              {s.delivery === 'upload' && <li>{tr('Модуль начнёт загружать готовые треки в Foundry. Сначала уходят треки из плейлистов и пэдов; ход загрузки виден в шапке пульта.')}</li>}
            </ol>
            <p className={`flex items-center gap-2 rounded-md border px-3 py-2 ${foundry.connected ? 'border-ok/50 bg-ok/10 text-[#a9e0bf]' : 'border-line bg-panel-2 text-ink-2'}`}>
              <span className={`size-2.5 shrink-0 rounded-full ${foundry.connected ? 'bg-ok' : 'animate-pulse bg-warn'}`} />
              {link !== 'online' ? tr('Программа перезапускается с новыми настройками…')
                : foundry.connected ? tr`Foundry подключён: мир «${foundry.world}».${upload?.pending ? tr` Загружается треков: ${upload.pending}.` : tr(' Всё готово!')}` : tr('Ждём, когда Foundry подключится…')}
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-line px-5 py-3">
        <button type="button" onClick={onGuide} className="mr-auto text-sm text-ink-3 underline-offset-2 hover:text-ink hover:underline">{tr('Инструкция')}</button>
        {step === 0 && <button type="button" onClick={() => setStep(1)} disabled={!s?.sourceDirs.length} className={primary}>{tr('Дальше')}</button>}
        {step === 1 && <>
          <button type="button" onClick={() => setStep(0)} className={btn}>{tr('Назад')}</button>
          <button type="button" onClick={save} disabled={saving || (s?.delivery === 'local' && !s.foundryDataPath.trim())} className={primary}>{saving ? tr('Сохраняю…') : tr('Сохранить')}</button>
        </>}
        {step === 2 && <button type="button" onClick={onClose} className={primary}>{foundry.connected ? tr('Начать') : tr('Закрыть')}</button>}
      </div>
    </Dialog>
  );
}
