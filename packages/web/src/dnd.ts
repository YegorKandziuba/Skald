// Dragging tracks from the library onto decks, playlists and pads (mouse; touch screens use the menus).
import type { DragEvent } from 'react';

export const TRACKS_MIME = 'application/x-skald-tracks';

export function dragTracks(e: DragEvent, ids: string[], label: string) {
  e.dataTransfer.setData(TRACKS_MIME, JSON.stringify(ids));
  e.dataTransfer.setData('text/plain', label);
  e.dataTransfer.effectAllowed = 'copy';
}

/** Is a track drag hovering here? (The data itself is only readable on drop.) */
export const carriesTracks = (e: DragEvent) => e.dataTransfer.types.includes(TRACKS_MIME);

export function droppedTracks(e: DragEvent): string[] {
  try {
    const ids = JSON.parse(e.dataTransfer.getData(TRACKS_MIME)) as unknown;
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Dragging a playlist onto a folder (the playlists screen). */
export const PLAYLIST_MIME = 'application/x-skald-playlist';

export function dragPlaylist(e: DragEvent, id: number, label: string) {
  e.dataTransfer.setData(PLAYLIST_MIME, String(id));
  e.dataTransfer.setData('text/plain', label);
  // Moved into a folder, or played in a room.
  e.dataTransfer.effectAllowed = 'copyMove';
}

export const carriesPlaylist = (e: DragEvent) => e.dataTransfer.types.includes(PLAYLIST_MIME);

export function droppedPlaylist(e: DragEvent): number | null {
  const id = Number.parseInt(e.dataTransfer.getData(PLAYLIST_MIME), 10);
  return Number.isFinite(id) ? id : null;
}

export const PLAYLIST_FOLDER_MIME = 'application/x-skald-playlist-folder';
/** The folder being dragged: a drop target asks whether it may take it before the drop (the data is hidden until then). */
let draggingFolder: number | null = null;

export function dragFolder(e: DragEvent, id: number, label: string) {
  e.stopPropagation();
  e.dataTransfer.setData(PLAYLIST_FOLDER_MIME, String(id));
  e.dataTransfer.setData('text/plain', label);
  e.dataTransfer.effectAllowed = 'move';
  draggingFolder = id;
}

export const endFolderDrag = () => { draggingFolder = null; };
export const draggedFolder = () => draggingFolder;
export const carriesFolder = (e: DragEvent) => e.dataTransfer.types.includes(PLAYLIST_FOLDER_MIME);

export function droppedFolder(e: DragEvent): number | null {
  const id = Number.parseInt(e.dataTransfer.getData(PLAYLIST_FOLDER_MIME), 10);
  return Number.isFinite(id) ? id : null;
}

/** Dragging a pad (outside the editing mode) onto a room or a player: it plays there this once. */
export const PAD_MIME = 'application/x-skald-pad';

/** A pad dragged: to another cell (it moves there), or onto a room or a player (it plays there). */
export function dragPad(e: DragEvent, id: number, label: string) {
  e.dataTransfer.setData(PAD_MIME, String(id));
  e.dataTransfer.setData('text/plain', label);
  e.dataTransfer.effectAllowed = 'copyMove';
}

export const carriesPad = (e: DragEvent) => e.dataTransfer.types.includes(PAD_MIME);

export function droppedPad(e: DragEvent): number | null {
  const id = Number.parseInt(e.dataTransfer.getData(PAD_MIME), 10);
  return Number.isFinite(id) ? id : null;
}
