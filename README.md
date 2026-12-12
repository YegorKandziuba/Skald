# Skald: Foundry Audio Deck

**Пульт звука для мастера Foundry VTT.** Ведите музыку как диджей: две деки с плавными переходами, плейлисты, слои эмбиента, разовые звуки и большие кнопки-пэды. Игроки слышат всё прямо в Foundry, каждый со своими ползунками громкости.

*A sound desk for Foundry VTT game masters: two decks with crossfades, playlists, ambience layers, sound effects and pads. [In English ↓](#in-english)*

![Пульт Skald: деки, переход и пэды](docs/screenshots/console.png)

## Что умеет

- **Две деки и переходы.** Пока одна дека звучит, на другую загружается следующий трек. Переходы: кроссфейд, фильтр и кат со стингером. Волна трека, перемотка, метки и петли с плавной сшивкой.
- **Плейлисты** сами ведут обе деки: каждая смена трека — настоящий переход. Режимы «вручную» и «автомикс».
- **Эмбиент и звуки.** До шести фоновых слоёв со своей громкостью, разовые звуки, приглушение музыки на время звука или речи мастера («Голос мастера»).
- **Пэды** для живой игры: трек, случайный трек по тегу, плейлист, слой или сцена эмбиента, звук. Страницы и проекты, экспорт и импорт.
- **Библиотека** из ваших папок с музыкой: альбомы, теги, поиск, обложки. Файлы на диске не меняются.
- **Ровная громкость.** Каждый трек один раз приводится к −14 LUFS и переводится в лёгкий Opus.
- **Звук у всех одновременно.** Модуль запускает звук у мастера и игроков синхронно, по часам сервера Foundry.
- **Пульт где удобно** — в окне программы, в браузере или с телефона в домашней сети. Горячие клавиши для живой игры.
- **Панель в Foundry**: что играет, пауза, переход, стоп — прямо во вкладке «Плейлисты».
- **Видно, кто слышит.** Мастер видит, слышит ли звук каждый игрок, а если нет — почему.
- **Foundry на этом компьютере или на сервере.** Для своего сервера и The Forge модуль сам загружает треки в Foundry.

| Библиотека | Альбом из нескольких дисков |
|---|---|
| ![Библиотека: альбомы плиткой](docs/screenshots/library.png) | ![Альбом, разбитый по дискам](docs/screenshots/album.png) |

| Плейлист | Инструкция в программе |
|---|---|
| ![Плейлист ведёт обе деки](docs/screenshots/playlists.png) | ![Встроенная инструкция](docs/screenshots/guide.png) |

## Установка

Нужны **Windows 10/11** и **Foundry VTT v14**.

1. **Программа.** Скачайте `Skald-Setup-<версия>.exe` со страницы [Releases](https://github.com/YegorKandziuba/skald/releases/latest) и установите. Установщик не подписан, поэтому Windows может показать окно «Система Windows защитила ваш компьютер»: нажмите «Подробнее» → «Выполнить в любом случае».
2. **Модуль.** В Foundry откройте «Дополнения» → «Установить модуль» и вставьте в поле «Адрес манифеста»:
   ```
   https://github.com/YegorKandziuba/skald/releases/latest/download/module.json
   ```
3. Включите модуль **Skald: Foundry Audio Deck** в мире («Управление модулями»).
4. Запустите Skald. Мастер первого запуска спросит, где ваша музыка и где работает Foundry. Папку Data Foundry на этом компьютере он найдёт сам.
5. Откройте мир под мастером в браузере **на этом же компьютере** — модуль подключится сам, и в шапке пульта загорится зелёная плашка с названием мира.

Подробная инструкция есть в самой программе (кнопка «Инструкция») и в Foundry (кнопка с книгой на панели Skald и пункт «Инструкция» в настройках модуля).

### Foundry на сервере или The Forge

Выберите в мастере первого запуска «На сервере или The Forge» и укажите адрес, по которому открываете Foundry. Программа готовит треки у себя, а модуль у мастера загружает их в Foundry обычной загрузкой файлов: сначала треки из плейлистов и пэдов, потом остальные. Первая загрузка большой библиотеки займёт время, дальше уходят только новые треки. Если браузер спросит, можно ли сайту подключаться к устройствам в локальной сети, — разрешите.

### Игрокам

Ничего ставить не нужно: звук идёт через Foundry. Браузер не играет звук до первого клика, поэтому после входа в мир кликните в окне Foundry. Громкость — во вкладке «Плейлисты»: «Музыка», «Окружение» (эмбиент), «Интерфейс» (звуки).

## Безопасность и данные

- Пульт открывается только с этого компьютера и из домашней сети. Из интернета и через VPN он недоступен, а чужие сайты не могут им управлять.
- Папки с музыкой программа только читает.
- Библиотека, теги, плейлисты и пэды хранятся у вас (`%APPDATA%\Skald`). Раз в день программа сама делает копию базы, а в настройках можно сохранить копию в файл.
- Раз в день пульт спрашивает у GitHub, не вышла ли новая версия. Это можно выключить в настройках. Больше программа никуда ничего не отправляет.

## Для разработчиков

Монорепозиторий на npm workspaces, TypeScript.

| Пакет | Что внутри |
|---|---|
| `packages/server` | Сервер: библиотека (SQLite, Drizzle), перекодирование (ffmpeg), API, WebSocket, логика дек и плейлистов |
| `packages/web` | Пульт: React, Vite, Tailwind, Zustand |
| `packages/foundry-module` | Модуль Foundry: аудио-движок, связь с сервером, панель, загрузка треков на сервер Foundry |
| `packages/desktop` | Программа для Windows на Electron: сервер и пульт в одном окне, значок в трее |
| `packages/shared` | Общие типы, протокол и инструкция (`guide/ru.md`) |

```
npm install
cp config.example.json config.json   # укажите папки с музыкой и папку Data Foundry
npm run build:web
npm start                            # сервер и собранный пульт
npm run dev:web                      # пульт с горячей перезагрузкой (Vite, порт 5173)
npm run build:module                 # модуль; с config.json собирается прямо в Data/modules/skald
npm test                             # автотесты сервера
npm run typecheck
npm run dist                         # установщик: packages/desktop/release-<версия>/
npm run release                      # архив модуля, манифест и установщик для выпуска на GitHub
```

Если на компьютере уже работает установленный Skald (порт 30100), укажите серверу разработки в `config.json` другой порт, например 30101.

## Лицензия

[GNU GPL v3](LICENSE). В программу входят компоненты других авторов, в том числе FFmpeg и шрифты Manrope и Unbounded; список — в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). История изменений — в [CHANGELOG.md](CHANGELOG.md).

Skald — независимый проект, не связанный с Foundry Gaming LLC.

## In English

Skald is a sound desk for Foundry VTT v14 game masters. A Windows app scans your music folders, normalizes every track to −14 LUFS, and runs the console: two decks with crossfade, filter and cut transitions, playlists that drive both decks, ambience layers, sound effects and pads. Use it in the app window, in a browser or on a phone on your home network. The Foundry module plays everything in sync for the GM and all players through Foundry's own audio engine and volume sliders. It also adds a small panel to the Playlists tab and can upload tracks to a Foundry hosted on a server or The Forge.

**Install:** get `Skald-Setup-<version>.exe` from [Releases](https://github.com/YegorKandziuba/skald/releases/latest). In Foundry, install the module with the manifest URL `https://github.com/YegorKandziuba/skald/releases/latest/download/module.json`, enable it in your world, and open the world as GM on the same computer.

The interface is in Russian for now; an English translation and support for community translations are planned.
