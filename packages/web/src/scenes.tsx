// Foundry scenes and the pads they start: the choice of scenes in a pad's window, and the "Сцены Foundry" window
// with the switch and what each scene starts. The server does the starting (SceneDirector).
import { useMemo } from 'react';
import type { FoundryScene, Pad, SceneRef } from '@skald/shared';
import { MAX_PAD_SCENES } from '@skald/shared';
import { Dialog } from './Dialog.tsx';
import { useStore } from './store.ts';
import { Icon } from './ui.tsx';
import { plural, tr } from './i18n.ts';

/** The world's scenes as Foundry reports them, by name; whether the module reports scenes at all. */
export function useScenes() {
  const link = useStore((s) => s.foundry);
  const scenes = useMemo(() => [...(link.scenes ?? [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), [link.scenes]);
  return {
    connected: link.connected,
    supported: !!link.features?.includes('scenes'),
    scenes,
    byId: new Map(scenes.map((s) => [s.id, s])),
    active: link.activeScene ?? null,
  };
}

/** A pad's scene name: as Foundry calls it now, or as it was when chosen. */
const nameOf = (ref: SceneRef, byId: Map<string, FoundryScene>) => byId.get(ref.id)?.name ?? ref.name;

function ownPlaylistWarning(scenes: (FoundryScene | undefined)[]): string | null {
  const own = scenes.filter((s): s is FoundryScene => !!s?.playlist);
  if (!own.length) return null;
  return tr`В Foundry у сцены «${own[0]!.name}» указан свой плейлист «${own[0]!.playlist!}»: Foundry тоже включит его. Чтобы не играло два плейлиста сразу, очистите поле «Плейлист» в настройках сцены.`;
}

/** The scenes that start this pad (in the pad's window). */
/** The scenes that start a pad: chips, a list to add one, and what it means (the pad window gives it its label). */
export function ScenePicker({ value, onChange, id, className }: { value: SceneRef[]; onChange: (v: SceneRef[]) => void; id: string; className: string }) {
  const { connected, supported, scenes, byId, active } = useScenes();
  const free = scenes.filter((s) => !value.some((v) => v.id === s.id));
  const warning = ownPlaylistWarning(value.map((v) => byId.get(v.id)));
  return (
    <div className="space-y-2 text-[13px] leading-snug text-ink-3">
      {value.length > 0 && <div className="flex flex-wrap items-center gap-1.5">
        {value.map((v) => (
          <span key={v.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-panel-2 py-1 pl-2.5 pr-1 text-sm text-ink">
            <Icon name="scene" className="size-3.5 shrink-0 text-ink-3" />
            <span className="truncate">{nameOf(v, byId)}</span>
            {v.id === active && <span className="text-ok">{tr('· активна')}</span>}
            <button type="button" onClick={() => onChange(value.filter((x) => x.id !== v.id))} aria-label={tr`Не включать со сценой «${nameOf(v, byId)}»`}
              className="grid size-5 place-items-center rounded-full text-ink-3 hover:text-err"><Icon name="close" className="size-3" /></button>
          </span>
        ))}
      </div>}
      {connected && supported && free.length > 0 && value.length < MAX_PAD_SCENES && (
        <select id={id} value="" onChange={(e) => {
          const s = byId.get(e.target.value);
          if (s) onChange([...value, { id: s.id, name: s.name }]);
        }} aria-label={tr('Добавить сцену Foundry')} className={className}>
          <option value="">{value.length ? tr('+ ещё сцена…') : tr('выбрать сцену…')}</option>
          {free.map((s) => <option key={s.id} value={s.id}>{s.name}{s.id === active ? tr(' (активна)') : ''}</option>)}
        </select>
      )}
      {connected && supported && !scenes.length && <p className={value.length ? '' : 'pt-2.5'}>{tr('В мире Foundry пока нет сцен.')}</p>}
      {!connected && <p className={value.length ? '' : 'pt-2.5'}>{tr('Сцены появятся здесь, когда подключится Foundry.')}</p>}
      {connected && !supported && <p className="text-warn">{tr('Модуль Skald в Foundry не сообщает сцены: обновите его до 0.16.1 или новее.')}</p>}
      {value.length > 0 && <p>{tr('Когда мастер активирует сцену, пэд включится у всех. Если игрока перетащить на эту сцену, пока активна другая, он услышит пэд в комнате этой сцены.')}</p>}
      {warning && <p className="text-warn">{warning}</p>}
    </div>
  );
}

/** Pads bound to each scene, in the board's order. */
function padsByScene(projects: { pages: { id: number }[] }[], pads: Pad[]) {
  const order = new Map<number, number>();
  for (const p of projects) for (const g of p.pages) order.set(g.id, order.size);
  const sorted = [...pads].sort((a, b) => (order.get(a.pageId) ?? 0) - (order.get(b.pageId) ?? 0) || a.slot - b.slot);
  const map = new Map<string, { ref: SceneRef; pads: Pad[] }>();
  for (const pad of sorted) for (const ref of pad.config.scenes ?? []) {
    const e = map.get(ref.id) ?? { ref, pads: [] };
    e.pads.push(pad);
    map.set(ref.id, e);
  }
  return [...map.values()];
}

/** The "Сцены Foundry" window: the switch, how it works, and what each scene starts. */
export function ScenesDialog({ onClose }: { onClose: () => void }) {
  const send = useStore((s) => s.send);
  const on = useStore((s) => s.playback?.mix.settings.sceneSound) ?? true;
  const board = useStore((s) => s.board);
  const rooms = useStore((s) => s.playback?.rooms) ?? [];
  const { connected, supported, byId, active } = useScenes();
  const bound = useMemo(() => (board ? padsByScene(board.projects, board.pads) : []), [board]);
  const list = [...bound].sort((a, b) => Number(b.ref.id === active) - Number(a.ref.id === active) || nameOf(a.ref, byId).localeCompare(nameOf(b.ref, byId)));
  const warning = ownPlaylistWarning(bound.map((b) => byId.get(b.ref.id)));
  return (
    <Dialog onClose={onClose} label={tr('Сцены Foundry')} panelClass="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-2">{tr('Сцены Foundry')}</h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-ink-3 hover:text-ink" aria-label={tr('Закрыть')}><Icon name="close" /></button>
      </div>
      <div className="min-h-0 space-y-4 overflow-y-auto p-4">
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => send({ type: 'cmd.mix.settings', settings: { sceneSound: e.target.checked } })} />
          <span>{tr('Сцены Foundry включают свои пэды')}</span>
        </label>
        <ul className="list-disc space-y-1 pl-5 text-xs text-ink-3">
          <li>{tr('Мастер активирует сцену — у всех включаются её пэды. Сцена меняет только то, что для неё заготовлено: есть музыка — сменится музыка, есть эмбиент — сменится эмбиент, звуки прозвучат один раз.')}</li>
          <li>{tr('У сцены нет пэдов — ничего не меняется, стол играет дальше.')}</li>
          <li>{tr('Игрока перетащили на другую сцену, а активна прежняя — Skald сам заводит комнату этой сцены и включает в ней её пэды. Вернулся игрок — вернулся к столу, а пустая комната исчезает. Игроков в комнатах, которые вы сделали сами, Skald не трогает.')}</li>
          <li>{tr('Когда мир только открылся, само ничего не включается: только при смене активной сцены.')}</li>
        </ul>
        <p className="text-xs text-ink-3">{tr('Сцену выбирают в окне пэда: «Изменить», затем пэд, строка «Включать со сценой Foundry». Можно выбрать несколько сцен, а у сцены может быть несколько пэдов — например, музыка и сцена эмбиента.')}</p>
        {!connected && <p className="text-xs text-ink-3">{tr('Foundry не подключён: сцены сработают, когда он подключится.')}</p>}
        {connected && !supported && <p className="text-xs text-warn">{tr('Модуль Skald в Foundry не сообщает сцены: обновите его до 0.16.1 или новее.')}</p>}
        {warning && <p className="text-xs text-warn">{warning}</p>}
        <div className="space-y-2">
          {list.map(({ ref, pads }) => {
            const room = rooms.find((r) => r.scene === ref.id);
            return (
              <div key={ref.id} className={`rounded-lg border px-3 py-2 ${ref.id === active ? 'border-ok/60 bg-ok/10' : 'border-line bg-panel-2'}`}>
                <div className="flex items-center gap-2 text-sm text-ink">
                  <Icon name="scene" className="size-3.5 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate font-medium">{nameOf(ref, byId)}</span>
                  {ref.id === active && <span className="shrink-0 text-xs text-ok">{tr('активна')}</span>}
                  {room && <span className="shrink-0 text-xs text-ink-3">{tr`в комнате: ${room.players.length} ${plural(room.players.length, 'игрок|игрока|игроков')}`}</span>}
                  {connected && supported && !byId.has(ref.id) && <span className="shrink-0 text-xs text-warn">{tr('нет в этом мире')}</span>}
                </div>
                <p className="mt-0.5 truncate text-xs text-ink-3">{pads.map((p) => p.label).join(', ')}</p>
              </div>
            );
          })}
          {!list.length && <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-ink-3">{tr('Пока ни один пэд не привязан к сцене.')}</p>}
        </div>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-bg">{tr('Готово')}</button>
        </div>
      </div>
    </Dialog>
  );
}
