// Import of the Foundry world's playlists: the module reads them, the server finds their sounds in the library,
// the game master picks which ones become the deck's playlists. Nothing changes in Foundry.
import { useEffect, useMemo, useState } from 'react';
import type { FoundryImportPlaylist, FoundryImportPreview, FoundryImportResult, ImportMatch } from '@skald/shared';
import { api } from './api.ts';
import { Dialog } from './Dialog.tsx';
import { plural, tr } from './i18n.ts';
import { useStore } from './store.ts';
import { Icon } from './ui.tsx';

const HOW: Record<ImportMatch, string> = {
  path: '',
  file: tr('по имени файла'),
  name: tr('по похожему имени файла'),
  title: tr('по названию'),
};
const trackWord = (n: number) => plural(n, 'трек|трека|треков');

function Row({ p, on, toggle }: { p: FoundryImportPlaylist; on: boolean; toggle: () => void }) {
  const tracks = useStore((s) => s.tracks);
  const [open, setOpen] = useState(false);
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const total = p.sounds.length;
  const tone = !p.found ? 'text-ink-3' : p.found === total ? 'text-ok' : 'text-warn';
  return (
    <li className="border-b border-line last:border-b-0">
      <div className="flex min-w-0 items-center gap-2 px-3 py-2">
        <input type="checkbox" checked={on} disabled={!p.found} onChange={toggle} aria-label={tr`Импортировать ${p.name}`} className="size-4 shrink-0 accent-[var(--color-ok)]" />
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{p.name}</span>
            <span className="block truncate text-xs text-ink-3">
              <span className={tone}>{p.found
                ? (p.found === total ? tr`найдены все ${total} ${trackWord(total)}` : tr`найдено ${p.found} из ${total}`)
                : (total ? tr`ни один из ${total} ${trackWord(total)} не найден` : tr('пустой'))}</span>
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
            return (
              <li key={i} className="flex min-w-0 gap-2">
                <span className={`shrink-0 ${t ? 'text-ok' : 'text-ink-3'}`} aria-hidden="true">{t ? '✓' : '—'}</span>
                <span className="min-w-0 flex-1 truncate" title={s.path}>
                  <span className={t ? 'text-ink-2' : 'text-ink-3'}>{s.name}</span>
                  {t
                    ? <span className="text-ink-3"> → {t.title}{s.how && HOW[s.how] ? ` (${HOW[s.how]})` : ''}</span>
                    : <span className="text-ink-3"> · {tr('не найден')} · {decodeSafe(s.path)}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </li>
  );
}

const decodeSafe = (p: string) => { try { return decodeURIComponent(p); } catch { return p; } };

export function FoundryImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (r: FoundryImportResult) => void }) {
  const [preview, setPreview] = useState<FoundryImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.foundryPlaylists().then((p) => {
      if (!live) return;
      setPreview(p);
      // Everything that has something to import, except names the deck already has.
      setChosen(new Set(p.playlists.filter((x) => x.found && !x.exists).map((x) => x.id)));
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

  const toggle = (id: string) => setChosen((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = async () => {
    setBusy(true);
    try { onDone(await api.importFoundryPlaylists([...chosen])); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const addDirs = async (dirs: string[]) => {
    setBusy(true);
    try {
      const s = await api.settings();
      await api.saveSettings({ ...s, sourceDirs: [...new Set([...s.sourceDirs, ...dirs])] });
      useStore.setState({ notice: tr('Папки добавлены в библиотеку. Когда сканирование закончится, откройте импорт снова — найдётся больше треков.') });
      onClose();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const lost = preview?.playlists.filter((p) => chosen.has(p.id)).reduce((n, p) => n + p.sounds.length - p.found, 0) ?? 0;

  return (
    <Dialog onClose={onClose} label={tr('Импорт плейлистов из Foundry')} panelClass="flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="min-w-0 truncate text-sm font-semibold uppercase tracking-wider text-ink-2">
          {preview?.world ? tr`Плейлисты мира «${preview.world}»` : tr('Импорт плейлистов из Foundry')}
        </h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {error && <p role="alert" className="mb-3 rounded-lg border border-err/50 bg-err/10 px-3 py-2 text-sm text-ink">{error}</p>}
        {!preview && !error && <p className="py-8 text-center text-sm text-ink-3">{tr('Читаю плейлисты из Foundry…')}</p>}
        {preview && !preview.playlists.length && <p className="py-8 text-center text-sm text-ink-3">{tr('В этом мире нет плейлистов.')}</p>}
        {preview && preview.playlists.length > 0 && (
          <>
            <p className="mb-3 text-xs text-ink-3">{tr('Skald ищет звуки Foundry в своей библиотеке: по пути к файлу, по имени файла и по названию. Нажмите на плейлист, чтобы увидеть, что нашлось.')}</p>
            {groups.map(([folder, list]) => (
              <section key={folder} className="mb-3">
                {folder
                  ? <h3 className="mb-1 flex items-center gap-1.5 px-1 text-xs font-semibold text-ink-2"><Icon name="folder" className="size-3.5 text-ink-3" />{folder}</h3>
                  : groups.length > 1 && <h3 className="mb-1 px-1 text-xs font-semibold text-ink-3">{tr('Без папки')}</h3>}
                <ul className="overflow-hidden rounded-lg border border-line bg-bg/40">
                  {list.map((p) => <Row key={p.id} p={p} on={chosen.has(p.id)} toggle={() => toggle(p.id)} />)}
                </ul>
              </section>
            ))}
            {preview.suggestDirs.length > 0 && (
              <div className="mb-3 rounded-lg border border-warn/50 bg-warn/10 px-3 py-2 text-xs text-ink-2">
                <p>{tr('Часть звуков лежит в папках Foundry, которых нет в библиотеке Skald:')}</p>
                <ul className="my-1.5 space-y-0.5">{preview.suggestDirs.map((d) => <li key={d} className="break-all font-mono text-[11px] text-ink">{d}</li>)}</ul>
                <button type="button" disabled={busy} onClick={() => void addDirs(preview.suggestDirs)} className="rounded-md border border-line bg-panel px-3 py-1.5 text-xs text-ink hover:border-ink-3 disabled:opacity-40">
                  {tr('Добавить в библиотеку')}
                </button>
                <span className="ml-2 text-ink-3">{tr('Программа пересканирует библиотеку, потом импорт найдёт и эти звуки.')}</span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <p className="min-w-0 flex-1 text-xs text-ink-3">
          {lost > 0 ? tr`Не найденные треки (${lost}) в плейлисты не попадут.` : ''} {tr('Громкость отдельных звуков из Foundry не переносится.')}
        </p>
        <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-2 text-sm text-ink-2">{tr('Отмена')}</button>
        <button type="button" disabled={busy || !chosen.size} onClick={() => void run()} className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-bg disabled:opacity-40">
          {chosen.size ? tr`Импортировать (${chosen.size})` : tr('Импортировать')}
        </button>
      </div>
    </Dialog>
  );
}
