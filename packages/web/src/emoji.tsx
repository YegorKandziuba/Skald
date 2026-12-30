// The button by the name of a tag or a category: it opens a list of emoji and puts one in front of the name.
// First come the ones a game needs; every other is in a section of its own or found by a word.
import { useEffect, useMemo, useState } from 'react';
import { leadingEmoji, withEmoji } from './emojiName.ts';
import { indexEmoji, searchEmoji, type EmojiRow } from './emojiSearch.ts';
import { Popover } from './Popover.tsx';
import { FindTag } from './tags.tsx';
import { lang, tr } from './i18n.ts';

const split = (s: string) => s.split(' ');
const GAME: readonly [string, string[]][] = [
  [tr('Сцена'), split('⚔️ 🗡️ 🛡️ 🏹 💥 🔥 💣 🏃 🏇 🚗 🚂 ⛵ ✈️ 🕵️ 🔍 🧩 🗝️ 🧭 🗺️ 🥾 🏕️ 🍺 🍷 🍽️ 🎲 🎰 💬 🤝 ⚖️ 🎬 🎞️ 📺 📻 📖 📜 ⏳')],
  [tr('Места'), split('🏰 🏯 🏛️ 🏙️ 🌃 🏘️ 🏚️ 🏠 🏥 🏫 🏭 🛕 ⛪ ⛩️ 🎪 🏝️ 🏜️ 🏔️ 🌋 🌲 🌳 🌾 🌊 🌉 🕳️ ⚓ 🛤️ 🚢 🚀 🛸 🪐')],
  [tr('Настроение'), split('😀 😄 😎 😌 🥰 😍 🥹 😢 😭 😔 😨 😱 😡 🤬 😈 😏 🤔 😴 🤪 🫣 😐 ❤️ 💔 🖤 💙 💛 ✨ 🌟 ☀️ 🌤️ 🌧️ ⛈️ 🌫️ 🌙 🌈 🕊️')],
  [tr('Праздники'), split('🎄 🎅 🤶 ❄️ ☃️ ⛄ 🦌 🛷 🎁 🎆 🎇 🧨 🥂 🍾 🎉 🎊 🥳 🎂 🎈 🎃 👻 🕸️ 💘 💐 💍 💒 🥚 🐣 🍀 🎭 🏮 🎏')],
  [tr('Музыка'), split('🎵 🎶 🎼 🎤 🎧 🎸 🎻 🎹 🎷 🎺 🥁 🪕 🪗 🪈 🪇 🎙️ 🔊 🔉 🔇 🔔 📯 🎚️ 🎛️ 💿 📀')],
  [tr('Существа'), split('🧙 🧝 🧛 🧟 🧞 🧜 🧚 🧌 🦸 🦹 🥷 🤴 👸 👑 💂 👮 🤠 🧑‍🚀 🤖 👽 👾 👹 👺 💀 ☠️ 🐉 🐲 🦄 🐺 🐻 🦁 🐎 🦅 🦉 🦇 🐍 🕷️ 🐙 🦈 🐱 🐶 👁️')],
  [tr('Предметы и знаки'), split('🔮 🪄 📿 ⚰️ 🪦 🩸 🧪 ⚗️ ⛓️ 💎 💰 🌹 🥀 🍂 🌸 ⚙️ 🔧 💻 📱 🕯️ 💡 🔒 ⚡ ☢️ ☣️ ⚠️ ⛔ ✅ ❌ ❓ ❗ ⭐ 💯 🏴‍☠️ 🏁 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪')],
];
/** The sections of the full list: a picture for the button, the name, the number in emojiData.json. */
const SECTIONS: readonly [string, string, number][] = [
  ['😀', tr('Смайлики и эмоции'), 0], ['👋', tr('Люди и жесты'), 1], ['🐻', tr('Животные и природа'), 3], ['🍔', tr('Еда и напитки'), 4],
  ['🚗', tr('Места, транспорт, погода'), 5], ['⚽', tr('Занятия и праздники'), 6], ['💡', tr('Вещи'), 7], ['🔣', tr('Символы'), 8], ['🏁', tr('Флаги'), 9],
];

const CELL = 24;
const COLUMNS = 32;
const COUNTRY = /^\p{Regional_Indicator}|[\u{E0020}-\u{E007F}]/u;
/** The emoji this computer has no picture for: ones newer than its font, and country flags on Windows. Each is drawn
 *  in pure red: one that comes out all red is a plain sign, not a picture; one much too wide has fallen into parts. */
function withoutPicture(rows: readonly EmojiRow[]): Set<string> {
  const suspects = ['😀', '🇺🇦', ...rows.filter((r) => r[2] >= 12 && !COUNTRY.test(r[0])).map((r) => r[0])];
  const canvas = document.createElement('canvas');
  canvas.width = CELL * COLUMNS;
  canvas.height = CELL * Math.ceil(suspects.length / COLUMNS);
  const c = canvas.getContext('2d', { willReadFrequently: true });
  if (!c) return new Set();
  c.font = '16px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  c.textBaseline = 'top';
  c.fillStyle = '#f00';
  const wide = c.measureText('😀').width * 1.4;
  // One in parts is not drawn: it would run over into its neighbour's place.
  const inParts = suspects.map((e) => c.measureText(e).width > wide);
  suspects.forEach((e, i) => { if (!inParts[i]) c.fillText(e, (i % COLUMNS) * CELL + 1, Math.floor(i / COLUMNS) * CELL + 3); });
  const { data } = c.getImageData(0, 0, canvas.width, canvas.height);
  const picture = (i: number) => {
    const [left, top] = [(i % COLUMNS) * CELL, Math.floor(i / COLUMNS) * CELL];
    for (let y = top; y < top + CELL; y++) for (let x = left; x < left + CELL; x++) {
      const at = (y * canvas.width + x) * 4;
      if (data[at + 3]! > 200 && (data[at]! < 250 || data[at + 1]! > 5 || data[at + 2]! > 5)) return true;
    }
    return false;
  };
  if (!picture(0)) return new Set(); // the browser does not let the page look: nothing is known, all are shown
  const none = new Set(suspects.filter((e, i) => i > 1 && !picture(i)));
  if (!picture(1)) for (const [e] of rows) if (COUNTRY.test(e)) none.add(e);
  return none;
}

interface Full { rows: EmojiRow[]; index: ReturnType<typeof indexEmoji>; names: Map<string, string>; none: Set<string> }
let full: Promise<Full> | null = null;
/** The full list is a file of its own, fetched when the window is first opened. */
const loadFull = () => full ??= import('./emojiData.json').then(({ default: data }) => {
  const all = data as unknown as EmojiRow[];
  const none = withoutPicture(all);
  const rows = all.filter((r) => !none.has(r[0]));
  return { rows, none, index: indexEmoji(rows), names: new Map(rows.map((r) => [r[0], lang === 'ru' ? r[3] : r[4]])) };
}).catch((e: unknown) => { full = null; throw e; });

function EmojiList({ now, onPick }: { now: string; onPick: (emoji: string) => void }) {
  const [data, setData] = useState<Full | null>(null);
  const [failed, setFailed] = useState(false);
  const [find, setFind] = useState('');
  const [section, setSection] = useState<number | null>(null);
  useEffect(() => {
    let here = true;
    loadFull().then((d) => here && setData(d), () => here && setFailed(true));
    return () => { here = false; };
  }, []);
  const found = useMemo(() => (find.trim() && data ? searchEmoji(data.index, find).map((r) => r[0]) : []), [data, find]);

  const grid = (list: readonly string[], first = false) => (
    <div className="grid grid-cols-9 gap-0.5">
      {list.map((e, i) => {
        const name = data?.names.get(e) ?? e;
        return (
          <button key={e} type="button" onClick={() => onPick(e)} aria-pressed={e === now} aria-label={name} title={name}
            className={`grid aspect-square place-items-center rounded-md text-xl leading-none hover:bg-panel-2 ${e === now || (first && i === 0) ? 'bg-panel-2 ring-1 ring-ink-3' : ''}`}>{e}</button>
        );
      })}
    </div>
  );
  const note = (text: string) => <p className="py-8 text-center text-sm text-ink-3">{text}</p>;
  const waiting = () => note(failed ? tr('Skald не загрузил список. Закройте окно. Потом откройте его снова.') : tr('Загрузка…'));
  const tab = (picture: string, name: string, value: number | null) => {
    const on = !find.trim() && section === value;
    return (
      <button key={name} type="button" onClick={() => { setSection(value); setFind(''); }} aria-pressed={on} aria-label={name} title={name}
        className={`grid h-8 min-w-0 flex-1 place-items-center rounded-md text-base leading-none ${on ? 'bg-panel-2 ring-1 ring-ink-3' : 'opacity-60 grayscale hover:opacity-100 hover:grayscale-0'}`}>{picture}</button>
    );
  };

  return (
    <>
      <FindTag value={find} onChange={setFind} onEnter={() => found[0] && onPick(found[0])} placeholder={tr('Найти эмодзи: снег, дракон, меч…')} autoFocus={matchMedia('(pointer: fine)').matches} />
      <div className="mt-2 flex gap-0.5 border-b border-line pb-2">
        {tab('🎲', tr('Для игры'), null)}
        {SECTIONS.map(([picture, name, group]) => tab(picture, name, group))}
      </div>
      {/* A list of its own for every section: a new one starts from the top. */}
      <div key={find.trim() || String(section)} className="h-72 overflow-y-auto py-2 pr-1">
        {find.trim() ? (!data ? waiting() : found.length ? grid(found, true) : note(tr('Ничего не найдено. Впишите другое слово.')))
          : section === null ? (
            <div className="space-y-3">
              {GAME.map(([title, list]) => (
                <div key={title}>
                  <h4 className="mb-1 text-xs font-semibold text-ink-3">{title}</h4>
                  {grid(data ? list.filter((e) => !data.none.has(e)) : list)}
                </div>
              ))}
            </div>
          ) : !data ? waiting() : (
            <>
              <h4 className="mb-1 text-xs font-semibold text-ink-3">{SECTIONS.find((s) => s[2] === section)?.[1]}</h4>
              {grid(data.rows.filter((r) => r[1] === section).map((r) => r[0]))}
            </>
          )}
      </div>
    </>
  );
}

export function EmojiButton({ name, max, onName, className = 'size-7' }: { name: string; /** Characters a name may have. */ max: number; onName: (name: string) => void; className?: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const now = leadingEmoji(name);
  const put = (emoji: string) => { onName(withEmoji(name, emoji, max)); setAnchor(null); };
  const label = tr('Эмодзи перед названием');
  return (
    <>
      <button type="button" onClick={(e) => setAnchor(e.currentTarget)} aria-haspopup="dialog" aria-expanded={!!anchor} aria-label={label} title={label}
        className={`grid shrink-0 place-items-center rounded-md border border-line group text-base leading-none hover:border-ink-3 ${className}`}>
        <span className="opacity-45 grayscale group-hover:opacity-100 group-hover:grayscale-0">😀</span>
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} label={label} className="w-88 p-3">
          <EmojiList now={now} onPick={put} />
          <div className="flex items-center gap-2 border-t border-line pt-2.5">
            <p className="min-w-0 flex-1 text-xs text-ink-3">{tr('Любой другой эмодзи можно вписать прямо в название.')}</p>
            {now && <button type="button" onClick={() => put('')} className="h-7 shrink-0 rounded-md border border-line px-2 text-xs text-ink-2 hover:text-ink">{tr('Убрать')}</button>}
          </div>
        </Popover>
      )}
    </>
  );
}
