// Settings: music folders, the Foundry Data folder, the port, backups and the Foundry cache.
// Native folder picker in the desktop app, plain path fields in a browser or on the phone.
import { useEffect, useRef, useState } from 'react';
import type { ServerInfo, Settings } from '@skald/shared';
import { api } from './api.ts';
import { desktop } from './desktop.ts';
import { Dialog } from './Dialog.tsx';
import { DeliveryChoice } from './Delivery.tsx';
import { examplePaths } from './examplePaths.ts';
import { setUpdatesEnabled, updatesEnabled } from './updates.ts';
import { REPO_URL, LANGS, newerVersion } from '@skald/shared';
import { useStore } from './store.ts';
import { THEMES, useTheme, type ThemeId } from './theme.ts';
import { decimal, lang, plural, setLang, tr, trx } from './i18n.ts';

const mb = (bytes: number) => (bytes >= 1e9 ? tr`${decimal(bytes / 1e9, 1)} ГБ` : tr`${Math.round(bytes / 1e6)} МБ`);

interface CacheInfo { files: number; bytes: number; orphans: number; orphanBytes: number; missing: number; missingBytes: number; clips: number; clipBytes: number; oldThumbs: number; oldThumbBytes: number }

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      {hint && <p className="mb-2 text-xs text-ink-3">{hint}</p>}
      {children}
    </section>
  );
}

/** A small picture of a theme, in its own colours whatever the current theme is. */
function ThemePreview({ id }: { id: ThemeId }) {
  if (id === 'classic') {
    return (
      <div aria-hidden="true" className="grid h-16 grid-cols-[1fr_1.3fr] gap-1 rounded-md p-1.5" style={{ background: '#0b0f14' }}>
        <div className="flex flex-col gap-1">
          <div className="flex-1 rounded" style={{ background: '#151c24', border: '1px solid #445366' }} />
          <div className="h-3 rounded" style={{ background: '#eef1f5' }} />
        </div>
        <div className="grid grid-cols-3 gap-1">
          {['#a8423a', '#6e9bd8', '#4b7a5a', '#b07f2c', '#9a7fd1', '#5fb3b3'].map((c) => <div key={c} className="rounded" style={{ background: `${c}55`, border: `1px solid ${c}` }} />)}
        </div>
      </div>
    );
  }
  if (id === 'fantasy') {
    const stitch = '1px dashed rgba(232,214,184,.18)';
    return (
      <div aria-hidden="true" className="grid h-16 grid-cols-[1fr_1.3fr] gap-1 rounded-md p-1" style={{ background: 'linear-gradient(#7d502c, #623e22 9px, #000 9px 10px, #0a0706 10px)', paddingTop: 14 }}>
        <div className="flex flex-col gap-1">
          {['#5cc2f2', '#f59a3c'].map((c) => (
            <div key={c} className="flex flex-1 items-center gap-1 rounded-sm px-1" style={{ background: '#1e140e' }}>
              <span className="size-3.5 rounded-full" style={{ border: '2px solid #c9a25c', background: '#0f0b0e', boxShadow: `inset 0 0 0 1px ${c}` }} />
              <span className="h-2.5 flex-1 rounded-sm" style={{ background: '#070507', boxShadow: '0 0 0 1px #7a5c2a' }} />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-sm p-1" style={{ background: '#0b0806' }}>
          {['#e0505e', '', '#43c98a', '', '#d8b25e', ''].map((c, i) => (
            <div key={i} className="rounded-sm" style={{ background: c ? `linear-gradient(${c}44, #22160f)` : '#22160f', outline: stitch, outlineOffset: -3, boxShadow: c ? `0 0 6px ${c}55` : undefined }} />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="grid h-16 grid-cols-[1fr_1.3fr] gap-[3px] rounded-md p-[3px]" style={{ background: '#060708' }}>
      <div className="flex flex-col gap-[3px]">
        {['#27c4f0', '#ff8a2a'].map((c) => (
          <div key={c} className="flex flex-1 items-center gap-1 rounded-sm px-1" style={{ background: '#22262b' }}>
            <span className="size-3.5 rounded-full" style={{ border: `2px solid ${c}`, background: '#0d0e10' }} />
            <span className="h-2.5 flex-1 rounded-sm" style={{ background: '#040506' }} />
          </div>
        ))}
        <div className="h-2.5 rounded-sm" style={{ background: 'linear-gradient(#ffa24d, #c45f12)' }} />
      </div>
      <div className="grid grid-cols-3 gap-[3px] rounded-sm p-[3px]" style={{ background: '#08090b' }}>
        {['#e5484d', '#2a2d31', '#2fbf75', '#2a2d31', '#f0b93a', '#2a2d31'].map((c, i) => <div key={i} className="rounded-sm" style={{ background: c === '#2a2d31' ? c : `${c}66`, boxShadow: c === '#2a2d31' ? undefined : `inset 0 0 0 1px ${c}` }} />)}
      </div>
    </div>
  );
}

/** Looks of the console: applied at once, kept on this device only. */
function ThemePicker() {
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  return (
    <Section title={tr('Внешний вид')} hint={tr('Меняется сразу и хранится на этом устройстве: на телефоне можно выбрать другой.')}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={tr('Тема')}>
        {THEMES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} onClick={() => setTheme(t.id)}
            className={`rounded-lg border p-2 text-left transition ${theme === t.id ? 'border-ok bg-ok/10' : 'border-line bg-panel-2 hover:border-ink-3'}`}>
            <ThemePreview id={t.id} />
            <span className="mt-2 block text-sm font-semibold">{t.label}</span>
            <span className="block text-xs font-normal text-ink-3">{t.hint}</span>
          </button>
        ))}
      </div>
    </Section>
  );
}

/** The language of the console on this device; the page reloads in it. */
function LanguagePicker() {
  return (
    <Section title={tr('Язык')} hint={tr('Хранится на этом устройстве. Страница перезагрузится на выбранном языке; звук у игроков это не прерывает.')}>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={tr('Язык')}>
        {LANGS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={lang === l.id} lang={l.id} onClick={() => setLang(l.id)}
            className={`rounded-lg border px-3 py-2.5 text-left text-sm font-semibold transition ${lang === l.id ? 'border-ok bg-ok/10' : 'border-line bg-panel-2 hover:border-ink-3'}`}>
            {l.label}
          </button>
        ))}
      </div>
    </Section>
  );
}

/**
 * The Skald module in Foundry against the app's version. Foundry on this computer: its files, and a button that puts
 * the app's module there. Foundry elsewhere: what the connected module says about itself (0.15.4 and later).
 */
function ModuleStatus({ info, btn }: { info: ServerInfo | null; btn: string }) {
  const live = useStore((s) => s.foundry.module);
  const [busy, setBusy] = useState(false);
  if (!info) return null;
  const local = info.foundryModule;
  const put = async () => {
    setBusy(true);
    try {
      const r = await api.installModule();
      useStore.setState({
        notice: local?.installed
          ? tr`Модуль Skald в Foundry обновлён до ${r.version}. Перезагрузите мир в Foundry (F5), чтобы он заработал.`
          : tr`Модуль Skald ${r.version} записан в Foundry. Перезапустите Foundry и включите модуль в настройках мира.`,
        info: await api.info(),
      });
    } catch (e) {
      useStore.setState({ lastError: tr`Не удалось обновить модуль в Foundry: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  };
  if (local) {
    const older = !local.installed || newerVersion(local.bundled, local.installed);
    return (
      <div className="mt-3 space-y-2 text-xs text-ink-3">
        <p>
          {!local.installed
            ? tr`В Foundry на этом компьютере модуля Skald нет. Программа может поставить модуль ${local.bundled} в папку ${local.dir}.`
            : older
              ? tr`Модуль в Foundry на этом компьютере — ${local.installed}, а программа принесла ${local.bundled}.`
              : newerVersion(local.installed, local.bundled)
                ? tr`Модуль в Foundry (${local.installed}) новее программы (${local.bundled}): обновите программу.`
                : tr`Модуль в Foundry на этом компьютере — ${local.installed}, как у программы.`}
        </p>
        {older && (
          <button type="button" disabled={busy} onClick={() => void put()} className={btn}>
            {local.installed ? tr`Обновить модуль до ${local.bundled}` : tr`Поставить модуль ${local.bundled}`}
          </button>
        )}
      </div>
    );
  }
  if (live && newerVersion(info.version, live)) {
    return <p className="mt-3 text-xs text-[#e8c98a]">{tr`Модуль Skald в Foundry — ${live}, программа — ${info.version}. Обновите модуль в самом Foundry: на экране настройки, вкладка «Модули» → «Обновить».`}</p>;
  }
  return null;
}

export function SettingsDialog({ info, onClose, onSetup }: { info: ServerInfo | null; onClose: () => void; onSetup?: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [loaded, setLoaded] = useState('');
  const [newDir, setNewDir] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cache, setCache] = useState<CacheInfo | null>(null);
  const [withMissing, setWithMissing] = useState(false);
  const [checkUpdates, setCheckUpdates] = useState(updatesEnabled);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api.settings().then((x) => { setS(x); setLoaded(JSON.stringify(x)); }).catch((e) => setError(String(e)));
    void api.cacheInfo().then(setCache).catch(() => setCache(null));
  }, []);
  const dirty = !!s && JSON.stringify(s) !== loaded;

  const pick = async (title: string, current?: string) => (desktop ? desktop.pickFolder(title, current) : null);
  const addDir = async () => {
    if (!s) return;
    const dir = desktop ? await pick(tr('Папка с музыкой')) : newDir.trim();
    if (!dir || s.sourceDirs.includes(dir)) return;
    setS({ ...s, sourceDirs: [...s.sourceDirs, dir] });
    setNewDir('');
  };

  const save = async () => {
    if (!s) return;
    setSaving(true);
    setError(null);
    try {
      const r = await api.saveSettings(s);
      if (r.moved) useStore.setState({ notice: tr`Готовые треки перенесены в новую папку Data: ${r.moved} ${plural(r.moved, 'файл|файла|файлов')}, конвертировать заново не нужно` });
      const portChanged = info && s.port !== info.port;
      if (portChanged) setTimeout(() => { location.href = `${location.protocol}//${location.hostname}:${s.port}/`; }, 1500);
      else onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const restore = async (file: File) => {
    try {
      const r = await api.importLibrary(JSON.parse(await file.text()));
      useStore.setState({ notice: tr`Восстановлено треков: ${r.restored}${r.notFound ? tr` (не нашлось: ${r.notFound})` : ''}; плейлистов добавлено: ${r.playlistsAdded}; проектов пэдов: ${r.projectsAdded.length}` });
    } catch (e) {
      setError(e instanceof SyntaxError ? tr('Файл не читается как JSON') : (e as Error).message);
    }
  };

  const clean = async () => {
    try {
      const r = await api.cleanCache(withMissing);
      useStore.setState({ notice: tr`Удалено файлов: ${r.removed}, освобождено ${mb(r.bytes)}` });
      setCache(await api.cacheInfo());
    } catch (e) { setError((e as Error).message); }
  };

  const btn = 'rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-ink hover:border-ink-3 disabled:opacity-40';
  const field = 'min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3';
  const junk = cache ? cache.orphanBytes + cache.clipBytes + cache.oldThumbBytes + (withMissing ? cache.missingBytes : 0) : 0;

  return (
    <Dialog onClose={onClose} dirty={dirty} labelledBy="settings-title" panelClass="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="settings-title" className="font-display text-sm font-semibold uppercase tracking-wider text-ink-2">{tr('Настройки')}</h2>
        {onSetup && <button type="button" onClick={onSetup} className="ml-auto mr-2 text-xs text-ink-3 underline-offset-2 hover:text-ink hover:underline">{tr('Мастер первого запуска')}</button>}
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}>✕</button>
      </div>

      <div className="min-h-0 overflow-y-auto">
        {info?.problems.length ? (
          <div className="mx-4 mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-[#e8c98a]">
            {info.problems.map((p) => <div key={p}>{p}</div>)}
          </div>
        ) : null}

        <div className="space-y-5 px-4 pt-4">
          <LanguagePicker />
          <ThemePicker />
        </div>
        {!s ? <p className="px-4 py-6 text-sm text-ink-3">{tr('Загрузка…')}</p> : (
          <div className="space-y-6 px-4 py-4">
            <Section title={tr('Папки с музыкой')} hint={tr('Только чтение: файлы в них не меняются. Новые треки подхватываются сами.')}>
              <ul className="mb-2 space-y-1.5">
                {s.sourceDirs.map((d) => (
                  <li key={d} className="flex items-center gap-2 rounded-md border border-line bg-panel-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate" title={d}>{d}</span>
                    <button type="button" onClick={() => setS({ ...s, sourceDirs: s.sourceDirs.filter((x) => x !== d) })} className="text-xs text-ink-3 hover:text-err">{tr('Убрать')}</button>
                  </li>
                ))}
                {!s.sourceDirs.length && <li className="text-sm text-ink-3">{tr('Пока ни одной.')}</li>}
              </ul>
              <div className="flex gap-2">
                {!desktop && <input value={newDir} onChange={(e) => setNewDir(e.target.value)} placeholder={examplePaths(info?.platform).album} aria-label={tr('Путь к папке')} className={field} />}
                <button type="button" onClick={addDir} className={btn}>{tr('Добавить папку…')}</button>
              </div>
            </Section>

            <Section title={tr('Где работает Foundry')} hint={tr('От этого зависит, как готовые треки попадают к игрокам. При смене готовые треки переезжают сами — конвертировать заново не придётся.')}>
              <DeliveryChoice s={s} onChange={setS} />
            </Section>

            <Section title={tr('Порт пульта')}>
              <div className="flex items-center gap-3">
                <input type="number" min={1024} max={65535} value={s.port} onChange={(e) => setS({ ...s, port: Number(e.target.value) })} aria-label={tr('Порт')}
                  className="w-28 rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3" />
                <span className="text-xs text-ink-3">{tr('Если поменять, в Foundry тоже нужно указать новый адрес.')}</span>
              </div>
            </Section>

            {info?.lanUrls.length ? (
              <Section title={tr('Пульт на телефоне')} hint={tr('Откройте в браузере телефона, подключённого к той же Wi-Fi сети. Из интернета и через VPN пульт недоступен.')}>
                <ul className="text-sm">{(info.lanUrls.some((u) => u.includes('//192.168.')) ? info.lanUrls.filter((u) => u.includes('//192.168.')) : info.lanUrls).map((u) => <li key={u} className="font-mono">{u}</li>)}</ul>
              </Section>
            ) : null}

            <Section title={tr('Резервная копия')} hint={tr('Теги, метки, правки свойств треков, плейлисты и пэды — в одном файле. Кроме того, программа сама каждый день сохраняет копию базы (последние две недели).')}>
              <div className="flex flex-wrap gap-2">
                <a href={api.libraryExportUrl()} download className={btn}>{tr('Сохранить копию…')}</a>
                <button type="button" onClick={() => fileRef.current?.click()} className={btn}>{tr('Восстановить из файла…')}</button>
                {desktop?.openFolder && <button type="button" onClick={() => void desktop!.openFolder!('backups')} className={btn}>{tr('Папка автокопий')}</button>}
              </div>
              <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f); }} />
            </Section>

            <Section title={s.delivery === 'upload' ? tr('Готовые треки на этом компьютере') : tr('Готовые треки в Foundry Data')} hint={s.delivery === 'upload' ? tr('Копии для загрузки в Foundry. Файлы, уже загруженные на сервер, отсюда не удаляются.') : tr('Копии, которые Skald сделал для игроков.')}>
              {cache ? (
                <div className="space-y-2 text-sm">
                  <p className="text-ink-2">{tr`Всего: ${cache.files} ${plural(cache.files, 'файл|файла|файлов')}, ${mb(cache.bytes)}.`}</p>
                  <ul className="space-y-1 text-xs text-ink-3">
                    <li>{tr('Не нужны (треков больше нет в библиотеке):')} {cache.orphans} · {mb(cache.orphanBytes)}</li>
                    <li>{tr('Отрезки петель длинных треков:')} {cache.clips} · {mb(cache.clipBytes)}</li>
                    {cache.oldThumbs > 0 && <li>{tr('Уменьшенные обложки прежних версий:')} {cache.oldThumbs} · {mb(cache.oldThumbBytes)}</li>}
                    <li>{tr('Треки, чьих файлов сейчас нет на диске:')} {cache.missing} · {mb(cache.missingBytes)}</li>
                  </ul>
                  <label className="flex items-center gap-2 text-xs text-ink-3">
                    <input type="checkbox" checked={withMissing} onChange={(e) => setWithMissing(e.target.checked)} />
                    {tr('удалить и копии пропавших треков (если файл вернётся, трек сконвертируется заново)')}
                  </label>
                  <button type="button" disabled={!junk} onClick={() => void clean()} className={btn}>{tr('Очистить')} {junk ? mb(junk) : ''}</button>
                </div>
              ) : <p className="text-xs text-ink-3">{tr('Сведения о кэше недоступны.')}</p>}
            </Section>

            <Section title={tr('Обновления')} hint={tr`Установлена версия ${info?.version ?? '—'}.`}>
              <label className="flex items-center gap-2 text-sm text-ink-2">
                <input type="checkbox" checked={checkUpdates} onChange={(e) => { setUpdatesEnabled(e.target.checked); setCheckUpdates(e.target.checked); }} />
                {tr('Раз в день проверять на GitHub, не вышла ли новая версия')}
              </label>
              <p className="mt-1 text-xs text-ink-3">{trx('Больше программа никуда ничего не отправляет. Все версии — на странице {0}.', <a href={`${REPO_URL}/releases`} target="_blank" rel="noreferrer" onClick={(e) => { if (desktop) { e.preventDefault(); void desktop.openExternal(`${REPO_URL}/releases`); } }} className="underline underline-offset-2 hover:text-ink">{tr('выпусков на GitHub')}</a>)}</p>
              {desktop?.update && (
                <button type="button" onClick={() => useStore.setState({ updateOpen: true })} className={`${btn} mt-2`}>{tr('Проверить обновления')}</button>
              )}
              <ModuleStatus info={info} btn={btn} />
            </Section>

            {desktop?.openFolder && (
              <Section title={tr('Журнал работы')} hint={tr('Если что-то пошло не так, приложите отсюда файл за нужный день.')}>
                <button type="button" onClick={() => void desktop!.openFolder!('logs')} className={btn}>{tr('Открыть папку логов')}</button>
              </Section>
            )}
          </div>
        )}
      </div>

      {error && <p className="mx-4 mb-2 mt-2 rounded-md border border-err/40 bg-err/10 px-3 py-2 text-sm text-[#f2a8a1]">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
        <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 text-sm text-ink-2 hover:text-ink">{tr('Отмена')}</button>
        <button type="button" disabled={!s || saving} onClick={save} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40">
          {saving ? tr('Сохраняю…') : tr('Сохранить и перезапустить')}
        </button>
      </div>
    </Dialog>
  );
}
