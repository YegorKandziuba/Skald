# Translating Skald

*По-русски — [ниже](#по-русски).*

Skald is built in Russian and English. Any other language can be added by anyone, without programming: a
translation is a folder with two files, and Skald shows every change the moment you save. Whatever is not
translated yet shows in English, so a translation can be shared long before it is complete.

## Start

1. In Skald open **Settings → Your own themes and languages → Make a translation**. Give the language's name in
   itself (`Українська`, `Deutsch`) and its code (`uk`, `de`, `pt-br`).
   *(Or copy [templates/language](../templates/language) into the languages folder: its path is shown in the same
   section of the settings. Name the folder by the code.)*
2. Choose the new language in **Settings → Language**.
3. Open `strings.json` in a text editor that understands UTF-8 (VS Code, Notepad++, or Notepad on Windows 10/11)
   and translate. Save: the console reloads in the new words.

The settings show how much is translated and what is wrong, under the language in the list.

## language.json

```json
{
  "name": "Українська",
  "englishName": "Ukrainian",
  "locale": "uk",
  "direction": "ltr",
  "authors": ["Your name"],
  "version": "1.0.0",
  "fonts": []
}
```

- `locale` — the language code browsers know: it picks the forms of words for numbers and how numbers are written.
- `direction` — `rtl` for Arabic, Hebrew, Persian.
- `fonts` — fonts for your script, if Skald's own do not have it (see below).

## strings.json

```json
{
  "Настройки": "Налаштування",
  "Подходит треков: {0}": "Підходить треків: {0}",
  "слой|слоя|слоёв": "шар|шари|шарів|шару"
}
```

- **The key** (left) is the Russian text in Skald's code. Do not change it.
- **The value** (right) starts as English: replace it with your translation.
- `{0}`, `{1}` are values Skald puts in (a number, a name). Keep each of them; their order may change.
- **Words with numbers** are written as forms separated by `|`, in the order of your language's
  [plural categories](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html):
  `one|other` for English or German, `one|few|many|other` for Ukrainian or Polish, `one|two|few|many|other` and so
  on. The settings tell you the order for your language if the count is wrong.
- Texts that are the same in your language may stay as they are.
- A new Skald version may add texts: they show in English until translated. Texts Skald no longer has do no harm.

The translation covers the console, the messages of the app, and the Skald panel in Foundry: the module asks the
app for the translation of the language Foundry is set to. The tray menu of the desktop app stays in English.

## Fonts

Skald's fonts cover Latin and Cyrillic. For another script the system's fonts are used; to ship your own, put the
files in the folder and list them:

```json
"fonts": [
  { "src": "fonts/NotoSansGeorgian.woff2", "unicodeRange": "U+10A0-10FF, U+2D00-2D2F" }
]
```

With `unicodeRange` the font draws only those characters and the theme's fonts the rest; without it, it replaces
the theme's text font. Check the font's licence: it must allow sharing (most Google Fonts do, under the OFL).

## Checking and sharing

Zip the folder and send the `.zip`; others install it in **Settings → Install from .zip…**. With the repository:

```
npm run addons -- check path/to/uk     # % translated and the problems
npm run addons -- zip path/to/uk       # uk.zip, ready to share
```

To have a translation come with Skald itself, open a pull request with the folder.

## По-русски

Перевод — папка с файлами `language.json` (название, код языка, шрифты) и `strings.json` (тексты). Всё, что ещё не
переведено, показывается по-английски.

1. **Настройки → Свои темы и языки → Создать перевод**: название языка на нём самом и код (`uk`, `de`, `pt-br`).
2. Выберите язык в **Настройки → Язык**.
3. В `strings.json` переводите значения справа; ключи слева — русский текст из кода, их не трогайте. `{0}`, `{1}`
   сохраняйте. Слова с числами — формы через `|` в порядке категорий вашего языка (`one|few|many|other` для
   украинского). Сохраните файл — пульт сразу перезагрузится с новыми словами.
4. Свой шрифт для письменности — в `fonts` (см. выше), лучше с `unicodeRange`.
5. Поделиться: запакуйте папку в `.zip`; её ставят кнопкой «Установить из .zip…».
