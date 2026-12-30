// Settings: music folders, the Foundry Data folder, the port, backups and the Foundry cache.
// Native folder picker in the desktop app, plain path fields in a browser or on the phone.
import { useEffect, useRef, useState } from 'react';
import type { Lang, ServerInfo, Settings } from '@skald/shared';
import { api } from './api.ts';
import { RemovedTracks } from './RemovedTracks.tsx';
import { desktop } from './desktop.ts';
import { Dialog } from './Dialog.tsx';
import { DeliveryChoice } from './Delivery.tsx';
import { examplePaths } from './examplePaths.ts';
import { FolderPath } from './ui.tsx';
import { setUpdatesEnabled, updatesEnabled } from './updates.ts';
import { REPO_URL, LANGS, newerVersion } from '@skald/shared';
import { useStore } from './store.ts';
import { THEMES, useTheme, type ThemeId } from './theme.ts';
import { decimal, lang, pack, plural, setLang, tr, trx } from './i18n.ts';
import { AddonsSection, SkinPreview, translatedPct, useAddonList } from './AddonsSettings.tsx';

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
  if (id === 'rift') {
    // Slabs of dark stone with a wide break: dark in the silent ones, lit in the one that plays and in the pads that are on.
    const crack = (d: string, c: string) => (
      <svg viewBox="0 0 40 24" preserveAspectRatio="none" className="absolute inset-0 size-full">
        {c && <path d={d} fill={c} stroke={c} strokeWidth={5} strokeLinejoin="round" opacity={0.3} />}
        <path d={d} fill={c || '#000'} stroke="#000" strokeWidth={0.8} />
      </svg>
    );
    const slab = { background: 'linear-gradient(155deg, #1c2329 45%, #13181c 46%)', boxShadow: 'inset 0 1px 0 rgba(180,218,240,.2)' };
    return (
      <div aria-hidden="true" className="grid h-16 grid-cols-[1fr_1.3fr] gap-[3px] p-[3px]" style={{ background: '#020304' }}>
        <div className="flex flex-col gap-[3px]">
          <div className="relative flex-1 overflow-hidden" style={slab}>{crack('M6 -1L11 6L19 10L22 18L28 25L23 25L18 19L15 12L8 8L2 -1Z', '#2db6ff')}</div>
          <div className="relative flex-1 overflow-hidden" style={slab}>{crack('M32 -1L28 8L21 12L18 25L14 25L18 11L25 6L28 -1Z', '')}</div>
          <div className="relative h-3 overflow-hidden" style={slab}>{crack('M-1 8L9 12L17 9L26 25L20 25L15 15L9 17L-1 14Z', '')}</div>
        </div>
        <div className="grid grid-cols-3 gap-[3px]">
          {[['#ff4d5a', 'M41 3L31 8L34 16L27 25L22 25L29 15L26 7L41 -2Z'], ['', 'M30 -1L33 9L29 15L41 21L41 16L34 14L38 8L35 -1Z'], ['', 'M41 12L31 14L28 20L20 25L27 25L32 21L34 17L41 17Z'], ['', 'M24 -1L29 6L41 9L41 5L32 3L29 -1Z'], ['#38c47c', 'M41 21L34 18L36 10L30 4L32 -1L27 -1L25 5L31 11L29 20L41 26Z'], ['', 'M41 7L32 11L33 18L39 25L34 25L28 19L28 9L41 3Z']].map(([c, d], i) => (
            <div key={i} className="relative overflow-hidden" style={slab}>{crack(d!, c!)}</div>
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

/** A theme in the picker: built in, or from the community (a folder of the app). */
interface ThemeOption { key: string; label: string; hint: string; preview: React.ReactNode; pick: () => void }

/** One theme in the picker: its picture, name and a line about it. */
function ThemeRow({ t }: { t: ThemeOption }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="w-28 shrink-0">{t.preview}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{t.label}</span>
        <span className="block text-xs font-normal text-ink-3">{t.hint}</span>
      </span>
    </span>
  );
}

/**
 * Looks of the console: applied at once, kept on this device only. A drop-down with a picture of every theme, so the
 * list can grow: the button shows the current theme, the list opens under it (arrows, Enter and Esc work).
 */
function ThemePicker() {
  const theme = useTheme((s) => s.theme);
  const skin = useTheme((s) => s.skin);
  const setTheme = useTheme((s) => s.setTheme);
  const setSkin = useTheme((s) => s.setSkin);
  const addons = useAddonList();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const skins = (addons?.themes ?? []).filter((t) => !t.broken);
  if (skin && !skins.some((t) => t.id === skin.id)) skins.push(skin);
  const options: ThemeOption[] = [
    ...THEMES.map((t) => ({ key: t.id, label: t.label, hint: t.hint, preview: <ThemePreview id={t.id} />, pick: () => setTheme(t.id) })),
    ...skins.map((t) => ({
      key: `skin:${t.id}`, label: t.name, preview: <SkinPreview skin={t} />, pick: () => setSkin(t),
      hint: [t.hint, t.authors.length ? tr`Автор: ${t.authors.join(', ')}` : tr('Тема сообщества')].filter(Boolean).join(' · '),
    })),
  ];
  const currentKey = skin ? `skin:${skin.id}` : theme;
  const current = options.find((o) => o.key === currentKey) ?? options[0]!;
  useEffect(() => {
    if (!open) return;
    setAt(Math.max(0, options.findIndex((o) => o.key === currentKey)));
    list.current?.focus();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open, currentKey]);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at, open]);
  const pick = (o: ThemeOption | undefined) => { o?.pick(); setOpen(false); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(options.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(options[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };
  return (
    <Section title={tr('Тема')} hint={tr('Тема меняется сразу. Каждое устройство хранит свою тему.')}>
      <div ref={box} className="relative">
        <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={tr`Тема: ${current.label}`} onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-2 rounded-lg border border-line bg-panel-2 p-2 text-left hover:border-ink-3">
          <span className="min-w-0 flex-1"><ThemeRow t={current} /></span>
          <span aria-hidden="true" className={`px-1 text-ink-3 transition ${open ? 'rotate-180' : ''}`}>▾</span>
        </button>
        {open && (
          <ul ref={list} role="listbox" tabIndex={-1} aria-label={tr('Тема')} aria-activedescendant={`theme-${options[at]?.key}`} onKeyDown={key}
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-line bg-panel p-1 shadow-xl outline-none">
            {options.map((t, i) => (
              <li key={t.key} id={`theme-${t.key}`} role="option" aria-selected={currentKey === t.key} onClick={() => pick(t)} onPointerEnter={() => setAt(i)}
                className={`cursor-pointer rounded-md p-1.5 ${i === at ? 'bg-panel-2' : ''} ${currentKey === t.key ? 'ring-1 ring-ok' : ''}`}>
                <ThemeRow t={t} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

/** The language of the console on this device; the page reloads in it. */
function LanguagePicker() {
  const addons = useAddonList();
  const langs: { id: string; label: string; tag: string }[] = [
    ...LANGS.map((l) => ({ id: l.id as string, label: l.label, tag: l.id as string })),
    ...(addons?.languages ?? []).filter((l) => !l.broken).map((l) => ({
      id: l.id, tag: l.locale,
      label: `${l.name}${l.englishName && l.englishName !== l.name ? ` (${l.englishName})` : ''} — ${translatedPct(l)} %`,
    })),
  ];
  if (!langs.some((l) => l.id === lang)) langs.push({ id: lang, tag: lang, label: pack ? pack.info.name : tr`${lang} (нет в программе, показан английский)` });
  return (
    <Section title={tr('Язык')} hint={tr('Каждое устройство хранит свой язык. После выбора страница перезагрузится. Звук у игроков не прервётся.')}>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label={tr('Язык')}
        className="w-full rounded-lg border border-line bg-panel-2 px-3 py-2.5 text-sm font-semibold text-ink hover:border-ink-3">
        {langs.map((l) => <option key={l.id} value={l.id} lang={l.tag}>{l.label}</option>)}
      </select>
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
          ? tr`Skald обновил модуль в Foundry до версии ${r.version}. Перезагрузите мир в Foundry (F5).`
          : tr`Skald записал модуль ${r.version} в Foundry. Перезапустите Foundry. Потом включите модуль в настройках мира.`,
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
            ? tr`Foundry на этом компьютере не имеет модуля Skald. Программа может установить модуль ${local.bundled} в папку ${local.dir}.`
            : older
              ? tr`Версия модуля в Foundry: ${local.installed}. Программа имеет версию модуля ${local.bundled}.`
              : newerVersion(local.installed, local.bundled)
                ? tr`Модуль в Foundry (${local.installed}) новее программы (${local.bundled}). Обновите программу.`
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
    return <p className="mt-3 text-xs text-[#e8c98a]">{tr`Версия модуля в Foundry: ${live}. Версия программы: ${info.version}. Обновите модуль в Foundry: экран настройки, вкладка «Модули» → «Обновить».`}</p>;
  }
  return null;
}

/**
 * The settings in tabs: what is seen and kept on this device; the library; the link with Foundry and the network;
 * updates, backups and the log. The dialog keeps one height, so switching tabs does not make it jump.
 */
type SettingsTab = 'look' | 'library' | 'foundry' | 'care';
const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'look', label: tr('Внешний вид') },
  { id: 'library', label: tr('Библиотека') },
  { id: 'foundry', label: tr('Foundry и сеть') },
  { id: 'care', label: tr('Обновления и копии') },
];
const TAB_KEY = 'skald.settings.tab';
const storedTab = (): SettingsTab => {
  try { const v = localStorage.getItem(TAB_KEY); return TABS.some((t) => t.id === v) ? (v as SettingsTab) : 'look'; } catch { return 'look'; }
};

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
  const [tab, setTab] = useState<SettingsTab>(storedTab);
  const chooseTab = (t: SettingsTab) => {
    setTab(t);
    try { localStorage.setItem(TAB_KEY, t); } catch { /* private mode */ }
  };
  // Arrows move between the tabs, as in any tab list.
  const tabKey = (e: React.KeyboardEvent) => {
    const at = TABS.findIndex((t) => t.id === tab);
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length]!.id;
    chooseTab(next);
    document.getElementById(`settings-tab-${next}`)?.focus();
  };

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
      if (r.moved) useStore.setState({ notice: tr`Skald перенёс готовые треки в новую папку Data: ${r.moved} ${plural(r.moved, 'файл|файла|файлов')}. Он не готовит их ещё раз` });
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
      useStore.setState({ notice: tr`Восстановлено треков: ${r.restored}${r.notFound ? tr` (не нашлось: ${r.notFound})` : ''}. Добавлено плейлистов: ${r.playlistsAdded}. Добавлено проектов пэдов: ${r.projectsAdded.length}` });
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
    <Dialog onClose={onClose} dirty={dirty} labelledBy="settings-title" panelClass="flex h-[46rem] max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="settings-title" className="font-display text-sm font-semibold uppercase tracking-wider text-ink-2">{tr('Настройки')}</h2>
        {onSetup && <button type="button" onClick={onSetup} className="ml-auto mr-2 text-xs text-ink-3 underline-offset-2 hover:text-ink hover:underline">{tr('Первый запуск')}</button>}
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}>✕</button>
      </div>

      <div role="tablist" aria-label={tr('Разделы настроек')} onKeyDown={tabKey} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-3">
        {TABS.map((t) => (
          <button key={t.id} id={`settings-tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls="settings-panel" tabIndex={tab === t.id ? 0 : -1}
            onClick={() => chooseTab(t.id)}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold ${tab === t.id ? 'border-ok text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto">
        {info?.problems.length ? (
          <div className="mx-4 mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-[#e8c98a]">
            {info.problems.map((p) => <div key={p}>{p}</div>)}
          </div>
        ) : null}

        {tab === 'look' ? (
          <div className="space-y-6 px-4 py-4">
            <LanguagePicker />
            <ThemePicker />
            <AddonsSection />
          </div>
        ) : !s ? <p className="px-4 py-6 text-sm text-ink-3">{tr('Загрузка…')}</p> : tab === 'library' ? (
          <div className="space-y-6 px-4 py-4">
            <Section title={tr('Папки с музыкой')} hint={tr('Skald только читает эти папки и не меняет файлы. Новые треки он находит сам.')}>
              <ul className="mb-2 space-y-1.5">
                {s.sourceDirs.map((d) => (
                  <li key={d} className="flex items-center gap-2 rounded-md border border-line bg-panel-2 px-3 py-2 text-sm">
                    <FolderPath path={d} />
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

            <RemovedTracks btn={btn} />

            <Section title={s.delivery === 'upload' ? tr('Готовые треки на этом компьютере') : tr('Готовые треки в Foundry Data')} hint={s.delivery === 'upload' ? tr('Копии для загрузки в Foundry. Если вы удалите их здесь, файлы на сервере останутся.') : tr('Копии, которые Skald сделал для игроков.')}>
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
          </div>
        ) : tab === 'foundry' ? (
          <div className="space-y-6 px-4 py-4">
            <Section title={tr('Где работает Foundry')} hint={tr('Путь треков к игрокам зависит от этого выбора. Если вы измените выбор, Skald сам перенесёт готовые треки.')}>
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
              <Section title={tr('Пульт на телефоне')} hint={tr('Подключите телефон к той же сети Wi-Fi. Потом откройте этот адрес в браузере телефона. Пульт не работает из интернета и через VPN.')}>
                <ul className="text-sm">{(info.lanUrls.some((u) => u.includes('//192.168.')) ? info.lanUrls.filter((u) => u.includes('//192.168.')) : info.lanUrls).map((u) => <li key={u} className="font-mono">{u}</li>)}</ul>
              </Section>
            ) : null}
          </div>
        ) : (
          <div className="space-y-6 px-4 py-4">
            <Section title={tr('Обновления')} hint={tr`Установлена версия ${info?.version ?? '—'}.`}>
              <label className="flex items-center gap-2 text-sm text-ink-2">
                <input type="checkbox" checked={checkUpdates} onChange={(e) => { setUpdatesEnabled(e.target.checked); setCheckUpdates(e.target.checked); }} />
                {tr('Раз в день проверять на GitHub, не вышла ли новая версия')}
              </label>
              <p className="mt-1 text-xs text-ink-3">{trx('Skald не отправляет другие данные. Все версии есть на странице {0}.', <a href={`${REPO_URL}/releases`} target="_blank" rel="noreferrer" onClick={(e) => { if (desktop) { e.preventDefault(); void desktop.openExternal(`${REPO_URL}/releases`); } }} className="underline underline-offset-2 hover:text-ink">{tr('выпусков на GitHub')}</a>)}</p>
              {desktop?.update && (
                <button type="button" onClick={() => useStore.setState({ updateOpen: true })} className={`${btn} mt-2`}>{tr('Проверить обновления')}</button>
              )}
              <ModuleStatus info={info} btn={btn} />
            </Section>

            <Section title={tr('Резервная копия')} hint={tr('Один файл с тегами, метками, свойствами треков, плейлистами и пэдами. Программа также каждый день сохраняет копию базы. Она хранит копии за две недели.')}>
              <div className="flex flex-wrap gap-2">
                <a href={api.libraryExportUrl()} download className={btn}>{tr('Сохранить копию…')}</a>
                <button type="button" onClick={() => fileRef.current?.click()} className={btn}>{tr('Восстановить из файла…')}</button>
                {desktop?.openFolder && <button type="button" onClick={() => void desktop!.openFolder!('backups')} className={btn}>{tr('Папка автокопий')}</button>}
              </div>
              <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f); }} />
            </Section>

            {desktop?.openFolder && (
              <Section title={tr('Журнал работы')} hint={tr('Если есть ошибка, приложите к сообщению файл за тот день.')}>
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
