// The user guide inside the console: contents on the left, the chosen section on the right.
import { useMemo, useRef, useState } from 'react';
import { parseGuide } from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { lang, tr } from './i18n.ts';

// The guide in the console's language only (each is a file of its own).
const SECTIONS = parseGuide(lang === 'ru' ? (await import('../../shared/guide/ru.md?raw')).default : (await import('../../shared/guide/en.md?raw')).default);
/** The hotkeys section: the "?" key opens the guide right there. */
export const KEYS_SECTION = SECTIONS.find((s) => /клавиш|shortcut/i.test(s.title))?.id ?? SECTIONS[0]?.id ?? '';
/** Foundry opened by http:// from a server: what the browser blocks and how to let it through. */
export const HTTP_SECTION = SECTIONS.find((s) => s.title.includes('http://'))?.id;

export function Guide({ onClose, start }: { onClose: () => void; start?: string }) {
  const [id, setId] = useState(start && SECTIONS.some((s) => s.id === start) ? start : SECTIONS[0]?.id);
  const body = useRef<HTMLDivElement>(null);
  const section = useMemo(() => SECTIONS.find((s) => s.id === id) ?? SECTIONS[0], [id]);
  const index = SECTIONS.findIndex((s) => s.id === section?.id);
  const go = (next: string) => { setId(next); body.current?.scrollTo({ top: 0 }); };
  return (
    <Dialog onClose={onClose} labelledBy="guide-title" panelClass="flex h-[min(46rem,100%)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="guide-title" className="font-display text-sm font-semibold uppercase tracking-wider text-ink-2">{tr('Инструкция')}</h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}>✕</button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav aria-label={tr('Разделы')} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line p-2 md:w-56 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" onClick={() => go(s.id)} aria-current={s.id === section?.id ? 'page' : undefined}
              className={`shrink-0 rounded-md px-3 py-2 text-left text-sm transition ${s.id === section?.id ? 'bg-panel-2 text-ink' : 'text-ink-3 hover:bg-panel-2/60 hover:text-ink-2'}`}>
              {s.title}
            </button>
          ))}
        </nav>
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {section && (
            <article className="guide max-w-2xl">
              <h3 className="font-display text-lg font-semibold text-ink">{section.title}</h3>
              {/* Our own text, escaped by parseGuide: only <p>, lists, notes, <strong> and <kbd> come out. */}
              <div dangerouslySetInnerHTML={{ __html: section.html }} />
            </article>
          )}
          <div className="mt-6 flex max-w-2xl justify-between gap-2 border-t border-line pt-3 text-sm">
            {index > 0 ? <button type="button" onClick={() => go(SECTIONS[index - 1]!.id)} className="text-ink-3 hover:text-ink">← {SECTIONS[index - 1]!.title}</button> : <span />}
            {index < SECTIONS.length - 1 && <button type="button" onClick={() => go(SECTIONS[index + 1]!.id)} className="text-right text-ink-3 hover:text-ink">{SECTIONS[index + 1]!.title} →</button>}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
