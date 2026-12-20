// Where Foundry runs, and so how tracks reach it: straight into the Data folder of a Foundry on this computer,
// or uploaded by the module into a Foundry on a server or The Forge. Used by the settings and the first-run steps.
import { useEffect, useState } from 'react';
import type { Settings } from '@skald/shared';
import { desktop } from './desktop.ts';
import { useExamplePaths } from './examplePaths.ts';
import { Guide, HTTP_SECTION } from './Guide.tsx';
import { tr, trx } from './i18n.ts';

const field = 'min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3';
const btn = 'rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-ink hover:border-ink-3';

/** One choice of a few, as a card with a line on what it means (inside an element with role="radiogroup"). */
export function Option({ on, title, text, onPick, className = 'flex-1' }: { on: boolean; title: string; text: string; onPick: () => void; className?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick}
      className={`flex items-start gap-3 rounded-lg border p-3 text-left transition ${className} ${on ? 'border-ok/70 bg-ok/10' : 'border-line hover:border-ink-3'}`}>
      <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2 ${on ? 'border-ok' : 'border-ink-3'}`}>{on && <span className="size-2 rounded-full bg-ok" />}</span>
      <span>
        <span className="block text-sm font-bold text-ink">{title}</span>
        <span className="mt-0.5 block text-xs font-medium leading-snug text-ink-3">{text}</span>
      </span>
    </button>
  );
}

/** The origin of a Foundry opened by plain http from another computer (null: https, this computer, or not an address). */
export function insecureOrigin(url: string): string | null {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (u.protocol !== 'http:' || /^(localhost|.*\.localhost|127(?:\.\d+){3}|::1)$/i.test(host)) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** The browser setting that lets one http site count as secure (Edge, Opera and the rest take this address too). */
const FLAGS_PAGE = 'chrome://flags/#unsafely-treat-insecure-origin-as-secure';

/** Copy in the app and on this computer (the clipboard API), and on the phone's plain-http page (the old way). */
function copyText(text: string): boolean {
  if (window.isSecureContext && navigator.clipboard) {
    void navigator.clipboard.writeText(text);
    return true;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.append(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  return ok;
}

function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <span className="mt-1 flex items-center gap-2">
      <code className="min-w-0 select-all break-all rounded bg-bg px-1.5 py-0.5 font-mono text-[11px] text-ink">{text}</code>
      <button type="button" onClick={() => setDone(copyText(text))}
        className="shrink-0 rounded border border-line bg-panel-2 px-2 py-0.5 text-[11px] text-ink hover:border-ink-3">
        {done ? tr('Скопировано') : tr('Скопировать')}
      </button>
    </span>
  );
}

/**
 * Chrome, Edge and the other Chromium browsers let only https sites reach programs on the computer: a Foundry
 * opened by http:// from a server never reaches the deck. Say so where the address is typed, and walk the game
 * master through the browser setting that lets it through. The app cannot open that page itself: browsers open
 * their chrome:// pages only from their own address bar.
 */
function InsecureHint({ url }: { url: string }) {
  const [guide, setGuide] = useState(false);
  const origin = insecureOrigin(url);
  if (!origin) return null;
  const b = (text: string) => <b className="text-ink">{text}</b>;
  return (
    <div role="note" className="space-y-2 rounded-lg border border-warn/50 bg-warn/10 px-3 py-2.5 text-xs leading-relaxed text-ink-2">
      <p>
        <b className="text-ink">{tr('Foundry открывается по http://, и браузер не пустит модуль к Skald.')}</b>{' '}
        {tr('Chrome, Edge и другие браузеры на Chromium разрешают связь с программами на компьютере только сайтам на https://. Для вашего Foundry это можно разрешить: один раз и только в браузере, где играет мастер. Игрокам ничего делать не нужно.')}
      </p>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>{tr('Скопируйте адрес настройки и вставьте его в адресную строку новой вкладки: по ссылке браузер её не откроет.')}<CopyLine text={FLAGS_PAGE} /></li>
        <li>{trx('В подсвеченной настройке {0} вставьте в поле адрес Foundry:', b('Insecure origins treated as secure'))}<CopyLine text={origin} /></li>
        <li>{trx('Справа от поля выберите {0}, потом нажмите {1} внизу страницы (в Edge — {2}). Браузер перезапустится.', b('Enabled'), b('Relaunch'), b('Restart'))}</li>
        <li>{tr('Откройте Foundry. Если браузер спросит про доступ к локальной сети или к приложениям на этом устройстве, — разрешите.')}</li>
      </ol>
      <p>
        {tr('Надёжнее — открывать Foundry по https://: тогда ничего настраивать не нужно.')}{' '}
        <button type="button" onClick={() => setGuide(true)} className="text-ink underline underline-offset-2 hover:text-ok">{tr('Подробная инструкция')}</button>
      </p>
      {guide && <Guide start={HTTP_SECTION} onClose={() => setGuide(false)} />}
    </div>
  );
}

export function DeliveryChoice({ s, onChange, found }: { s: Settings; onChange: (next: Settings) => void; found?: string | null }) {
  const examples = useExamplePaths();
  const pickData = async () => {
    const d = desktop ? await desktop.pickFolder(tr('Папка Data Foundry'), s.foundryDataPath || undefined) : null;
    if (d) onChange({ ...s, foundryDataPath: d });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row" role="radiogroup" aria-label={tr('Где работает Foundry')}>
        <Option on={s.delivery === 'local'} onPick={() => onChange({ ...s, delivery: 'local' })} title={tr('На этом компьютере')}
          text={tr('Готовые треки кладутся прямо в папку Data Foundry. Самый быстрый вариант.')} />
        <Option on={s.delivery === 'upload'} onPick={() => onChange({ ...s, delivery: 'upload' })} title={tr('На сервере или The Forge')}
          text={tr('Модуль у мастера сам загружает треки в Foundry. Первая загрузка большой библиотеки займёт время, дальше уходят только новые.')} />
      </div>

      {s.delivery === 'local' ? (
        <div className="space-y-1.5">
          <p className="text-xs text-ink-3">{trx('Папка {0} — та, в которой лежат {1}, {2} и {3}. Если её поменять, готовые треки переедут вместе с ней.', <b className="text-ink-2">Data</b>, <code>modules</code>, <code>systems</code>, <code>worlds</code>)}</p>
          {found && s.foundryDataPath === found && <p className="text-xs text-[#a9e0bf]">{tr('Найдена по настройкам Foundry на этом компьютере.')}</p>}
          <div className="flex gap-2">
            <input value={s.foundryDataPath} onChange={(e) => onChange({ ...s, foundryDataPath: e.target.value })} aria-label={tr('Папка Data Foundry')}
              placeholder={examples.foundryData} className={field} />
            {desktop && <button type="button" onClick={pickData} className={btn}>{tr('Выбрать…')}</button>}
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className="text-xs text-ink-3">{tr('Адрес, по которому вы открываете Foundry в браузере. По нему программа узнаёт страницу Foundry и разрешает ей связь с пультом.')}</p>
          <input value={s.foundryUrl} onChange={(e) => onChange({ ...s, foundryUrl: e.target.value })} aria-label={tr('Адрес Foundry')}
            placeholder="https://vtt.example.com" className={`${field} w-full`} />
          <InsecureHint url={s.foundryUrl} />
          <p className="text-xs text-ink-3">{trx('Открывайте Foundry под мастером в браузере {0}. Если браузер спросит, можно ли сайту подключаться к устройствам в локальной сети, — разрешите: так модуль связывается с программой.', <b className="text-ink-2">{tr('на этом компьютере')}</b>)}</p>
        </div>
      )}
    </div>
  );
}
