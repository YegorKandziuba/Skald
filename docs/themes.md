# Making a theme for Skald

*По-русски — [ниже](#по-русски).*

A theme changes the appearance of the console: colors, backgrounds, fonts and shapes. A theme is a folder with two files. You do not write a program. The console shows each change when you save a file.

## Make a theme

1. Open "Settings" → "Appearance" → "Your own themes and languages".
2. Click "Make a theme".
3. Enter the name of the theme. Skald makes a folder, turns on the theme and opens the folder.
4. Open `theme.json` in a text editor.
5. Change the colors.
6. Save the file. The console shows the change immediately.
7. If you know CSS, add your styles to `theme.css`.

You can also copy the folder [templates/theme](../templates/theme) from this repository. Put it into the folder of themes. The settings show the path to this folder.

## The file theme.json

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

| Field | Function |
|---|---|
| `name`, `authors`, `version`, `hint` | The settings show these texts in the list of themes. |
| `base` | The built-in theme below your theme. It gives the layout and the controls. |
| `colors` | The colors of the console. A color that you do not write stays as in the base. |
| `fonts` | The font files in the folder. In `theme.css`, use a font by its `family`. The best format is `.woff2`. |
| `css` | The file with your styles. It is not mandatory. |

The base can be one of four themes:

- `classic` has calm panels.
- `studio` is DJ equipment with jogs, knobs and LED meters.
- `fantasy` is leather and brass.
- `rift` is black stone with light in its cracks.

If your theme changes only colors, use `classic`. In the other bases, the metal, the leather and the stone keep their colors. To change them, use `theme.css`.

## Colors

You can write a color in any CSS format: `#0b0f14`, `rgb(…)` or `oklch(…)`.

| Key | Function |
|---|---|
| `bg` | The background of the page |
| `panel`, `panel2` | The panels and windows, and the raised parts in them |
| `line` | The borders |
| `ink`, `ink2`, `ink3` | The text: primary, secondary and dim |
| `deckA`, `deckB` | Deck A and deck B: waveform, ring and labels |
| `music`, `ambience`, `sfx` | The three types of sound: music, ambience and sounds |
| `ok`, `warn`, `err` | The status: correct, caution and error |

In `theme.css`, the same colors are variables:

- `--color-bg`, `--color-panel`, `--color-panel-2`, `--color-line`
- `--color-ink`, `--color-ink-2`, `--color-ink-3`
- `--color-deck-a`, `--color-deck-b`
- `--color-music`, `--color-ambience`, `--color-sfx`
- `--color-ok`, `--color-warn`, `--color-err`

The variables of the fonts are `--font-sans` and `--font-display`.

## The file theme.css

Start each rule with `[data-skin]`. Then your rule replaces the rule of the base theme.

```css
[data-skin] body { background: url("images/wood.webp") center / cover; }
[data-skin] { --font-sans: "Tavern", system-ui, sans-serif; }
[data-skin] .st-pad { border-radius: 14px; }
```

To find the name of a part:

1. Open the console in Chrome or Edge: `http://localhost:30100`.
2. Right-click the part.
3. Select "Inspect".

These names stay the same in each version. The names `.st-…` are in all the bases:

| Name | Part |
|---|---|
| `.st-header` | The top bar |
| `.st-deck`, `.st-display` | A deck and its screen |
| `.st-ring` | The ring of the jog |
| `.st-knob`, `.st-xfader` | A knob and the crossfader |
| `.st-pad` | A pad |
| `.st-btn`, `.st-led` | A button and a lamp |
| `.st-panic` | The button "Panic stop" |
| `.st-rtable`, `.st-rdeck` | The table and a room |
| `.pl-cover`, `.pl-name` | The cover and the name of a playlist |
| `.pl-play`, `.pl-round` | The large button and the round buttons of a playlist |
| `.pl-well`, `.pl-row` | The frame of the track list and a track in it |
| `.pl-item` | A playlist in the left column |
| `.dlg`, `.ctx`, `.pop` | A window, a right-click menu and a small pop-up window |

The library and the settings do not have such names. Change them with the color variables.

> **CAUTION.** Do not put `isolation`, `transform` or `filter` on `.st-module` or `.st-deck`. The windows that open from a deck go below the other panels.

## What a theme cannot do

- A theme cannot load files from the internet. Skald does not accept `url(https://…)` and `@import`.
- A theme cannot start scripts.

Put the pictures and the fonts into the folder of the theme. Use relative paths. If a theme does not obey these rules, Skald shows only its colors. The settings show the cause.

## Speed

The console operates during a game, frequently on a laptop together with Foundry. Obey these rules:

- Animate only `transform` and `opacity`. The processor draws each frame of all other animations.
- Make a glow as a separate layer. Change only the `opacity` of this layer.
- Do not animate large areas without an end. A small picture that turns slowly is satisfactory.
- Use blur only on small parts that do not move.
- Use `.webp` pictures. A picture must not be larger than the screen.

The command `npm run perf` measures the load of each theme. The [README](../README.md#для-разработчиков) shows how to start Skald from its code.

## Send the theme to other GMs

1. Pack the folder into a `.zip`.
2. Send the `.zip`.
3. The other GM opens "Your own themes and languages" in the settings.
4. The other GM clicks "Install from .zip…".

In the repository, two commands help you:

- `npm run addons -- check path/to/theme` shows the errors.
- `npm run addons -- zip path/to/theme` makes the `.zip`.

# По-русски

Тема меняет вид пульта: цвета, фон, шрифты и формы. Тема — это папка с двумя файлами. Вы не пишете программу. Пульт показывает каждое изменение, когда вы сохраняете файл.

## Как создать тему

1. Откройте «Настройки» → «Внешний вид» → «Свои темы и языки».
2. Нажмите «Создать тему».
3. Впишите название темы. Skald создаст папку, включит тему и откроет папку.
4. Откройте `theme.json` в текстовом редакторе.
5. Измените цвета.
6. Сохраните файл. Пульт сразу покажет изменение.
7. Если вы знаете CSS, добавьте свои стили в `theme.css`.

Вы можете также скопировать папку [templates/theme](../templates/theme) из этого репозитория. Положите её в папку тем. Настройки показывают путь к этой папке.

## Файл theme.json

```json
{
  "name": "Ночная таверна",
  "authors": ["Ваше имя"],
  "version": "1.0.0",
  "base": "classic",
  "hint": "Одна строка о теме",
  "colors": { "bg": "#0b0f14", "panel": "#151c24", "deckA": "#6e9bd8" },
  "fonts": [{ "family": "Tavern", "src": "fonts/Tavern.woff2", "weight": "400" }],
  "css": "theme.css"
}
```

| Поле | Назначение |
|---|---|
| `name`, `authors`, `version`, `hint` | Настройки показывают эти тексты в списке тем. |
| `base` | Встроенная тема под вашей темой. Она даёт расположение и органы управления. |
| `colors` | Цвета пульта. Цвет, который вы не указали, остаётся как в основе. |
| `fonts` | Файлы шрифтов в папке. В `theme.css` указывайте шрифт по его `family`. Лучший формат — `.woff2`. |
| `css` | Файл с вашими стилями. Он не обязателен. |

Основой может быть одна из четырёх тем:

- `classic` — спокойные панели.
- `studio` — диджейское оборудование с джогами, ручками и индикаторами.
- `fantasy` — кожа и латунь.
- `rift` — чёрный камень со светом в трещинах.

Если ваша тема меняет только цвета, возьмите `classic`. В других основах металл, кожа и камень сохраняют свой цвет. Чтобы изменить его, используйте `theme.css`.

## Цвета

Вы можете записать цвет в любом формате CSS: `#0b0f14`, `rgb(…)` или `oklch(…)`.

| Ключ | Назначение |
|---|---|
| `bg` | Фон страницы |
| `panel`, `panel2` | Панели и окна, выпуклые части в них |
| `line` | Границы |
| `ink`, `ink2`, `ink3` | Текст: главный, второй и тусклый |
| `deckA`, `deckB` | Дека A и дека B: волна, кольцо и надписи |
| `music`, `ambience`, `sfx` | Три типа звука: музыка, эмбиент и звуки |
| `ok`, `warn`, `err` | Состояние: норма, внимание и ошибка |

В `theme.css` эти же цвета — переменные:

- `--color-bg`, `--color-panel`, `--color-panel-2`, `--color-line`
- `--color-ink`, `--color-ink-2`, `--color-ink-3`
- `--color-deck-a`, `--color-deck-b`
- `--color-music`, `--color-ambience`, `--color-sfx`
- `--color-ok`, `--color-warn`, `--color-err`

Переменные шрифтов — `--font-sans` и `--font-display`.

## Файл theme.css

Начинайте каждое правило с `[data-skin]`. Тогда ваше правило заменяет правило основы.

```css
[data-skin] body { background: url("images/wood.webp") center / cover; }
[data-skin] { --font-sans: "Tavern", system-ui, sans-serif; }
[data-skin] .st-pad { border-radius: 14px; }
```

Чтобы найти название детали:

1. Откройте пульт в Chrome или Edge: `http://localhost:30100`.
2. Нажмите на деталь правой кнопкой мыши.
3. Выберите «Просмотреть код».

Эти названия не меняются от версии к версии. Названия `.st-…` есть во всех основах:

| Название | Деталь |
|---|---|
| `.st-header` | Верхняя строка |
| `.st-deck`, `.st-display` | Дека и её экран |
| `.st-ring` | Кольцо джога |
| `.st-knob`, `.st-xfader` | Ручка и кроссфейдер |
| `.st-pad` | Пэд |
| `.st-btn`, `.st-led` | Кнопка и лампа |
| `.st-panic` | Кнопка «Аварийный стоп» |
| `.st-rtable`, `.st-rdeck` | Общий стол и комната |
| `.pl-cover`, `.pl-name` | Обложка и название плейлиста |
| `.pl-play`, `.pl-round` | Большая кнопка и круглые кнопки плейлиста |
| `.pl-well`, `.pl-row` | Рамка списка треков и трек в нём |
| `.pl-item` | Плейлист в левой колонке |
| `.dlg`, `.ctx`, `.pop` | Окно, меню правой кнопки мыши и маленькое всплывающее окно |

Библиотека и настройки не имеют таких названий. Меняйте их цвета через переменные.

> **ВНИМАНИЕ.** Не задавайте `isolation`, `transform` или `filter` для `.st-module` и `.st-deck`. Окна, которые открывает дека, уйдут под другие панели.

## Чего тема не может

- Тема не может загружать файлы из интернета. Skald не принимает `url(https://…)` и `@import`.
- Тема не может запускать скрипты.

Положите картинки и шрифты в папку темы. Используйте относительные пути. Если тема нарушает эти правила, Skald показывает только её цвета. Настройки показывают причину.

## Скорость

Пульт работает во время игры, часто на ноутбуке вместе с Foundry. Соблюдайте эти правила:

- Анимируйте только `transform` и `opacity`. Каждый кадр других анимаций рисует процессор.
- Делайте свечение отдельным слоем. Меняйте только `opacity` этого слоя.
- Не анимируйте большие области без конца. Маленькая картинка может медленно вращаться.
- Размывайте только маленькие детали, которые не движутся.
- Используйте картинки `.webp`. Картинка не должна быть больше экрана.

Команда `npm run perf` измеряет нагрузку каждой темы. [README](../README.md#для-разработчиков) показывает, как запустить Skald из кода.

## Как передать тему другим мастерам

1. Запакуйте папку в `.zip`.
2. Отправьте `.zip`.
3. Другой мастер открывает в настройках «Свои темы и языки».
4. Другой мастер нажимает «Установить из .zip…».

В репозитории вам помогут две команды:

- `npm run addons -- check путь/к/теме` показывает ошибки.
- `npm run addons -- zip путь/к/теме` создаёт `.zip`.
