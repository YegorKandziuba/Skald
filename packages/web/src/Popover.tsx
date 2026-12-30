// A small window hanging on the button that opened it (a palette, emoji): Escape or a click beside it closes it,
// and the window it was opened from stays. Drawn over everything, so a scrolling window does not cut it off.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useOnTop } from './Dialog.tsx';

const GAP = 6;

export function Popover({ anchor, onClose, label, className = '', children }: {
  anchor: HTMLElement; onClose: () => void; label: string; className?: string; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useOnTop(onClose);
  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    const b = box.current!.getBoundingClientRect();
    const below = a.bottom + GAP;
    const top = below + b.height <= window.innerHeight - 8 ? below : Math.max(8, a.top - GAP - b.height);
    setPos({ left: Math.max(8, Math.min(a.left, window.innerWidth - b.width - 8)), top: Math.min(top, Math.max(8, window.innerHeight - b.height - 8)) });
  }, [anchor]);
  // Only once it is placed: a hidden window takes no focus.
  const placed = pos !== null;
  useEffect(() => {
    if (placed) (box.current?.querySelector<HTMLElement>('[data-autofocus]') ?? box.current)?.focus();
  }, [placed]);
  useEffect(() => {
    window.addEventListener('resize', onClose);
    return () => { window.removeEventListener('resize', onClose); if (document.contains(anchor)) anchor.focus(); };
  // Once: a new onClose on each redraw must not take the focus out of a field.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor]);
  // What happens inside stays inside: React passes a portal's events on to the window that opened it.
  const hold = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return createPortal(
    <div onMouseDown={hold} onClick={hold} onKeyDown={hold} onContextMenu={hold}>
      <div className="fixed inset-0 z-[1020]" onClick={onClose} />
      <div ref={box} role="dialog" aria-label={label} tabIndex={-1}
        style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
        className={`pop fixed z-[1021] max-h-[calc(100vh-16px)] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-line bg-panel shadow-2xl outline-none ${className}`}>{children}</div>
    </div>,
    document.body,
  );
}
