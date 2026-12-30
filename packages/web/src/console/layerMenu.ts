// What the right-click menu of a playing layer or sound offers: stop it, set its volume, make a pad of it,
// or keep every ambience layer playing now as one scene pad.
import { dbToGain, playGainDb, type PadWhere, type PlayingView } from '@skald/shared';
import { api } from '../api.ts';
import type { MenuEntry } from '../ContextMenu.tsx';
import { tr } from '../i18n.ts';
import { openPadPage } from '../padPage.ts';
import { useStore } from '../store.ts';
import { addToPad } from '../TrackPanel.tsx';
import { fmtDb } from './controls.tsx';

const fail = (e: unknown) => useStore.setState({ lastError: (e as Error).message });

/** The ambience playing now as a scene pad on the open page (up to six layers, as a scene holds); in a room, for that room. */
async function sceneFromLayers(layers: PlayingView[], where?: PadWhere) {
  const page = openPadPage();
  if (!page) return;
  const { tracks } = useStore.getState();
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const chosen = layers.slice(0, 6);
  const label = chosen.map((p) => p.title).join(' + ').slice(0, 60);
  try {
    const pad = await api.addPad(page.id, {
      type: 'ambience_scene', label, color: null,
      config: { layers: chosen.map((p) => ({ trackId: p.trackId, volume: Math.round((p.volume / dbToGain(byId.get(p.trackId) ? playGainDb(byId.get(p.trackId)!) : 0)) * 100) / 100 })), ...(where ? { where } : {}) },
    });
    useStore.setState({ notice: tr`«${label}» на странице «${page.name}», ячейка ${pad.slot + 1}` });
  } catch (e) { fail(e); }
}

export function layerMenu(id: string): () => MenuEntry[] {
  return () => {
    const { playback, tracks, send } = useStore.getState();
    const playing = (playback?.playing ?? []).filter((p) => !p.deck);
    const p = playing.find((x) => x.id === id);
    if (!p) return [{ section: tr('Уже не играет') }];
    const track = tracks.find((t) => t.id === p.trackId);
    // The layers of the same place: the table's, or the same room's (whispers are nobody's layers).
    const ambience = p.to ? [] : playing.filter((x) => x.bus === 'environment' && !x.to && x.room === p.room);
    const entries: MenuEntry[] = [
      { label: p.kind === 'ambience' ? tr('Убрать слой') : tr('Остановить звук'), onClick: () => send({ type: 'cmd.stop', id: p.id }) },
    ];
    if (p.loop) {
      entries.push({ section: tr('Громкость') });
      for (const v of [1, 0.5, 0.25]) entries.push({ label: fmtDb(v), onClick: () => send({ type: 'cmd.volume', id: p.id, volume: v }) });
    }
    entries.push(
      { divider: true },
      { label: tr('На пэд (открытая страница)'), disabled: !track, onClick: () => { if (track) void addToPad(track); } },
      { label: p.kind === 'ambience' ? tr('Свойства и отрезок по кругу…') : tr('Свойства…'), disabled: !track, onClick: () => useStore.setState({ infoTrackId: p.trackId }) },
    );
    if (p.bus === 'environment' && ambience.length) {
      entries.push({
        label: tr`Все слои эмбиента — в пэд-сцену (${Math.min(6, ambience.length)})`,
        hint: p.room ? tr('Один пэд, который включит эти слои в этой комнате') : tr('Один пэд, который включит эти слои с этой громкостью'),
        onClick: () => void sceneFromLayers(ambience, p.room ? { room: p.room } : undefined),
      });
    }
    return entries;
  };
}
