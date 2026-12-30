// A modal window: Escape closes it, keyboard focus stays inside and comes back where it was, and a click
// beside it does not throw away unsaved changes without asking. Windows stack: the one opened last is on top,
// and only it answers Escape and Tab (the guide opened from the setup steps covers them, Escape closes the guide).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { tr } from './i18n.ts';

const stack: symbol[] = [];
/** Grows with every window opened, so the newest one is always drawn above the others. */
let opened = 0;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A small window over a dialog (a palette, emoji): while it is open, Escape closes it and not the dialog under it. */
export function useOnTop(onEscape: () => void) {
  const [id] = useState(() => Symbol('popover'));
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    stack.push(id);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || stack[stack.length - 1] !== id) return;
      e.preventDefault();
      // Immediate: the window below listens in the same place, and by its turn it would be on top already.
      e.stopImmediatePropagation();
      latest.current();
    };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); const i = stack.indexOf(id); if (i >= 0) stack.splice(i, 1); };
  }, [id]);
}

export function Dialog({ onClose, dirty = false, labelledBy, label, panelClass, children }: {
  onClose: () => void;
  /** Unsaved changes: closing asks first. */
  dirty?: boolean;
  labelledBy?: string;
  label?: string;
  panelClass: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  const [id] = useState(() => Symbol('dialog'));
  const [layer] = useState(() => Math.min(++opened, 900));
  useEffect(() => {
    stack.push(id);
    return () => { const i = stack.indexOf(id); if (i >= 0) stack.splice(i, 1); };
  }, [id]);
  const close = useCallback(() => {
    if (dirty && !window.confirm(tr('Закрыть без сохранения? Изменения пропадут.'))) return;
    onClose();
  }, [dirty, onClose]);

  // Focus the first field (or button) and give focus back when the window goes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = panel.current;
    const field = el?.querySelector<HTMLElement>('[data-autofocus], input:not([type="hidden"]):not([type="range"]):not([type="checkbox"]), textarea, select');
    (field ?? el)?.focus();
    return () => { if (before && document.contains(before)) before.focus(); };
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [close, id]);

  return (
    <div className="fixed inset-0 grid place-items-center bg-black/60 p-3" style={{ zIndex: 50 + layer }} role="dialog" aria-modal="true" aria-labelledby={labelledBy} aria-label={label}
      onMouseDown={(e) => { pressedOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedOutside.current && e.target === e.currentTarget) close(); pressedOutside.current = false; }}>
      <div ref={panel} tabIndex={-1} className={`dlg ${panelClass} outline-none`}>{children}</div>
    </div>
  );
}
