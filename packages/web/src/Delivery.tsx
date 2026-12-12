// Where Foundry runs, and so how tracks reach it: straight into the Data folder of a Foundry on this computer,
// or uploaded by the module into a Foundry on a server or The Forge. Used by the settings and the first-run steps.
import type { Settings } from '@skald/shared';
import { desktop } from './desktop.ts';
import { useExamplePaths } from './examplePaths.ts';

const field = 'min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3';
const btn = 'rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-ink hover:border-ink-3';

function Option({ on, title, text, onPick }: { on: boolean; title: string; text: string; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick}
      className={`flex flex-1 items-start gap-3 rounded-lg border p-3 text-left transition ${on ? 'border-ok/70 bg-ok/10' : 'border-line hover:border-ink-3'}`}>
      <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2 ${on ? 'border-ok' : 'border-ink-3'}`}>{on && <span className="size-2 rounded-full bg-ok" />}</span>
      <span>
        <span className="block text-sm font-bold text-ink">{title}</span>
        <span className="mt-0.5 block text-xs font-medium leading-snug text-ink-3">{text}</span>
      </span>
    </button>
  );
}

export function DeliveryChoice({ s, onChange, found }: { s: Settings; onChange: (next: Settings) => void; found?: string | null }) {
  const examples = useExamplePaths();
  const pickData = async () => {
    const d = desktop ? await desktop.pickFolder('Папка Data Foundry', s.foundryDataPath || undefined) : null;
    if (d) onChange({ ...s, foundryDataPath: d });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row" role="radiogroup" aria-label="Где работает Foundry">
        <Option on={s.delivery === 'local'} onPick={() => onChange({ ...s, delivery: 'local' })} title="На этом компьютере"
          text="Готовые треки кладутся прямо в папку Data Foundry. Самый быстрый вариант." />
        <Option on={s.delivery === 'upload'} onPick={() => onChange({ ...s, delivery: 'upload' })} title="На сервере или The Forge"
          text="Модуль у мастера сам загружает треки в Foundry. Первая загрузка большой библиотеки займёт время, дальше уходят только новые." />
      </div>

      {s.delivery === 'local' ? (
        <div className="space-y-1.5">
          <p className="text-xs text-ink-3">Папка <b className="text-ink-2">Data</b> — та, в которой лежат <code>modules</code>, <code>systems</code> и <code>worlds</code>. Если её поменять, готовые треки переедут вместе с ней.</p>
          {found && s.foundryDataPath === found && <p className="text-xs text-[#a9e0bf]">Найдена по настройкам Foundry на этом компьютере.</p>}
          <div className="flex gap-2">
            <input value={s.foundryDataPath} onChange={(e) => onChange({ ...s, foundryDataPath: e.target.value })} aria-label="Папка Data Foundry"
              placeholder={examples.foundryData} className={field} />
            {desktop && <button type="button" onClick={pickData} className={btn}>Выбрать…</button>}
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className="text-xs text-ink-3">Адрес, по которому вы открываете Foundry в браузере. По нему программа узнаёт страницу Foundry и разрешает ей связь с пультом.</p>
          <input value={s.foundryUrl} onChange={(e) => onChange({ ...s, foundryUrl: e.target.value })} aria-label="Адрес Foundry"
            placeholder="https://vtt.example.com" className={`${field} w-full`} />
          <p className="text-xs text-ink-3">Открывайте Foundry под мастером в браузере <b className="text-ink-2">на этом компьютере</b>. Если браузер спросит, можно ли сайту подключаться к устройствам в локальной сети, — разрешите: так модуль связывается с программой.</p>
        </div>
      )}
    </div>
  );
}
