// The window "Теги": tags sorted into the user's categories; names (with emoji), colours, order, deleting.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Tag, TagCategory } from '@skald/shared';
import { api } from './api.ts';
import { ColorButton } from './ColorPicker.tsx';
import { Dialog } from './Dialog.tsx';
import { EmojiButton } from './emoji.tsx';
import { plainName } from './emojiName.ts';
import { useStore } from './store.ts';
import { byName, FindTag, NO_CATEGORY } from './tags.tsx';
import { Icon } from './ui.tsx';
import { usePref } from './util.ts';
import { plural, tr } from './i18n.ts';

const NAME_MAX = 60;
const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });
const input = 'h-9 min-w-0 rounded-md border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-ink-3';
const small = 'grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-panel-2 hover:text-ink disabled:opacity-25';

/** A name to edit in place: Enter or leaving the field saves it, an emoji from the list at once. */
function NameField({ name, label, onSave, className = '' }: { name: string; label: string; onSave: (name: string) => Promise<unknown>; className?: string }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const save = (value: string) => {
    const v = value.trim();
    if (!v || v === name) return setText(name);
    setText(v);
    onSave(v).catch((e) => { setText(name); fail(e); });
  };
  return (
    <span className="flex min-w-0 flex-1 basis-44 items-center gap-1">
      <EmojiButton name={text} max={NAME_MAX} onName={save} />
      <input value={text} maxLength={NAME_MAX} aria-label={label} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={() => save(text)}
        className={`h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-sm text-ink outline-none hover:border-line focus:border-ink-3 ${className}`} />
    </span>
  );
}

function CategorySelect({ value, onChange, label, className = '' }: { value: number | null; onChange: (id: number | null) => void; label: string; className?: string }) {
  const categories = useStore((s) => s.tagCategories);
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} aria-label={label} title={label}
      className={`min-w-0 rounded-md border border-line bg-bg px-2 text-ink-2 ${className}`}>
      <option value="">{NO_CATEGORY}</option>
      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}

function TagRow({ t, category }: { t: Tag; category: TagCategory | null }) {
  const pads = useStore((s) => s.board?.pads.filter((p) => p.type === 'tag_pool' && p.config.tags.includes(t.name)).length ?? 0);
  const remove = () => {
    const inPads = pads ? ` ${tr`Этот тег используют пэды (${pads}). Выберите в них другой тег.`}` : '';
    if (window.confirm(tr`Удалить тег «${t.name}»? Skald снимет его с ${`${t.count} ${plural(t.count, 'трека|треков|треков')}`}. Треки останутся.` + inPads)) api.deleteTag(t.id).catch(fail);
  };
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1">
      <ColorButton value={t.color} inherited={category?.color} none={category ? tr('Как у категории') : tr('Без цвета')} label={tr`Цвет тега «${t.name}»`} onChange={(color) => void api.updateTag(t.id, { color }).catch(fail)} className="size-5" />
      <NameField name={t.name} label={tr`Имя тега ${t.name}`} onSave={(name) => api.updateTag(t.id, { name })} />
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <span className="text-xs tabular-nums text-ink-3" title={tr('Треков с этим тегом')}>{t.count}</span>
        <CategorySelect value={t.categoryId} label={tr`Категория тега «${t.name}»`} onChange={(categoryId) => void api.updateTag(t.id, { categoryId }).catch(fail)} className="h-8 w-36 text-xs" />
        <button type="button" onClick={remove} aria-label={tr`Удалить тег «${t.name}»`} title={tr('Удалить тег')} className={`${small} hover:text-err`}><Icon name="close" className="size-3.5" /></button>
      </span>
    </li>
  );
}

export function TagManager({ onClose }: { onClose: () => void }) {
  const tags = useStore((s) => s.tags);
  const categories = useStore((s) => s.tagCategories);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string | null>(null);
  const [into, setInto] = useState<number | null>(null);
  const [category, setCategory] = useState('');
  const [find, setFind] = useState('');
  const [foldedPref, setFolded] = usePref<string>('skald.tags.manager', '');
  const folded = new Set(foldedPref.split(',').filter(Boolean));
  const nameField = useRef<HTMLInputElement>(null);
  const categoryField = useRef<HTMLInputElement>(null);

  // The category new tags go to may have been deleted.
  const target = categories.find((c) => c.id === into) ?? null;
  const create = () => {
    const n = name.trim();
    if (n) api.createTag(n, target?.id ?? null, color).then(() => { setName(''); nameField.current?.focus(); }).catch(fail);
  };
  const createCategory = () => {
    const n = category.trim();
    if (n) api.createCategory(n).then((list) => { setCategory(''); setInto(list.find((c) => c.name === n)?.id ?? into); }).catch(fail);
  };
  const move = (i: number, by: -1 | 1) => {
    const ids = categories.map((c) => c.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    api.orderCategories(ids).catch(fail);
  };
  const removeCategory = (c: TagCategory, count: number) => {
    if (!count || window.confirm(tr`Удалить категорию «${c.name}»? Её теги (${count}) останутся без категории.`)) api.deleteCategory(c.id).catch(fail);
  };

  const searching = !!find.trim();
  const sections = useMemo(() => {
    const needle = plainName(find);
    const hit = tags.filter((t) => !searching || plainName(t.name).includes(needle)).sort(byName);
    const known = new Set(categories.map((c) => c.id));
    const rows: { category: TagCategory | null; tags: Tag[] }[] = categories.map((c) => ({ category: c, tags: hit.filter((t) => t.categoryId === c.id) }));
    rows.push({ category: null, tags: hit.filter((t) => t.categoryId === null || !known.has(t.categoryId)) });
    // Empty categories show too (they are to be filled), but not among what a search found.
    return rows.filter((r) => r.tags.length || (r.category && !searching));
  }, [tags, categories, find, searching]);

  return (
    <Dialog onClose={onClose} dirty={!!name.trim() || !!category.trim()} labelledBy="tags-title" panelClass="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="tags-title" className="text-base font-semibold text-ink">{tr('Теги')}</h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
      </div>
      <div className="space-y-2.5 border-b border-line px-4 py-3">
        <p className="text-xs leading-snug text-ink-3">{tr('Разложите теги по категориям. Примеры: «Сцена», «Настроение», «Звучание». Фильтр и меню трека показывают категории как группы. Тег без своего цвета берёт цвет категории.')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex min-w-0 flex-1 basis-56 items-center gap-2">
            <EmojiButton name={name} max={NAME_MAX} onName={(n) => { setName(n); requestAnimationFrame(() => nameField.current?.focus()); }} className="size-9" />
            <input ref={nameField} value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} placeholder={tr('Новый тег')} aria-label={tr('Имя нового тега')} className={`${input} flex-1`} />
            <ColorButton value={color} inherited={target?.color} none={target ? tr('Как у категории') : tr('Без цвета')} label={tr('Цвет нового тега')} onChange={setColor} />
          </span>
          {categories.length > 0 && <CategorySelect value={target?.id ?? null} label={tr('Категория нового тега')} onChange={setInto} className="h-9 w-40 text-sm" />}
          <button type="button" onClick={create} disabled={!name.trim()} className="h-9 rounded-md bg-ink px-3 text-sm font-semibold text-bg disabled:opacity-40">{tr('Создать тег')}</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex min-w-0 flex-1 basis-56 items-center gap-2">
            <EmojiButton name={category} max={NAME_MAX} onName={(n) => { setCategory(n); requestAnimationFrame(() => categoryField.current?.focus()); }} className="size-9" />
            <input ref={categoryField} value={category} maxLength={NAME_MAX} onChange={(e) => setCategory(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && createCategory()} placeholder={tr('Новая категория')} aria-label={tr('Название новой категории')} className={`${input} flex-1`} />
          </span>
          <button type="button" onClick={createCategory} disabled={!category.trim()} className="h-9 rounded-md border border-line bg-panel-2 px-3 text-sm text-ink-2 hover:text-ink disabled:opacity-40">{tr('Создать категорию')}</button>
        </div>
        {tags.length > 8 && <FindTag value={find} onChange={setFind} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {sections.map(({ category: c, tags: list }) => {
          const id = String(c?.id ?? 0);
          const shut = !searching && folded.has(id);
          const i = c ? categories.indexOf(c) : -1;
          const fold = () => { if (folded.has(id)) folded.delete(id); else folded.add(id); setFolded([...folded].join(',')); };
          return (
            <section key={id} className="border-b border-line pb-1.5 last:border-b-0" aria-label={c?.name ?? NO_CATEGORY}>
              <div className="flex min-w-0 items-center gap-1 px-2 pt-1.5">
                <button type="button" onClick={fold} aria-expanded={!shut} aria-label={shut ? tr('Развернуть') : tr('Свернуть')} className={small}>
                  <Icon name="back" className={`size-3.5 transition-transform ${shut ? 'rotate-180' : '-rotate-90'}`} />
                </button>
                {c ? (
                  <>
                    <ColorButton value={c.color} none={tr('Без цвета')} label={tr`Цвет категории «${c.name}»`} onChange={(v) => void api.updateCategory(c.id, { color: v }).catch(fail)} className="mr-1 size-5" />
                    <NameField name={c.name} label={tr`Название категории ${c.name}`} onSave={(n) => api.updateCategory(c.id, { name: n })} className="font-semibold" />
                    <span className="shrink-0 px-1 text-xs tabular-nums text-ink-3" title={tr('Тегов в категории')}>{list.length}</span>
                    <button type="button" onClick={() => { setInto(c.id); nameField.current?.focus(); }} aria-label={tr`Новый тег в «${c.name}»`} title={tr('Новый тег в эту категорию')} className={small}><Icon name="plus" className="size-4" /></button>
                    {categories.length > 1 && !searching && (
                      <>
                        <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={tr`Выше: ${c.name}`} title={tr('Выше')} className={small}><Icon name="back" className="size-3.5 rotate-90" /></button>
                        <button type="button" disabled={i === categories.length - 1} onClick={() => move(i, 1)} aria-label={tr`Ниже: ${c.name}`} title={tr('Ниже')} className={small}><Icon name="back" className="size-3.5 -rotate-90" /></button>
                      </>
                    )}
                    <button type="button" onClick={() => removeCategory(c, tags.filter((t) => t.categoryId === c.id).length)} aria-label={tr`Удалить категорию «${c.name}»`} title={tr('Удалить категорию. Теги останутся')} className={`${small} hover:text-err`}><Icon name="close" className="size-3.5" /></button>
                  </>
                ) : (
                  <h3 className="flex-1 px-1 text-sm font-semibold text-ink-3">{NO_CATEGORY} <span className="font-normal">· {list.length}</span></h3>
                )}
              </div>
              {!shut && (list.length
                ? <ul className="pl-7">{list.map((t) => <TagRow key={t.id} t={t} category={c} />)}</ul>
                : <p className="px-12 py-1 text-xs text-ink-3">{tr('Категория пуста. Создайте тег здесь. Вы можете также выбрать эту категорию у готового тега.')}</p>)}
            </section>
          );
        })}
        {!sections.length && <p className="px-4 py-4 text-sm text-ink-3">{searching ? tr('Такого тега нет.') : tr('Тегов пока нет.')}</p>}
      </div>
    </Dialog>
  );
}
