// Mixer: ambience layers and sound effects outside the decks, three bus faders and the two safety buttons.
import type { BusId, PlayingView } from '@skald/shared';
import { useStore } from './store.ts';
import { fmtTime, toDb, useNow, useThrottledSlider } from './util.ts';

const BUS_LABEL: Record<BusId, string> = { music: 'Музыка', environment: 'Эмбиент', interface: 'Объекты' };
const BUS_DOT: Record<BusId, string> = { music: 'bg-music', environment: 'bg-ambience', interface: 'bg-sfx' };
const MAX_LAYERS = 6;

function LayerRow({ p, serverNow }: { p: PlayingView; serverNow: number }) {
  const send = useStore((s) => s.send);
  const vol = useThrottledSlider(p.volume, (v) => send({ type: 'cmd.volume', id: p.id, volume: v }));
  let pos = p.offset + Math.max(0, serverNow - p.since) / 1000;
  if (p.loop && p.duration) pos %= p.duration;
  const pct = p.duration ? Math.min(100, (pos / p.duration) * 100) : 0;
  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-3">
        <span className={`size-2.5 shrink-0 rounded-full ${BUS_DOT[p.bus]}`} title={BUS_LABEL[p.bus]} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm">{p.title}</div>
          <div className="text-xs text-ink-3">
            {p.kind === 'ambience' ? 'слой' : p.kind === 'sfx' ? 'звук' : 'стингер'} · {fmtTime(pos)}{p.duration ? ` / ${fmtTime(p.duration)}` : ''}{p.loop ? ' · по кругу' : ''}{p.duck ? ' · приглушает' : ''}
          </div>
        </div>
        <button type="button" onClick={() => send({ type: 'cmd.stop', id: p.id })} className="rounded-md border border-line bg-panel-2 px-3 py-2 text-xs text-ink-2 hover:text-ink">
          {p.kind === 'ambience' ? 'Убрать' : 'Стоп'}
        </button>
      </div>
      <div className="mt-1.5 flex items-center gap-3 pl-5">
        {p.loop
          ? <input type="range" min={0} max={1.5} step={0.01} value={vol.value} aria-label={`Громкость: ${p.title}`}
              onChange={(e) => vol.onChange(Number(e.target.value))} onPointerUp={vol.onRelease} onKeyUp={vol.onRelease} className="min-w-0 flex-1 accent-[#4b7a5a]" />
          : <div className="h-1 flex-1 overflow-hidden rounded bg-line"><div className="h-full bg-ink-3" style={{ width: `${pct}%` }} /></div>}
        {p.loop && <span className="w-14 text-right text-xs tabular-nums text-ink-3">{toDb(vol.value)}</span>}
      </div>
    </li>
  );
}

function BusFader({ bus, volume }: { bus: BusId; volume: number }) {
  const send = useStore((s) => s.send);
  const f = useThrottledSlider(volume, (v) => send({ type: 'cmd.bus', bus, volume: v }));
  return (
    <label className="flex items-center gap-2 text-xs text-ink-2">
      <span className={`size-2 rounded-full ${BUS_DOT[bus]}`} />
      <span className="w-16">{BUS_LABEL[bus]}</span>
      <input type="range" min={0} max={1} step={0.01} value={f.value} aria-label={`Громкость: ${BUS_LABEL[bus]}`}
        onChange={(e) => f.onChange(Number(e.target.value))} onPointerUp={f.onRelease} onKeyUp={f.onRelease} className="min-w-0 flex-1 accent-[#a9b3be]" />
      <span className="w-14 text-right tabular-nums text-ink-3">{toDb(f.value)}</span>
    </label>
  );
}

export function NowPlaying() {
  const playback = useStore((s) => s.playback);
  const foundry = useStore((s) => s.foundry);
  const send = useStore((s) => s.send);
  const skew = useStore((s) => s.clockSkew);
  const now = useNow();
  const layers = (playback?.playing ?? []).filter((p) => !p.deck);
  const ambience = layers.filter((p) => p.bus === 'environment').length;
  return (
    <section className="shrink-0 overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-2">Эмбиент и звуки</h2>

      </div>
      {layers.length
        ? <ul className="divide-y divide-line">{layers.map((p) => <LayerRow key={p.id} p={p} serverNow={now + skew} />)}</ul>
        : <p className="px-3 py-3 text-sm text-ink-3">Слоёв нет. В библиотеке: «Слой» у эмбиента, «Звук» у эффекта.</p>}
      {ambience > 0 && <p className="border-t border-line px-3 py-1.5 text-xs text-ink-3">Слоёв эмбиента: {ambience} из {MAX_LAYERS}</p>}
      <div className="grid gap-3 border-t border-line px-3 py-3">
        {(['music', 'environment', 'interface'] as const).map((b) => <BusFader key={b} bus={b} volume={playback?.buses[b]?.volume ?? 1} />)}
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-line p-3">
        <button type="button" onClick={() => send({ type: 'cmd.fadeOutAll', fadeMs: 2500 })} className="rounded-lg border border-line bg-panel-2 py-3 text-sm font-semibold text-ink">
          Плавный стоп <span className="block text-xs font-normal text-ink-3">затухание 2,5 с</span>
        </button>
        <button type="button" onClick={() => send({ type: 'cmd.hardStop' })} className="rounded-lg border border-err/50 bg-err/15 py-3 text-sm font-semibold text-[#f2a8a1]">
          Аварийный стоп <span className="block text-xs font-normal text-[#c98b85]">полная тишина</span>
        </button>
      </div>
    </section>
  );
}
