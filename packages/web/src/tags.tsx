// Tags on the console: laid out by their categories, chosen in a filter (wanted, unwanted, all of them or any), and
// given to tracks, from the right-click menu or in a window. The window that sorts the tags is TagManager.tsx.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { create } from 'zustand';
import { hasTagRules, tagRulesLabel, tagsFit, type Tag, type TagCategory, type TagMatch, type TagRules } from '@skald/shared';
import { api } from './api.ts';
import { onDark } from './color.ts';
import { Dialog } from './Dialog.tsx';
import { leadingEmoji, plainName } from './emojiName.ts';
import { useStore } from './store.ts';
import { Icon, tagStyle } from './ui.tsx';
import { usePref } from './util.ts';
import { plural, tr } from './i18n.ts';

const NEUTRAL = '#a9b3be';
const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
export const NO_CATEGORY = tr('Без категории');

export interface TagGroup { category: TagCategory | null; tags: Tag[] }

/** By the words, not by the emoji in front of them. */
export const byName = (a: { name: string }, b: { name: string }) => plainName(a.name).localeCompare(plainName(b.name), 'ru', { numeric: true });

/** Tags by category, in the user's order; the ones without a category last. Empty categories are left out. */
export function groupTags(tags: readonly Tag[], categories: readonly TagCategory[]): TagGroup[] {
  const known = new Set(categories.map((c) => c.id));
  const of = (id: number | null) => tags.filter((t) => (t.categoryId !== null && known.has(t.categoryId) ? t.categoryId : null) === id).sort(byName);
  return [...categories.map((category) => ({ category, tags: of(category.id) })), { category: null, tags: of(null) }].filter((g) => g.tags.length);
}

const useTagGroups = (find = '') => {
  const tags = useStore((s) => s.tags);
  const categories = useStore((s) => s.tagCategories);
  const needle = plainName(find);
  return useMemo(() => groupTags(find.trim() ? tags.filter((t) => plainName(t.name).includes(needle) || t.name.includes(find.trim())) : tags, categories), [tags, categories, find, needle]);
};

/** Add tags (new or existing) to tracks, or take them off. Errors go to the toast. */
export async function tagTracks(ids: string[], change: { add?: string[]; remove?: string[] }) {
  try {
    await api.batch({ ids, addTags: change.add, removeTags: change.remove });
  } catch (e) {
    fail(e);
  }
}

// ---------------------------------------------------------------- the filter

/** `bare`: only tracks without any tag (to see what is still to be sorted); the rules then wait. */
export interface TagFilterValue extends TagRules { bare?: boolean }

export const tagFilterOn = (f: TagFilterValue) => !!f.bare || hasTagRules(f);
/** Nothing found by several wanted tags at once: one of them would do. */
export const looserHint = (f: TagFilterValue) => (!f.bare && f.tags.length > 1 && f.match !== 'any' ? tr('Нет трека, у которого есть все эти теги. Выберите «Мягко», чтобы искать хотя бы один тег.') : null);
export const passesTags = (has: readonly string[], f: TagFilterValue) => (f.bare ? !has.length : tagsFit(has, f));
export const tagFilterLabel = (f: TagFilterValue) => (f.bare ? tr('без тегов') : tagRulesLabel(f));

/** A filter kept by a list; a tag that was deleted or renamed stops filtering. */
export function useTagFilter() {
  const tags = useStore((s) => s.tags);
  const [value, set] = useState<TagFilterValue>({ tags: [] });
  useEffect(() => {
    const here = new Set(tags.map((t) => t.name));
    set((f) => {
      const all = [...f.tags, ...(f.not ?? [])];
      return all.every((n) => here.has(n)) ? f : { ...f, tags: f.tags.filter((n) => here.has(n)), not: f.not?.filter((n) => here.has(n)) };
    });
  }, [tags]);
  return [value, set] as const;
}

type Mark = 'in' | 'out' | null;
const markOf = (f: TagRules, name: string): Mark => (f.tags.includes(name) ? 'in' : f.not?.includes(name) ? 'out' : null);

function withMark(f: TagFilterValue, name: string, mark: Mark): TagFilterValue {
  const tags = f.tags.filter((n) => n !== name);
  const not = (f.not ?? []).filter((n) => n !== name);
  if (mark === 'in') tags.push(name);
  if (mark === 'out') not.push(name);
  return { tags, ...(not.length && { not }), ...(f.match && { match: f.match }) };
}

const CHIP = 'inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors';
/** Dashed and without a fill, so that it is not taken for a wanted tag of a red category. */
const OUT: CSSProperties = { borderStyle: 'dashed', borderColor: 'color-mix(in srgb, var(--color-err) 80%, transparent)' };

function MarkIcon({ mark }: { mark: 'in' | 'out' }) {
  return mark === 'in' ? <Icon name="check" className="size-3 shrink-0" /> : <span aria-hidden="true" className="shrink-0 text-sm font-bold leading-none text-err">−</span>;
}

/** Click: wanted, unwanted, off. Right click: unwanted at once. */
function FilterChip({ tag, color, mark, onMark }: { tag: Tag; color?: string; mark: Mark; onMark: (m: Mark) => void }) {
  const next: Mark = mark === null ? 'in' : mark === 'in' ? 'out' : null;
  const title = mark === 'in' ? tr('Тег нужен. Нажмите ещё раз, чтобы он стал не нужен') : mark === 'out' ? tr('Тег не нужен. Нажмите ещё раз, чтобы убрать отметку') : tr('Нажмите, если тег нужен. Нажмите правой кнопкой мыши, если тег не нужен');
  return (
    <button type="button" onClick={() => onMark(next)} title={title} aria-pressed={mark === 'in' ? true : mark === 'out' ? 'mixed' : false}
      aria-label={mark === 'in' ? tr`${tag.name}: нужен` : mark === 'out' ? tr`${tag.name}: не нужен` : tag.name}
      onContextMenu={(e) => { e.preventDefault(); onMark(mark === 'out' ? null : 'out'); }}
      style={mark === 'in' ? tagStyle(color ?? NEUTRAL) : mark === 'out' ? OUT : undefined}
      className={`${CHIP} ${mark === 'in' ? 'text-ink' : mark === 'out' ? 'text-ink-2' : 'border-line text-ink-2 hover:border-ink-3 hover:text-ink'}`}>
      {mark ? <MarkIcon mark={mark} /> : color && <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />}
      <span className={`truncate ${mark === 'out' ? 'line-through decoration-err/70' : ''}`}>{tag.name}</span>
      <span className="shrink-0 opacity-60">{tag.count}</span>
    </button>
  );
}

const FOLDED = 'skald.tags.folded';
/** So many tags can lie open without pushing the tracks away. */
const FEW = 12;

/** Categories one under another, each with its tags; a click on a name folds it (kept on this device). */
function Palette({ groups, open, render }: { groups: TagGroup[]; /** Search: folded categories open. */ open: boolean; render: (t: Tag) => ReactNode }) {
  const [folded, setFolded] = usePref<string>(FOLDED, '');
  const set = new Set(folded.split(',').filter(Boolean));
  const flat = groups.length === 1 && !groups[0]!.category;
  if (flat) return <div className="flex flex-wrap gap-1.5">{groups[0]!.tags.map(render)}</div>;
  return (
    <div className="space-y-2.5">
      {groups.map(({ category, tags }) => {
        const id = String(category?.id ?? 0);
        const shut = !open && set.has(id);
        const toggle = () => { if (set.has(id)) set.delete(id); else set.add(id); setFolded([...set].join(',')); };
        return (
          <div key={id}>
            <button type="button" aria-expanded={!shut} onClick={toggle} className="mb-1 flex max-w-full items-center gap-1.5 text-xs font-semibold text-ink-3 hover:text-ink">
              <Icon name="back" className={`size-3 shrink-0 transition-transform ${shut ? 'rotate-180' : '-rotate-90'}`} />
              {category?.color && <span className="size-2 shrink-0 rounded-full" style={{ background: onDark(category.color) }} />}
              <span className="truncate">{category?.name ?? NO_CATEGORY}</span>
              {shut && <span className="shrink-0 font-normal opacity-70">{tags.length}</span>}
            </button>
            {!shut && <div className="flex flex-wrap gap-1.5">{tags.map(render)}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function FindTag({ value, onChange, onEnter, placeholder = tr('Найти тег…'), autoFocus = false }: { value: string; onChange: (v: string) => void; onEnter?: () => void; placeholder?: string; autoFocus?: boolean }) {
  return (
    <label className="flex h-8 min-w-0 items-center gap-1.5 rounded-md border border-line bg-bg px-2 text-ink-3 focus-within:border-ink-3">
      <Icon name="search" className="size-3.5 shrink-0" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={60} data-autofocus={autoFocus || undefined}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); }
          if (e.key === 'Escape' && value) { e.stopPropagation(); onChange(''); } else if (e.key !== 'Escape') e.stopPropagation();
        }}
        className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
      {value && <button type="button" onClick={() => onChange('')} aria-label={tr('Очистить поиск')} className="shrink-0 hover:text-ink"><Icon name="close" className="size-3" /></button>}
    </label>
  );
}

function MatchSwitch({ value, onChange }: { value: TagMatch; onChange: (m: TagMatch) => void }) {
  const options: [TagMatch, string, string][] = [
    ['all', tr('Строго'), tr('Строго: у трека есть все нужные теги')],
    ['any', tr('Мягко'), tr('Мягко: хватит одного из нужных тегов')],
  ];
  return (
    <div className="flex shrink-0 rounded-full border border-line p-0.5" role="radiogroup" aria-label={tr('Как искать по нужным тегам')}>
      {options.map(([v, label, title]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} title={title} onClick={() => onChange(v)}
          className={`rounded-full px-2.5 py-0.5 text-xs ${value === v ? 'bg-panel-2 text-ink ring-1 ring-ink-3' : 'text-ink-3 hover:text-ink'}`}>{label}</button>
      ))}
    </div>
  );
}

/**
 * Choosing by tags: the button that opens the tags, the chosen ones, strict or loose. `fixed` (the pad editor) has the
 * tags always open and no "without tags"; `prefKey` remembers whether they are open.
 */
export function TagFilter({ value, onChange, prefKey = 'skald.tags.open', startOpen = false, fixed = false, lead }: {
  value: TagFilterValue; onChange: (v: TagFilterValue) => void; prefKey?: string; startOpen?: boolean; fixed?: boolean;
  /** Filters of the list that stand in the same row, before this one. */
  lead?: ReactNode;
}) {
  const tags = useStore((s) => s.tags);
  const colors = useStore((s) => s.tagColors);
  const [openPref, setOpen] = usePref<'1' | '0' | ''>(prefKey, '');
  const [find, setFind] = useState('');
  const groups = useTagGroups(find);
  // Until the user opens or closes it: a few tags lie open where there is room, many wait behind the button.
  const open = fixed || (openPref ? openPref === '1' : startOpen && tags.length <= FEW);
  const known = useMemo(() => new Set(tags.map((t) => t.name)), [tags]);
  const on = tagFilterOn(value);
  const mark = (name: string, m: Mark) => onChange(withMark(value, name, m));
  if (!tags.length && !on) return fixed ? <p className="text-[13px] text-ink-3">{tr('Тегов нет. Создайте их в библиотеке («Теги»).')}</p>
    : lead ? <div className="flex min-w-0 flex-wrap items-center gap-1.5">{lead}</div> : null;

  const chosen = (name: string, m: 'in' | 'out') => {
    const gone = !known.has(name);
    return (
      <button key={m + name} type="button" onClick={() => mark(name, null)} title={gone ? tr('Такого тега больше нет. Нажмите, чтобы убрать') : tr('Убрать из фильтра')}
        aria-label={tr`Убрать из фильтра: ${name}`} style={m === 'in' ? tagStyle(colors.get(name) ?? NEUTRAL) : OUT} className={`${CHIP} ${gone ? 'border-dashed text-warn' : m === 'in' ? 'text-ink' : 'text-ink-2'}`}>
        <MarkIcon mark={m} /><span className={`truncate ${m === 'out' ? 'line-through decoration-err/70' : ''}`}>{name}</span><Icon name="close" className="size-2.5 shrink-0 opacity-60" />
      </button>
    );
  };
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {lead}
        {!fixed && (
          <button type="button" aria-expanded={open} onClick={() => setOpen(open ? '0' : '1')} title={tr('Отобрать треки по тегам')}
            className={`${CHIP} ${open || on ? 'border-ink-3 bg-panel-2 text-ink' : 'border-line text-ink-3 hover:text-ink-2'}`}>
            <Icon name="tag" className="size-3" />{tr('По тегам')}<Icon name="back" className={`size-3 transition-transform ${open ? 'rotate-90' : '-rotate-90'}`} />
          </button>
        )}
        {(fixed || value.tags.length > 1 || (open && !value.bare)) && <MatchSwitch value={value.match ?? 'all'} onChange={(match) => onChange({ ...value, match })} />}
        {!fixed && (open || value.bare) && (
          <button type="button" aria-pressed={!!value.bare} onClick={() => onChange(value.bare ? { tags: [] } : { tags: [], bare: true })} title={tr('Только треки, у которых нет ни одного тега')}
            className={`${CHIP} ${value.bare ? 'border-ink-3 bg-panel-2 text-ink' : 'border-dashed border-line text-ink-3 hover:text-ink-2'}`}>{tr('Без тегов')}</button>
        )}
        {value.tags.map((n) => chosen(n, 'in'))}
        {(value.not ?? []).map((n) => chosen(n, 'out'))}
        {on && !fixed && <button type="button" onClick={() => onChange({ tags: [], ...(value.match && { match: value.match }) })} className="px-1.5 text-xs text-ink-3 underline-offset-2 hover:underline">{tr('сбросить')}</button>}
      </div>
      {open && (
        <div className={`space-y-2.5 overflow-y-auto rounded-lg border border-line bg-panel/60 p-2.5 ${fixed ? 'max-h-[min(24rem,50vh)]' : 'max-h-[min(20rem,40vh)]'}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {tags.length > 8 && <div className="w-44 max-w-full"><FindTag value={find} onChange={setFind} /></div>}
            <p className="min-w-40 flex-1 text-xs leading-snug text-ink-3">{tr('Первое нажатие: тег нужен. Второе: тег не нужен. Третье: отметки нет.')}</p>
          </div>
          {groups.length ? <Palette groups={groups} open={!!find.trim()} render={(t) => <FilterChip key={t.id} tag={t} color={colors.get(t.name)} mark={value.bare ? null : markOf(value, t.name)} onMark={(m) => mark(t.name, m)} />} />
            : <p className="text-xs text-ink-3">{tr('Такого тега нет.')}</p>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- giving tags to tracks

type Have = 'all' | 'some' | 'none';

/** Which of these tracks have each tag, and what a click on it does. */
function useTagging(ids: readonly string[]) {
  const tracks = useStore((s) => s.tracks);
  const counts = useMemo(() => {
    const set = new Set(ids);
    const m = new Map<string, number>();
    for (const t of tracks) if (set.has(t.id)) for (const n of t.tags) m.set(n, (m.get(n) ?? 0) + 1);
    return m;
  }, [tracks, ids]);
  const have = (name: string): Have => { const n = counts.get(name) ?? 0; return !n ? 'none' : n >= ids.length ? 'all' : 'some'; };
  return {
    have,
    toggle: (name: string) => void tagTracks([...ids], have(name) === 'all' ? { remove: [name] } : { add: [name] }),
    /** A new tag straight into a category, and onto the tracks. */
    create: (name: string, categoryId: number | null) => void api.createTag(name, categoryId).then(() => tagTracks([...ids], { add: [name] })).catch(fail),
  };
}

/** The tag these words name exactly (case and emoji aside). */
const exact = (tags: readonly Tag[], text: string) => tags.find((t) => t.name === text.trim()) ?? tags.find((t) => plainName(t.name) === plainName(text));

/** The tag Enter takes for these words: the exact one, or the first that begins with them. None: a new one is made. */
const enterTag = (tags: readonly Tag[], groups: readonly TagGroup[], text: string) => {
  const needle = plainName(text);
  return exact(tags, text) ?? groups.flatMap((g) => g.tags).find((t) => plainName(t.name).startsWith(needle));
};

function Tick({ have }: { have: Have }) {
  return (
    <span aria-hidden="true" className={`grid size-4 shrink-0 place-items-center rounded border ${have === 'none' ? 'border-ink-3' : have === 'all' ? 'border-ok bg-ok text-bg' : 'border-ok text-ok'}`}>
      {have === 'all' ? <Icon name="check" className="size-3" /> : have === 'some' ? <span className="h-0.5 w-2 rounded bg-current" /> : null}
    </span>
  );
}
const checked = (h: Have) => (h === 'all' ? true : h === 'some' ? 'mixed' : false);

/**
 * Tags in the right-click menu: a field that finds a tag or makes a new one, and the categories, one of them open. The
 * one left open is open the next time, so a run of tracks gets the tags of one category with two clicks each.
 */
export function TagMenu({ ids }: { ids: string[] }) {
  const tags = useStore((s) => s.tags);
  const colors = useStore((s) => s.tagColors);
  const [find, setFind] = useState('');
  const [openId, setOpenId] = usePref<string>('skald.tags.menu', '');
  const groups = useTagGroups(find);
  const { have, toggle, create } = useTagging(ids);
  const text = find.trim();
  const flat = !!text || (groups.length === 1 && !groups[0]!.category);
  const known = text ? exact(tags, text) : undefined;
  const target = groups.length && !text ? groups.find((g) => String(g.category?.id ?? 0) === openId)?.category ?? null : null;
  // A new tag goes to the category that is open in the menu.
  const categories = useStore((s) => s.tagCategories);
  const into = target ?? categories.find((c) => String(c.id) === openId) ?? null;
  const make = () => { create(text, into?.id ?? null); setFind(''); };
  const first = text ? enterTag(tags, groups, text) : undefined;
  const enter = () => {
    if (!text) return;
    if (first) { toggle(first.name); setFind(''); } else make();
  };
  const row = (t: Tag, indent: boolean) => {
    const h = have(t.name);
    return (
      <button key={t.id} type="button" role="menuitemcheckbox" aria-checked={checked(h)} onClick={() => toggle(t.name)}
        className={`flex w-full items-center gap-2 py-1 pr-3 text-left text-sm hover:bg-panel-2 hover:text-ink ${t === first ? 'bg-panel-2 text-ink' : 'text-ink-2'} ${indent ? 'pl-7' : 'pl-3'}`}>
        <Tick have={h} />
        {colors.get(t.name) && <span className="size-1.5 shrink-0 rounded-full" style={{ background: colors.get(t.name) }} />}
        <span className="min-w-0 flex-1 truncate">{t.name}</span>
      </button>
    );
  };
  return (
    <div>
      <div className="px-2 py-1"><FindTag value={find} onChange={setFind} onEnter={enter} placeholder={tr('Найти или создать тег…')} /></div>
      <div className={flat ? 'max-h-64 overflow-y-auto' : ''}>
        {flat ? groups.flatMap((g) => g.tags).map((t) => row(t, false)) : groups.map(({ category, tags: list }) => {
          const id = String(category?.id ?? 0);
          const open = openId === id;
          const has = list.filter((t) => have(t.name) !== 'none').map((t) => leadingEmoji(t.name) || t.name);
          return (
            <div key={id}>
              <button type="button" role="menuitem" aria-expanded={open}
                onClick={(e) => {
                  const section = e.currentTarget.parentElement!;
                  setOpenId(open ? '' : id);
                  // Its tags may unfold below the menu's edge.
                  if (!open) requestAnimationFrame(() => section.scrollIntoView({ block: 'nearest' }));
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-ink-2 hover:bg-panel-2 hover:text-ink">
                <Icon name="back" className={`size-3 shrink-0 transition-transform ${open ? '-rotate-90' : 'rotate-180'}`} />
                {category?.color && <span className="size-2 shrink-0 rounded-full" style={{ background: onDark(category.color) }} />}
                <span className="min-w-0 shrink-0 truncate">{category?.name ?? NO_CATEGORY}</span>
                {!open && has.length > 0 && <span className="min-w-0 flex-1 truncate text-right text-xs text-ok">{has.join(', ')}</span>}
              </button>
              {open && list.map((t) => row(t, true))}
            </div>
          );
        })}
        {text && !known && (
          <button type="button" role="menuitem" onClick={make} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-ink-2 hover:bg-panel-2 hover:text-ink">
            <Icon name="plus" className="size-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{into ? tr`Создать «${text}» · ${into.name}` : tr`Создать «${text}»`}</span>
          </button>
        )}
      </div>
    </div>
  );
}

const usePicker = create<{ ids: string[] | null }>(() => ({ ids: null }));
/** The window with every tag, to give them to these tracks. */
export const openTagPicker = (ids: string[]) => usePicker.setState({ ids });

export function TagPickerHost() {
  const ids = usePicker((s) => s.ids);
  return ids ? <TagPicker ids={ids} onClose={() => usePicker.setState({ ids: null })} /> : null;
}

function TagPicker({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const tags = useStore((s) => s.tags);
  const colors = useStore((s) => s.tagColors);
  const categories = useStore((s) => s.tagCategories);
  const title = useStore((s) => (ids.length === 1 ? s.tracks.find((t) => t.id === ids[0])?.title : undefined));
  const [find, setFind] = useState('');
  const [into, setInto] = useState('');
  const groups = useTagGroups(find);
  const { have, toggle, create } = useTagging(ids);
  const text = find.trim();
  const known = text ? exact(tags, text) : undefined;
  const make = () => { create(text, into ? Number(into) : null); setFind(''); };
  const first = text ? enterTag(tags, groups, text) : undefined;
  const enter = () => {
    if (!text) return;
    if (first) { toggle(first.name); setFind(''); } else make();
  };
  return (
    <Dialog onClose={onClose} labelledBy="tagpick-title" panelClass="flex h-[min(680px,100%)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 id="tagpick-title" className="min-w-0 truncate text-base font-semibold text-ink">{tr('Теги')} · {title ?? `${ids.length} ${plural(ids.length, 'трек|трека|треков')}`}</h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
      </div>
      <div className="space-y-2 px-4 py-3">
        <FindTag value={find} onChange={setFind} onEnter={enter} placeholder={tr('Найти или создать тег…')} autoFocus />
        {text && !known && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button type="button" onClick={make} className="inline-flex h-8 min-w-0 items-center gap-1.5 rounded-md border border-line bg-panel-2 px-3 text-ink-2 hover:text-ink"><Icon name="plus" className="size-3.5 shrink-0" /><span className="truncate">{tr`Создать «${text}»`}</span></button>
            {categories.length > 0 && (
              <select value={into} onChange={(e) => setInto(e.target.value)} aria-label={tr('Категория нового тега')} className="h-8 min-w-0 rounded-md border border-line bg-bg px-2 text-ink">
                <option value="">{NO_CATEGORY}</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-4 py-3">
        {groups.length > 0 && <Palette groups={groups} open={!!text} render={(t) => {
          const h = have(t.name);
          const color = colors.get(t.name);
          return (
            <button key={t.id} type="button" role="checkbox" aria-checked={checked(h)} onClick={() => toggle(t.name)} style={h === 'none' ? undefined : tagStyle(color ?? NEUTRAL)}
              title={h === 'some' ? tr('Этот тег имеют не все выбранные треки. Нажмите, чтобы дать его всем') : undefined}
              className={`${CHIP} py-1.5 text-sm ${t === first ? 'ring-2 ring-ink-3' : ''} ${h === 'none' ? 'border-line text-ink-2 hover:border-ink-3 hover:text-ink' : h === 'some' ? 'border-dashed text-ink' : 'text-ink'}`}>
              {h === 'all' ? <Icon name="check" className="size-3 shrink-0" /> : h === 'some' ? <span className="h-0.5 w-2 shrink-0 rounded bg-current" /> : color && <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />}
              <span className="truncate">{t.name}</span>
            </button>
          );
        }} />}
        {!tags.length && !text && <p className="text-sm text-ink-3">{tr('Тегов нет. Впишите первый тег в поле выше.')}</p>}
      </div>
      <div className="flex justify-end border-t border-line px-4 py-3">
        <button type="button" onClick={onClose} className="h-9 rounded-lg bg-ink px-5 text-sm font-semibold text-bg">{tr('Готово')}</button>
      </div>
    </Dialog>
  );
}
