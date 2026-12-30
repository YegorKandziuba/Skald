# Translating Skald

*По-русски — [ниже](#по-русски).*

Skald has English and Russian. You can add a different language. A translation is a folder with two files. You do not write a program. The console shows each change when you save a file.

A text without a translation shows in English. Thus, you can send a translation to other GMs before it is complete.

## Make a translation

1. Open "Settings" → "Appearance" → "Your own themes and languages".
2. Click "Make a translation".
3. Enter the name of the language in that language. Examples: `Українська`, `Deutsch`.
4. Enter the code of the language. Examples: `uk`, `de`, `pt-br`.
5. Select the new language in the list "Language".
6. Open `strings.json` in a text editor that uses UTF-8, for example VS Code.
7. Translate the texts.
8. Save the file. The console shows the new texts.

The settings show how much of the text has a translation. They also show the errors.

You can also copy the folder [templates/language](../templates/language) from this repository. Put it into the folder of languages. The name of the folder is the code of the language.

## The file language.json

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

- `locale` is the code of the language for the browser. It controls the forms of words with numbers.
- `direction` is the direction of the text. For Arabic, Hebrew and Persian, write `rtl`.
- `fonts` is the list of fonts for your alphabet.

## The file strings.json

```json
{
  "Настройки": "Налаштування",
  "Подходит треков: {0}": "Підходить треків: {0}",
  "слой|слоя|слоёв": "шар|шари|шарів|шару"
}
```

Each line has a key on the left and a value on the right.

- **Key.** This is the Russian text from the code of Skald. Do not change it.
- **Value.** This is the English text at the start. Replace it with your translation.
- **Numbers in braces.** Skald puts a number or a name in the position of `{0}` and `{1}`. Keep each of them. You can change their sequence.
- **Word forms.** The character `|` divides the forms of a word for different numbers.

The sequence of the word forms is different for each language:

- English and German: `one|other`
- Ukrainian and Polish: `one|few|many|other`

The [Unicode table](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html) shows the sequence for all the languages. If the number of forms is incorrect, the settings show the correct sequence.

A new version of Skald can add new texts. They show in English until you translate them. Old texts cause no problems.

## Where the translation shows

The translation shows on the console, in the messages of the app and on the Skald panel in Foundry. The panel uses the language of Foundry. The menu of the tray icon stays in English.

## Fonts

The fonts of Skald have Latin and Cyrillic letters. For a different alphabet, the browser uses the fonts of the system. You can also add your own font:

1. Put the font file into the folder of the translation.
2. Add the font to `language.json`:

```json
"fonts": [
  { "src": "fonts/NotoSansGeorgian.woff2", "unicodeRange": "U+10A0-10FF, U+2D00-2D2F" }
]
```

The field `unicodeRange` contains the characters that this font draws. The font of the theme draws all other characters. Without this field, your font replaces the font of the theme.

> The license of a font must let you give the font to other persons. Most fonts from Google Fonts have such a license.

## Send the translation to other GMs

1. Pack the folder into a `.zip`.
2. Send the `.zip`.
3. The other GM opens "Your own themes and languages" in the settings.
4. The other GM clicks "Install from .zip…".

In the repository, two commands help you:

- `npm run addons -- check path/to/uk` shows the errors and the quantity of translated texts.
- `npm run addons -- zip path/to/uk` makes the `.zip`.

To add your translation to Skald, open a pull request with the folder.

# По-русски

Skald имеет английский и русский языки. Вы можете добавить другой язык. Перевод — это папка с двумя файлами. Вы не пишете программу. Пульт показывает каждое изменение, когда вы сохраняете файл.

Текст без перевода остаётся на английском. Поэтому вы можете отправить перевод другим мастерам раньше, чем закончите его.

## Как создать перевод

1. Откройте «Настройки» → «Внешний вид» → «Свои темы и языки».
2. Нажмите «Создать перевод».
3. Впишите название языка на этом языке. Примеры: `Українська`, `Deutsch`.
4. Впишите код языка. Примеры: `uk`, `de`, `pt-br`.
5. Выберите новый язык в списке «Язык».
6. Откройте `strings.json` в текстовом редакторе с поддержкой UTF-8, например в VS Code.
7. Переведите тексты.
8. Сохраните файл. Пульт покажет новые тексты.

Настройки показывают, какая часть текстов имеет перевод. Они показывают и ошибки.

Вы можете также скопировать папку [templates/language](../templates/language) из этого репозитория. Положите её в папку языков. Название папки — это код языка.

## Файл language.json

```json
{
  "name": "Українська",
  "englishName": "Ukrainian",
  "locale": "uk",
  "direction": "ltr",
  "authors": ["Ваше имя"],
  "version": "1.0.0",
  "fonts": []
}
```

- `locale` — код языка для браузера. От него зависят формы слов с числами.
- `direction` — направление текста. Для арабского, иврита и персидского напишите `rtl`.
- `fonts` — список шрифтов для вашего алфавита.

## Файл strings.json

```json
{
  "Настройки": "Налаштування",
  "Подходит треков: {0}": "Підходить треків: {0}",
  "слой|слоя|слоёв": "шар|шари|шарів|шару"
}
```

Каждая строка имеет ключ слева и значение справа.

- **Ключ.** Это русский текст из кода Skald. Не меняйте его.
- **Значение.** Сначала это английский текст. Замените его своим переводом.
- **Числа в скобках.** Skald ставит число или название на место `{0}` и `{1}`. Сохраните каждое из них. Вы можете изменить их порядок.
- **Формы слова.** Знак `|` разделяет формы слова для разных чисел.

Порядок форм зависит от языка:

- Английский и немецкий: `one|other`
- Украинский и польский: `one|few|many|other`

[Таблица Unicode](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html) показывает порядок для всех языков. Если число форм неверное, настройки показывают правильный порядок.

Новая версия Skald может добавить новые тексты. Пока вы их не перевели, они остаются на английском. Старые тексты не мешают.

## Где виден перевод

Перевод виден на пульте, в сообщениях программы и на панели Skald в Foundry. Панель берёт язык из Foundry. Меню значка в трее остаётся на английском.

## Шрифты

Шрифты Skald содержат латиницу и кириллицу. Для другого алфавита браузер берёт шрифты системы. Вы можете также добавить свой шрифт:

1. Положите файл шрифта в папку перевода.
2. Добавьте шрифт в `language.json`:

```json
"fonts": [
  { "src": "fonts/NotoSansGeorgian.woff2", "unicodeRange": "U+10A0-10FF, U+2D00-2D2F" }
]
```

Поле `unicodeRange` содержит знаки, которые рисует этот шрифт. Остальные знаки рисует шрифт темы. Без этого поля ваш шрифт заменяет шрифт темы.

> Лицензия шрифта должна разрешать вам передавать шрифт другим людям. Большинство шрифтов из Google Fonts имеют такую лицензию.

## Как передать перевод другим мастерам

1. Запакуйте папку в `.zip`.
2. Отправьте `.zip`.
3. Другой мастер открывает в настройках «Свои темы и языки».
4. Другой мастер нажимает «Установить из .zip…».

В репозитории вам помогут две команды:

- `npm run addons -- check путь/к/uk` показывает ошибки и число переведённых текстов.
- `npm run addons -- zip путь/к/uk` создаёт `.zip`.

Чтобы добавить ваш перевод в Skald, откройте pull request с этой папкой.
