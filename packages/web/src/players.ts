// The world's players as the console shows them (the "Игроки" tab, whispers in menus), and dragging a player
// between the table and the rooms.
import type { DragEvent } from 'react';
import type { FoundryLink, PadWhere, PlayerAudioStatus, PlayingView, RoomView, WorldUser } from '@skald/shared';
import type { MenuEntry } from './ContextMenu.tsx';
import { useStore } from './store.ts';
import { setPref } from './util.ts';
import { tr } from './i18n.ts';

export interface Person {
  id: string;
  name: string;
  color: string | null;
  /** The character's token (or the user's avatar), drawn small by the module. */
  avatar: string | null;
  /** In the world right now. */
  online: boolean;
  status: PlayerAudioStatus | null;
}

const USERS_KEY = 'skald.worldUsers';

/** The world's users as last seen: the tab still names the players while Foundry is away. */
function savedUsers(): WorldUser[] {
  try { return JSON.parse(localStorage.getItem(USERS_KEY) ?? '[]') as WorldUser[]; } catch { return []; }
}

let lastSaved = '';
let saved: WorldUser[] | null = null;
/**
 * Kept for the next start. Every word from Foundry (a player's sound status too) brings the list anew, portraits and
 * all: it is written only when it really changed, told by a short signature instead of the whole large text.
 */
function saveUsers(users: WorldUser[]) {
  const sig = users.map((u) => `${u.id}|${u.name}|${u.color}|${u.isGM}|${u.avatar?.length ?? 0}|${u.avatar?.slice(-32) ?? ''}`).join('\n');
  if (sig === lastSaved) return;
  lastSaved = sig;
  try { localStorage.setItem(USERS_KEY, JSON.stringify(users)); } catch { /* no storage, or full: the names come back with Foundry */ }
}

let cacheFor: FoundryLink | null = null;
let cached: Person[] = [];

/** The players (not game masters): online first, then by name. Modules before 0.16 only tell who is online. */
export function people(f: FoundryLink): Person[] {
  // Asked on every redraw of many parts: worked out once per news from Foundry.
  if (f === cacheFor) return cached;
  cacheFor = f;
  cached = listPeople(f);
  return cached;
}

function listPeople(f: FoundryLink): Person[] {
  const status = new Map((f.players ?? []).map((p) => [p.userId, p]));
  if (f.users?.length) saveUsers(f.users);
  const users = f.users?.length ? f.users : (saved ??= savedUsers());
  const base: WorldUser[] = users.length
    ? users.filter((u) => !u.isGM)
    : (f.players ?? []).filter((p) => !p.isGM).map((p) => ({ id: p.userId, name: p.name, color: null, isGM: false }));
  // Someone online the saved list does not know yet (a user added while Foundry was away).
  for (const p of f.players ?? []) if (!p.isGM && !base.some((u) => u.id === p.userId)) base.push({ id: p.userId, name: p.name, color: null, isGM: false });
  return base
    .map((u) => ({ id: u.id, name: u.name, color: u.color, avatar: u.avatar ?? null, online: f.connected && status.has(u.id), status: status.get(u.id) ?? null }))
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
}

/** Where a pad plays when not at the table: the room's name, or "→ Илья". */
export function usePadPlace(): (w: PadWhere) => string {
  const rooms = useStore((s) => s.playback?.rooms);
  const people = usePeople();
  return (w) => ('room' in w
    ? rooms?.find((r) => r.id === w.room)?.name ?? tr('комната убрана')
    : `→ ${w.to.map((id) => nameOf(people, id)).join(', ')}`);
}

export function usePeople(): Person[] {
  return people(useStore((s) => s.foundry));
}

/** A player's name, or a stand-in for one the world no longer has. */
export function nameOf(list: Person[], id: string): string {
  return list.find((p) => p.id === id)?.name ?? tr('игрок не найден');
}

/** Whispers: "→ Илья, Маша". */
export function whisperLabel(list: Person[], to: string[]): string {
  return `→ ${to.map((id) => nameOf(list, id)).join(', ')}`;
}

/** The room a player is in, if any. */
export const roomOf = (rooms: RoomView[], userId: string) => rooms.find((r) => r.players.includes(userId)) ?? null;

/** What plays in a room (its music first). */
export const roomSounds = (playing: PlayingView[], room: RoomView) =>
  playing.filter((p) => p.room === room.id).sort((a, b) => Number(b.id === room.music) - Number(a.id === room.music));

export const PLAYER_MIME = 'application/x-skald-player';

export function dragPlayer(e: DragEvent, id: string, name: string) {
  e.stopPropagation();
  e.dataTransfer.setData(PLAYER_MIME, id);
  e.dataTransfer.setData('text/plain', name);
  e.dataTransfer.effectAllowed = 'move';
}

export const carriesPlayer = (e: DragEvent) => e.dataTransfer.types.includes(PLAYER_MIME);
export const droppedPlayer = (e: DragEvent) => e.dataTransfer.getData(PLAYER_MIME) || null;

/** Does the connected module play rooms and whispers only to their players? (Older ones play them to everyone.) */
export const roomsSupported = (f: FoundryLink) => !f.connected || !!f.features?.includes('rooms');

/** Show the rooms: in the left column on a wide screen, as their own screen on a phone. */
export function showRooms() {
  setPref('skald.aside', 'rooms');
  if (!window.matchMedia('(min-width: 1024px)').matches) setPref('skald.screen', 'players');
}

/**
 * "Только для" in the right-click menus of tracks, pads and playlists: play it in a room, or whisper it to a player
 * online (music and playlists are not whispered). Empty while there are no rooms and no one to whisper to.
 */
export function onlyForEntries(o: { music: boolean; ready: boolean; play: (where: PadWhere) => void; roomLabel?: (name: string) => string }): MenuEntry[] {
  const { playback, foundry } = useStore.getState();
  const rooms = playback?.rooms ?? [];
  const online = o.music ? [] : people(foundry).filter((p) => p.online);
  if (!rooms.length && !online.length) return [];
  const ok = o.ready && foundry.connected && roomsSupported(foundry);
  const hint = roomsSupported(foundry) ? undefined : tr('Обновите модуль Skald в Foundry. Старый модуль играет это всем игрокам');
  return [
    { section: tr('Только для') },
    ...rooms.map((r): MenuEntry => ({ label: o.roomLabel ? o.roomLabel(r.name) : tr`В комнате «${r.name}»`, hint, disabled: !ok, onClick: () => o.play({ room: r.id }) })),
    ...online.map((p): MenuEntry => ({ label: tr`Шепнуть: ${p.name}`, hint, disabled: !ok, onClick: () => o.play({ to: [p.id] }) })),
  ];
}
