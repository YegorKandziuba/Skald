# Как писать инструкции / How to write instructions

*English below.*

## По-русски

Все инструкции Skald написаны по принципам **ASD-STE100** (Simplified Technical English, упрощённый технический английский). Соблюдайте эти правила в каждом новом тексте и в каждом тексте, который вы меняете.

Инструкция — это текст, который говорит человеку, что делать:

- справка в программе (`packages/shared/guide`)
- окно первого запуска, шаги и подсказки в окнах пульта
- панель в Foundry
- сообщения об ошибках
- файлы README в шаблонах
- README и документы в папке `docs`

**Как называть эти тексты.** Пишите: «написаны по принципам ASD-STE100». Не пишите: «соответствуют ASD-STE100». Стандарт содержит правила письма и словарь для английского языка. Мы соблюдаем правила письма, но не сверяем тексты со словарём. Официальный текст стандарта бесплатно даёт сайт [asd-ste100.org](https://www.asd-ste100.org/).

### Правила

1. **Предложение — не длиннее 20 слов.** Текст в скобках, в кавычках и код считаются одним словом.
2. **Одно предложение — одна команда.** Две команды можно поставить вместе, только если действия идут одновременно.
3. **Команда стоит в повелительном наклонении:** «Нажмите», «Выберите», «Откройте». Не «нужно нажать» и не «можно нажать».
4. **Условие стоит перед командой:** «Если Foundry на сервере, укажите его адрес».
5. **Шаги идут нумерованным списком,** по порядку, один шаг в пункте. Сложное перечисление — маркированный список.
6. **Глагол простой и действительный:** «Skald готовит трек», а не «трек готовится». Не пишите деепричастий.
7. **Один предмет — один термин.** Термины взяты из раздела «Термины» справки. Кнопку *нажимают*, вещь *перетаскивают*.
8. **Нет точки с запятой.** Разделите предложение.
9. **Абзац — не больше шести предложений,** и он об одном.
10. **Примечание (`>`) сообщает, а не командует.** Предупреждение начинается словом **ВНИМАНИЕ**, потом команда, потом причина.
11. **Название кнопки или поля — точно как на экране,** в кавычках «…».
12. **Нет лишних слов, шуток и сравнений.** Нет слов «просто», «пожалуйста», «следует», «необходимо», «является».

### Проверка

Тест `packages/server/test/instructions.test.ts` проверяет правила 1, 2, 7, 8, 9 и 12. Его запускает команда `npm test`. Тест читает справку, документы и все тексты программы. Он также проверяет, что русская и английская справка имеют одинаковое строение. Остальные правила проверяет автор текста.

Чтобы увидеть список ошибок, выполните команду `npx tsx scripts/instructions.ts`.

## In English

All the instructions of Skald follow the principles of **ASD-STE100** (Simplified Technical English). Obey these rules in each new text and in each text that you change.

An instruction is a text that tells a person what to do:

- the guide in the app (`packages/shared/guide`)
- the first start window, the steps and the hints in the windows of the console
- the panel in Foundry
- the error messages
- the README files in the templates
- the README and the documents in the folder `docs`

**What to call these texts.** Write that they "follow the principles of ASD-STE100". Do not write that they "comply with ASD-STE100". The standard has writing rules and an English dictionary. We obey the writing rules, but we do not compare the texts with the dictionary. The site [asd-ste100.org](https://www.asd-ste100.org/) gives the official text free of charge.

### Rules

1. **A sentence has a maximum of 20 words.** Text in parentheses, text in quotation marks and code each count as one word.
2. **One sentence gives one instruction.** Two instructions go together only if the user does them at the same time.
3. **An instruction is a command:** "Click", "Select", "Open". Do not write "you should click" or "you can click".
4. **The condition comes before the command:** "If Foundry is on a server, enter its address."
5. **Steps are a numbered list,** in sequence, with one step in each item. Use a bulleted list for complex information.
6. **Use simple tenses and the active voice:** "Skald prepares the track". Do not use the -ing form as a verb.
7. **One thing has one name.** The names are in the "Terms" section of the guide. You *click* a button and *drag* a thing.
8. **Do not use the semicolon.** Divide the sentence.
9. **A paragraph has a maximum of six sentences** and one topic.
10. **A note (`>`) gives information, not a command.** A caution starts with the word **CAUTION**, then the command, then the reason.
11. **The name of a button or a field is the same as on the screen,** in quotation marks.
12. **Do not use contractions,** the words "should", "would", "could", "may", "might", "please", "just", or jokes.

### Check

The test `packages/server/test/instructions.test.ts` examines rules 1, 2, 7, 8, 9 and 12. The command `npm test` starts it. The test reads the guide, the documents and all the texts of the program. It also makes sure that the Russian guide and the English guide have the same structure. The author of the text examines the other rules.

To see the list of errors, do the command `npx tsx scripts/instructions.ts`.
