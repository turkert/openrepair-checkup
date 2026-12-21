# AGENTS.md

Instructions for coding agents and contributors working on OpenRepair Checkup. For an overview see [README.md](README.md).

OpenRepair Checkup is a free, open source pre-repair and post-repair device checkup for phone repair shops. Each shop runs its own copy, usually on Cloudflare Workers through the Deploy to Cloudflare button.

## Commands

```bash
npm install            # Node.js 22.5+ required (uses node:sqlite)
npm start              # Node server on http://localhost:3000 (data in ./data)
npm test               # end to end tests (node --test), must pass before any commit
npm run cf:dev         # same app on the Cloudflare runtime (wrangler dev)
TEST_URL=http://localhost:8787 npm test   # run the tests against wrangler dev
```

Run the tests on both runtimes when you touch the database, the request handler or the entry points. Durable Object SQLite cannot use `BEGIN` or `SAVEPOINT`; use `tx()`.

## Layout

| Path | What it is |
|---|---|
| `src/services.js` | All business logic |
| `src/api.js` | REST routes (`add(method, path, role, handler)`) and error handling |
| `src/auth.js` | Staff logins, signed session cookies, API keys |
| `src/templates.js` | Test templates, versions, the shop's own words for pass and fail on checks by hand (`pass_word`, `fail_word`: shown, never stored as a result; copy them with `answerWordsOf()`), the default phone template, the tablet, watch and laptop starters, and template files (export and import). An import only adds new templates, switched off, through the same checks as the editor |
| `src/checkups.js` | Checkups and results; failed items get their parts link here |
| `src/branding.js` | The shop's look on reports: the logo check (PNG chunks, JPEG through `src/media.js`), the accent colour, footer and QR settings, the QR address and the label data. No parts links on the label |
| `src/stats.js` | Reports and statistics for managers: totals, fail rates by test and model, per technician and per day, and the CSV. Reads only; no customer details, IMEI or serial numbers, or parts links |
| `src/history.js` | Device history by IMEI or serial: every checkup of one device and each item across them. Staff only; no parts links, no customer phone |
| `src/photos.js` | Condition photos and damage marks |
| `src/signatures.js` | Customer signature, locking and correction notes; the record hash |
| `src/pickup.js` | Pickup checkups, the before and after comparison, the flag rule and the staff explanations |
| `src/shares.js` | Private share links: the customer's copy of a report by `/r/<code>`, read only, revocable, no supplier links. See rule 17 |
| `src/reports.js` | The report data for `public/report.html`: the intake report with the parts needed panel, and the before and after report with no supplier links |
| `src/cannot-check.js` | The "What this check cannot prove" box on every report: items checked by hand, items not checked, and the fixed list no browser can prove. Reads only the checkup's items; no links |
| `src/exports.js` | Data export: JSON, CSV and the photos ZIP (its own small ZIP writer). Never loads `src/parts.js`; no parts links in any export |
| `src/retention.js` | The keep-photos rule: run daily by the Cron Trigger (`scheduled()` in `src/worker.mjs`) and a timer in `server.js`. See rule 18 |
| `src/webhooks.js` | Webhooks: events, the outbox of deliveries, sending with retries, the delivery log. See rule 19 |
| `src/openrepairpos.js` | The OpenRepairPOS link: puts a signed checkup's results and one note on the matching OpenRepairPOS ticket, through an outbox with retries. See rule 21 |
| `src/mcp.js` | The MCP server at `/mcp` for Claude, ChatGPT and other assistants: JSON-RPC by hand, no packages. See rule 20 |
| `src/media.js` | The photo store and the JPEG check that removes metadata |
| `src/sessions.js` | Phone test sessions: the one-time QR link, the remote self-test link for before drop-off (staff sends it; the app sends nothing), and what the phone may see and send |
| `src/parts.js` | Parts catalog links. See rule 2 |
| `src/db.js` | Driver-neutral helpers (`all`, `get`, `run`, `tx`) and schema migrations |
| `src/drivers/node.js`, `src/drivers/durable.js` | SQLite drivers for Node.js and Cloudflare Durable Objects |
| `src/drivers/node-media.js`, `src/drivers/durable-media.js` | Photo stores: a second SQLite file on Node.js, the monthly `Media` Durable Objects on Cloudflare |
| `src/app.js` | Framework-free fetch handler shared by both runtimes; security headers |
| `server.js` / `src/worker.mjs` | Node.js entry / Cloudflare Worker and Durable Object entry |
| `public/` | Web app (plain JavaScript, no build step), the phone test pages and the report pages |
| `public/label.html`, `public/label.js`, `public/label.css` | The printable label, one named page per label size in `LABEL_SIZES` (`src/services.js`). Never loads `public/parts.js` |
| `public/i18n.js`, `public/locales/<code>.js` | Words of the pages customers see. `en.js` is the source; every other language has exactly its keys and `{placeholders}` (`test/i18n.test.js`). The shop picks the language with the `customer_language` setting (and `staff_language` for the staff app); the codes are `CUSTOMER_LANGUAGES` in `src/services.js`. See `docs/translations.md` |
| `public/phone-outbox.js` | The phone test page's outbox: results wait in the page's memory while the connection is down and are sent in order when it is back. Never writes to the phone's storage |
| `public/tests-kit.js`, `public/tests-*.js` | The phone tests. Each file registers tests in `window.OrcPhoneTests` and is loaded by `public/test.html` after `tests-kit.js` and before `test.js` |
| `test/` | End to end tests over HTTP |
| `site/` | The project website at repaircheckup.com: static pages written by `site/build.py`. Edit `build.py`, run it, commit both; a push to main is live within about 5 minutes, served by the Cloudflare Worker in `scripts/site-worker.js`. Every claim matches `docs/PRODUCT.md`; no scripts, analytics or cookies; the supplier host never appears there (`test/site.test.js`) |
| `docs/PRODUCT.md` | Product truth. Keep it in sync with the code |
| `docs/limits.md` | What a browser cannot test. Keep it in sync with the tests |
| `docs/webhooks.md` | Webhook events, the message format and the signature check. Keep it in sync with `src/webhooks.js` |
| `docs/openrepairpos.md` | How to link OpenRepairPOS and exactly what goes on the ticket. Keep it in sync with `src/openrepairpos.js` |
| `docs/mcp.md` | How to connect an assistant and what each MCP tool can and cannot do. Keep it in sync with `src/mcp.js` |

## Rules that must not be broken

1. **Zero data collection.** Never add analytics, telemetry, error reporting, phone-home calls or any request to a service the shop did not configure itself.
2. **Parts links.** The Parts4Cells catalog links are built in `src/parts.js`; keep them working as they are. The literal host `parts4cells.com` appears in code only in `src/parts.js`. Every link carries the one fixed UTM tag and nothing that identifies a shop, user, customer or device. Both placements (`data-placement="find-part"` and `data-placement="parts-needed"`) stay on the staff screens. Keep the existing tests passing and the code plain and readable.
3. **No supplier links on customer pages.** The phone test pages, the customer's signed copy, the before and after report and the public share link carry none; `src/pickup.js` never builds a parts link. The report page (`public/report.js`) shows the parts needed panel to staff on screen only, inside a `no-print` box, and `public/report.css` hides it when printed; the report draws no other parts link.
4. **Never fake a result.** A test that cannot run on a phone is recorded as not supported, never as a pass.
5. **Signed checkups never change.** After the customer signs (`src/signatures.js`), nothing in the checkup may change: no reopen, no result, device, photo or mark edits. Corrections are added as `note` entries in `audit_log` with `C.audit()`. The audit log and signatures are append only. Database triggers in migration 7 enforce this too; never drop or weaken them, and add a trigger when you add a table that belongs to a checkup. If you add a field the customer signs for, add it to `content()` in `src/signatures.js`. A pickup signature also covers the staff explanations of flagged items and the intake record hash (`signedExtra()` in `src/pickup.js`), and a pickup checkup keeps the device details of its intake checkup.
6. **Never trust client input for internal flags.** Route params override the request body. Links, tokens and codes are built by the server.
7. **Roles:** `tech` < `manager` < `admin`. API keys act as `manager`. Check the role on every new route.
8. **Errors:** throw `AppError(message, status)` for anything the user can fix. Never return raw SQL errors.
9. **No new runtime dependencies** without a strong reason. Everything must run on both Node.js and Cloudflare Workers.
10. **Frontend:** strict Content-Security-Policy, so no inline scripts or `onclick=` attributes. Escape all user text with `esc()` before inserting HTML.
11. **Database changes:** append a new entry to `MIGRATIONS` in `src/db.js`; never edit or reorder an existing one.
12. **Settings are a whitelist.** `SETTINGS` in `src/services.js` lists every key a shop can change; the update refuses any other key. No key may name, switch, hide or replace the parts supplier, and `src/parts.js` reads no settings.
13. **Templates hold text only.** A template item picks a part category key from `src/parts.js` or none. Never add a field that holds a link, and never let template text reach a link.
14. **The phone gets the least it needs.** `src/sessions.js` decides what the phone page sees and sends. Never add customer details, staff notes or parts links to it, never let it answer anything but phone test items, and never let it overwrite a staff answer. Store only the hash of a session token.
15. **Phone tests are honest and quiet.** A test in `public/tests-*.js` returns pass only when the thing was really checked, `not_supported` with a plain reason when this browser cannot do it, and says in its note what it could not cover (for example the strips under the iPhone browser bars). It never talks to the network (`test.js` sends the result; the network test times a request to this app's own `/health` through `ui.ping` from `test.js`), keeps nothing on the phone (a camera test hands its photo to `test.js` only when the customer ticked the send box, which starts unticked), never keeps where the phone is (the location test keeps only the accuracy), uses no inline style attributes, and keeps its detail small (at most two levels deep and 4,000 characters). Where a person has to judge (colours, sound), the person answers; the test never guesses.
16. **Photos are checked, stripped and kept private.** Photos arrive as raw JPEG bodies only. `src/media.js` checks every one and removes its metadata before it is stored; never store the bytes a client sent as they came. Photo bytes live in the photo store, never in the main database. Photos are served with `no-store` only to signed in staff, or through a share link that staff made with the photos box ticked (`src/shares.js`, the checkup or checkups of that report only); never on the phone test pages, and never with a parts link. The phone may send one photo per camera test and nothing else. The shop logo is not a photo: `src/branding.js` checks it (PNG or JPEG only, never SVG), drops its metadata and keeps it in `kv`, at most 150 KB.

17. **Share links show the customer's copy only.** `src/shares.js` never loads `src/parts.js` and never returns the parts needed panel, the customer's phone number or the full IMEI or serial. Only the SHA-256 of a code is stored. A wrong, ended or revoked code, and a report that is no longer available, all answer with the same 404. The share page (`public/share.html`) never loads `public/parts.js`. Share pages and their API answers are sent with no-store, no-referrer and a noindex header. Links are revoked, never deleted, and what a link shows is fixed when it is made (database triggers in migration 9).

18. **The keep-photos rule keeps the record.** `src/retention.js` removes a photo's bytes from the photo store first and only then sets `purged_at`; the photo row, its SHA-256 and everything the signature covers stay. `purged_at` is not part of `content()` in `src/signatures.js`. On a signed checkup the database lets only `purged_at` change, once, and never deletes a photo row (migration 10). Each checkup that lost photos gets one `note` in its audit log. Exports (`src/exports.js`) carry no parts links, never return a share code, and quote CSV cells that start like a formula.

19. **Webhooks only send what the server built, to addresses an admin typed in.** `src/webhooks.js` has one connector type, the webhook. Never add a supplier connector type, a field that holds a link or a template for the message, or anything that registers a parts supplier or changes a parts link; the parts links in a message are the ones `src/checkups.js` built. Fields are a whitelist (`name`, `url`, `events`, `active`). Messages never carry the customer's name or phone number, photos or the signature. Only https addresses on the public internet; redirects are never followed; the answer's body is never read or kept. The signing secret is made by the app and shown once. `emit()` never throws: a webhook problem must not stop a checkup. Webhooks are admin only. When you add an event, add it to `EVENTS`, call `emit()` after the action, and update `docs/webhooks.md`.
20. **The MCP server acts through the same rules as the staff app.** `src/mcp.js` takes only the shop's own API keys (never a cookie) and acts as a manager under the key's name. Tools call the functions in `src/checkups.js`, `src/pickup.js`, `src/signatures.js` and friends, never the database directly. No tool may sign for the customer, delete anything, change a signed checkup, settings, users, API keys or webhooks, or take a link, URL, supplier or parts setting as input; inputs are checked against their schema and unknown arguments are refused. Answers pass through `scrub()`, which drops `customer_phone` and the signature `strokes`; add any new private field there. Results it records are staff answers. Keep `docs/mcp.md` and the tool list test in `test/mcp.test.js` in sync when you add a tool.
21. **The OpenRepairPOS link sends only what the server built, to the one address an admin typed in.** `src/openrepairpos.js` talks only to the shop's own OpenRepairPOS, through the ticket routes it already has (`GET /api/tickets/:number`, `PUT /api/tickets/:id`, `POST /api/tickets/:id/notes`). Fields are a whitelist (`url`, `api_key`, `note_type`, `active`); the API key is never sent back. What is sent is the checklist of passed and failed items and one note; never the customer's name or phone number, photos, the signature or a parts link (a diagnostic note shows on the customer's tracking page, so rule 3 applies). Same address rules as webhooks: https on the public internet, no redirects. From a ticket answer nothing is kept but its id. `onSigned()` never throws. A send is a log entry: migration 12 lets only its state columns change. The link is admin only; sending a completed checkup is open to staff.

22. **Words customers read come from the language files.** On the phone test page, never write an English sentence into `public/test.js` or into what a test shows on screen (`public/tests-screen.js`, `public/tests-media.js`, `public/tests-sensors.js` and any new test file); add a key to `public/locales/en.js` and the same key to every other language, then use `t('key', { name })` and `esc()` the result (or set it as `textContent`). The `note` a test sends to the shop stays in English, as do the reasons from `supported()`: they are the shop's record. The same rule holds for `public/report.js` (keys `report.*` and `mark.*`): never write an English sentence into it, and never translate what the shop wrote (item names, notes, terms, footer, explanations). A fixed line in data (such as the "cannot prove" list in `src/cannot-check.js`) carries an id so the page can show it in its language while the API keeps the English text. Language files hold words only: no links, no markup, no code that runs, and never anything about the parts supplier. A new language is a new file plus its code in `CUSTOMER_LANGUAGES`, loaded by `public/test.html`, `public/report.html`, `public/share.html` and `public/index.html` after `i18n.js` and before `test.js`, `report.js` or `app.js`. The staff app (`public/app.js`) follows the same rule for every screen moved so far (`setupView`, `loginView`, `shell`, `homeView`, `accountView`, and for the Checkups page `checkupsView`, `checkupDetail`, `resultItemHtml`, `drawHistoryLine`, `reportBlockHtml`, `pickupBlockHtml`, `drawCompare`, listed in `test/staff-i18n.test.js`): words come from `t('key')` or `tn('key', n)` for counted words (keys `staff.*`, `setup.*`, `login.*`, `nav.*`, `role.*`, `home.*`, `account.*`, `settings.*`, `checkups.*`, `checkup.*`, `compare.*`) and go through `esc()`. When you move another page, add its function to that list.

## When you change behaviour

- Add or update a test that fails without your change.
- Update `docs/PRODUCT.md` if what the app does changes, and `docs/limits.md` if a device test changes. Do not describe planned features as available; say "we're working on it".
- Add a line to `CHANGELOG.md`.
- Keep commits small and focused; describe user-visible changes in plain English.

## Style

- Plain JavaScript (CommonJS in `src/`, ES module only in `src/worker.mjs`), 2-space indent, no build step.
- Small, readable functions; comments explain why, not what.
- User-facing text: short, plain English, written for a repair shop owner. No em or en dashes and no emojis.
- Never invent prices, part numbers, statistics, reviews or testimonials.
