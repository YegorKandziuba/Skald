// The state of the whole link (console ↔ server ↔ Foundry ↔ players), shared by both themes' headers.
import { useStore } from './store.ts';
import { tr, translate } from './i18n.ts';

/**
 * One status line for the whole link: console ↔ server ↔ Foundry ↔ players. Quiet and green when all is well;
 * a bright strip when the players will not hear the deck, saying why.
 */
export function useLinkState() {
  const link = useStore((s) => s.link);
  const foundry = useStore((s) => s.foundry);
  const all = foundry.players ?? [];
  const players = all.filter((p) => !p.isGM);
  // The game master's own client counts only when a track failed there (not having clicked yet is the GM's own
  // business); playing alone, without players, it is the only one that can say a file is missing.
  const deaf = [...all.filter((p) => p.isGM && p.error), ...players.filter((p) => !p.unlocked || p.error)];
  let tone: 'ok' | 'warn' | 'err' = 'ok';
  let title = '';
  let detail = '';
  if (link !== 'online') {
    tone = 'err';
    title = link === 'connecting' ? tr('Подключение к Skald…') : tr('Нет связи со Skald');
    detail = tr('Пульт переподключится сам, как только сервер снова будет доступен.');
  } else if (!foundry.connected) {
    tone = 'err';
    title = tr('Foundry не подключён — игроки ничего не услышат');
    detail = tr('Откройте мир в Foundry под мастером: модуль «Skald» подключится сам.');
  } else if (deaf.length) {
    tone = 'warn';
    title = tr`Не слышат: ${deaf.map((p) => p.name).join(', ')}`;
    detail = deaf.map((p) => (p.error ? `${p.name}: ${translate(p.error)}` : tr`${p.name} ещё не кликнул в окне Foundry — браузер не даёт звуку играть до первого клика`)).join(' · ');
    if (deaf.some((p) => p.error?.includes('не загрузился'))) detail += tr(' · Foundry не нашёл файл: проверьте в настройках Skald папку Data Foundry.');
  }
  const heard = players.filter((p) => p.unlocked && !p.error).length;
  return { tone, title, detail, heard, players: players.length, world: foundry.world, user: foundry.user };
}
