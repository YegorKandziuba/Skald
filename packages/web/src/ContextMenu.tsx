// Right-click (or long-press) menu: one at a time, opened through the store, drawn by the app.
// What each kind of thing offers is in menus.ts (tracks, folders of the library), playlistMenus.ts and padMenus.ts.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { useStore } from './store.ts';

export type MenuEntry =
  /** `danger`: deletes something (red on hover). */
  | { label: string; onClick: () => void; checked?: boolean; disabled?: boolean; hint?: string; danger?: boolean; /** Levels to set it in (a folder in a folder). */ indent?: number }
  | { section: string }
  | { divider: true }
  /** Something of its own (the tags with their categories); `id` keeps its state while the entries around it change. */
  | { id: string; node: ReactNode }
  /** A field: empty to add things (stays open), or with `initial` to rename (Enter saves and closes). */
  | { input: string; onSubmit: (value: string) => void; initial?: string };

interface MenuState {
  /** Entries are built when drawn, so ticks follow the library while the menu stays open. */
  menu: { x: number; y: number; title: string; entries: () => MenuEntry[] } | null;
  open: (e: { clientX: number; clientY: number; preventDefault: () => void }, title: string, entries: () => MenuEntry[]) => void;
  close: () => void;
}

export const useMenu = create<MenuState>((set) => ({
  menu: null,
  open: (e, title, entries) => { e.preventDefault(); set({ menu: { x: e.clientX, y: e.clientY, title, entries } }); },
  close: () => set({ menu: null }),
}));

function InputEntry({ placeholder, onSubmit, initial, close }: { placeholder: string; onSubmit: (v: string) => void; initial?: string; close: () => void }) {
  const rename = initial !== undefined;
  const [v, setV] = useState(initial ?? '');
  const submit = () => {
    const value = v.trim();
    if (!value) return;
    if (!rename) { onSubmit(value); setV(''); return; }
    if (value !== initial) onSubmit(value);
    close();
  };
  return (
    <div className="px-2 py-1">
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={80}
        onFocus={(e) => { if (rename) e.target.select(); }}
        onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key !== 'Escape') e.stopPropagation(); }}
        className={`w-full rounded-md border bg-bg px-2 py-1 text-xs text-ink outline-none placeholder:text-ink-3 focus:border-ink-3 ${rename ? 'border-line' : 'border-dashed border-line'}`} />
    </div>
  );
}

export function ContextMenuHost() {
  const menu = useMenu((s) => s.menu);
  const close = useMenu((s) => s.close);
  // Redraw when what the menus show changes (a tick was just toggled, a name changed).
  useStore((s) => s.tracks);
  useStore((s) => s.tags);
  useStore((s) => s.playlists);
  useStore((s) => s.playlistFolders);
  useStore((s) => s.board);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!menu || !ref.current) { setPos(null); return; }
    const r = ref.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8));
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - r.height - 8));
    setPos({ left, top });
    // Unfolding something makes the menu taller: it moves up, so that its end stays on the screen.
    const box = ref.current;
    const grown = new ResizeObserver(() => {
      const most = Math.max(8, window.innerHeight - box.getBoundingClientRect().height - 8);
      setPos((p) => (p && p.top > most ? { ...p, top: most } : p));
    });
    grown.observe(box);
    return () => grown.disconnect();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('resize', close); };
  }, [menu, close]);

  if (!menu) return null;
  return (
    <>
      <div className="fixed inset-0 z-[1010]" onClick={close} onContextMenu={(e) => { e.preventDefault(); close(); }} />
      <div ref={ref} role="menu" aria-label={menu.title}
        style={{ left: pos?.left ?? menu.x, top: pos?.top ?? menu.y, visibility: pos ? 'visible' : 'hidden' }}
        className="ctx fixed z-[1011] max-h-[80vh] w-64 overflow-y-auto rounded-lg border border-line bg-panel py-1 shadow-2xl">
        <div className="truncate border-b border-line px-3 pb-1.5 pt-1 text-xs font-semibold text-ink-2" title={menu.title}>{menu.title}</div>
        {menu.entries().map((entry, i) => {
          if ('node' in entry) return <div key={entry.id}>{entry.node}</div>;
          if ('divider' in entry) return <div key={i} className="my-1 border-t border-line" />;
          if ('section' in entry) return <div key={i} className="px-3 pb-0.5 pt-2 text-xs uppercase tracking-wider text-ink-3">{entry.section}</div>;
          if ('input' in entry) return <InputEntry key={i} placeholder={entry.input} onSubmit={entry.onSubmit} initial={entry.initial} close={close} />;
          const checkable = entry.checked !== undefined;
          return (
            <button key={i} type="button" role={checkable ? 'menuitemcheckbox' : 'menuitem'} aria-checked={checkable ? entry.checked : undefined} disabled={entry.disabled}
              onClick={() => { entry.onClick(); if (!checkable) close(); }} title={entry.hint} style={entry.indent ? { paddingLeft: `${0.75 + entry.indent}rem` } : undefined}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-ink-2 hover:bg-panel-2 disabled:opacity-35 ${entry.danger ? 'hover:text-err' : 'hover:text-ink'}`}>
              {checkable && (
                <span className={`grid size-4 shrink-0 place-items-center rounded border ${entry.checked ? 'border-ok bg-ok text-bg' : 'border-ink-3'}`}>
                  {entry.checked && <svg viewBox="0 0 24 24" className="size-3" aria-hidden="true"><path fill="currentColor" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" /></svg>}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
