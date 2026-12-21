# Making a theme for Skald

*По-русски — [ниже](#по-русски).*

A theme changes how the console looks: colours, backgrounds, fonts, shapes. It is a folder with two files. It needs
no programming, no build and no developer tools: Skald shows every change the moment you save a file.

## Start

1. In Skald open **Settings → Your own themes and languages → Make a theme**, give it a name.
   Skald makes the folder from the template, switches the console to the new theme and opens the folder.
   *(Or copy [templates/theme](../templates/theme) from this repository into the themes folder: its path is shown
   in the same section of the settings.)*
2. Open `theme.json` in any text editor and change the colours. Save: the console changes at once.
3. For more, write CSS in `theme.css`.

## theme.json

```json
{
  "name": "Night tavern",
  "authors": ["Your name"],
  "version": "1.0.0",
  "base": "classic",
  "hint": "One line about the theme",
  "colors": { "bg": "#0b0f14", "panel": "#151c24", "deckA": "#6e9bd8" },
  "fonts": [{ "family": "Tavern", "src": "fonts/Tavern.woff2", "weight": "400" }],
  "css": "theme.css"
}
```

| Field | What it is |
|---|---|
| `name`, `authors`, `version`, `hint` | Shown in the theme list and in the settings. |
| `base` | The built-in theme yours is drawn over: `classic` (calm panels), `studio` (DJ hardware: jogs, knobs, LED meters) or `fantasy` (leather and brass). The base gives the layout and the controls. |
| `colors` | The console's colours. Any you leave out stay as in the base. |
| `fonts` | Font files in the folder; use them in `theme.css` by their `family`. `.woff2` is best. |
| `css` | Your style file (optional). |

Colours (any CSS colour: `#0b0f14`, `rgb(…)`, `oklch(…)`):

| Key | Used for |
|---|---|
| `bg`, `panel`, `panel2` | Page background; panels and windows; raised parts inside them |
| `line` | Borders |
| `ink`, `ink2`, `ink3` | Text: main, secondary, dim |
| `deckA`, `deckB` | Deck A and B: waveforms, rings, labels |
| `music`, `ambience`, `sfx` | The three kinds of sound: pads, tags, buses |
| `ok`, `warn`, `err` | Status: fine, attention, error |

On the `studio` and `fantasy` bases the hardware itself (metal, leather, brass) keeps its materials: the colours
change the decks, the kinds of sound, the text and the windows, and the hardware's surfaces are restyled in
`theme.css`. For a theme that is mostly about colour, `classic` is the easiest base.

In CSS these are the variables `--color-bg`, `--color-panel`, `--color-panel-2`, `--color-line`, `--color-ink`,
`--color-ink-2`, `--color-ink-3`, `--color-deck-a`, `--color-deck-b`, `--color-music`, `--color-ambience`,
`--color-sfx`, `--color-ok`, `--color-warn`, `--color-err`, and the fonts are `--font-sans` and `--font-display`.

## theme.css

Start every rule with `[data-skin]`: the rule then wins over the base theme's own rule for the same thing.

```css
[data-skin] body { background: url("images/wood.webp") center / cover; }
[data-skin] { --font-sans: "Tavern", system-ui, sans-serif; }
[data-skin] .st-pad { border-radius: 14px; }
```

To find what to style, open the console in Chrome or Edge (`http://localhost:30100`), right-click the part →
**Inspect**. The parts of the hardware console (bases `studio` and `fantasy`) are named `.st-…`: `.st-deck` a deck,
`.st-ring` the jog ring, `.st-display` a deck's screen, `.st-knob` a knob, `.st-xfader` the crossfader,
`.st-pad` a pad, `.st-btn` a button, `.st-led` a lamp, `.st-panic` the panic stop, `.st-header` the top bar,
`.st-rtable` / `.st-rdeck` the table and the rooms. These names stay from version to version; the rest of the page
(the library, the settings) is styled through the colour variables.

**Not allowed**, so that a theme can never track or slow anyone: nothing from the internet (`url(https://…)`,
`@import`): put pictures and fonts in the folder and use relative paths. Scripts are not loaded. A theme that breaks
this shows its colours only, and the settings say why.

## Speed

The console runs during a game, often on a laptop that also runs Foundry, and on phones. Skald's own themes keep
these rules, and so should yours:

- **Animate only `transform` and `opacity`.** Never `width`, `height`, `top/left`, `box-shadow`, `filter`,
  `background` or colours: each frame of those is repainted by the processor.
- **A glow is a separate layer** (a `::before`/`::after` with the shadow drawn once) whose `opacity` changes.
- **No endless animations on large areas.** A slow spin of a small picture is fine; a pulsing full-screen gradient
  is not.
- **Blur** (`backdrop-filter`, `filter: blur`) only on small parts that do not move.
- Big pictures: `.webp`, no larger than the screen.

Developers can measure a theme with `npm run perf` (see [the README](../README.md#для-разработчиков)): it reports
repaints per second and processor time for each theme with a deck playing.

## Sharing

Zip the folder (right-click → Send to → Compressed folder) and send the `.zip`. Others install it in
**Settings → Install from .zip…**. With the repository: `npm run addons -- zip path/to/theme` packs it and
`npm run addons -- check path/to/theme` lists the problems.

## По-русски

Тема — папка с файлами `theme.json` (название, основа, цвета) и `theme.css` (свои стили). Программировать не нужно:
пульт показывает изменения сразу после сохранения файла.

1. **Настройки → Свои темы и языки → Создать тему.** Skald создаст папку по шаблону, включит тему и откроет папку.
2. В `theme.json` поменяйте цвета (таблица выше): `bg` — фон, `panel` — панели, `ink` — текст, `deckA`/`deckB` —
   деки, `music`/`ambience`/`sfx` — виды звука. Основа `base`: `classic`, `studio` или `fantasy`. В «Студии» и
   «Фэнтези» металл и кожа пульта остаются своими — их меняют в `theme.css`; для темы «про цвета» удобнее `classic`.
3. Для большего — CSS в `theme.css`, каждое правило начинайте с `[data-skin]`. Что как называется, видно в Chrome:
   правая кнопка на детали пульта → «Просмотреть код».
4. Нельзя загружать что-либо из интернета: картинки и шрифты кладите в папку темы.
5. Скорость: анимируйте только `transform` и `opacity`, свечение — отдельным слоем с меняющейся прозрачностью,
   без бесконечных анимаций на больших площадях.
6. Поделиться: запакуйте папку в `.zip`; её ставят в настройках кнопкой «Установить из .zip…».
