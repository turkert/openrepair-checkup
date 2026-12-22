# OpenRepair Checkup

**Website:** [repaircheckup.com](https://repaircheckup.com) · **Deploy:** one click to Cloudflare · **License:** MIT · **Status:** version 0.2.0, see the [changelog](CHANGELOG.md)

**A free, open source device checkup for phone repair shops.** Test the phone when the customer drops it off, test it again at pickup, get a signature both times, and keep a before and after report with the ticket. It ends the "it worked before you touched it" argument.

The customer's phone opens the tests by scanning a QR code. There is no app to install, no desktop program and no USB cable. You deploy it to your own free Cloudflare account, and your data stays there.

Made for a single shop counter. OpenRepair Checkup is an independent open source project.

---

## Status

The table shows what works today, with its limits in the same row. Anything that is not in the table is not in the app.

| Area | Today |
|---|---|
| One click deploy to your own Cloudflare account | Works |
| Health page | Works |
| Shop setup, staff logins and roles (tech, manager, admin) | Works |
| Shop settings | Works |
| API keys for the REST API | Works |
| Editable test templates with versions (a default phone template is included) | Works |
| Starter templates for a tablet, a watch and a laptop, added with one click. Tablets and laptops run the same browser tests by opening the test link on the device; a watch is checked by hand | Works |
| Template files: export one template or all of them to a JSON file and import it on another copy or at another shop. Imports arrive switched off and never change your templates; links and unknown fields are refused | Works |
| Your own words for pass and fail on a check by hand, such as Working and Not working, or Yes and No. Results are still saved as pass and fail | Works |
| QR code on the staff screen that opens the phone test page on the customer's phone: no app, no login, a one-time link that ends after 30 minutes, results shown on the staff screen as they arrive. If the connection drops, results wait on the page and are sent when it is back, and the screen stays on while the page is open | Works |
| Phone tests: touch screen (every square of a grid, then multitouch), display (solid colour screens for dead pixels, lines and patches), loudspeaker (the customer counts beeps), microphone (sound level, then a short recording played back on the phone) and front and rear cameras (live preview and one photo the customer judges, which the customer can choose to send to the shop) | Works |
| Phone tests: motion sensors (tilt and turn), vibration (the customer counts buzzes), battery level and charging (the phone must start charging when the charger goes in), location (accuracy only, never where the phone is) and network (Wi-Fi and mobile data reach the shop's own app) | Works. Vibration and battery are not available in iPhone browsers or Firefox; staff checks those by hand there |
| Checkups at intake: start from a template, record pass, fail, not tested or not supported with a note for every item, numbers such as battery health, search by model, IMEI or serial, ticket or customer, with filters for state, signed, failed items and dates | Works |
| Device history: every checkup your shop has run on one IMEI or serial number, with each item over time and the ones that failed after passing before marked. The start form tells you when a device has been in before | Works |
| Reports for managers: which tests fail most, which models come in with the most faults, each technician's checkups and "not tested" share, items flagged at pickup and checkups per day, for any period up to a year, with a CSV download. No customer details | Works |
| Self-test at home before drop-off: send the customer a link (it works for 4 to 72 hours) to run the same phone tests before bringing the phone in. You send it from your own phone or computer; the app sends nothing. Answers from home are marked as run before drop-off on the report | Works |
| Guided manual checklist for everything a browser cannot test | Works. Staff can also record any phone test item by hand |
| Cosmetic condition: photos of the front, back, sides and damage, shrunk on the device before they are sent and stored without their location data, plus damage marks (crack, scratch, dent, chip, missing part) on a plain front and back outline | Works |
| Customer signature at intake: the customer reads your shop's text and signs on the counter screen with a finger or the mouse. Signing locks the checkup for good, and the screen shows whether the record still matches what was signed. Later corrections are added as notes in the checkup's history | Works |
| Pickup checkup: start it from the signed intake checkup with one button. It runs the same checklist version on the same device, with the phone tests, photos and damage marks as at drop-off | Works |
| Customer signature at pickup. Any item that passed at drop-off and does not pass now is flagged, and staff writes what happened for each one before the customer can sign. The explanations are part of what the customer signs | Works |
| Intake report: one page with the shop, the device, every result, the damage outline and photos, the customer's signature with the record hash and the history. Print it or save it as PDF on A4 or Letter | Works |
| Before and after report at pickup: each item at drop-off and at pickup side by side with the change, the staff explanations, the condition and both signatures. It carries no supplier links, so the whole page can go to the customer | Works |
| Private share link for reports: staff makes a link to the intake report or the before and after report and sends it to the customer instead of paper. Read only, no supplier links, no customer phone number, the IMEI or serial shortened to its last four characters, photos only when staff ticks the box, an end date of 1 day to 1 year or none, and Revoke at any time. Search engines are told not to list it | Works |
| Your logo, an accent colour and footer text (for example warranty terms) on every report, and a QR code that opens the checkup for staff (on the customer's copy it opens their share link) | Works |
| Printable label for the device or its bag: checkup number, ticket, device, customer name and a QR code, on 62 mm Brother tape, 2.25 by 1.25 inch, large address, 60 by 40 mm or 4 by 2 inch thermal labels | Works |
| "Find this part" on every failed item of a checkup | Works |
| A "What this check cannot prove" box on every report, printed with it: what staff checked by hand, what was not checked this time, and what no browser check can prove, such as original parts, battery health, blacklist status and account locks | Works |
| Phone test page in English or Turkish, or in the language of the customer's phone when we have it (Shop settings, Language for customers). Test names and help text are your own template words. The words inside every phone test are translated too, and so are the reports and the customer's copy behind a share link; the staff copy of a report has a Report language box to print one copy in another language. The staff app has its own Language for staff setting (English, Turkish, or each browser's language): sign in, first run setup, the section names, Home, My account and the Checkups page (the list, the start form, the checklist, the before and after comparison and pickup) are translated. The other staff pages are in English only. To add a language, see [docs/translations.md](docs/translations.md) | Works for the phone test page and the reports. The staff app is partly translated |
| Parts needed panel on the intake report, for staff on screen. It is left out of the printed copy | Works |
| Data export for managers: everything as JSON, one row per checklist item as CSV, and the photos as a ZIP with their SHA-256 values, for all dates or a date range. Parts links are not part of the export | Works |
| Keep-photos rule: set how many months to keep photos and the app removes older photo files once a day. The record of each photo stays, so signed checkups still check | Works |
| Webhooks: signed messages to your other apps (Zapier, Make, n8n or your own server) when a checkup starts, a test fails, a checkup is completed or reopened, or the customer signs. Pick the events, send a test, see every attempt in the delivery log and send a message again. Failed sends are tried again for about 10 hours. See [docs/webhooks.md](docs/webhooks.md) | Works |
| REST API for your own programs, with API keys | Works. There is no full API reference yet; the routes are listed in [src/api.js](src/api.js) |
| MCP server for Claude, ChatGPT and other assistants: connect with an API key, then ask about checkups, start a drop-off checkup, record results, complete it, make the phone test link, start the pickup or add a note. It cannot sign for the customer, change a signed checkup, delete anything or change settings, and its answers leave out the customer's phone number. See [docs/mcp.md](docs/mcp.md) | Works |
| Link to OpenRepairPOS tickets: when the customer signs, the passed and failed items go on the ticket's pre-repair or post-repair check with one note that sums up the result. Staff can also send a completed checkup by hand. See [docs/openrepairpos.md](docs/openrepairpos.md) | Works |

See [CHANGELOG.md](CHANGELOG.md) for what changed and when.

## What a browser can and cannot test

A web page can run a real touch test, show colour screens for dead pixels, play a tone, listen to the microphone, open the cameras, read the motion sensors, make the phone vibrate (not on iPhone), see the charger go in (not on iPhone), find a location and check the connection. It cannot read battery health or cycle count, the IMEI or serial number, whether parts are genuine, or lock states such as iCloud lock. Those stay as items your technician checks by hand and records in the checklist.

The full list is in [docs/limits.md](docs/limits.md). The app never shows a pass for something it could not test.

## Install

### Option A: one click on Cloudflare (recommended, free)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/turkert/openrepair-checkup)

1. Click the button and sign in to Cloudflare, or create a free account.
2. Click **Deploy**. Cloudflare copies OpenRepair Checkup to your account and gives you a web address like `https://openrepair-checkup.your-name.workers.dev`.
3. Open that address and create the owner account. The first person to open a new copy becomes its admin. To make sure that is you, add a `SETUP_CODE` secret in the Cloudflare dashboard before you open it; setup then asks for that code.

It runs on the Cloudflare Workers Free plan. There is nothing else to set up and nothing to pay for. Your data lives in your own Cloudflare account, not ours.

*Updates:* the deploy button creates a copy of this repository in your GitHub account. Pull in new releases there and Cloudflare redeploys automatically.

### Option B: Node.js

Requires Node.js 22.5 or newer. It uses the SQLite that ships with Node, so there is nothing to compile.

```bash
git clone https://github.com/turkert/openrepair-checkup.git
cd openrepair-checkup
npm install
npm start          # http://localhost:3000
npm test           # end to end tests
```

Your data is saved in `./data`. Back that folder up. Set the `SETUP_CODE` environment variable if the server is reachable by others before you create the owner account.

## Your data

- OpenRepair Checkup collects nothing from your shop. There is no telemetry, no analytics and no call to any server of ours.
- The only outbound calls are to services you set up yourself: your own webhooks and your own OpenRepairPOS. With neither set up, the app sends nothing anywhere.
- Everything can be exported from the Export page: JSON, CSV and a ZIP of the photos.

## Finding parts

When a test fails, the staff screen offers a "find this part" link that searches the Parts4Cells catalog (a wholesale phone parts supplier) for that model, and the intake report has a parts needed panel with the same links. The code is in `src/parts.js`.

The links are plain catalog searches. Each one carries the same fixed tag (`utm_source=openrepair-checkup`), identical for every shop. Nothing about your shop, your staff, your customers or their devices is added to a link, and the app sends no data anywhere. The links appear on staff screens only. Buying anything is up to you.

## Project layout

```
server.js            Node.js entry point
src/worker.mjs       Cloudflare entry point (Worker + Durable Object)
wrangler.jsonc       Cloudflare configuration used by the deploy button
src/app.js           the app as one fetch(Request) -> Response handler, shared by both
src/db.js            SQLite helpers and migrations (drivers in src/drivers/)
src/services.js      all business logic
src/api.js           REST API
src/auth.js          staff logins, sessions and API keys
src/templates.js     test templates and their versions
src/checkups.js      checkups and their results
src/webhooks.js      webhooks and their delivery log
src/openrepairpos.js the link to OpenRepairPOS tickets
src/parts.js         parts catalog links
public/              the web app: plain HTML, CSS and JavaScript, no build step
test/                end to end tests
docs/PRODUCT.md      what the app does and does not do
docs/limits.md       what a browser cannot test
docs/webhooks.md     webhook events, message format and signature check
docs/openrepairpos.md linking OpenRepairPOS and what goes on the ticket
docs/mcp.md          connecting an assistant
docs/translations.md adding a language
```

No framework and no build step on purpose: open a file in `public/`, change something, refresh.

## Contributing

Contributions are welcome. Read [AGENTS.md](AGENTS.md) for the rules of the codebase and run `npm test` before you send a change.

## License

MIT. Use it, change it, build services around it. See [LICENSE](LICENSE).

OpenRepair Checkup is an independent project and is not affiliated with any diagnostic software vendor.
