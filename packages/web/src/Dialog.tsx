// A modal window: Escape closes it, keyboard focus stays inside and comes back where it was, and a click
// beside it does not throw away unsaved changes without asking.
import { useCallback, useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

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
  const close = useCallback(() => {
    if (dirty && !window.confirm('Закрыть без сохранения? Изменения пропадут.')) return;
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
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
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
  }, [close]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-labelledby={labelledBy} aria-label={label}
      onMouseDown={(e) => { pressedOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedOutside.current && e.target === e.currentTarget) close(); pressedOutside.current = false; }}>
      <div ref={panel} tabIndex={-1} className={`${panelClass} outline-none`}>{children}</div>
    </div>
  );
}
