# OpenRepair Checkup: product truth

This file says what the app does and does not do. Keep it in sync with the code. Never describe a planned feature as available. Planned features are "we're working on it".

## What it is

A free, open source device checkup for a single phone repair shop counter. At intake and again at pickup, the technician runs through device tests. Tests a browser can run happen on the customer's phone, opened by QR code with no app install. The rest is a guided manual checklist. The customer signs, and the result is a before and after report kept with the ticket.

## Who it is for

Independent phone, tablet and computer repair shops. It is not built for wholesalers, refurbishers or processing lines that test hundreds of devices a day over cables.

## Promises

1. **Free forever.** Open source under the MIT license. No paid add-ons and no paid tier.
2. **The shop hosts it.** One click deploy to the shop's own free Cloudflare account. The project runs no server for shops.
3. **Zero data collection.** No telemetry, no analytics, no phone-home. The only outbound calls are to services the shop set up itself.
4. **The shop owns its data** and can export all of it.
5. **The shop controls everything except the parts supplier:** test templates, every setting, connectors.
6. **Honest about limits.** `docs/limits.md` lists what a browser cannot test. The app never records a pass for something it did not test.

## The parts supplier

Parts4Cells is the built-in parts supplier. It is always on. A shop cannot switch it off, hide it or replace it, and cannot add other parts suppliers. There is no setting, flag, environment variable, template option or admin option for it, and no connector type for suppliers.

- Placement 1, "find this part": every failed test on the staff screens has a link that searches the Parts4Cells catalog for that model and part type.
- Placement 2, "parts needed": the staff view of the intake report lists every failed item with its link.
- Staff screens only. Customer test pages, the customer's signed copy and the public share link carry no supplier links.
- Links are catalog searches: `https://parts4cells.com/catalogsearch/result/?q=...&utm_source=openrepair-checkup&utm_medium=referral&utm_campaign=app_parts_links`. No part numbers and no prices appear in the app.
- Every link carries one fixed tag, identical for every shop: `utm_source=openrepair-checkup`, `utm_medium=referral`, `utm_campaign=app_parts_links`. Nothing that identifies a shop, user, customer or device owner is ever added.
- The server builds every link in `src/parts.js`. No input, setting or connector feeds into it.
- Tests fail if the module, the placements or the links are removed or changed. The app checks the module at startup and on the health page.
- The project is independent and the copyright is the project's own.

## What works today

| Feature | State |
|---|---|
| Deploy to Cloudflare (one Worker, a SQLite Durable Object for the shop's data and one for each month of photos) | Works |
| Run on Node.js 22.5 or newer | Works |
| `/health` with a database check and a parts module check | Works |
| Parts link module (`src/parts.js`): builds the tagged links for both placements, guarded by tests, a startup check and the health check | Works |
| Placement 1, "find this part", on every failed item of the staff checkup screen and in the checkup API | Works |
| Placement 2, the parts needed panel on the intake report, shown to staff on screen and hidden when printed (also `GET /api/checkups/:id/parts-needed`) | Works |
| First run setup: the first visitor creates the admin account. An optional `SETUP_CODE` variable restricts that to whoever knows the code | Works |
| Staff logins with three roles. A tech runs checkups, a manager also sees the staff list, an admin also changes settings, staff and API keys | Works |
| Sign in protection: hashed passwords, signed HttpOnly session cookie, sign out everywhere on password or role change, slowed down after 10 wrong passwords, cross-site writes blocked | Works |
| Shop settings (name, phone, email, address, time zone, public address, text above the signature, photo retention). A fixed list: unknown keys are refused, and there is no setting for the parts supplier | Works |
| API keys (`orc_...`), shown once and stored hashed. A key acts as a manager through `Authorization: Bearer` | Works |
| Test templates: a default phone template; add, reorder, change, remove, copy and switch off; every items change kept as a version, old versions readable. Items are a phone test, a check by hand or a number read off the device, with an optional part category from the fixed list. Items cannot hold a link | Works |
| Checkups at intake on the staff screen: pick a template, enter brand, model, IMEI or serial (a 15 digit IMEI must pass its check digit), ticket number and optional customer details. Every item gets pass, fail, not tested or not supported and a note; number items also take the value, and the technician still decides pass or fail. Nothing is pre-filled. A checkup keeps the exact template version it started with. It completes once every required item has an answer and can be reopened until the customer signs. Search by model, IMEI or serial, ticket, customer or number | Works |
| Phone test items can always be recorded by hand by the technician | Works |
| Phone test sessions: on an open checkup with phone tests, staff shows a QR code drawn by the app itself (`public/qr.js`, no outside QR service). It holds a one-time link `/t/<token>`: 32 random bytes, only a SHA-256 hash is stored, ends after 30 minutes, when staff ends it or shows a new code, when the phone finishes, or when the checkup is completed. The phone page needs no login and is sent with no referrer and no caching. The staff screen shows when the phone connects and redraws each answer as it arrives | Works |
| What the phone sees and sends: the shop name, the device model and the phone tests of that checkup, nothing else (no customer details, no IMEI, no notes, no parts links). It can answer phone test items only, with pass, fail or not supported, a short note and a small detail object (what the test measured). An answer staff already gave is never overwritten, and staff can change a phone answer at any time | Works |
| Touch test on the phone: full screen where the browser allows it, the screen stays on, a grid of squares of about 48 pixels (6 to 30 across, 8 to 40 down) that turn green under a finger, fast swipes filled in between points, the grid starts again if the screen size changes. Then two or more fingers at once. Pass when every square responded and two fingers registered; fail when the person says some squares do not respond (the missed squares are kept, up to 400) or two fingers do not register. The note says when the edges under the browser bars could not be tested | Works |
| Display test on the phone: six solid colour screens (black, white, red, green, blue, grey), tap to move on, can be shown again. A person says whether any screen showed dots, lines, patches, shadows or uneven colour and ticks the colours where they saw it. The app cannot see the screen itself | Works |
| Loudspeaker test on the phone: after a tap the phone plays 2 to 5 beeps of 1000 Hz, a number chosen at random, and the person picks how many they heard. A right count passes. "I heard nothing", "it crackled or buzzed" or three wrong counts fail. The result keeps the beeps played and the answers given | Works |
| Microphone test on the phone: after permission, about a second of quiet, then the person speaks or claps. The level step passes when the sound rises at least 15 dB over the quiet level and is louder than -50 dBFS (measured with the phone's echo cancelling, noise smoothing and automatic gain asked off). Then an optional 3 second recording played back on the phone; the person says clear, bad or silent. The recording never leaves the phone and is deleted when the test ends. Not heard after 10 seconds: try again, or the person says it does not pick up sound (fail). The result keeps the quiet and peak levels in dBFS | Works |
| Front and rear camera tests on the phone: after permission, a live preview, one photo, and the person says whether it is sharp and clean (pass) or shows a problem (fail); "no picture or black" fails. The browser is asked for the camera facing that way; when it cannot tell, the person checks the picture comes from the right camera and the note says so. The photo stays on the phone unless the customer ticks the box to send it to the shop (the box starts unticked); a sent photo is saved with the checkup's photos, one per camera test, a new one replacing the old one. The result keeps the resolution and whether the camera direction was confirmed | Works |
| Camera and microphone permission refused, or the device busy in another app: recorded as not possible on this phone, never as a fail. A phone that reports no such device at all: fail | Works |
| Motion sensors test on the phone: after a tap (and permission where the browser asks, as on iPhone) the person tilts and turns the phone for up to 15 seconds. Pass when the accelerometer reads gravity (7 to 12.5 m/s2 on average) and changes by 5 m/s2 or more on an axis, and the gyroscope (a turn of 45 degrees a second or more) and orientation angles (30 degrees or more) follow wherever the browser reports them. An average far from gravity over 40 readings fails. No readings at all is not possible on this phone. Not seen after 15 seconds: try again or mark as a problem (fail). The result keeps which sensors responded and the average gravity reading | Works |
| Vibration test on the phone (Android Chrome and Samsung Internet; iPhone browsers and Firefox cannot): the phone buzzes 2 to 5 times, a number chosen at random, and the person says how many they felt. A right count passes; three wrong counts fail; the first "felt nothing" asks to check the vibration setting, the second fails. A browser that refuses to vibrate is not possible on this phone | Works |
| Battery and charging test on the phone (Android Chrome and Samsung Internet only): reads the battery level, then the phone must report charging after the charger goes in (unplug and plug back in when already charging). After 30 seconds without it, the person looks at the phone's own charging sign: yes passes and the note says the person judged it, no fails. The person can skip the charging part, and then nothing is sent and staff checks it by hand. Battery health and cycle count are never available to a web page | Works |
| Location test on the phone: one fix with high accuracy, 20 seconds at most. Pass with the accuracy in metres; a fix rougher than 1,000 metres is noted. Only the accuracy, the time it took and the number of tries are kept, never where the phone is. Permission refused: not possible on this phone. No fix: try again or mark as a problem (fail) | Works |
| Network test on the phone: times a request to the shop's own `/health` page only (test.js does the request; the test files never talk to the network). Then the person can switch to the other connection (Wi-Fi or mobile data) and check again, or skip it with no SIM card or data plan; after a mobile data check with Wi-Fi off the page asks for Wi-Fi back on before sending. The connection type comes from the browser where it says so (Chrome on Android), otherwise from the person. A shop app on a local address skips the mobile data step. Pass when every connection checked worked; fail when the person marks one as a problem. It does not measure signal strength | Works |
| Condition photos on the staff checkup screen: pick what the photo shows (front, back, left, right, top, bottom, damage close-up, other) and take or choose one or more photos. The browser shrinks each one to at most 1280 pixels on the long edge, about 150 to 200 KB as a JPEG, before it is sent. The server accepts JPEG only, up to 1 MB and 4096 pixels a side, removes the metadata blocks (EXIF with the place and camera details, XMP, comments) and keeps up to 24 photos per checkup. Photos can be deleted while the checkup is open. Staff opens them signed in only, and the customer sees them only through a share link made with the photos box ticked; they are never cached | Works |
| Photo storage: on Cloudflare, photo bytes go to a second Durable Object class, Media, one object per month, so the main database stays small; on Node.js to a second SQLite file next to the main one. Both stay in the shop's own account or machine | Works |
| Damage marks: pick a kind (crack, scratch, dent, chip, missing part, other) and an optional short note, then tap the plain outline of the front or back of the device. Marks are numbered on the outline and listed below it with a button to remove each one. Up to 40 per checkup. Placing a mark needs a pointer or touch; we're working on a keyboard way | Works |
| Photos and marks change only while the checkup is open; a completed checkup must be reopened first. After the customer signs they are locked with the rest of the checkup | Works |
| Customer signature at intake: once the checkup is completed, the staff screen shows the shop's text (the terms_text setting) and a signature pad. The customer types or confirms their name, signs with a finger, stylus or mouse, and staff ticks that the customer read and accepts the text. The signature is kept as its stroke points (a few KB) with the name, an exact copy of the text shown, who handed the device over and the time. Changing the shop's text later does not change what an earlier customer agreed to | Works |
| Locking: a signed checkup cannot be reopened, and its results, device details, photos and damage marks cannot change, through any route or role. The database refuses such changes too, so a bug elsewhere cannot slip one through. A SHA-256 of everything signed for (device details, every answer, the damage marks, each photo's SHA-256, the name, the text and the time) is stored, and the staff screen checks it again each time it shows the signature: "unchanged" or a warning | Works |
| History (audit log) for each checkup: completed, reopened, signed and correction notes, each with who and when. Entries can only be added, never changed or deleted. A mistake found after signing is recorded as a correction note next to the signed record, never written over it | Works |
| Intake report (`/report.html?id=N`, data from `GET /api/checkups/:id/report`): for a completed intake checkup, one page with the shop details, device and customer, every item with its result, value, note and who answered it (staff or the customer's phone), the damage outline with numbered marks, photo thumbnails, the signature with the full record SHA-256 and whether the record is unchanged, and the history. Signed in staff only. A print button prints it or saves it as PDF; no paper size is forced, so A4 and Letter both work. The parts needed panel is shown above the report for staff and is left out of the printed copy, so the customer's copy carries no supplier links | Works |
| Pickup checkup: on a completed and signed intake checkup, staff starts the pickup checkup with one button (`POST /api/checkups/:id/pickup`). Each intake checkup has one pickup checkup at most, and the database refuses a second. It uses the same template version as at drop-off, even if the shop changed the template since, and copies the device and customer details, which then stay fixed (a mistake is recorded as a correction note). No answer is copied over. The checklist, phone tests by QR code, photos and damage marks work as at intake | Works |
| Before and after comparison (`GET /api/checkups/:id/compare`): for every item the answer at drop-off and now, and the change: no change, better (failed at drop-off, passes now), changed (another difference, such as a new battery health number) or flagged (passed at drop-off and now fails, is not tested, is not possible on the phone or has no answer). The staff screen shows it under the checklist and updates it after every answer | Works |
| Flag rule at pickup: the pickup checkup can be completed with flagged items, but the customer cannot sign it until staff has written a short explanation (up to 1,000 characters) for every flagged item (`PUT /api/checkups/:id/explanations/:key`, empty text clears it). Staff can always write one, so the shop is never stuck. The pickup signature covers the explanations and the intake record's SHA-256, and signing locks the explanations with the rest of the checkup | Works |
| Before and after report (`/report.html?id=N` for a completed pickup checkup): the shop, the device, both summaries, every item at drop-off and at pickup side by side with the change and the staff explanation, the condition at drop-off and at pickup, both signatures with their record hashes and whether each record is unchanged, and both histories. It has no parts needed panel and no supplier links at all, so the whole page can be printed or saved as PDF for the customer. On a phone screen each row shows the two answers next to each other | Works |
| Private share link (`/r/<code>`, made with `POST /api/checkups/:id/shares`, listed with `GET`, revoked with `DELETE /api/checkups/:id/shares/:sid`): on a completed checkup staff makes a link to the customer's copy of its report, the intake report for an intake checkup and the before and after report for a pickup checkup. The code is 24 random bytes and only its SHA-256 is stored, so the link is shown once. Staff picks how long it works (1, 7, 30 (the default), 90 or 365 days, or no end date) and whether it shows the condition photos (the box starts unticked); both are fixed for the life of the link. The page needs no login and is read only. It is the same report staff prints, without the parts needed panel and without any supplier link, without the customer's phone number, and with the IMEI or serial shortened to its last four characters, because a link can be forwarded. It is sent with no caching, no referrer and a noindex header and tag. Staff sees how often each link was opened and can revoke it at any time; a revoked link never works again. A wrong, ended or revoked code, or a checkup reopened since, all get the same "this link does not work" answer. Up to 20 live links per checkup. The database keeps links forever and refuses any change to what a link shows | Works |
| Everything in "Planned" below | We're working on it |

## Planned

In build order: export and photo retention.

After that: webhooks, an MCP server, the OpenRepairPOS link, branded reports and labels, history by IMEI or serial, statistics, more device types.

## What it does not do

- It does not read battery health, cycle count, IMEI or serial number from the phone.
- It does not detect genuine or replaced parts.
- It does not detect iCloud lock, MDM, FRP or carrier lock.
- It does not run IMEI blacklist checks.
- It does not erase devices or issue erasure certificates.
- It does not grade cosmetic condition automatically from photos.

## Writing rules for anything public

- Plain English, written for a repair shop owner.
- No invented prices, part numbers, statistics, reviews or testimonials.
- Other products may be compared by feature only. Never use their names, logos, text or designs as our own.
