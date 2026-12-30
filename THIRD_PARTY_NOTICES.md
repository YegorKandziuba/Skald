# Сторонние компоненты / Third-party components

Skald распространяется по лицензии GNU GPL v3 (см. [LICENSE](LICENSE)). В программу и модуль входят компоненты других авторов; ниже — главные из них и их лицензии. Полные тексты лицензий npm-пакетов лежат в самих пакетах, лицензии Chromium — в файле `LICENSES.chromium.html` рядом с установленной программой.

Skald is distributed under the GNU GPL v3 (see [LICENSE](LICENSE)). It bundles components by other authors; the main ones and their licenses are listed below.

## FFmpeg

Программа переводит треки в формат для Foundry с помощью FFmpeg, который поставляется вместе с ней (`resources/ffmpeg/ffmpeg.exe`).

- Сборка: FFmpeg 6.1.1, «essentials build» с [gyan.dev](https://www.gyan.dev/ffmpeg/builds/), через пакет [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) 5.3.0.
- Лицензия: GNU GPL v3.
- Исходный код этой версии: <https://github.com/FFmpeg/FFmpeg/commit/e38092ef93>; сведения о сборке и её библиотеках — в файлах `ffmpeg.exe.README` и `ffmpeg.exe.LICENSE` пакета ffmpeg-static.

## Шрифты / Fonts

| Шрифт | Автор | Лицензия |
|---|---|---|
| [Manrope](https://github.com/sharanda/manrope) | Mikhail Sharanda | SIL Open Font License 1.1 |
| [Unbounded](https://github.com/googlefonts/unbounded) | NaN | SIL Open Font License 1.1 |
| [Tektur](https://github.com/hyvyys/Tektur) | Wojciech Kalinowski | SIL Open Font License 1.1 |
| [IBM Plex Sans](https://github.com/IBM/plex) | IBM | SIL Open Font License 1.1 |
| [Fira Sans Condensed](https://github.com/mozilla/Fira) | Carrois Apostrophe, Mozilla | SIL Open Font License 1.1 |
| [DSEG7 Classic](https://github.com/keshikan/DSEG) | Keshikan | SIL Open Font License 1.1 |
| [Alegreya Sans](https://github.com/huertatipografica/Alegreya-Sans) | The Alegreya Sans Project Authors (Huerta Tipográfica) | SIL Open Font License 1.1 |
| [Forum](https://fonts.google.com/specimen/Forum) | Denis Masharov | SIL Open Font License 1.1 |
| [Geologica](https://github.com/monokromskriftforlag/geologisk) | The Geologisk Project Authors (Monokrom) | SIL Open Font License 1.1 |

Шрифты подключены через пакеты `@fontsource-variable/manrope`, `@fontsource-variable/unbounded`, `@fontsource-variable/tektur`, `@fontsource-variable/geologica`, `@fontsource-variable/ibm-plex-sans`, `@fontsource/fira-sans-condensed`, `@fontsource/alegreya-sans`, `@fontsource/forum` и `dseg`.

## Программа и пульт / App and console

| Компонент | Лицензия |
|---|---|
| [Electron](https://www.electronjs.org/) (включает Chromium и Node.js) | MIT; Chromium — BSD-3-Clause и другие (см. `LICENSES.chromium.html`) |
| [React](https://react.dev/), React DOM | MIT |
| [Zustand](https://github.com/pmndrs/zustand) | MIT |
| [Tailwind CSS](https://tailwindcss.com/) | MIT |
| [Vite](https://vite.dev/) (сборка) | MIT |
| [emojibase-data](https://emojibase.dev/) (названия эмодзи; слова из Unicode CLDR) | MIT; Unicode License v3 |

## Сервер / Server

| Компонент | Лицензия |
|---|---|
| [Fastify](https://fastify.dev/), @fastify/static, @fastify/websocket | MIT |
| [ws](https://github.com/websockets/ws) | MIT |
| [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | MIT |
| [SQLite](https://sqlite.org/) | общественное достояние / public domain |
| [Drizzle ORM](https://orm.drizzle.team/) | Apache-2.0 |
| [music-metadata](https://github.com/Borewit/music-metadata) | MIT |
| [chokidar](https://github.com/paulmillr/chokidar) | MIT |
| [Zod](https://zod.dev/) | MIT |

Foundry Virtual Tabletop — продукт Foundry Gaming LLC. Skald — независимый модуль и не связан с Foundry Gaming LLC.

Foundry Virtual Tabletop is a product of Foundry Gaming LLC. Skald is an independent module, not affiliated with Foundry Gaming LLC.
