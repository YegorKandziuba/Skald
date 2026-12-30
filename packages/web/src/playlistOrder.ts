// The order of a playlist while it is edited: on its page and in the window where it is built.
import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { useStore } from './store.ts';

/** `ids` placed before position `at` of `cur` (the end when absent); those already in the list move there. */
export function placeAt(cur: string[], ids: string[], at?: number) {
  const moving = new Set(ids);
  const before = at ?? cur.length;
  const shift = cur.slice(0, before).filter((id) => moving.has(id)).length;
  const rest = cur.filter((id) => !moving.has(id));
  const pos = Math.min(rest.length, before - shift);
  return [...rest.slice(0, pos), ...new Set(ids), ...rest.slice(pos)];
}

/**
 * The playlist's order as this screen last set it. Each change is written whole and the writes go one after
 * another, so quick clicks never undo each other; the server's copy is taken back once nothing is on the way.
 */
export function useOrder(playlistId: number) {
  const remote = useStore((s) => s.playlists.find((p) => p.id === playlistId)?.trackIds);
  const [order, setOrder] = useState<string[]>(remote ?? []);
  const latest = useRef(order);
  const pending = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (remote && pending.current === 0) { latest.current = remote; setOrder(remote); }
  }, [remote]);
  const update = (change: (cur: string[]) => string[]) => {
    const next = change(latest.current);
    if (next.length === latest.current.length && next.every((id, i) => id === latest.current[i])) return;
    latest.current = next;
    setOrder(next);
    pending.current++;
    chain.current = chain.current
      .then(() => api.setPlaylistTracks(playlistId, next))
      .catch((e: unknown) => {
        // Not saved: show what the server has, not what it refused.
        const saved = useStore.getState().playlists.find((p) => p.id === playlistId)?.trackIds;
        if (saved && pending.current === 1) { latest.current = saved; setOrder(saved); }
        useStore.setState({ lastError: (e as Error).message });
      })
      .finally(() => { pending.current--; });
  };
  return [order, update] as const;
}
