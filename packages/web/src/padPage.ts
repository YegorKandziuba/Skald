// The page of pads open on the pads screen: where «на пэд» from the library or a playlist puts the new pad.
import type { Page } from '@skald/shared';
import { useStore } from './store.ts';

export function openPadPage(): Page | null {
  const board = useStore.getState().board;
  const pages = board?.projects.flatMap((p) => p.pages) ?? [];
  let pref: string | null = null;
  try { pref = localStorage.getItem('skald.page'); } catch { /* no storage */ }
  return pages.find((g) => String(g.id) === pref) ?? pages[0] ?? null;
}
