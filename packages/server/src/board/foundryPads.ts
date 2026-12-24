// A page of pads for the pads window inside Foundry. The module has no library of its own, so the page comes with
// the names it shows and, for tag pools, the tracks that light the pad.
import type { FoundryPadPage } from '@skald/shared';
import type { LibraryRepo } from '../library/repo.ts';
import type { PlaylistRepo } from '../playlists/repo.ts';
import { padTrackIds, type BoardRepo } from './repo.ts';

export function foundryPadPage(board: BoardRepo, repo: LibraryRepo, playlists: PlaylistRepo, pageId?: number): FoundryPadPage | null {
  const b = board.board();
  const all = b.projects.flatMap((p) => p.pages);
  const page = all.find((g) => g.id === pageId) ?? all[0];
  if (!page) return null;
  const pads = b.pads.filter((p) => p.pageId === page.id);
  const titles: Record<string, string> = {};
  const names: Record<number, string> = {};
  const pools: Record<number, string[]> = {};
  const missing: number[] = [];
  for (const pad of pads) {
    let lost = false;
    for (const id of padTrackIds(pad)) {
      const t = repo.get(id);
      if (t) titles[id] = t.title;
      if (!t || t.missing) lost = true;
    }
    if (pad.type === 'tag_pool') pools[pad.id] = repo.list({ kind: pad.config.kind, tags: pad.config.tags, not: pad.config.not, match: pad.config.match }).filter((t) => !t.missing).map((t) => t.id);
    if (pad.type === 'playlist') {
      const list = playlists.get(pad.config.playlistId);
      if (list) names[list.id] = list.name;
      else lost = true;
    }
    if (lost) missing.push(pad.id);
  }
  return {
    projects: b.projects.map((p) => ({ id: p.id, name: p.name, pages: p.pages.map((g) => ({ id: g.id, name: g.name })) })),
    page: { id: page.id, projectId: page.projectId, name: page.name, cols: page.cols, rows: page.rows },
    pads, titles, playlists: names, pools, missing,
  };
}
