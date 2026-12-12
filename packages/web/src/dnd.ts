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
