# Skald: Foundry Audio Deck

**Пульт звука для мастера Foundry VTT.** Ведите музыку как диджей: две деки с плавными переходами, плейлисты, слои эмбиента, разовые звуки и большие кнопки-пэды. Игроки слышат всё прямо в Foundry, каждый со своими ползунками громкости.

*A sound desk for Foundry VTT game masters: two decks with crossfades, playlists, ambience layers, sound effects and pads. [In English ↓](#in-english)*

![Пульт Skald в теме «Студия»: деки с джогами, микшер и пэды](docs/screenshots/console.png)

## Что умеет

- **Две деки и переходы.** Пока одна дека звучит, на другую загружается следующий трек. Переходы: кроссфейд, фильтр и кат со стингером. Волна трека, перемотка, метки и петли с плавной сшивкой.
- **Плейлисты** сами ведут обе деки: каждая смена трека — настоящий переход. Режимы «вручную» и «автомикс», папки в три уровня, перенос плейлистов из мира Foundry вместе с музыкой, которой ещё нет в библиотеке: её можно перекодировать в Skald или играть файлы Foundry как есть.
- **Эмбиент и звуки.** До шести фоновых слоёв со своей громкостью, разовые звуки, приглушение музыки на время звука или речи мастера («Голос мастера»).
- **Пэды** для живой игры: трек, случайный трек по тегу, плейлист, слой или сцена эмбиента, звук. Страницы и проекты, экспорт и импорт.
- **Сцены Foundry** сами включают свои пэды: мастер активирует сцену — меняются музыка и эмбиент. Игрок, перетащенный на другую сцену, слышит её в своей комнате.
- **Комнаты и шёпот.** Отдельные игроки уходят в комнату со своей музыкой, плейлистом и эмбиентом — вместо общего стола или поверх него. Игроки — фишки с токенами их персонажей: их перетаскивают между столом и комнатами, а на фишку можно перетащить звук или пэд, чтобы шепнуть его одному игроку. Переход между комнатами плавный, мастер может послушать любую.
- **Библиотека** из ваших папок с музыкой: альбомы, поиск, обложки, теги по категориям и отбор «нужен / не нужен». Лишний трек можно удалить из библиотеки и вернуть. Файлы на диске не меняются.
- **Ровная громкость.** Каждый трек один раз приводится к −14 LUFS и переводится в лёгкий Opus.
- **Звук у всех одновременно.** Модуль запускает звук у мастера и игроков синхронно, по часам сервера Foundry.
- **Пульт где удобно** — в окне программы, в браузере или с телефона в домашней сети. Горячие клавиши для живой игры.
- **Панель в Foundry**: что играет, пауза, переход, стоп — прямо во вкладке «Плейлисты». Кнопка «Пэды» раскрывает под собой окно с пэдами пульта: их можно нажимать, не выходя из Foundry, а само окно поставить в любое место экрана.
- **Видно, кто слышит.** Мастер видит, слышит ли звук каждый игрок, а если нет — почему.
- **Foundry на этом компьютере или на сервере.** Для своего сервера и The Forge модуль сам загружает треки в Foundry.
- **Три темы и два языка — и свои.** «Студия» в виде диджейского оборудования, «Фэнтези» из тёмной и бронзовой кожи с латунью или спокойная «Классика»; интерфейс на русском или английском. Темы и переводы от других мастеров ставятся из .zip в настройках, а свои делаются по шаблону без программирования: [как сделать тему](docs/themes.md), [как перевести Skald](docs/languages.md).

На снимке вверху — тема «Студия». Тема выбирается в настройках, и на каждом устройстве она своя; ниже есть снимки «Студии» и «Классики».

| «Классика»: пульт и плейлист | «Студия»: библиотека с обложками |
|---|---|
| ![Тема «Классика»: деки слева, открытый плейлист справа](docs/screenshots/console-classic.png) | ![Библиотека: альбомы плиткой с обложками](docs/screenshots/library.png) |

| «Студия»: сборка плейлиста | «Классика»: пэд и библиотека рядом |
|---|---|
| ![Окно сборки: плейлист слева, библиотека справа](docs/screenshots/playlists.png) | ![Окно пэда: настройки слева, библиотека справа](docs/screenshots/pad-editor.png) |

| С телефона | Инструкция в программе |
|---|---|
| ![Пульт на телефоне: «Студия» и «Классика»](docs/screenshots/phone.png) | ![Встроенная инструкция](docs/screenshots/guide.png) |

## Установка

Нужны **Windows 10/11** или **Linux** (бета, см. ниже) и **Foundry VTT v14**.

1. **Программа.** Скачайте `Skald-Setup-<версия>.exe` со страницы [Releases](https://github.com/YegorKandziuba/skald/releases/latest) и установите. Установщик не подписан, поэтому Windows может показать окно «Система Windows защитила ваш компьютер»: нажмите «Подробнее» → «Выполнить в любом случае». На Linux — [см. ниже](#linux-бета).
2. **Модуль.** В Foundry откройте «Дополнения» → «Установить модуль» и вставьте в поле «Адрес манифеста»:
   ```
   https://github.com/YegorKandziuba/skald/releases/latest/download/module.json
   ```
3. Включите модуль **Skald: Foundry Audio Deck** в мире («Управление модулями»).
4. Запустите Skald. Мастер первого запуска спросит, где ваша музыка и где работает Foundry. Папку Data Foundry на этом компьютере он найдёт сам.
5. Откройте мир под мастером в браузере **на этом же компьютере** — модуль подключится сам, и в шапке пульта загорится зелёная плашка с названием мира.

**Обновления.** Когда выходит новая версия, в шапке пульта появляется кнопка с её номером: Skald скачает и поставит её сам, а модуль в Foundry на этом же компьютере может обновить вместе с собой. Модуль в Foundry на сервере обновляется в самом Foundry.

Подробная инструкция есть в самой программе (кнопка «Инструкция») и в Foundry (кнопка с книгой на панели Skald и пункт «Инструкция» в настройках модуля).

### Linux (бета)

Версия для Linux новая: если что-то работает не так, напишите в [Issues](https://github.com/YegorKandziuba/skald/issues) и приложите журнал из `~/.config/Skald/logs`.

- **Ubuntu, Debian, Mint и похожие** — пакет `skald_<версия>_amd64.deb`:
  ```
  sudo apt install ./skald_<версия>_amd64.deb
  ```
- **Другие дистрибутивы** — `Skald-<версия>.AppImage`: сделайте файл исполняемым (`chmod +x Skald-*.AppImage`) и запустите. AppImage нужна библиотека FUSE 2: в Ubuntu 24.04 это пакет `libfuse2t64`, в 22.04 — `libfuse2`. Если в Ubuntu 24.04 AppImage не запускается из-за песочницы (sandbox), поставьте пакет .deb.
- **Значок в трее.** В GNOME его видно только с расширением «AppIndicator and KStatusNotifierItem Support» (в Ubuntu оно уже включено). Без значка закрытие окна спрашивает, оставить ли Skald работать в фоне; окно вернётся, если снова запустить Skald, а выйти можно сочетанием Ctrl+Q.
- Настройки и библиотека лежат в `~/.config/Skald`. Папку Data Foundry (`~/.local/share/FoundryVTT/Data`) мастер первого запуска находит сам.

### Foundry на сервере или The Forge

Skald ставится на компьютер мастера, а не на сервер, поэтому сервер Foundry может работать на чём угодно, в том числе на Linux. Выберите в мастере первого запуска «На сервере или The Forge» и укажите адрес, по которому открываете Foundry. Программа готовит треки у себя, а модуль у мастера загружает их в Foundry обычной загрузкой файлов: сначала треки из плейлистов и пэдов, потом остальные. Первая загрузка большой библиотеки займёт время, дальше уходят только новые треки. Если браузер спросит, можно ли сайту подключаться к устройствам в локальной сети, — разрешите.

Если Foundry открывается по `http://`, а не по `https://`, Chrome и Edge не пустят модуль к программе. Это разрешается один раз в браузере мастера: как именно, покажут настройки Skald, когда вы впишете такой адрес, и раздел инструкции «Foundry по http:// на сервере».

### Игрокам

Ничего ставить не нужно: звук идёт через Foundry. Браузер не играет звук до первого клика, поэтому после входа в мир кликните в окне Foundry. Громкость — во вкладке «Плейлисты»: «Музыка», «Окружение» (эмбиент), «Интерфейс» (звуки).

## Безопасность и данные

- Пульт открывается только с этого компьютера и из домашней сети. Из интернета и через VPN он недоступен, а чужие сайты не могут им управлять.
- Папки с музыкой программа только читает.
- Библиотека, теги, плейлисты и пэды хранятся у вас (`%APPDATA%\Skald` на Windows, `~/.config/Skald` на Linux). Раз в день программа сама делает копию базы, а в настройках можно сохранить копию в файл.
- Раз в день пульт спрашивает у GitHub, не вышла ли новая версия. Это можно выключить в настройках. Новую версию программа скачивает только по вашей кнопке. Больше программа никуда ничего не отправляет.

## Для разработчиков

Монорепозиторий на npm workspaces, TypeScript.

| Пакет | Что внутри |
|---|---|
| `packages/server` | Сервер: библиотека (SQLite, Drizzle), перекодирование (ffmpeg), API, WebSocket, логика дек и плейлистов |
| `packages/web` | Пульт: React, Vite, Tailwind, Zustand |
| `packages/foundry-module` | Модуль Foundry: аудио-движок, связь с сервером, панель, загрузка треков на сервер Foundry |
| `packages/desktop` | Программа для Windows и Linux на Electron: сервер и пульт в одном окне, значок в трее |
| `packages/shared` | Общие типы, протокол и инструкция (`guide/ru.md`) |

```
npm install
cp config.example.json config.json   # укажите папки с музыкой и папку Data Foundry
npm run build:web
npm start                            # сервер и собранный пульт
npm run dev:web                      # пульт с горячей перезагрузкой (Vite, порт 5173)
npm run build:module                 # модуль; с config.json собирается прямо в Data/modules/skald
npm test                             # автотесты сервера, в том числе с настоящим ffmpeg
npm run typecheck
npm run dist                         # программа для этой системы: установщик Windows или AppImage и .deb на Linux
npm run release                      # архив модуля, манифест и собранные программы для выпуска на GitHub
npm run perf                         # нагрузка тем на процессор и видеокарту при играющей деке
npm run addons -- check <папка>      # проверить тему или перевод; template — обновить templates/, zip — упаковать
```

Программа собирается на той системе, для которой она: в ней есть свои для каждой системы части (ffmpeg и база SQLite). Поэтому выпуски собирает GitHub Actions: каждый push проверяется тестами на Windows и Linux, а тег `v<версия>` собирает программу на обеих системах и создаёт черновик выпуска со всеми файлами. Черновик публикуется вручную на странице Releases.

Если на компьютере уже работает установленный Skald (порт 30100), укажите серверу разработки в `config.json` другой порт, например 30101.

## Лицензия

[GNU GPL v3](LICENSE). В программу входят компоненты других авторов, в том числе FFmpeg и шрифты; список — в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). История изменений — в [CHANGELOG.md](CHANGELOG.md).

Skald — независимый проект, не связанный с Foundry Gaming LLC.

## In English

Skald is a sound desk for Foundry VTT v14 game masters. An app for Windows and Linux (beta) scans your music folders, normalizes every track to −14 LUFS, and runs the console: two decks with crossfade, filter and cut transitions, playlists that drive both decks (in nested folders, and importable from your Foundry world along with music Skald doesn't have yet: converted into Skald, or Foundry's own files played as they are), ambience layers, sound effects and pads. Rooms take some players away from the table to their own music, playlist and ambience (players are their characters' tokens, dragged from room to room), and a sound can be whispered to a single player. Use it in the app window, in a browser or on a phone on your home network. The Foundry module plays everything in sync for the GM and all players through Foundry's own audio engine and volume sliders. It also adds a small panel to the Playlists tab and can upload tracks to a Foundry hosted on a server or The Forge.

**Install:** get `Skald-Setup-<version>.exe` (Windows), `skald_<version>_amd64.deb` (Ubuntu, Debian) or `Skald-<version>.AppImage` (other Linux) from [Releases](https://github.com/YegorKandziuba/skald/releases/latest). Skald runs on the GM's computer, so a Foundry server on any system works. In Foundry, install the module with the manifest URL `https://github.com/YegorKandziuba/skald/releases/latest/download/module.json`, enable it in your world, and open the world as GM on the same computer.

**Updates:** when a new version is out, a button with its number appears in the console's header; Skald downloads and installs it on your click, and can update the module of a Foundry on the same computer along with itself.

The interface speaks English or Russian (Settings → Language), and the panel in Foundry follows Foundry's own language; its Pads button opens the console's pads right under it, and Foundry scenes can start their own pads when activated. Three looks to choose from: Studio, styled like DJ hardware; Fantasy, in dark and bronze leather with brass; and the calmer Classic. Themes and translations made by others install from a .zip in the settings, and your own need no programming: see [making a theme](docs/themes.md) and [translating Skald](docs/languages.md).
