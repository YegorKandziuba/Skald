// Import of the Foundry world's playlists: the module reads them, the server finds their sounds in the library,
// the game master picks which ones become the deck's playlists and what to do with the sounds the library lacks:
// convert them into Skald, let Foundry play its own files as they are, or leave them out. Nothing changes in Foundry.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FoundryImportPlaylist, FoundryImportPreview, FoundryImportResult, FoundryImportSound, ImportMatch, ImportMethod } from '@skald/shared';
import { api } from './api.ts';
import { Option } from './Delivery.tsx';
import { Dialog } from './Dialog.tsx';
import { plural, tr, translate } from './i18n.ts';
import { useStore } from './store.ts';
import { Icon } from './ui.tsx';
import { decodeSafe, usePref } from './util.ts';

const HOW: Record<ImportMatch, string> = {
  path: '',
  file: tr('по имени файла'),
  name: tr('по похожему имени файла'),
  title: tr('по названию'),
};
const trackWord = (n: number) => plural(n, 'трек|трека|треков');
const soundWord = (n: number) => plural(n, 'звук|звука|звуков');

/** A sound the library lacks that Skald can take in (Foundry has a file for it). */
const takeable = (s: FoundryImportSound) => !s.trackId && !!s.from;
/** Whether the playlist would get any track with this method. */
const usable = (p: FoundryImportPlaylist, method: ImportMethod) => p.found > 0 || (method !== 'skip' && p.sounds.some(takeable));

function Row({ p, on, toggle, method }: { p: FoundryImportPlaylist; on: boolean; toggle: () => void; method: ImportMethod }) {
  const tracks = useStore((s) => s.tracks);
  const [open, setOpen] = useState(false);
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const total = p.sounds.length;
  const taking = method === 'skip' ? 0 : p.sounds.filter(takeable).length;
  const tone = !p.found && !taking ? 'text-ink-3' : p.found + taking === total ? 'text-ok' : 'text-warn';
  return (
    <li className="border-b border-line last:border-b-0">
      <div className="flex min-w-0 items-center gap-2 px-3 py-2">
        <input type="checkbox" checked={on} disabled={!usable(p, method)} onChange={toggle} aria-label={tr`Импортировать ${p.name}`} className="size-4 shrink-0 accent-[var(--color-ok)]" />
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{p.name}</span>
            <span className="block truncate text-xs text-ink-3">
              <span className={tone}>{p.found
                ? (p.found === total ? tr`найдены все ${total} ${trackWord(total)}` : tr`найдено ${p.found} из ${total}`)
                : (total ? tr`не найден ни один из ${total}` : tr('пустой'))}
                {taking > 0 ? tr`, ещё ${taking} — из Foundry` : ''}</span>
              {p.exists ? tr(' · в Skald уже есть плейлист с таким названием') : ''}
              {p.channel === 'environment' ? tr(' · в Foundry это эмбиент') : ''}
              {p.mode === 2 ? tr(' · в Foundry звуки играли одновременно') : ''}
            </span>
          </span>
          {total > 0 && <span className={`text-xs text-ink-3 transition ${open ? 'rotate-90' : ''}`} aria-hidden="true">▸</span>}
        </button>
      </div>
      {open && total > 0 && (
        <ol className="space-y-0.5 px-3 pb-2 pl-9 text-xs">
          {p.sounds.map((s, i) => {
            const t = s.trackId ? byId.get(s.trackId) : null;
            const take = method !== 'skip' && takeable(s);
            return (
              <li key={i} className="flex min-w-0 gap-2">
                <span className={`shrink-0 ${t ? 'text-ok' : take ? 'text-warn' : 'text-ink-3'}`} aria-hidden="true">{t ? '✓' : take ? '+' : '—'}</span>
                <span className="min-w-0 flex-1 truncate" title={decodeSafe(s.path)}>
                  <span className={t || take ? 'text-ink-2' : 'text-ink-3'}>{s.name}</span>
                  {t
                    ? <span className="text-ink-3"> → {t.title}{s.how && HOW[s.how] ? ` (${HOW[s.how]})` : ''}</span>
                    : <span className="text-ink-3"> · {!s.from ? tr('у звука нет файла') : !take ? tr('не найден') : s.from === 'data' ? tr('возьмётся из папки Data') : tr('скачается из Foundry')} · {decodeSafe(s.path)}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </li>
  );
}



/** What to do with the sounds the library lacks. */
function MethodChoice({ method, onPick, data, remote }: { method: ImportMethod; onPick: (m: ImportMethod) => void; data: number; remote: number }) {
  const n = data + remote;
  return (
    <section className="mb-4 space-y-2">
      <h3 className="px-1 text-xs font-semibold text-ink-2">{tr`Нет в библиотеке Skald: ${n} ${soundWord(n)}`}</h3>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label={tr('Что делать со звуками, которых нет в библиотеке')}>
        <Option className="w-full" on={method === 'convert'} onPick={() => onPick('convert')} title={tr('Перекодировать в Skald')}
          text={tr('Станут обычными треками: один раз переводятся в Opus с ровной громкостью. Нужно время и место под копии.')} />
        <Option className="w-full" on={method === 'original'} onPick={() => onPick('original')} title={tr('Играть файлы Foundry как есть')}
          text={tr('Без конвертации: Skald только измерит громкость и нарисует волну, играет сам файл Foundry. Быстро; громкость выравнивается при игре, но очень тихий трек может остаться чуть тише.')} />
        <Option className="w-full" on={method === 'skip'} onPick={() => onPick('skip')} title={tr('Не брать')}
          text={tr('В плейлисты попадут только треки, которые уже есть в библиотеке.')} />
      </div>
      {method !== 'skip' && (
        <ul className="space-y-0.5 px-1 text-xs text-ink-3">
          {data > 0 && <li>{tr`Из папки Data Foundry на этом компьютере: ${data}. Файлы читаются на месте, ничего не скачивается.`}</li>}
          {remote > 0 && <li>{tr`Скачает модуль из Foundry: ${remote}. Не закрывайте Foundry, пока идёт импорт.`}</li>}
          {remote > 0 && method === 'original' && <li>{tr('Скачанный файл остаётся у Skald для волны и петель, а играет Foundry свой.')}</li>}
        </ul>
      )}
    </section>
  );
}

/** How far taking the sounds in got. */
function Progress() {
  const p = useStore((s) => s.foundryImport);
  if (!p) return <p className="min-w-0 flex-1 text-xs text-ink-3">{tr('Импортирую…')}</p>;
  return (
    <div className="min-w-0 flex-1" role="status">
      <p className="truncate text-xs text-ink-2">
        {tr`Беру звуки из Foundry: ${p.done} из ${p.total}`}{p.failed ? tr`, не удалось: ${p.failed}` : ''}
        {p.current && <span className="text-ink-3"> · {p.current}</span>}
      </p>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-line"><div className="h-full bg-ok transition-[width]" style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} /></div>
    </div>
  );
}

export function FoundryImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (r: FoundryImportResult) => void }) {
  const [preview, setPreview] = useState<FoundryImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [method, setMethod] = usePref<ImportMethod>('skald.foundryImport.method', 'convert');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FoundryImportResult | null>(null);
  const elsewhere = useStore((s) => s.foundryImport) !== null && !busy;
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    let live = true;
    api.foundryPlaylists().then((p) => {
      if (!live) return;
      setPreview(p);
      // Everything that has something to import, except names the deck already has.
      setChosen(new Set(p.playlists.filter((x) => usable(x, 'convert') && !x.exists).map((x) => x.id)));
    }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);

  const groups = useMemo(() => {
    const out = new Map<string, FoundryImportPlaylist[]>();
    for (const p of preview?.playlists ?? []) {
      const key = p.folder.join(' / ');
      const list = out.get(key);
      if (list) list.push(p); else out.set(key, [p]);
    }
    return [...out];
  }, [preview]);

  const picked = preview?.playlists.filter((p) => chosen.has(p.id) && usable(p, method)) ?? [];
  // Each sound once, even if several of the chosen playlists play it.
  const lacking = useMemo(() => {
    const from = new Map<string, FoundryImportSound['from']>();
    for (const s of (preview?.playlists ?? []).filter((p) => chosen.has(p.id)).flatMap((p) => p.sounds)) if (takeable(s)) from.set(s.path.trim(), s.from);
    const all = [...from.values()];
    return { data: all.filter((f) => f === 'data').length, remote: all.filter((f) => f === 'module').length };
  }, [preview, chosen]);
  const anyTakeable = preview?.playlists.some((p) => p.sounds.some(takeable)) ?? false;
  const lost = picked.reduce((n, p) => n + p.sounds.filter((s) => !s.trackId && (method === 'skip' || !s.from)).length, 0);

  const toggle = (id: string) => setChosen((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.importFoundryPlaylists(picked.map((p) => p.id), method);
      // Some sounds did not come: say which before closing (a closed window just reports the outcome).
      if (alive.current && r.failed.length) { setResult(r); setBusy(false); } else onDone(r);
    } catch (e) {
      if (alive.current) { setError((e as Error).message); setBusy(false); }
    }
  };

  const title = preview?.world ? tr`Плейлисты мира «${preview.world}»` : tr('Импорт плейлистов из Foundry');
  return (
    <Dialog onClose={onClose} label={tr('Импорт плейлистов из Foundry')} panelClass="flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="min-w-0 truncate text-sm font-semibold uppercase tracking-wider text-ink-2">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
      </div>

      {result ? (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
            <p className="mb-2 text-ink-2">{tr`Импортировано плейлистов: ${result.created.length}. Взято из Foundry: ${result.added} ${soundWord(result.added)}.`}</p>
            <p className="mb-1.5 text-xs font-semibold text-warn">{tr`Не удалось взять: ${result.failed.length} ${soundWord(result.failed.length)}`}</p>
            <ul className="space-y-1 rounded-lg border border-line bg-bg/40 px-3 py-2 text-xs">
              {result.failed.map((f, i) => (
                <li key={i} className="min-w-0">
                  <span className="text-ink-2">{f.name}</span> <span className="text-ink-3">— {translate(f.error)}</span>
                  <span className="block truncate text-[11px] text-ink-3" title={decodeSafe(f.path)}>{decodeSafe(f.path)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-ink-3">{tr('Проверьте, что эти файлы открываются в Foundry, и запустите импорт ещё раз: уже взятые звуки он найдёт в библиотеке.')}</p>
          </div>
          <div className="flex justify-end border-t border-line px-4 py-3">
            <button type="button" onClick={() => onDone(result)} className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-bg">{tr('Готово')}</button>
          </div>
        </>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {error && <p role="alert" className="mb-3 rounded-lg border border-err/50 bg-err/10 px-3 py-2 text-sm text-ink">{error}</p>}
            {elsewhere && <p role="status" className="mb-3 rounded-lg border border-warn/50 bg-warn/10 px-3 py-2 text-xs text-ink-2">{tr('Другой импорт из Foundry ещё берёт звуки. Когда он закончится, можно будет начать этот.')}</p>}
            {!preview && !error && <p className="py-8 text-center text-sm text-ink-3">{tr('Читаю плейлисты из Foundry…')}</p>}
            {preview && !preview.playlists.length && <p className="py-8 text-center text-sm text-ink-3">{tr('В этом мире нет плейлистов.')}</p>}
            {preview && preview.playlists.length > 0 && (
              <>
                {anyTakeable && <MethodChoice method={method} onPick={setMethod} data={lacking.data} remote={lacking.remote} />}
                <p className="mb-3 text-xs text-ink-3">{tr('Skald ищет звуки Foundry в своей библиотеке: по пути к файлу, по имени файла и по названию. Нажмите на плейлист, чтобы увидеть, что нашлось.')}</p>
                {groups.map(([folder, list]) => (
                  <section key={folder} className="mb-3">
                    {folder
                      ? <h3 className="mb-1 flex items-center gap-1.5 px-1 text-xs font-semibold text-ink-2"><Icon name="folder" className="size-3.5 text-ink-3" />{folder}</h3>
                      : groups.length > 1 && <h3 className="mb-1 px-1 text-xs font-semibold text-ink-3">{tr('Без папки')}</h3>}
                    <ul className="overflow-hidden rounded-lg border border-line bg-bg/40">
                      {list.map((p) => <Row key={p.id} p={p} method={method} on={chosen.has(p.id) && usable(p, method)} toggle={() => toggle(p.id)} />)}
                    </ul>
                  </section>
                ))}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
            {busy ? <Progress /> : (
              <p className="min-w-0 flex-1 text-xs text-ink-3">
                {lost > 0 ? (method === 'skip' ? tr`Не найденные треки (${lost}) в плейлисты не попадут.` : tr`Звуки без файла (${lost}) в плейлисты не попадут.`) : ''} {tr('Громкость отдельных звуков из Foundry не переносится.')}
              </p>
            )}
            <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-2 text-sm text-ink-2">{busy ? tr('Скрыть') : tr('Отмена')}</button>
            <button type="button" disabled={busy || elsewhere || !picked.length} onClick={() => void run()} className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-bg disabled:opacity-40">
              {picked.length ? tr`Импортировать (${picked.length})` : tr('Импортировать')}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
