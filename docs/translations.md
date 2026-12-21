# Translations

The pages your customers see can be shown in another language. Today that is the phone test page, including the words inside every test, and the reports, including the customer's copy behind a share link. The staff app has its own setting, described below.

## Choosing the language

In Shop settings, pick **Language for customers**:

- **English** (the default)
- **Turkish (Türkçe)**
- **Automatic**: the page follows the language the customer's phone asks for. If we do not have that language, it shows English.

Test names and help text come from your own templates, so write them in the language your customers read. A template is yours to edit on the Templates page.

## The staff app

In Shop settings, pick **Language for staff**: English (the default), Turkish (Türkçe), or Automatic, which follows the language of each staff member's own browser, so people on one team can each read their own language. It is separate from Language for customers.

Translated so far: the sign in page, first run setup, the header and the section names, Home, My account, the Language for staff setting itself, and the Checkups page: the list and its filters, the start form, the checklist, the device and customer details, the phone test and home self-test boxes, the before and after comparison and the pickup and report boxes (keys `checkups.*`, `checkup.*` and `compare.*`). Template item names, help text and a shop's own words for pass and fail are never translated. Still in English: device history, the share link, phone session and signature boxes on a checkup, and the other staff pages (templates, reports, shop settings, staff, export, API keys, webhooks and OpenRepairPOS) are still in English. We're working on it.

## What is translated

On the phone test page: the intro, the note on what each test asks for and sends, the state of each test, the Start, Finish and hand back buttons, the connection and sending messages, the end messages and the time the link stops working (shown the local way). Inside every test (touch screen, display, loudspeaker, microphone, front and rear cameras, motion sensors, vibration, battery and charging, location and network): every instruction, question, counter and button, the colour names and the sensor names.

On the reports (the intake report, the before and after report and the customer's copy behind a share link): every heading, column name, result, change, damage mark, photo name, signature line, history action, the "What this check cannot prove" box, the QR caption and the share link note. Dates and times are shown the local way for the language.

The customer's copy behind a share link follows Language for customers. The staff copy of a report opens in it too, and has a **Report language** box at the top so you can print one copy in another language for one customer. The box is not printed and the choice is not stored: the next report opens in your setting again.

What your shop wrote stays exactly as written: item names and help text from your templates, notes, the terms text, the report footer, staff explanations at pickup, and the names of what a phone test measured. The note each test sends to the shop stays in English too, because it is part of your record.

Still in English: the reason a browser gives when a test is not possible on a phone, and error messages from the app. We're working on it.

## Adding a language

1. Copy `public/locales/en.js` to `public/locales/<code>.js`, where `<code>` is the language code, for example `de` or `es`.
2. Change `OrcI18n.add('en', words)` at the end to your code, and translate every value. Keep each key as it is and keep every `{placeholder}` word in your sentence, in the place it belongs in your language.
3. Add the code to `CUSTOMER_LANGUAGES` in `src/services.js`, add a `<script src="/locales/<code>.js"></script>` line to `public/test.html`, `public/report.html` and `public/share.html` after the other language files, and give the file a `lang.name` word with the language's own name (it shows in the Report language box), add the name to the language list in `public/app.js` and the code to `STAFF_LANGUAGES` there, add the same script line to `public/index.html`, and add a `settings.staff_language.<code>` word to every language file.
4. Run `npm test`. The tests check that the new file has every English key, no extra keys, the same placeholders, and no links, markup, long dashes or emojis.

Keys ending in `_one` and `_other` are counted words: `_one` is used for 1 and `_other` for any other number, which goes in `{n}`.

Language files hold words only. They contain no links and nothing about the parts supplier, and the page keeps nothing on the phone.
