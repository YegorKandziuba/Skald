// The settings for the community's themes and languages: install one from a .zip or a folder, start one's own from
// the template, see what is installed and what is wrong in it. Made for a GM, not a developer: the folder opens in
// Explorer, the problems are in words, and the guide is one click away.
import { useEffect, useRef, useState } from 'react';
import { REPO_URL, type AddonKind, type LanguageInfo, type ThemeInfo } from '@skald/shared';
import { addonApi, addonSlug, fetchSkin, prepare, readPicked, unzip, useAddons, type Prepared } from './addons.ts';
import { desktop } from './desktop.ts';
import { lang, tr, translate } from './i18n.ts';
import { useStore } from './store.ts';
import { useTheme } from './theme.ts';
import { FolderPath } from './ui.tsx';

export const DOCS: Record<AddonKind, string> = {
  themes: `${REPO_URL}/blob/main/docs/themes.md`,
  languages: `${REPO_URL}/blob/main/docs/languages.md`,
};

/** Share of the texts a language has translated, in whole per cent. */
export const translatedPct = (l: LanguageInfo) => (l.total ? Math.floor((l.translated / l.total) * 100) : 0);

/** The list of installed themes and languages, asked for once the settings open. */
export function useAddonList() {
  const list = useAddons((s) => s.list);
  useEffect(() => { void useAddons.getState().refresh(); }, []);
  return list;
}

/** A small picture of a community theme from its colours, like the built-in ones in the picker. */
export function SkinPreview({ skin }: { skin: ThemeInfo }) {
  const c = skin.colors;
  const bg = c.bg ?? '#0b0f14';
  const panel = c.panel ?? '#151c24';
  const line = c.line ?? '#445366';
  return (
    <div aria-hidden="true" className="grid h-16 grid-cols-[1fr_1.3fr] gap-[3px] rounded-md p-[3px]" style={{ background: bg }}>
      <div className="flex flex-col gap-[3px]">
        {[c.deckA ?? '#6e9bd8', c.deckB ?? '#d49a5e'].map((d, i) => (
          <div key={i} className="flex flex-1 items-center gap-1 rounded-sm px-1" style={{ background: panel, boxShadow: `inset 0 0 0 1px ${line}` }}>
            <span className="size-2.5 rounded-full" style={{ background: d }} />
            <span className="h-1.5 flex-1 rounded-sm" style={{ background: `linear-gradient(90deg, ${d}, ${line})` }} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-[3px] rounded-sm p-[3px]" style={{ background: panel }}>
        {[c.music ?? '#a8423a', c.ambience ?? '#4b7a5a', c.sfx ?? '#b07f2c', c.music ?? '#a8423a', c.ambience ?? '#4b7a5a', c.sfx ?? '#b07f2c'].map((p, i) => (
          <div key={i} className="rounded-sm" style={{ background: i < 3 ? p : `${p}66` }} />
        ))}
      </div>
    </div>
  );
}

function DocLink({ kind, children }: { kind: AddonKind; children: React.ReactNode }) {
  return (
    <a href={DOCS[kind]} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink"
      onClick={(e) => { if (desktop) { e.preventDefault(); void desktop.openExternal(DOCS[kind]); } }}>{children}</a>
  );
}

const say = (notice: string) => useStore.setState({ notice });
const fail = (err: unknown) => useStore.setState({ lastError: translate((err as Error).message) });

/** Start a theme or a translation of one's own: a folder from the template, opened in Explorer. */
function CreateForm({ kind, onDone }: { kind: AddonKind; onDone: () => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const id = kind === 'themes' ? addonSlug(name) : code.trim().toLowerCase();
  const field = 'w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-3';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !id) return;
    setBusy(true);
    try {
      const made = await addonApi.create(kind, id, name.trim());
      await useAddons.getState().refresh();
      if (kind === 'themes') {
        const skin = await fetchSkin(made.id);
        if (skin && skin !== 'offline') useTheme.getState().setSkin(skin);
      }
      if (desktop?.openFolder) void desktop.openFolder(kind);
      say(kind === 'themes'
        ? tr`Skald создал и включил тему «${name.trim()}». Её папка: ${made.dir}. Измените theme.json и theme.css. Пульт сразу покажет изменения.`
        : tr`Skald создал перевод «${name.trim()}». Его папка: ${made.dir}. Переведите тексты в strings.json. Потом выберите язык в списке выше.`);
      onDone();
    } catch (err) { fail(err); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="mt-2 space-y-2 rounded-lg border border-line bg-panel-2 p-3">
      <label className="block text-xs text-ink-2">
        {kind === 'themes' ? tr('Название темы') : tr('Название языка на нём самом')}
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`${field} mt-1`}
          placeholder={kind === 'themes' ? tr('Ночная таверна') : 'Українська'} />
      </label>
      {kind === 'languages' && (
        <label className="block text-xs text-ink-2">
          {tr('Код языка')}
          <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} className={`${field} mt-1`} placeholder="uk" />
          <span className="mt-1 block text-ink-3">{tr('Две буквы языка: uk, de, pl, es. Регион стоит после дефиса: pt-br.')}</span>
        </label>
      )}
      {kind === 'themes' && id && <p className="text-xs text-ink-3">{tr`Папка: ${id}`}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:text-ink">{tr('Отмена')}</button>
        <button type="submit" disabled={busy || !name.trim() || !id} className="rounded-md bg-ok/20 px-3 py-1.5 text-sm font-semibold text-ink hover:bg-ok/30 disabled:opacity-50">{tr('Создать')}</button>
      </div>
    </form>
  );
}

/** One installed theme or language: what it is, by whom, how complete, what is wrong, and a button to remove it. */
function AddonRow({ kind, a, inUse }: { kind: AddonKind; a: ThemeInfo | LanguageInfo; inUse: boolean }) {
  const remove = async () => {
    if (!window.confirm(tr`Удалить «${a.name}» из Skald? Skald удалит папку ${a.id} с диска.`)) return;
    try {
      await addonApi.remove(kind, a.id);
      if (kind === 'themes' && useTheme.getState().skin?.id === a.id) useTheme.getState().skinChanged(null);
      await useAddons.getState().refresh();
      if (kind === 'languages' && lang === a.id) location.reload();
    } catch (err) { fail(err); }
  };
  const lng = kind === 'languages' ? (a as LanguageInfo) : null;
  const meta = [
    kind === 'themes' ? tr('тема') : tr('перевод'),
    a.version && `v${a.version}`,
    a.authors.length ? a.authors.join(', ') : null,
    lng ? tr`переведено ${translatedPct(lng)} %` : null,
  ].filter(Boolean).join(' · ');
  return (
    <li className="rounded-lg border border-line bg-panel-2 px-3 py-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{a.name}{inUse && <span className="ml-2 text-xs font-normal text-ok">{tr('сейчас')}</span>}</div>
          <div className="text-xs text-ink-3">{meta}</div>
        </div>
        <button type="button" onClick={() => void remove()} className="shrink-0 rounded-md px-2 py-1 text-xs text-ink-3 hover:text-err">{tr('Удалить')}</button>
      </div>
      {a.problems.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-xs text-warn">
          {a.problems.map((p) => <li key={p}>{translate(p)}</li>)}
        </ul>
      )}
    </li>
  );
}

/**
 * «Свои темы и языки»: install from a .zip (what people share) or a folder, start one's own, see the folders.
 * Hidden when the app is older than the console (no add-ons there).
 */
export function AddonsSection() {
  const list = useAddonList();
  const skin = useTheme((s) => s.skin);
  const [busy, setBusy] = useState(false);
  const [making, setMaking] = useState<AddonKind | null>(null);
  const zip = useRef<HTMLInputElement>(null);
  const dir = useRef<HTMLInputElement>(null);
  if (!list) return null;

  const install = async (get: () => Promise<Prepared>) => {
    setBusy(true);
    try {
      const prep = await get();
      try {
        await addonApi.install(prep, false);
      } catch (err) {
        if ((err as { status?: number }).status !== 409) throw err;
        if (!window.confirm(tr`«${prep.name}» уже установлен. Заменить его этой версией?`)) return;
        await addonApi.install(prep, true);
      }
      await useAddons.getState().refresh();
      if (prep.kind === 'themes') {
        const s = await fetchSkin(prep.id);
        if (s && s !== 'offline' && !s.broken) {
          useTheme.getState().setSkin(s);
          say(tr`Тема «${s.name}» установлена и включена.`);
        } else say(tr`Skald установил тему «${prep.name}», но она имеет ошибки. Список ниже показывает их.`);
      } else say(tr`Skald установил перевод «${prep.name}». Выберите его в списке «Язык».`);
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const btn = 'rounded-md border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink hover:border-ink-3 disabled:opacity-50';
  const all: { kind: AddonKind; a: ThemeInfo | LanguageInfo }[] = [
    ...list.themes.map((a) => ({ kind: 'themes' as const, a })),
    ...list.languages.map((a) => ({ kind: 'languages' as const, a })),
  ];
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold">{tr('Свои темы и языки')}</h3>
      <p className="mb-2 text-xs text-ink-3">
        {tr('Здесь вы устанавливаете темы и переводы других мастеров: .zip или папку. Вы можете также создать свою тему или свой перевод. Пульт сразу показывает изменения в файлах.')}
        {' '}<DocLink kind="themes">{tr('Как сделать тему')}</DocLink>{' · '}<DocLink kind="languages">{tr('Как перевести Skald')}</DocLink>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => zip.current?.click()} className={btn}>{tr('Установить из .zip…')}</button>
        <button type="button" disabled={busy} onClick={() => dir.current?.click()} className={btn}>{tr('Установить из папки…')}</button>
        <button type="button" disabled={busy} onClick={() => setMaking('themes')} className={btn}>{tr('Создать тему')}</button>
        <button type="button" disabled={busy} onClick={() => setMaking('languages')} className={btn}>{tr('Создать перевод')}</button>
      </div>
      <input ref={zip} type="file" accept=".zip,application/zip" hidden onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) void install(async () => prepare(await unzip(await f.arrayBuffer()), f.name));
      }} />
      <input ref={(el) => { dir.current = el; el?.setAttribute('webkitdirectory', ''); }} type="file" hidden onChange={(e) => {
        const files = e.target.files;
        if (files?.length) void install(async () => prepare(await readPicked(files), ''));
        e.target.value = '';
      }} />
      {making && <CreateForm key={making} kind={making} onDone={() => setMaking(null)} />}
      {all.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {all.map(({ kind, a }) => <AddonRow key={`${kind}/${a.id}`} kind={kind} a={a} inUse={kind === 'themes' ? skin?.id === a.id : lang === a.id} />)}
        </ul>
      )}
      <div className="mt-3 space-y-1.5 text-xs text-ink-3">
        {(['themes', 'languages'] as const).map((k) => (
          <div key={k} className="flex items-center gap-2">
            <span className="shrink-0">{k === 'themes' ? tr('Папка тем:') : tr('Папка языков:')}</span>
            <span className="min-w-0 flex-1"><FolderPath path={list.dirs[k]} /></span>
            {desktop?.openFolder && <button type="button" onClick={() => void desktop!.openFolder!(k)} className="shrink-0 underline underline-offset-2 hover:text-ink">{tr('Открыть')}</button>}
          </div>
        ))}
        <p>{tr`Установлено тем: ${list.themes.length}, переводов: ${list.languages.length}.`}</p>
      </div>
    </section>
  );
}
