# Changelog

All notable changes to OpenRepair Checkup are listed here, newest first.

## Unreleased

- Every report now has a "What this check cannot prove" box, printed with the report and on the customer's copy behind a share link. It lists the items staff checked by hand rather than on the phone, the items not checked this time, and what no check in a web browser can prove: original or replaced parts, battery health as the phone measures it, blacklist, carrier or finance status, account locks, liquid or inside damage, and faults that come and go. It keeps a dispute to what the check really showed.
- The phone test page works better with a screen reader and a keyboard. Each test is a heading, each Start button says which test it starts, the focus moves into a test when it starts and to the result message when it ends, and the focus outline stays visible on the dark test screens.
- Report tables mark their header cells, so a screen reader reads each cell with its column or row name.
- Report headings use the shop's accent colour only when it is dark enough to read on white (WCAG AA, 4.5 to 1). A lighter colour still draws the line under the header. On a dark screen the headings keep the normal text colour.
- When a phone or computer asks for reduced motion, nothing on the pages slides or animates.
- New tests check the contrast of every text and focus colour in light and dark mode.
- Damage marks without a pointer: pick the side and one of nine areas, from top left to bottom right, and press Add mark. Marks are now listed with their area (for example "Crack, back, top right") on the checkup and on the reports, and each Remove button says which mark it removes. The keyboard focus stays where you were after adding or removing a mark.
- The staff app has a Skip to main content link as the first stop for the Tab key, and moving to another section puts the focus on that section's heading, so screen readers announce it. Links now show the same focus outline as buttons and fields.
- Two more label sizes in Shop settings: 60 by 40 mm and 102 by 51 mm (4 by 2 inch), both common thermal label sizes. Each prints on a page of exactly that size.
- The phone test page now copes with a dropped connection. A result that cannot be sent waits on the page, the page says so, and it goes to the shop as soon as the phone is back online, in the order the tests were run. A camera photo the customer chose to send waits with its result. Finishing waits until everything is sent. Results are kept only while the page is open and are never written to the phone.
- The phone test page keeps the screen on while it is open, where the browser allows it, so the phone does not lock between tests.
- If the page is opened without a connection, it waits and opens the tests once the phone is back online.
- Starter templates for a tablet, a watch and a laptop: on the Templates page a manager adds one with one click and can then change it like any other. Tablets and laptops run the same tests in their own browser through the test link; the laptop list adds the keyboard, trackpad, hinges, ports, fans and storage checks. A watch has no browser we can rely on, so every watch item is checked by hand.
- Template files: export one template or all of them to a JSON file, and import a file on another copy or from another shop. Imported templates arrive switched off so you can look them over, never change your own templates, and go through the same checks as the editor, so a file cannot carry a link or a parts setting.
- Self-test at home before drop-off: on a drop-off checkup, open Self-test at home before drop-off, pick how long the link works (4 to 72 hours) and copy the ready message or share it. The customer runs the phone tests at home before bringing the phone in, and the answers appear on the checkup as they arrive. You send the link yourself; the app sends nothing. Reports mark those answers as run at home before drop-off, and any test can be done again at the counter. Showing the QR code ends the home link. The assistant tool start_phone_test can make this link too.
- Reports page for managers: pick a period (the last 30 days to start with, up to a year) and see how many checkups were run, which tests fail most with their fail rate, which models come in with the most faults and their most failed tests, each technician's checkups, failed items found, "not tested" share and items flagged at pickup, the median time to complete, and checkups per day. Show drop-off, pickup or both, and download it all as CSV. A fail rate counts only passed and failed tests; "not tested" and "not supported" are counted apart. No customer details are in it.
- The assistant tools gained shop_stats with the same numbers.
- Project website in `site/`: home, features, what a browser can and cannot test, install and disclosure pages, with screenshots from sample data. It is live at repaircheckup.com and updates from the main branch.
- The before and after report now says "1 item that failed at drop-off now passes" instead of "now pass".
- Your shop's look on reports: in Shop settings an admin can add a logo (PNG or JPEG; large pictures are made smaller first and hidden details like the camera or place are removed), pick an accent colour and write footer text such as your warranty terms. They show on the intake report, the before and after report and the customer's copy behind a share link.
- QR code on reports: staff scan it to open the checkup in the app after signing in. On the customer's copy it opens their share link. It can be switched off in Shop settings.
- Printable label: Print a label on any checkup gives a small label for the device or its bag with the checkup number, ticket, device, customer name, the last four characters of the IMEI or serial and the QR code. Pick the size in Shop settings. It never shows the customer's phone number.
- Device history: open the history of an IMEI or serial number from the checkups list, from a checkup, or from the start form, which now says when the device has been in before. It lists every checkup of that device, newest first, with its ticket, customer, results, failed items and whether it was signed, then each item over time, marking items that passed before and failed later.
- Search filters on the checkups list: state, drop-off or pickup, signed, with or without failed items, and from and to days in your shop's time zone. An IMEI typed with spaces is found too. The assistant tools gained the same filters and a device_history tool.
- OpenRepairPOS link: on the new OpenRepairPOS page an admin pastes the shop's OpenRepairPOS address and an API key made there, then presses Check the link. When the customer signs a checkup with a ticket number, the passed and failed items go on that ticket's pre-repair check (drop-off) or post-repair check (pickup), next to the checks already there, with one note that sums up the result.
- The note can be internal (staff only) or diagnostic (the customer also sees it on the tracking page). It never carries the customer's name or phone number, photos, the signature or parts links.
- The checkup screen shows what was sent to the ticket and has a Send to the ticket now button. If OpenRepairPOS cannot be reached, the send is tried again for about 10 hours. See docs/openrepairpos.md.
- MCP server: connect Claude, ChatGPT or another assistant to your own copy with an API key, at your address with /mcp on the end. Ask it which checkups are open, what failed, or what parts a checkup needs; it can also start a drop-off checkup, record what the technician tells it, complete the checkup, make the phone test link, start the pickup and add a note. See docs/mcp.md.
- The assistant cannot sign for the customer, change a signed checkup, delete anything or change settings, staff, keys or webhooks. Its answers leave out the customer's phone number and the signature drawing.
- The API keys page shows the MCP address, and a new key also shows the address form for clients that only take an address.
- Webhooks: an admin can add up to 10 webhooks on the new Webhooks page. Each one sends a signed JSON message to another app (Zapier, Make, n8n or your own server) when a checkup starts, a test fails, a checkup is completed or reopened, or the customer signs. Pick the events for each webhook.
- The signing secret is shown once when you add a webhook; the receiving app uses it to check each message. Press Send a test to try it. Messages carry the device, the ticket reference, the counts and the failed items with their find this part links, never the customer's name or phone number.
- Delivery log: every message, its tries, the answer and how long it took. A failed send is tried again after 1, 5, 30, 120 and 480 minutes. Send again sends the same message once more. See docs/webhooks.md.

## 0.1.0 (2026-12-02)

The first release: checkups at drop-off and pickup, the phone tests, photos and damage marks, signatures, the intake and before and after reports, share links and export.


- Export page for managers: download everything as JSON, one row per checklist item as CSV for a spreadsheet, and the photos as a ZIP with a manifest of their SHA-256 values. Pick a date range or leave it empty for everything. Large exports come in parts; press the same button again for the next part. API keys can use the same export addresses.
- Keep-photos rule: with "Keep photos for" set in Shop settings, the app removes photos older than that many months once a day. The record of each removed photo stays, so a signed checkup still shows as unchanged, and the checkup's history gets a note. The Export page shows how many photos are due, kept and removed, and an admin can run the rule at once.
- Private share link: on a completed checkup, make a link to the customer's copy of the report and send it instead of paper. For an intake checkup it shows the intake report, for a pickup checkup the before and after report. The link is shown once; copy it then.
- A share link is read only and carries no parts links. It leaves out the customer's phone number and shows only the last four characters of the IMEI or serial. Photos are shown only when you tick the box when making the link. Choose how long it works, from 1 day to 1 year or with no end date.
- The checkup screen lists every share link with how often it was opened. Revoke a link at any time; it never works again. Search engines are told not to list shared reports.
- Pickup checkup: on a signed intake checkup, press Start the pickup checkup when the customer collects the device. It runs the same checklist as at drop-off, on the same device, with the phone tests, photos and damage marks.
- Before and after: the pickup checkup screen shows each item at drop-off and now, side by side. Anything that passed at drop-off and does not pass now is flagged.
- The customer cannot sign for the pickup until staff has written what happened for each flagged item. The explanations are part of what the customer signs and lock with the checkup.
- Before and after report: both checkups side by side, the changes and explanations, the condition at drop-off and at pickup, and both signatures. It carries no parts links, so you can print the whole page or save it as PDF for the customer.
- Intake report: once a checkup is completed, open its report from the checkup screen. It shows your shop details, the device and customer, every result with its note and who answered it, the damage outline and marks, the photos, the customer's signature with the record hash, and the history. Print it or save it as PDF on A4 or Letter paper.
- The intake report shows staff a parts needed panel with a Find this part link for every failed item and a Copy list button. The panel is left out when you print, so the customer's copy has no supplier links.
- Customer signature: when a checkup is completed, the customer reads your shop's text and signs on the counter screen with a finger, stylus or mouse. The app keeps the signature, the name, an exact copy of the text they saw, who handed the device over and the time.
- Signing locks the checkup for good. Results, device details, photos and damage marks can no longer change, and it cannot be reopened. The database refuses such changes as well.
- The app stores a SHA-256 of everything the customer signed for, including each photo, and the checkup screen shows whether the record is still unchanged.
- History for each checkup: completed, reopened, signed and correction notes, with who and when. Entries can only be added. After signing, a correction is added as a note instead of changing the record.
- Condition photos on the checkup screen: front, back, sides and damage close-ups. Photos are shrunk on the device before they are sent (long edge 1280 pixels, about 150 to 200 KB), so they upload quickly over shop Wi-Fi. The app accepts JPEG only and removes location and camera details from every photo before it is stored. Up to 24 photos per checkup.
- Damage marks: tap a plain outline of the front or back of the device to mark a crack, scratch, dent, chip or missing part, with a short note. Marks are numbered and listed.
- The front and rear camera tests can now send their photo to the shop, but only when the customer ticks the box for it. The box always starts unticked.
- On Cloudflare, photos are kept in a second kind of Durable Object, one per month, so the main database stays small. On Node.js they go to a second database file next to the main one.
- Phone test: motion sensors. The customer tilts and turns the phone; the accelerometer must read gravity and follow the tilt, and the gyroscope and angle readings must follow wherever the browser gives them. On iPhone the page asks for permission first.
- Phone test: vibration. The phone buzzes 2 to 5 times and the customer counts the buzzes. Not available in iPhone browsers or Firefox.
- Phone test: battery level and charging. The page reads the level, then the phone must start charging when the charger goes in. Near full charge the customer can confirm the phone's own charging sign instead. Not available in iPhone browsers or Firefox.
- Phone test: location. One location fix; only its accuracy and how long it took are kept, never where the phone is.
- Phone test: network. Times a request to the shop's own app over Wi-Fi and, if the phone has a SIM card with data, over mobile data. Nothing else is contacted.
- Every phone test in the default template now runs on the phone.
- Phone test: loudspeaker. The phone plays 2 to 5 beeps, a number chosen at random, and the customer says how many they heard. Guessing does not pass it.
- Phone test: microphone. The page measures the quiet level, then the customer speaks or claps. A clear rise in level passes the first step. Then the customer can record 3 seconds and play it back on the phone to hear whether it is clear. The recording never leaves the phone.
- Phone tests: front and rear cameras. A live preview, then one photo the customer judges as sharp and clean or not. The photo stays on the phone for now. When the browser cannot say which camera it opened, the customer checks and the note says so.
- If the customer refuses camera or microphone permission, or another app is using it, the item is recorded as not possible on this phone and the shop checks it at the counter.
- Phone test: touch screen. A grid of squares fills the screen and each one turns green under a finger, right up to the edges and corners. Then two or more fingers at once. The result keeps which squares did not respond.
- Phone test: display. Six solid colour screens for dead pixels, lines, patches and shadows of old images. The person looking says what they saw and on which colours.
- Both tests go full screen where the browser allows it and keep the screen on. On iPhone, where pages cannot go fully full screen, the result note says the strips under the browser bars need a check by hand.
- Phone test sessions: an open checkup shows a QR code on the staff screen. The customer scans it and the phone test page opens with no app and no login. The link works once, for 30 minutes at most, and ends when staff ends it, shows a new code, the customer finishes or the checkup is completed. Only a hash of the link's token is stored.
- The phone page shows only the shop name, the device model and the phone tests. Results it sends appear on the staff screen as they arrive, marked as sent by the customer's phone. It never overwrites an answer staff already gave. The tests themselves arrive one batch at a time; until then the page says the shop checks them by hand.
- The QR code is drawn by the app itself, with no outside library or QR service.
- Checkups at intake: start one from a template, record pass, fail, not tested or not supported with a note for every item, and numbers such as battery health. Nothing is filled in for you. A checkup keeps the template version it started with, completes once every required item has an answer, and can be reopened to correct it. Search checkups by model, IMEI or serial, ticket, customer or number.
- Every failed item shows a "find this part" link for that model and part. Phone tests use the matching part (for example touch uses screen); an item with no part searches for the model. The parts needed list for a checkup is in the API.
- A 15 digit IMEI must pass its check digit, which catches most typing mistakes.
- Test templates: a default phone template comes with every new copy. Managers can add, reorder, change and remove items, copy a template and switch one off. Each save of the items is kept as a new version, and old versions can be opened read only.
- Template items are a phone test, a check by hand, or a number read off the device (for example battery health). An item can point at a part category from the fixed list, which is what its "find this part" link uses. Items hold text only and cannot hold a link.
- First run setup: the first visitor creates the admin account. Set `SETUP_CODE` to restrict that to yourself.
- Staff logins with three roles (tech, manager, admin), a staff screen, and a page to change your own password.
- Shop settings screen. Settings are a fixed list; unknown keys are refused.
- API keys for the REST API, shown once and stored hashed. A key acts as a manager.
- The parts link routes now need a staff login.
- Project skeleton: runs on Cloudflare Workers (one Worker, one SQLite Durable Object) and on Node.js 22.5 or newer.
- `/health` page with a database check.
- End to end test harness (`npm test`), which also runs against `wrangler dev` with `TEST_URL`.
- Parts link module (`src/parts.js`): tagged Parts4Cells catalog search links for the "find this part" and "parts needed" placements.
- README, AGENTS.md, product notes and the list of what a browser cannot test.
