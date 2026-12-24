// Thin client for the Companion server REST API (same origin; Vite proxies it in development).
import { lang, translate } from './i18n.ts';
import type { BatchPatch, Board, BoardExport, FoundryImportPreview, FoundryImportResult, ImportMethod, ImportResult, Pad, PadInput, Playlist, PlaylistFolder, PlaylistPatch, RemovedTrack, RemoveResult, RestoreResult, ScanStatus, ServerInfo, Settings, Tag, TagCategory, Track, TrackPatch } from '@skald/shared';

export interface SetupDetect { foundryData: string | null; foundryDataFrom: string | null; moduleVersion: string | null; musicGuess: string | null }

/** Parse a JSON reply; a failed request throws the server's own message when it sent one (the server writes in
 *  Russian, the console's dictionary gives it in the chosen language). */
async function json<T>(res: Response): Promise<T> {
  if (res.ok) return res.json() as Promise<T>;
  let message = `${res.status} ${res.statusText}`;
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === 'string') message = body.error;
  } catch { /* not JSON */ }
  throw new Error(translate(message));
}

const send = (method: string, body?: unknown) => ({
  method,
  ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
});

export const api = {
  info: () => fetch('/api/info').then((r) => json<ServerInfo & { scan: ScanStatus }>(r)),
  tracks: () => fetch('/api/tracks').then((r) => json<Track[]>(r)),
  tags: () => fetch('/api/tags').then((r) => json<Tag[]>(r)),
  tagCategories: () => fetch('/api/tag-categories').then((r) => json<TagCategory[]>(r)),
  patchTrack: (id: string, p: TrackPatch) => fetch(`/api/tracks/${id}`, send('PATCH', p)).then((r) => json<Track>(r)),
  batch: (p: BatchPatch) => fetch('/api/tracks/batch', send('POST', p)).then((r) => json<Track[]>(r)),
  /** Take tracks out of the library (their files stay on the disk). */
  removeTracks: (ids: readonly string[]) => fetch('/api/tracks/remove', send('POST', { ids })).then((r) => json<RemoveResult>(r)),
  removedTracks: () => fetch('/api/tracks/removed').then((r) => json<RemovedTrack[]>(r)),
  /** Bring removed tracks back: by the keys of the list, by the ids they had, or all of them. */
  restoreTracks: (which: { keys?: readonly string[]; ids?: readonly string[] } = {}) => fetch('/api/tracks/restore', send('POST', which)).then((r) => json<RestoreResult>(r)),
  resetMeta: (id: string) => fetch(`/api/tracks/${id}/reset-meta`, send('POST')).then((r) => json<Track>(r)),
  playlists: () => fetch('/api/playlists').then((r) => json<Playlist[]>(r)),
  createPlaylist: (name: string, trackIds: string[] = [], folderId: number | null = null) => fetch('/api/playlists', send('POST', { name, trackIds, folderId })).then((r) => json<Playlist>(r)),
  playlistFolders: () => fetch('/api/playlist-folders').then((r) => json<PlaylistFolder[]>(r)),
  createPlaylistFolder: (name: string, parentId: number | null = null) => fetch('/api/playlist-folders', send('POST', { name, parentId })).then((r) => json<PlaylistFolder>(r)),
  renamePlaylistFolder: (id: number, name: string) => fetch(`/api/playlist-folders/${id}`, send('PATCH', { name })).then((r) => json<unknown>(r)),
  /** Into another folder, or to the top (null). */
  movePlaylistFolder: (id: number, parentId: number | null) => fetch(`/api/playlist-folders/${id}`, send('PATCH', { parentId })).then((r) => json<unknown>(r)),
  deletePlaylistFolder: (id: number) => fetch(`/api/playlist-folders/${id}`, send('DELETE')).then((r) => json<unknown>(r)),
  updatePlaylist: (id: number, p: PlaylistPatch) => fetch(`/api/playlists/${id}`, send('PATCH', p)).then((r) => json<unknown>(r)),
  setPlaylistTracks: (id: number, trackIds: string[]) => fetch(`/api/playlists/${id}/tracks`, send('PUT', { trackIds })).then((r) => json<unknown>(r)),
  addToPlaylist: (id: number, trackIds: string[], position?: number) => fetch(`/api/playlists/${id}/tracks`, send('POST', { trackIds, position })).then((r) => json<{ added: number }>(r)),
  deletePlaylist: (id: number) => fetch(`/api/playlists/${id}`, send('DELETE')).then((r) => json<unknown>(r)),
  /** The Foundry world's playlists and which of their sounds the library has. */
  foundryPlaylists: () => fetch('/api/foundry/playlists').then((r) => json<FoundryImportPreview>(r)),
  /** Make the chosen ones into playlists; the sounds the library lacks are taken in as `method` says. */
  importFoundryPlaylists: (ids: string[], method: ImportMethod) => fetch('/api/foundry/playlists/import', send('POST', { ids, method })).then((r) => json<FoundryImportResult>(r)),
  retranscode: (id: string) => fetch(`/api/tracks/${id}/retranscode`, send('POST')).then((r) => json<{ queued: boolean }>(r)),
  createTag: (name: string, categoryId: number | null = null, color: string | null = null) => fetch('/api/tags', send('POST', { name, categoryId, color })).then((r) => json<Tag[]>(r)),
  updateTag: (id: number, p: { name?: string; color?: string | null; categoryId?: number | null }) => fetch(`/api/tags/${id}`, send('PATCH', p)).then((r) => json<Tag[]>(r)),
  deleteTag: (id: number) => fetch(`/api/tags/${id}`, send('DELETE')).then((r) => json<Tag[]>(r)),
  createCategory: (name: string) => fetch('/api/tag-categories', send('POST', { name })).then((r) => json<TagCategory[]>(r)),
  updateCategory: (id: number, p: { name?: string; color?: string | null }) => fetch(`/api/tag-categories/${id}`, send('PATCH', p)).then((r) => json<TagCategory[]>(r)),
  deleteCategory: (id: number) => fetch(`/api/tag-categories/${id}`, send('DELETE')).then((r) => json<TagCategory[]>(r)),
  orderCategories: (ids: number[]) => fetch('/api/tag-categories/order', send('PUT', { ids })).then((r) => json<TagCategory[]>(r)),
  settings: () => fetch('/api/settings').then((r) => json<Settings>(r)),
  /** First run: Foundry's Data folder found on this computer, the module in it, a likely music folder. */
  setupDetect: () => fetch('/api/setup/detect').then((r) => json<SetupDetect>(r)),
  saveSettings: (s: Settings) => fetch('/api/settings', send('PUT', s)).then((r) => json<{ saved: boolean; restarting?: boolean; moved?: number }>(r)),
  cacheInfo: () => fetch('/api/maintenance/cache').then((r) => json<{ files: number; bytes: number; orphans: number; orphanBytes: number; missing: number; missingBytes: number; clips: number; clipBytes: number; oldThumbs: number; oldThumbBytes: number }>(r)),
  /** Put the app's Foundry module into the Foundry on this computer (Data/modules/skald). */
  installModule: () => fetch('/api/foundry/module/install', send('POST', {})).then((r) => json<{ version: string }>(r)),
  cleanCache: (includeMissing: boolean) => fetch('/api/maintenance/clean-cache', send('POST', { includeMissing })).then((r) => json<{ removed: number; bytes: number }>(r)),
  libraryExportUrl: () => `/api/library/export?lang=${lang === 'ru' ? 'ru' : 'en'}`,
  importLibrary: (data: unknown) => fetch('/api/library/import', send('POST', data)).then((r) => json<{ restored: number; notFound: number; playlistsAdded: number; projectsAdded: string[] }>(r)),
  board: () => fetch('/api/board').then((r) => json<Board>(r)),
  createProject: (name: string) => fetch('/api/projects', send('POST', { name })).then((r) => json<{ id: number }>(r)),
  updateProject: (id: number, p: { name?: string }) => fetch(`/api/projects/${id}`, send('PATCH', p)).then((r) => json<unknown>(r)),
  deleteProject: (id: number) => fetch(`/api/projects/${id}`, send('DELETE')).then((r) => json<unknown>(r)),
  createPage: (projectId: number, name: string) => fetch(`/api/projects/${projectId}/pages`, send('POST', { name })).then((r) => json<{ id: number }>(r)),
  updatePage: (id: number, p: { name?: string; cols?: number; rows?: number }) => fetch(`/api/pages/${id}`, send('PATCH', p)).then((r) => json<unknown>(r)),
  deletePage: (id: number) => fetch(`/api/pages/${id}`, send('DELETE')).then((r) => json<unknown>(r)),
  putPad: (pageId: number, slot: number, pad: PadInput) => fetch(`/api/pages/${pageId}/pads/${slot}`, send('PUT', pad)).then((r) => json<Pad>(r)),
  addPad: (pageId: number, pad: PadInput) => fetch(`/api/pages/${pageId}/pads`, send('POST', pad)).then((r) => json<Pad>(r)),
  movePad: (id: number, slot: number) => fetch(`/api/pads/${id}`, send('PATCH', { slot })).then((r) => json<unknown>(r)),
  deletePad: (id: number) => fetch(`/api/pads/${id}`, send('DELETE')).then((r) => json<unknown>(r)),
  exportUrl: (projectId?: number) => `/api/export?lang=${lang === 'ru' ? 'ru' : 'en'}${projectId ? `&project=${projectId}` : ''}`,
  importBoard: (data: BoardExport) => fetch('/api/import', send('POST', data)).then((r) => json<ImportResult>(r)),
  /**
   * The cover; with `size`, a thumbnail of about that many pixels (sharp at that size, light to load).
   * `version` (the track's updatedAt): a changed cover gets a new address, so the browser does not show the old one.
   */
  coverUrl: (id: string, size?: number, version?: string) => {
    const q = new URLSearchParams();
    if (size) q.set('s', String(size));
    if (version) q.set('v', version);
    const s = q.toString();
    return `/api/tracks/${id}/cover${s ? `?${s}` : ''}`;
  },
  /** What headphones play: Skald's copy, or the source file of a Foundry sound played as it is (it has no copy). */
  mediaUrl: (t: Pick<Track, 'id' | 'playOriginal'>) => (t.playOriginal ? `/api/tracks/${t.id}/source` : `/media/${t.id}.ogg`),
};
