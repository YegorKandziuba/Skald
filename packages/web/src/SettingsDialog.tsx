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
import { REPO_URL } from '@skald/shared';
import { useStore } from './store.ts';

const mb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} ГБ` : `${Math.round(bytes / 1e6)} МБ`);

interface CacheInfo { files: number; bytes: number; orphans: number; orphanBytes: number; missing: number; missingBytes: number; clips: number; clipBytes: number }

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      {hint && <p className="mb-2 text-xs text-ink-3">{hint}</p>}
      {children}
    </section>
  );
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
    const dir = desktop ? await pick('Папка с музыкой') : newDir.trim();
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
      if (r.moved) useStore.setState({ notice: `Готовые треки перенесены в новую папку Data: ${r.moved} файл(ов), конвертировать заново не нужно` });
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
      useStore.setState({ notice: `Восстановлено треков: ${r.restored}${r.notFound ? ` (не нашлось: ${r.notFound})` : ''}; плейлистов добавлено: ${r.playlistsAdded}; проектов пэдов: ${r.projectsAdded.length}` });
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Файл не читается как JSON' : (e as Error).message);
    }
  };

  const clean = async () => {
    try {
      const r = await api.cleanCache(withMissing);
      useStore.setState({ notice: `Удалено файлов: ${r.removed}, освобождено ${mb(r.bytes)}` });
      setCache(await api.cacheInfo());
    } catch (e) { setError((e as Error).message); }
  };

  const btn = 'rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-ink hover:border-ink-3 disabled:opacity-40';
  const field = 'min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3';
  const junk = cache ? cache.orphanBytes + cache.clipBytes + (withMissing ? cache.missingBytes : 0) : 0;

  return (
    <Dialog onClose={onClose} dirty={dirty} labelledBy="settings-title" panelClass="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="settings-title" className="font-display text-sm font-semibold uppercase tracking-wider text-ink-2">Настройки</h2>
        {onSetup && <button type="button" onClick={onSetup} className="ml-auto mr-2 text-xs text-ink-3 underline-offset-2 hover:text-ink hover:underline">Мастер первого запуска</button>}
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label="Закрыть">✕</button>
      </div>

      <div className="min-h-0 overflow-y-auto">
        {info?.problems.length ? (
          <div className="mx-4 mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-[#e8c98a]">
            {info.problems.map((p) => <div key={p}>{p}</div>)}
          </div>
        ) : null}

        {!s ? <p className="px-4 py-6 text-sm text-ink-3">Загрузка…</p> : (
          <div className="space-y-6 px-4 py-4">
            <Section title="Папки с музыкой" hint="Только чтение: файлы в них не меняются. Новые треки подхватываются сами.">
              <ul className="mb-2 space-y-1.5">
                {s.sourceDirs.map((d) => (
                  <li key={d} className="flex items-center gap-2 rounded-md border border-line bg-panel-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate" title={d}>{d}</span>
                    <button type="button" onClick={() => setS({ ...s, sourceDirs: s.sourceDirs.filter((x) => x !== d) })} className="text-xs text-ink-3 hover:text-err">Убрать</button>
                  </li>
                ))}
                {!s.sourceDirs.length && <li className="text-sm text-ink-3">Пока ни одной.</li>}
              </ul>
              <div className="flex gap-2">
                {!desktop && <input value={newDir} onChange={(e) => setNewDir(e.target.value)} placeholder={examplePaths(info?.platform).album} aria-label="Путь к папке" className={field} />}
                <button type="button" onClick={addDir} className={btn}>Добавить папку…</button>
              </div>
            </Section>

            <Section title="Где работает Foundry" hint="От этого зависит, как готовые треки попадают к игрокам. При смене готовые треки переезжают сами — конвертировать заново не придётся.">
              <DeliveryChoice s={s} onChange={setS} />
            </Section>

            <Section title="Порт пульта">
              <div className="flex items-center gap-3">
                <input type="number" min={1024} max={65535} value={s.port} onChange={(e) => setS({ ...s, port: Number(e.target.value) })} aria-label="Порт"
                  className="w-28 rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3" />
                <span className="text-xs text-ink-3">Если поменять, в Foundry тоже нужно указать новый адрес.</span>
              </div>
            </Section>

            {info?.lanUrls.length ? (
              <Section title="Пульт на телефоне" hint="Откройте в браузере телефона, подключённого к той же Wi-Fi сети. Из интернета и через VPN пульт недоступен.">
                <ul className="text-sm">{(info.lanUrls.some((u) => u.includes('//192.168.')) ? info.lanUrls.filter((u) => u.includes('//192.168.')) : info.lanUrls).map((u) => <li key={u} className="font-mono">{u}</li>)}</ul>
              </Section>
            ) : null}

            <Section title="Резервная копия" hint="Теги, метки, правки свойств треков, плейлисты и пэды — в одном файле. Кроме того, программа сама каждый день сохраняет копию базы (последние две недели).">
              <div className="flex flex-wrap gap-2">
                <a href={api.libraryExportUrl()} download className={btn}>Сохранить копию…</a>
                <button type="button" onClick={() => fileRef.current?.click()} className={btn}>Восстановить из файла…</button>
                {desktop?.openFolder && <button type="button" onClick={() => void desktop!.openFolder!('backups')} className={btn}>Папка автокопий</button>}
              </div>
              <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f); }} />
            </Section>

            <Section title={s.delivery === 'upload' ? 'Готовые треки на этом компьютере' : 'Готовые треки в Foundry Data'} hint={s.delivery === 'upload' ? 'Копии для загрузки в Foundry. Файлы, уже загруженные на сервер, отсюда не удаляются.' : 'Копии, которые Skald сделал для игроков.'}>
              {cache ? (
                <div className="space-y-2 text-sm">
                  <p className="text-ink-2">Всего: {cache.files} файлов, {mb(cache.bytes)}.</p>
                  <ul className="space-y-1 text-xs text-ink-3">
                    <li>Не нужны (треков больше нет в библиотеке): {cache.orphans} · {mb(cache.orphanBytes)}</li>
                    <li>Отрезки петель длинных треков: {cache.clips} · {mb(cache.clipBytes)}</li>
                    <li>Треки, чьих файлов сейчас нет на диске: {cache.missing} · {mb(cache.missingBytes)}</li>
                  </ul>
                  <label className="flex items-center gap-2 text-xs text-ink-3">
                    <input type="checkbox" checked={withMissing} onChange={(e) => setWithMissing(e.target.checked)} />
                    удалить и копии пропавших треков (если файл вернётся, трек сконвертируется заново)
                  </label>
                  <button type="button" disabled={!junk} onClick={() => void clean()} className={btn}>Очистить {junk ? mb(junk) : ''}</button>
                </div>
              ) : <p className="text-xs text-ink-3">Сведения о кэше недоступны.</p>}
            </Section>

            <Section title="Обновления" hint={`Установлена версия ${info?.version ?? '—'}.`}>
              <label className="flex items-center gap-2 text-sm text-ink-2">
                <input type="checkbox" checked={checkUpdates} onChange={(e) => { setUpdatesEnabled(e.target.checked); setCheckUpdates(e.target.checked); }} />
                Раз в день проверять на GitHub, не вышла ли новая версия
              </label>
              <p className="mt-1 text-xs text-ink-3">Больше программа никуда ничего не отправляет. Все версии — на странице <a href={`${REPO_URL}/releases`} target="_blank" rel="noreferrer" onClick={(e) => { if (desktop) { e.preventDefault(); void desktop.openExternal(`${REPO_URL}/releases`); } }} className="underline underline-offset-2 hover:text-ink">выпусков на GitHub</a>.</p>
            </Section>

            {desktop?.openFolder && (
              <Section title="Журнал работы" hint="Если что-то пошло не так, приложите отсюда файл за нужный день.">
                <button type="button" onClick={() => void desktop!.openFolder!('logs')} className={btn}>Открыть папку логов</button>
              </Section>
            )}
          </div>
        )}
      </div>

      {error && <p className="mx-4 mb-2 mt-2 rounded-md border border-err/40 bg-err/10 px-3 py-2 text-sm text-[#f2a8a1]">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
        <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 text-sm text-ink-2 hover:text-ink">Отмена</button>
        <button type="button" disabled={!s || saving} onClick={save} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40">
          {saving ? 'Сохраняю…' : 'Сохранить и перезапустить'}
        </button>
      </div>
    </Dialog>
  );
}
