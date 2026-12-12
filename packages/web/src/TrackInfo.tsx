// Track properties: title, artist, album and the rest, like the file's properties in Windows —
// but kept in the library: the file on disk is never changed, so its Foundry copy and every link stay.
import { useState } from 'react';
import type { Track, TrackPatch } from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { fmt, Icon } from './ui.tsx';

const FIELDS: { key: keyof TrackPatch & keyof Track; label: string; kind?: 'number' | 'area'; wide?: boolean }[] = [
  { key: 'title', label: 'Название', wide: true },
  { key: 'artist', label: 'Исполнитель', wide: true },
  { key: 'album', label: 'Альбом', wide: true },
  { key: 'year', label: 'Год', kind: 'number' },
  { key: 'trackNo', label: '№ трека', kind: 'number' },
  { key: 'genre', label: 'Жанр', wide: true },
  { key: 'comment', label: 'Заметка', kind: 'area', wide: true },
];

export function TrackInfo({ track, onClose }: { track: Track; onClose: () => void }) {
  const initial = Object.fromEntries(FIELDS.map((f) => [f.key, track[f.key] == null ? '' : String(track[f.key])])) as Record<string, string>;
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const edited = new Set(track.userFields);
  const dirty = FIELDS.some((f) => values[f.key] !== initial[f.key]);

  const save = async () => {
    setError(null);
    const patch: Record<string, unknown> = {};
    for (const f of FIELDS) {
      const v = values[f.key]!.trim();
      if (v === initial[f.key]!.trim()) continue;
      if (f.key === 'title' && !v) return setError('Название не может быть пустым');
      if (f.kind === 'number') {
        if (v && !/^\d{1,4}$/.test(v)) return setError(`${f.label}: нужно число`);
        patch[f.key] = v ? Number(v) : null;
      } else {
        patch[f.key] = v || null;
      }
    }
    if (!Object.keys(patch).length) return onClose();
    setSaving(true);
    try { await api.patchTrack(track.id, patch as TrackPatch); onClose(); } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };

  const reset = async () => {
    if (!window.confirm('Вернуть название, исполнителя и остальное так, как записано в самом файле? Ваши правки этих полей пропадут.')) return;
    try { await api.resetMeta(track.id); onClose(); } catch (e) { setError((e as Error).message); }
  };

  const field = 'w-full rounded-md border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-ink-3';
  const info: [string, string][] = [
    ['Файл', track.sourcePath],
    ['Папка в библиотеке', track.relDir || 'корень'],
    ['Длительность', fmt(track.durationSec)],
    ['Громкость исходника', track.loudnessLufs != null ? `${track.loudnessLufs.toFixed(1)} LUFS → −14 LUFS в Foundry` : '—'],
    ['Копия для Foundry', track.foundryPath ?? (track.cacheStatus === 'error' ? `ошибка: ${track.cacheError ?? ''}` : track.cacheStatus === 'uploading' ? 'загружается в Foundry' : 'готовится')],
  ];
  return (
    <Dialog onClose={onClose} dirty={dirty} labelledBy="info-title" panelClass="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 id="info-title" className="text-sm font-semibold uppercase tracking-wider text-ink-2">Свойства трека</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label="Закрыть"><Icon name="close" /></button>
        </div>
        <div className="min-h-0 space-y-3 overflow-y-auto px-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            {FIELDS.map((f) => (
              <label key={f.key} className={`block text-xs text-ink-3 ${f.wide ? 'col-span-2' : ''}`}>
                <span className="flex items-center gap-1.5">{f.label}{edited.has(f.key) && <span className="rounded bg-warn/15 px-1 text-xs text-[#e8c98a]">изменено</span>}</span>
                {f.kind === 'area'
                  ? <textarea value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} rows={3} maxLength={2000} className={`${field} mt-1 resize-y`} />
                  : <input value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} inputMode={f.kind === 'number' ? 'numeric' : undefined} maxLength={300} className={`${field} mt-1`} />}
              </label>
            ))}
          </div>
          <p className="rounded-md border border-line bg-panel-2/50 px-3 py-2 text-xs text-ink-3">
            Файл на диске не меняется: правки хранятся в библиотеке Skald. Копия для Foundry, пэды, плейлисты и теги остаются привязаны к треку,
            даже если потом переименовать или перенести файл в Windows (пока он лежит в папке с музыкой).
          </p>
          <dl className="space-y-1 text-xs">
            {info.map(([k, v]) => (
              <div key={k} className="flex gap-2"><dt className="w-36 shrink-0 text-ink-3">{k}</dt><dd className="min-w-0 break-all text-ink-2">{v}</dd></div>
            ))}
          </dl>
          {error && <p className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-sm text-[#f2a8a1]">{error}</p>}
        </div>
        <div className="flex items-center gap-2 border-t border-line px-4 py-3">
          {edited.size > 0 && <button type="button" onClick={reset} className="rounded-md px-3 py-2 text-xs text-ink-3 hover:text-ink">Вернуть данные из файла</button>}
          <button type="button" onClick={onClose} className="ml-auto rounded-md border border-line px-4 py-2 text-sm text-ink-2 hover:text-ink">Отмена</button>
          <button type="button" disabled={saving} onClick={save} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40">{saving ? 'Сохраняю…' : 'Сохранить'}</button>
        </div>
    </Dialog>
  );
}
