# Translations

The pages your customers see can be shown in another language. Today that is the phone test page, including the words inside every test; the reports, the customer's copy behind a share link and the staff app are still in English. We're working on it.

## Choosing the language

In Shop settings, pick **Language for customers**:

- **English** (the default)
- **Turkish (Türkçe)**
- **Automatic**: the page follows the language the customer's phone asks for. If we do not have that language, it shows English.

Test names and help text come from your own templates, so write them in the language your customers read. A template is yours to edit on the Templates page.

## What is translated

On the phone test page: the intro, the note on what each test asks for and sends, the state of each test, the Start, Finish and hand back buttons, the connection and sending messages, the end messages and the time the link stops working (shown the local way). Inside every test (touch screen, display, loudspeaker, microphone, front and rear cameras, motion sensors, vibration, battery and charging, location and network): every instruction, question, counter and button, the colour names and the sensor names.

The note each test sends to the shop stays in English, because it goes into your record and your reports, which are in English for now.

Still in English: the reason a browser gives when a test is not possible on a phone, and error messages from the app. We're working on it.

## Adding a language

1. Copy `public/locales/en.js` to `public/locales/<code>.js`, where `<code>` is the language code, for example `de` or `es`.
2. Change `OrcI18n.add('en', words)` at the end to your code, and translate every value. Keep each key as it is and keep every `{placeholder}` word in your sentence, in the place it belongs in your language.
3. Add the code to `CUSTOMER_LANGUAGES` in `src/services.js`, add a `<script src="/locales/<code>.js"></script>` line to `public/test.html` after the other language files, and add the name to the language list in `public/app.js`.
4. Run `npm test`. The tests check that the new file has every English key, no extra keys, the same placeholders, and no links, markup, long dashes or emojis.

Keys ending in `_one` and `_other` are counted words: `_one` is used for 1 and `_other` for any other number, which goes in `{n}`.

Language files hold words only. They contain no links and nothing about the parts supplier, and the page keeps nothing on the phone.
