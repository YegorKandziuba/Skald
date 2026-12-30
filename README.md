# Skald: Foundry Audio Deck

**Пульт звука для мастера Foundry VTT.** Мастер управляет музыкой, эмбиентом и звуками на пульте. Игроки слышат звук прямо в Foundry. Каждый игрок сам выбирает свою громкость.

*A sound console for the game master of Foundry VTT: two decks, playlists, ambience layers, sounds and pads. [In English ↓](#in-english)*

![Пульт Skald в теме «Студия»: деки с джогами, микшер и пэды](docs/screenshots/console.png)

## Что умеет Skald

- **Две деки и переходы.** Одна дека играет, а другая ждёт со следующим треком. Есть три перехода: кроссфейд, фильтр и кат. Дека показывает волну трека, метки и петлю.
- **Плейлисты.** Плейлист сам меняет треки на деках и делает переходы. Он может играть треки по порядку или вперемешку. Плейлисты лежат в папках. Skald может импортировать плейлисты из мира Foundry.
- **Эмбиент и звуки.** Одновременно играют максимум шесть слоёв эмбиента. Слой может повторять только часть файла. Кнопка «Голос мастера» приглушает музыку, пока мастер говорит.
- **Пэды.** Пэд — это большая кнопка. Она включает трек, случайный трек по тегам, плейлист, эмбиент или звук. Пэды лежат на страницах и в проектах.
- **Сцены Foundry.** Когда мастер активирует сцену, Skald включает её пэды.
- **Комнаты и шёпот.** Комната даёт части игроков свою музыку и свой эмбиент. Шёпот — это звук для одного игрока.
- **Библиотека.** Skald находит музыку в ваших папках. Вы ищете треки по названию, альбому и тегам. Skald не меняет файлы на диске.
- **Ровная громкость.** Skald делает лёгкую копию каждого трека. Все копии имеют громкость −14 LUFS.
- **Звук у всех одновременно.** Модуль включает звук у мастера и у игроков по часам сервера Foundry.
- **Пульт в трёх местах.** Вы можете открыть пульт в окне программы, в браузере или на телефоне в домашней сети.
- **Панель в Foundry.** Панель показывает, что играет. На ней есть пауза, переход, стоп и окно с пэдами.
- **Состояние игроков.** Мастер видит, какие игроки слышат звук. Если игрок не слышит звук, пульт показывает причину.
- **Foundry на компьютере или на сервере.** Модуль сам загружает треки на сервер и в The Forge.
- **Темы.** Есть четыре темы: спокойная «Классика», «Студия» как диджейский пульт, «Фэнтези» из кожи и латуни, тёмный «Разлом» из камня. Вы можете сделать [свою тему](docs/themes.md).
- **Языки.** Пульт говорит на русском и на английском. Вы можете сделать [свой перевод](docs/languages.md).

Снимок вверху показывает тему «Студия». Каждое устройство хранит свою тему.

| «Классика»: пульт и плейлист | «Студия»: библиотека с обложками |
|---|---|
| ![Тема «Классика»: деки слева, открытый плейлист справа](docs/screenshots/console-classic.png) | ![Библиотека: альбомы плиткой с обложками](docs/screenshots/library.png) |

| «Разлом»: деки и пэды | «Фэнтези»: деки и пэды |
|---|---|
| ![Тема «Разлом»: чёрный камень, трещины светятся цветом деки](docs/screenshots/console-rift.png) | ![Тема «Фэнтези»: кожа, латунь и самоцветы](docs/screenshots/console-fantasy.png) |

| «Студия»: сборка плейлиста | «Классика»: пэд и библиотека рядом |
|---|---|
| ![Окно сборки: плейлист слева, библиотека справа](docs/screenshots/playlists.png) | ![Окно пэда: настройки слева, библиотека справа](docs/screenshots/pad-editor.png) |

| С телефона | Инструкция в программе |
|---|---|
| ![Пульт на телефоне: «Студия» и «Классика»](docs/screenshots/phone.png) | ![Встроенная инструкция](docs/screenshots/guide.png) |

## Установка

Вам нужны **Foundry VTT v14** и компьютер с **Windows 10/11** или **Linux** (бета).

### Шаг 1. Установите программу

1. Откройте страницу [Releases](https://github.com/YegorKandziuba/skald/releases/latest).
2. Скачайте файл `Skald-Setup-<версия>.exe`. Для Linux есть [другие файлы](#linux-бета).
3. Запустите этот файл.
4. Если Windows показывает окно «Система Windows защитила ваш компьютер», нажмите «Подробнее». Потом нажмите «Выполнить в любом случае».

> Установщик не имеет цифровой подписи. Поэтому Windows показывает это окно.

### Шаг 2. Установите модуль

1. Откройте в Foundry «Дополнения» → «Установить модуль».
2. Вставьте в поле «Адрес манифеста» этот адрес:
   ```
   https://github.com/YegorKandziuba/skald/releases/latest/download/module.json
   ```
3. Запустите установку.
4. Включите модуль **Skald: Foundry Audio Deck** в мире: «Управление модулями».

### Шаг 3. Подключите Foundry

1. Запустите Skald. Откроется окно первого запуска.
2. Укажите папку с музыкой.
3. Выберите место, где работает Foundry.
4. Откройте мир под мастером в браузере **на этом же компьютере**. Модуль подключится сам.
5. Убедитесь, что верхняя строка пульта показывает название мира.

Полная инструкция есть в программе и в Foundry. В программе нажмите «Инструкция». В Foundry нажмите на кнопку с книгой на панели Skald.

### Обновления

Если есть новая версия, верхняя строка пульта показывает кнопку с её номером. Нажмите на эту кнопку, чтобы обновить Skald. Skald может обновить и модуль в Foundry на этом компьютере. Модуль на сервере обновляет сам Foundry.

### Linux (бета)

Версия для Linux новая. Если вы нашли ошибку, напишите о ней в [Issues](https://github.com/YegorKandziuba/skald/issues). Приложите журнал из папки `~/.config/Skald/logs`.

**Ubuntu, Debian, Mint.** Скачайте пакет `skald_<версия>_amd64.deb`. Потом выполните команду:

```
sudo apt install ./skald_<версия>_amd64.deb
```

**Другие системы Linux.**

1. Скачайте файл `Skald-<версия>.AppImage`.
2. Установите библиотеку FUSE 2. В Ubuntu 24.04 это пакет `libfuse2t64`, в Ubuntu 22.04 — `libfuse2`.
3. Выполните команду `chmod +x Skald-*.AppImage`.
4. Запустите файл.

Если AppImage не запускается в Ubuntu 24.04, установите пакет .deb.

**Значок в трее.** GNOME показывает значок только с расширением «AppIndicator and KStatusNotifierItem Support». Ubuntu уже имеет это расширение. Чтобы вернуть окно без значка, запустите Skald ещё раз. Чтобы выйти, нажмите `Ctrl+Q`.

**Папки.** Настройки и библиотека лежат в `~/.config/Skald`. Папку Data Foundry (`~/.local/share/FoundryVTT/Data`) Skald находит сам.

### Foundry на сервере или The Forge

Skald работает на компьютере мастера, а не на сервере. Поэтому сервер Foundry может иметь любую систему.

1. Выберите в окне первого запуска «На сервере или The Forge».
2. Укажите адрес, по которому вы открываете Foundry.
3. Откройте мир под мастером. Модуль начнёт загружать треки в Foundry.
4. Если браузер спросит о доступе к локальной сети, разрешите доступ.

Первая загрузка большой библиотеки занимает много времени. Потом модуль загружает только новые треки.

Если адрес Foundry начинается с `http://`, Chrome и Edge не дают модулю подключиться к программе. Вы можете разрешить эту связь один раз в браузере мастера. Настройки Skald показывают шаги.

### Игрокам

Игроки ничего не устанавливают.

1. Войдите в мир Foundry.
2. Нажмите в любом месте окна Foundry. До первого нажатия браузер не играет звук.
3. Откройте вкладку «Плейлисты».
4. Выберите громкость. «Музыка» — музыка, «Окружение» — эмбиент, «Интерфейс» — звуки.

## Безопасность и данные

- Пульт работает на этом компьютере и в домашней сети. Он не работает из интернета и через VPN.
- Другие сайты не могут управлять пультом.
- Skald только читает папки с музыкой.
- Ваши данные лежат на вашем компьютере. В Windows это папка `%APPDATA%\Skald`, в Linux — `~/.config/Skald`.
- Skald каждый день сохраняет копию своей базы. Вы можете сохранить копию и в файл.
- Один раз в день Skald ищет новую версию на GitHub. Вы можете выключить это в настройках. Skald не отправляет другие данные.

## Для разработчиков

Код Skald — это монорепозиторий на npm workspaces. Язык кода — TypeScript.

| Пакет | Что внутри |
|---|---|
| `packages/server` | Сервер: библиотека (SQLite, Drizzle), перекодирование (ffmpeg), API, WebSocket, логика дек и плейлистов |
| `packages/web` | Пульт: React, Vite, Tailwind, Zustand |
| `packages/foundry-module` | Модуль Foundry: аудио-движок, связь с сервером, панель, загрузка треков на сервер Foundry |
| `packages/desktop` | Программа для Windows и Linux на Electron: сервер и пульт в одном окне, значок в трее |
| `packages/shared` | Общие типы, протокол и инструкция (`guide/ru.md`) |

Чтобы запустить Skald из кода:

1. Выполните команду `npm install`.
2. Скопируйте файл `config.example.json` в `config.json`.
3. Укажите в `config.json` папки с музыкой и папку Data Foundry.
4. Если установленный Skald уже работает, укажите другой порт, например 30101.
5. Выполните команду `npm run build:web`.
6. Выполните команду `npm start`. Команда запускает сервер и пульт.

Другие команды:

```
npm run dev:web                      # пульт с горячей перезагрузкой (Vite, порт 5173)
npm run build:module                 # модуль; с config.json собирается прямо в Data/modules/skald
npm test                             # автотесты сервера, в том числе с настоящим ffmpeg
npx tsx scripts/instructions.ts      # инструкции: правила из docs/instructions.md
npm run typecheck
npm run dist                         # программа для этой системы: установщик Windows или AppImage и .deb на Linux
npm run release                      # архив модуля, манифест и собранные программы для выпуска на GitHub
npm run perf                         # нагрузка тем на процессор и видеокарту при играющей деке
npm run addons -- check <папка>      # проверить тему или перевод; template — обновить templates/, zip — упаковать
```

**Сборка.** Программа содержит ffmpeg и базу SQLite для своей системы. Поэтому сборка для Windows идёт в Windows, а сборка для Linux — в Linux.

**Выпуски.** GitHub Actions проверяет каждый push в Windows и в Linux. Тег `v<версия>` собирает программу на двух системах и создаёт черновик выпуска. Потом автор публикует черновик на странице Releases.

**Инструкции.** Все тексты для пользователя следуют правилам из [docs/instructions.md](docs/instructions.md). Команда `npm test` проверяет эти правила.

## Лицензия

Skald имеет лицензию [GNU GPL v3](LICENSE). Программа содержит компоненты других авторов, например FFmpeg и шрифты. Их список — в файле [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). История версий — в файле [CHANGELOG.md](CHANGELOG.md).

Skald — независимый проект. Он не связан с Foundry Gaming LLC.

## In English

**A sound console for the game master (GM) of Foundry VTT.** The GM controls music, ambience and sounds on the console. The players hear the sound in Foundry. Each player sets their own volume.

### What Skald does

- **Two decks and transitions.** One deck plays, and the other deck waits with the next track. There are three transitions: crossfade, filter and cut.
- **Playlists.** A playlist changes the tracks on the decks and makes the transitions. Skald can import playlists from a Foundry world.
- **Ambience and sounds.** A maximum of six ambience layers play at the same time. A layer can repeat only a part of its file.
- **Pads.** A pad is a large button. It starts a track, a random track by tags, a playlist, ambience or a sound.
- **Foundry scenes.** When the GM activates a scene, Skald starts its pads.
- **Rooms and whispers.** A room gives some players their own music and ambience. A whisper is a sound for one player.
- **Equal volume.** Skald makes a small copy of each track. All the copies have a volume of −14 LUFS.
- **Sound at the same time.** The module starts the sound for the GM and the players with the clock of the Foundry server.
- **Console in three places.** You can open the console in the app window, in a browser or on a phone in the home network.
- **Themes.** There are four themes: Classic, Studio, Fantasy and Rift. You can make [your own theme](docs/themes.md).
- **Languages.** The console has English and Russian. You can make [your own translation](docs/languages.md).

### Installation

Foundry VTT v14 and a computer with Windows 10/11 or Linux (beta) are necessary.

1. Open the page [Releases](https://github.com/YegorKandziuba/skald/releases/latest).
2. Download the file for your system. Windows: `Skald-Setup-<version>.exe`. Ubuntu and Debian: `skald_<version>_amd64.deb`. Other Linux systems: `Skald-<version>.AppImage`.
3. Install the app.
4. Open "Add-on Modules" → "Install Module" in Foundry.
5. Paste this address into the field "Manifest URL":
   ```
   https://github.com/YegorKandziuba/skald/releases/latest/download/module.json
   ```
6. Start the installation.
7. Enable the module **Skald: Foundry Audio Deck** in the world: "Manage Modules".
8. Start Skald. The first start window opens.
9. Select the folder with your music.
10. Select the location of Foundry.
11. Open the world as the GM in a browser **on the same computer**. The module connects automatically.

The full guide is in the app and in Foundry. To change the language of the console, open "Settings" → "Language".

**Foundry on a server.** Skald operates on the computer of the GM, not on the server. Thus, the server can have any system. The module uploads the tracks to the server or to The Forge.

**Players.** The players install nothing. A player must click one time in the Foundry window. Before the first click, the browser does not play sound.

**Updates.** If there is a new version, the top bar of the console shows a button with its number. Click this button to update Skald.

**Your data.** Skald only reads your music folders. The library stays on your computer. One time each day, Skald looks for a new version on GitHub. It sends no other data.
