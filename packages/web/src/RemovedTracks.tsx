// Settings, "Library": the tracks taken out of the library, and bringing them back.
import { useCallback, useEffect, useState } from 'react';
import type { RemovedTrack } from '@skald/shared';
import { api } from './api.ts';
import { restored } from './removal.ts';
import { plural, tr } from './i18n.ts';

/** Rows drawn at once; the rest come back with "all". */
const SHOWN = 100;

export function RemovedTracks({ btn }: { btn: string }) {
  const [list, setList] = useState<RemovedTrack[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.removedTracks().then(setList).catch(() => setList([])), []);
  useEffect(() => { void load(); }, [load]);
  if (!list.length) return null;

  const restore = async (keys?: string[]) => {
    setBusy(true);
    setError(null);
    try { restored(await api.restoreTracks(keys ? { keys } : {})); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section aria-labelledby="removed-title">
      <h3 id="removed-title" className="mb-1 text-sm font-semibold">{tr('Удалённые треки')}</h3>
      <p className="mb-2 text-xs text-ink-3">{tr('Файлы остались на диске, но Skald их пропускает. Трек возвращается с тегами, метками и настройками. Он возвращается также в плейлисты и на пэды.')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => void restore()} className={btn}>{busy ? tr('Возвращаю…') : tr`Вернуть все: ${list.length} ${plural(list.length, 'трек|трека|треков')}`}</button>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="px-2 py-2 text-xs text-ink-3 underline-offset-2 hover:text-ink hover:underline">{open ? tr('Скрыть список') : tr('Показать список')}</button>
      </div>
      {open && (
        <ul className="mt-2 max-h-56 divide-y divide-line overflow-y-auto rounded-md border border-line">
          {list.slice(0, SHOWN).map((t) => (
            <li key={t.key} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{t.title}</span>
                <span className="block truncate text-xs text-ink-3" title={t.relDir}>{t.relDir || tr('корень')}</span>
              </span>
              <button type="button" disabled={busy} onClick={() => void restore([t.key])} aria-label={tr`Вернуть «${t.title}»`} className="shrink-0 text-xs text-ink-2 hover:text-ink disabled:opacity-40">{tr('Вернуть')}</button>
            </li>
          ))}
          {list.length > SHOWN && <li className="px-3 py-2 text-xs text-ink-3">{tr`И ещё ${list.length - SHOWN}: их вернёт кнопка «Вернуть все».`}</li>}
        </ul>
      )}
      {error && <p className="mt-2 text-xs text-err">{error}</p>}
    </section>
  );
}
