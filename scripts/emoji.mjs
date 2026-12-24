// Makes packages/web/src/emojiData.json, the list behind the emoji button: every emoji with its names and search
// words in Russian and English. The source is the npm package emojibase-data (the words come from Unicode CLDR);
// it is 50 MB, so it is not a dependency. To take in new emoji:
//   npm pack emojibase-data && tar xzf emojibase-data-*.tgz      (in an empty folder)
//   node scripts/emoji.mjs <that folder>/package
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const from = process.argv[2];
if (!from) throw new Error('node scripts/emoji.mjs <folder of the unpacked emojibase-data>');
const read = (lang) => JSON.parse(readFileSync(path.join(from, lang, 'data.json'), 'utf8'));

/** Words a game master looks for and the source does not have. */
const EXTRA = {
  '⚔️': 'меч бой битва сражение война драка battle fight war', '🗡️': 'меч sword предательство убийца кинжал betrayal assassin', '🤺': 'меч дуэль duel', '🛡️': 'защита рыцарь defence knight', '🏹': 'охота охотник лучник hunt archer',
  '👾': 'босс boss', '👹': 'босс монстр демон злодей boss demon villain', '👿': 'злодей злость villain', '😈': 'злодей хитрость villain', '🦹': 'злодей villain', '🧛': 'злодей граф villain',
  '🏃': 'погоня побег chase escape', '🚓': 'погоня полиция chase', '🏇': 'погоня chase', '🕵️': 'расследование стелс слежка тайна investigation stealth', '🥷': 'стелс вор кража убийца stealth thief', '👁️': 'стелс слежка stealth',
  '💰': 'кража вор ограбление сокровище добыча богатство theft heist loot', '🎰': 'азарт gambling', '🃏': 'азарт карты gambling', '🎲': 'азарт игра настолка gambling tabletop',
  '🍺': 'таверна бар паб tavern', '🍻': 'таверна бар паб tavern', '🏕️': 'привал отдых лагерь rest camp', '🔥': 'костер пожар эпик epic', '🗺️': 'путешествие приключение поход travel adventure', '🧭': 'исследование путешествие exploration',
  '🥾': 'путешествие поход travel', '🏰': 'фэнтези фентези крепость подземелье fantasy castle dungeon', '🕳️': 'подземелье пещера dungeon cave', '⛓️': 'тюрьма плен подземелье prison dungeon', '🧌': 'пещера босс cave',
  '🧙': 'фэнтези фентези магия заклинание волшебник fantasy magic wizard', '🧝': 'фэнтези фентези fantasy', '🐉': 'фэнтези фентези босс fantasy boss', '🪄': 'магия заклинание spell', '🔮': 'магия предсказание тайна гадалка mystery', '✨': 'магия чудо magic',
  '🛸': 'фантастика пришельцы нло scifi', '🚀': 'фантастика scifi', '🤖': 'фантастика киберпанк scifi cyberpunk', '🦾': 'киберпанк cyberpunk', '🌃': 'киберпанк нуар город cyberpunk noir', '🏴‍☠️': 'пират пираты pirate',
  '🤠': 'вестерн western', '🌵': 'вестерн western', '⚖️': 'суд court', '👑': 'король королева власть king', '🏛️': 'храм древность temple', '⛪': 'храм temple', '⛩️': 'храм temple',
  '🤔': 'загадка тайна mystery', '❓': 'загадка тайна mystery', '🧩': 'загадка mystery', '😨': 'тревога anxiety', '😰': 'тревога', '😱': 'ужас хоррор horror', '😔': 'меланхолия melancholy', '🥀': 'меланхолия потеря грусть melancholy loss',
  '😢': 'драма drama', '🎭': 'драма театр drama', '💔': 'потеря расставание loss', '🪦': 'потеря похороны смерть loss funeral', '⚰️': 'потеря loss', '🕯️': 'потеря память ритуал loss ritual', '😎': 'дерзость эпик крутость epic', '😏': 'дерзость swagger',
  '🌟': 'надежда эпик hope epic', '🌅': 'надежда рассвет hope', '🕊️': 'надежда мир спокойствие hope', '🥰': 'нежность романтика tenderness', '❤️': 'романтика romance', '🌹': 'романтика romance', '😌': 'спокойствие calm', '🍃': 'спокойствие calm',
  '🤪': 'веселье безумие fun', '🥳': 'веселье праздник fun', '🎉': 'веселье fun', '😡': 'ярость rage', '🎬': 'финал титры credits', '🎞️': 'монтаж montage', '🏁': 'финал final', '🏆': 'победа торжество victory', '🎺': 'фанфары оркестр торжество fanfare orchestra',
  '🎻': 'оркестр струнные классика orchestra strings', '🎼': 'классика оркестр classical orchestra', '🎤': 'песня вокал song vocals', '🎹': 'клавишные пианино орган синтезатор keys', '🎸': 'рок метал metal', '🎷': 'джаз блюз jazz blues', '🎧': 'лоу-фай lofi',
  '🎛️': 'электроника electronic', '🎚️': 'электроника electronic', '💿': 'хип-хоп hiphop', '🪕': 'кантри фолк country folk', '🪗': 'фолк folk', '🥁': 'ритм rhythm', '👼': 'хор choir', '📻': 'ретро retro',
  '🎄': 'дед мороз новогодний рождественский', '🎅': 'новогодний рождественский', '⛄': 'новый год новогодний', '☃️': 'новый год новогодний', '❄️': 'новый год новогодний new year', '🎆': 'новый год new year', '🎇': 'новый год new year', '🥂': 'новый год new year', '🍾': 'новый год new year', '🎁': 'новый год new year', '🦌': 'новый год рождество christmas', '🛷': 'новый год рождество christmas',
  '🎃': 'хэллоуин хеллоуин', '👻': 'хэллоуин хеллоуин', '🩸': 'ранение рана wound', '☠️': 'яд poison', '🧪': 'яд алхимия зелье poison alchemy potion', '⚗️': 'зелье potion', '⛈️': 'буря storm', '🌊': 'океан',
};

/** The same the other way round: a word and the emoji it should find. */
const WORDS = {
  'весна spring': '🌸 🌷 🌱 🐣 🌼 🦋', 'лето summer': '☀️ 🏖️ 🌻 🍉 🌞', 'осень autumn fall': '🍂 🍁 🎃 🌧️ 🍄', 'зима winter': '❄️ ⛄ ☃️ 🌨️ 🏔️ 🎿 🛷 ⛸️ 🧣 🧤 🥶',
  'ночь night': '🌃 🌙 🌌 🌠 🦉', 'утро morning': '🌅 🌄 🐓 ☕', 'маска mask': '🎭 👺 👹 🥷', 'грусть печаль sadness': '😢 😔 😭 😞 💔 🌧️', 'злость гнев anger': '😡 😠 🤬 💢',
  'призрак дух ghost spirit': '👻', 'проклятие curse': '💀 🧿 🪬 🕯️', 'некромант necromancer': '💀 🧟 ⚰️ 🪦', 'культ ритуал cult ritual': '🕯️ 📿 🔮 🩸 🔯', 'демон ад demon hell': '👿 😈 👹 🔥',
  'чудовище монстр monster': '👾 👹 👺 🧌 🐲 🐙 🦑', 'лес forest': '🌳 🌲 🌿 🍄 🦌 🐺', 'море океан sea ocean': '🌊 ⛵ 🚢 ⚓ 🐙 🐋', 'болото swamp': '🐸 🐊 🌿', 'пустыня desert': '🏜️ 🌵 🐪', 'деревня село village': '🏘️ 🛖 🌾 🐓',
  'город city': '🏙️ 🌆 🌃', 'руины развалины ruins': '🏚️ 🏛️', 'тюрьма prison': '⛓️ 🔒 🚔 👮', 'корабль ship': '⛵ 🏴‍☠️ 🚢', 'сокровище клад treasure': '💎 💰 🪙 👑', 'ведьма witch': '🧙‍♀️ 🔮 🧹 🐈‍⬛', 'оборотень werewolf': '🐺 🌕',
  'армия войско army': '💂 🪖 ⚔️ 🎖️', 'взрыв explosion': '💥 💣 🧨', 'погода weather': '☀️ 🌧️ ⛈️ ❄️ 🌫️ 🌪️', 'зомби zombie апокалипсис apocalypse': '🧟 ☣️ ☢️', 'клуб дискотека вечеринка club disco': '🪩 💃 🕺 🎧 🍸',
};

const bare = (s) => s.replace(/\uFE0F/g, '');
const extra = new Map(Object.entries(EXTRA).map(([k, v]) => [bare(k), v]));
for (const [word, list] of Object.entries(WORDS)) for (const e of list.split(' ')) extra.set(bare(e), `${extra.get(bare(e)) ?? ''} ${word}`.trim());
const words = (tags) => tags.join(' ').replace(/[^\p{L}\p{N}-]+/gu, ' ').trim();
const en = new Map(read('en').map((e) => [e.hexcode, e]));
const rows = read('ru').filter((e) => e.group !== undefined && e.group !== 2).sort((a, b) => a.order - b.order).map((e) => {
  const more = extra.get(bare(e.emoji));
  extra.delete(bare(e.emoji));
  const same = en.get(e.hexcode);
  return [e.emoji, e.group, e.version, e.label, same.label, [words(e.tags), words(same.tags), more].filter(Boolean).join(' ')];
});
if (extra.size) throw new Error(`Not in the source: ${[...extra.keys()].join(' ')}`);
writeFileSync(new URL('../packages/web/src/emojiData.json', import.meta.url), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
console.log(`${rows.length} emoji`);
