// "Update Skald" (desktop app): what is out, the choice to update the Foundry module on this computer along with the
// app, the download with its progress, and the restart that installs it. Nothing restarts by itself: the game master
// may be in the middle of a game.
import { useEffect, useState } from 'react';
import { REPO_URL, type AppUpdate } from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { Option } from './Delivery.tsx';
import { desktop } from './desktop.ts';
import { useStore } from './store.ts';
import { Icon } from './ui.tsx';
import { moduleAfterUpdate, setUpdateWithModule, updateWithModule } from './updates.ts';
import { tr } from './i18n.ts';

const openPage = (url: string) => (desktop ? void desktop.openExternal(url) : window.open(url, '_blank', 'noopener'));

export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const bridge = desktop?.update;
  const info = useStore((s) => s.info);
  const [u, setU] = useState<AppUpdate | null>(null);
  const [withModule, setWithModule] = useState(updateWithModule);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!bridge) return;
    const off = bridge.onChange(setU);
    void bridge.get().then((now) => {
      setU(now);
      // A download running or done stays as it is; otherwise ask GitHub now.
      if (now.phase !== 'downloading' && now.phase !== 'ready' && now.how !== 'none') void bridge.check().then(setU);
    });
    return off;
  }, [bridge]);

  const version = u && 'version' in u ? u.version : undefined;
  const local = info?.foundryModule?.installed ? info.foundryModule : null;
  const pickModule = (on: boolean) => { setWithModule(on); setUpdateWithModule(on); };

  const install = async () => {
    if (!bridge || !version) return;
    setStarting(true);
    setFailed(null);
    moduleAfterUpdate(local && withModule ? version : null);
    const ok = await bridge.install().catch(() => false);
    if (!ok) {
      moduleAfterUpdate(null);
      setStarting(false);
      setFailed(tr('Установщик не запустился. Причину показывает журнал работы. Вы можете скачать выпуск со страницы на GitHub.'));
    }
  };

  const releasePage = version ? `${REPO_URL}/releases/tag/v${version}` : `${REPO_URL}/releases`;
  const btn = 'rounded-md border border-line px-4 py-2 text-sm text-ink-2 hover:text-ink';
  const primary = 'rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40';

  let body: React.ReactNode;
  if (!bridge || u?.how === 'none') {
    body = <p className="text-sm text-ink-2">{tr('Эта копия Skald не обновляется сама. Скачайте новую версию со страницы выпусков на GitHub.')}</p>;
  } else if (!u || u.phase === 'idle' || u.phase === 'checking') {
    body = <p className="text-sm text-ink-2">{tr('Проверяю, что нового на GitHub…')}</p>;
  } else if (u.phase === 'latest') {
    body = <p className="text-sm text-ink-2">{tr`У вас последняя версия: ${u.current}.`}</p>;
  } else if (u.phase === 'error' && !version) {
    body = (
      <div className="space-y-2 text-sm text-ink-2">
        <p>{tr('Skald не узнал, есть ли новая версия. Возможные причины: нет интернета или выпуск не имеет нужных файлов. Откройте страницу выпусков.')}</p>
        <p className="break-words text-xs text-ink-3">{u.message}</p>
      </div>
    );
  } else {
    body = (
      <div className="space-y-4">
        <p className="text-sm text-ink-2">
          {tr`Новая версия: ${version}. Ваша версия: ${u.current}.`}{' '}
          <button type="button" className="underline underline-offset-2 hover:text-ink" onClick={() => openPage(releasePage)}>{tr('Что нового')}</button>
        </p>

        {local ? (
          <div className="space-y-1.5">
            <p className="text-xs text-ink-3">{tr('Foundry работает на этом компьютере. Выберите, что обновить:')}</p>
            <div className="flex flex-col gap-2" role="radiogroup" aria-label={tr('Что обновить')}>
              <Option on={withModule} onPick={() => pickModule(true)} title={tr('Программу и модуль в Foundry')}
                text={tr`После перезапуска Skald сам установит модуль ${version} в Foundry. Потом перезагрузите мир в Foundry (F5).`} />
              <Option on={!withModule} onPick={() => pickModule(false)} title={tr('Только программу')}
                text={tr`Версия модуля в Foundry не изменится: ${local.installed}. Вы можете обновить модуль позже в настройках Skald, раздел «Обновления».`} />
            </div>
          </div>
        ) : (
          <p className="text-xs text-ink-3">{tr('Обновите модуль Skald в Foundry: экран настройки, вкладка «Модули» → «Обновить». Foundry сам найдёт новую версию.')}</p>
        )}

        <p className="text-xs text-ink-3">
          {u.how === 'installer'
            ? tr('Эта копия Skald работает из папки, без установки. Откроется обычный установщик. Библиотека и настройки останутся. Потом Skald будет обновляться сам.')
            : u.how === 'password'
              ? tr('Skald закроется, система спросит пароль, чтобы поставить пакет, и откроет новую версию.')
              : tr('Не обновляйте Skald во время игры. Программа закроется примерно на минуту. В это время вы не можете управлять звуком.')}
        </p>

        {u.phase === 'downloading' && (
          <div className="space-y-1">
            <div className="h-1.5 overflow-hidden rounded-full bg-panel-2"><div className="h-full rounded-full bg-ok transition-[width]" style={{ width: `${u.percent}%` }} /></div>
            <p className="text-xs text-ink-3">{tr`Skald скачивает: ${u.percent}%. Пульт работает.`}</p>
          </div>
        )}
        {u.phase === 'ready' && <p className="text-xs text-ok">{tr('Skald скачал и проверил файл. Чтобы установить новую версию, перезапустите Skald.')}</p>}
        {u.phase === 'error' && <p className="break-words rounded-md border border-err/40 bg-err/10 px-3 py-2 text-xs text-[#f2a8a1]">{tr`Не получилось: ${u.message}`}</p>}
        {failed && <p className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-xs text-[#f2a8a1]">{failed}</p>}
      </div>
    );
  }

  const canDownload = u && version && (u.phase === 'available' || u.phase === 'error');
  return (
    <Dialog onClose={onClose} labelledBy="update-title" panelClass="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="update-title" className="text-sm font-semibold uppercase tracking-wider text-ink-2">{tr('Обновление Skald')}</h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
      </div>
      <div className="min-h-0 overflow-y-auto px-4 py-4">{body}</div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">
        {(!bridge || u?.how === 'none' || (u?.phase === 'error' && !version)) && (
          <button type="button" className={btn} onClick={() => openPage(`${REPO_URL}/releases`)}>{tr('Страница выпусков')}</button>
        )}
        <button type="button" className={btn} onClick={onClose}>{u?.phase === 'ready' || u?.phase === 'downloading' ? tr('Позже') : tr('Закрыть')}</button>
        {canDownload && <button type="button" className={primary} onClick={() => void bridge!.download().then(setU)}>{u.phase === 'error' ? tr('Скачать ещё раз') : tr`Скачать ${version}`}</button>}
        {u?.phase === 'downloading' && <button type="button" className={primary} disabled>{tr`Скачиваю ${u.percent}%`}</button>}
        {u?.phase === 'ready' && (
          <button type="button" className={primary} disabled={starting} onClick={() => void install()}>
            {starting ? tr('Закрываюсь…') : tr('Перезапустить и обновить')}
          </button>
        )}
      </div>
    </Dialog>
  );
}
