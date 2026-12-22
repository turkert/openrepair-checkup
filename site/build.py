#!/usr/bin/env python3
# Writes the static pages of the website (site/) with one shared header and footer.
# Edit the text here, then run: python3 site/build.py
# Every claim must match docs/PRODUCT.md and docs/limits.md. No analytics, no cookies,
# no em or en dashes, and the parts supplier's host name never appears in the site.
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = 'https://github.com/turkert/openrepair-checkup'
DEPLOY = 'https://deploy.workers.cloudflare.com/?url=https://github.com/turkert/openrepair-checkup'
REVIEWED = '2026-12-09'
BASE = 'https://repaircheckup.com'  # served by scripts/site-worker.js from this folder on main

NAV = [('features/', 'Features'), ('what-it-can-test/', 'What it can test'), ('install/', 'Install'), ('disclosure/', "Why it's free")]


def page(path, title, desc, body, depth):
    up = '../' * depth
    cur = path.rstrip('/').split('/')[0] + '/' if path else ''
    nav = ''.join(f'<a href="{up}{h}"{" aria-current=\"page\"" if h == cur else ""}>{t}</a>' for h, t in NAV)
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#0f766e">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:type" content="website">
<meta property="og:url" content="{BASE}/{path}">
<link rel="canonical" href="{BASE}/{path}">
<link rel="icon" href="{up}assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{up}assets/site.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-head"><div class="wrap">
  <a class="wordmark" href="{up}"><img src="{up}assets/favicon.svg" alt="" width="28" height="28">OpenRepair Checkup</a>
  <nav class="site-nav" aria-label="Main">{nav}<a href="{REPO}">GitHub</a><a class="btn btn-primary btn-small" href="{up}install/">Deploy free</a></nav>
  <details class="menu"><summary>Menu</summary><nav aria-label="Main">{nav}<a href="{REPO}">GitHub</a><a href="{up}install/">Deploy free</a></nav></details>
</div></header>
<main id="main">
{body}
</main>
<footer class="site-foot"><div class="wrap">
  <div class="foot-grid">
    <div><a class="wordmark" href="{up}"><span style="color:#fff">OpenRepair Checkup</span></a>
      <p>Free, open source device checkup for phone repair shops. Test at drop-off, test at pickup, get it signed. An independent project, MIT licensed.</p></div>
    <div><h3>Product</h3><ul><li><a href="{up}features/">Features</a></li><li><a href="{up}what-it-can-test/">What a browser can test</a></li><li><a href="{up}install/">Install on Cloudflare</a></li><li><a href="{up}#faq">Questions</a></li></ul></div>
    <div><h3>Project</h3><ul><li><a href="{REPO}">Source code (GitHub)</a></li><li><a href="{REPO}/issues">Report a problem</a></li><li><a href="{REPO}/blob/main/CHANGELOG.md">What changed</a></li><li><a href="https://openrepairpos.com/">OpenRepairPOS</a></li></ul></div>
    <div><h3>Trust</h3><ul><li><a href="{up}disclosure/">Why it's free</a></li><li><a href="{REPO}/blob/main/docs/limits.md">Test limits in full</a></li><li><a href="{REPO}/blob/main/LICENSE">MIT license</a></li></ul></div>
  </div>
  <div class="legal">
    <p>OpenRepair Checkup is MIT licensed software. First release 0.1.0; new features land on the main branch first. Site last reviewed {REVIEWED}. This website uses no cookies and no analytics.</p>
    <p>Not affiliated with Cloudflare, GitHub, Apple, Samsung, Google, Anthropic, OpenAI or any diagnostic software vendor. Claude is a trademark of Anthropic; ChatGPT is a trademark of OpenAI.</p>
  </div>
</div></footer>
</body>
</html>
'''


def write(path, title, desc, body):
    depth = path.count('/')
    out = os.path.join(ROOT, path, 'index.html') if path else os.path.join(ROOT, 'index.html')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w') as f:
        f.write(page(path, title, desc, body, depth))


# ---------------------------------------------------------------- home
HOME = f'''
<section class="hero"><div class="wrap hero-grid">
  <div>
    <p class="eyebrow">Free and open source</p>
    <h1>Prove the phone worked before you touched it.</h1>
    <p class="lead">OpenRepair Checkup tests the device when the customer drops it off and again at pickup, gets a signature both times, and keeps a before and after report with the ticket. The customer's phone runs the tests from a QR code. Nothing to install.</p>
    <div class="actions"><a class="btn btn-primary" href="install/">Deploy free in one click</a><a class="btn btn-ghost" href="#how">See how it works</a></div>
    <ul class="checks"><li>Every feature included</li><li>No app on the customer's phone</li><li>Your data in your own account</li><li>Open source (MIT)</li></ul>
  </div>
  <figure class="shot-stack">
    <div class="shot"><img src="assets/img/report-hero.webp" width="1100" height="960" alt="Before and after report: each item at drop-off and at pickup side by side, with the display marked Better"></div>
    <img class="phone" src="assets/img/phone-tests.webp" width="600" height="1022" alt="The phone test page on a customer's phone">
    <figcaption>The before and after report, and the phone test page on the customer's phone (sample data).</figcaption>
  </figure>
</div></section>

<section class="alt" id="how"><div class="wrap">
  <p class="eyebrow">How it works</p>
  <h2>Three steps at the counter.</h2>
  <p class="lead">Every check is recorded with who did it and when. Once the customer signs, the record is locked.</p>
  <ol class="steps">
    <li><h3>Test at drop-off</h3><p>Start a checkup, show the QR code, and the customer's phone runs the touch, screen, speaker, microphone, camera and sensor tests in its browser. Your technician works through the rest of the checklist and adds photos and damage marks.</p></li>
    <li><h3>The customer signs</h3><p>The customer reads your text and signs on the counter screen. The checkup is locked for good, and the screen shows if the record ever stops matching what was signed.</p></li>
    <li><h3>Test again at pickup</h3><p>One button starts the same checklist again. Anything that passed at drop-off and fails now is flagged and must be explained before the customer signs. Print the before and after report or send a private link.</p></li>
  </ol>
</div></section>

<section><div class="wrap">
  <p class="eyebrow">Everything included</p>
  <h2>The checks paid diagnostic tools charge for, built for one shop counter.</h2>
  <div class="cards">
    <div class="card"><h3>Phone tests by QR code</h3><p>Touch grid and multitouch, dead pixels, loudspeaker, microphone, both cameras, motion sensors, vibration, charging, location and network. No app, no cable.</p></div>
    <div class="card"><h3>Guided manual checklist</h3><p>Buttons, earpiece, Face ID, wireless charging, battery health and the rest, with help text for each item. Edit the checklist to match your shop.</p></div>
    <div class="card"><h3>Photos and damage marks</h3><p>Photos of every side, stored without their location data, and cracks, scratches and dents marked on a front and back outline.</p></div>
    <div class="card"><h3>Signatures that lock the record</h3><p>A finger signature at drop-off and pickup. Signed checkups cannot be changed; corrections are added as notes.</p></div>
    <div class="card"><h3>Before and after report</h3><p>Every item side by side, with your logo, colour and warranty text. Print it, save it as PDF or send a private link that you can revoke.</p></div>
    <div class="card"><h3>Device history</h3><p>Every checkup you have run on an IMEI or serial number, and the items that failed after passing before.</p></div>
    <div class="card"><h3>Reports and fail rates</h3><p>Which tests fail most, which models come in with faults, and how each technician works, for any period up to a year, with a CSV download.</p></div>
    <div class="card"><h3>Self-test before drop-off</h3><p>Send the customer a link to run the phone tests at home before they bring the phone in. Their answers are marked as run at home on the report.</p></div>
    <div class="card"><h3>Labels with a QR code</h3><p>A small label for the device or its bag, on Brother 62 mm tape or common thermal labels.</p></div>
    <div class="card"><h3>Webhooks, API, export</h3><p>Signed webhooks for Zapier, Make or n8n, a REST API with keys, and a full export as JSON, CSV and a ZIP of the photos.</p></div>
    <div class="card"><h3>Works with OpenRepairPOS</h3><p>When the customer signs, the passed and failed items go on the matching OpenRepairPOS ticket with one note.</p></div>
  </div>
  <p class="actions"><a class="btn btn-ghost" href="features/">See every feature</a></p>
</div></section>

<section class="alt"><div class="wrap split">
  <div>
    <p class="eyebrow">Honest about limits</p>
    <h2>It never shows a pass for something it could not test.</h2>
    <p>A web page can test a lot: the touch screen, the display, sound, the cameras and the sensors. It cannot read battery health, the IMEI, lock status or whether a part is genuine. Those stay on the technician's checklist. When a test cannot run on a phone, the app records "not possible on this phone", never a pass.</p>
    <p><a class="btn btn-ghost" href="what-it-can-test/">What a browser can and cannot test</a></p>
  </div>
  <figure><div class="shot"><img src="assets/img/staff-checkup.webp" width="1200" height="938" alt="The staff checkup screen showing the QR code for the phone tests" loading="lazy"></div><figcaption>The staff screen shows the QR code. Results appear as the phone sends them (sample data).</figcaption></figure>
</div></section>

<section><div class="wrap split flip">
  <div>
    <p class="eyebrow">No upsell</p>
    <h2>One version. Everything in it. $0.</h2>
    <p>No per-device fee, no monthly plan, no feature held back for a higher tier. You deploy your own copy to your own free Cloudflare account. We run no server for it, so there is nothing for us to charge for.</p>
    <p class="price">$0</p>
    <p class="note">per device, per month, per user</p>
  </div>
  <div class="box">
    <h3>What you need</h3>
    <ul>
      <li>A free Cloudflare account</li>
      <li>A free GitHub account (the deploy button copies the code there)</li>
      <li>A computer or tablet at the counter, and the customer's phone</li>
    </ul>
    <p class="note">Rather run it on your own server? It also runs on Node.js 22.5 or newer.</p>
  </div>
</div></section>

<section class="alt"><div class="wrap split">
  <div>
    <p class="eyebrow">Claude and ChatGPT</p>
    <h2>Ask your checkups questions in plain English.</h2>
    <p>OpenRepair Checkup has a built-in MCP server. Create an API key, add your app's address to Claude, ChatGPT or another assistant, and ask what is still open, what failed, or what parts a checkup needs.</p>
    <p>The assistant can start a checkup and record what your technician tells it. It cannot sign for the customer, change a signed checkup, delete anything or change settings.</p>
    <p><a href="{REPO}/blob/main/docs/mcp.md">How to connect an assistant</a></p>
  </div>
  <div class="chat" aria-label="Example conversation">
    <p class="you">Which checkups are still open today?</p>
    <p class="ai">Two: a Galaxy S23 (ticket 1047) with the ear speaker failed, and an iPhone 12 that has not been tested yet.</p>
    <p class="you">What parts does the S23 need?</p>
    <p class="ai">One: an ear speaker for the Galaxy S23. Here is the link to find it.</p>
    <p class="note">An example of the kind of answers you get, from sample data.</p>
  </div>
</div></section>

<section><div class="wrap">
  <p class="eyebrow">One click deploy</p>
  <h2>Running in your own Cloudflare account in a few minutes.</h2>
  <ol class="steps four">
    <li><h3>Click Deploy</h3><p>Press the Deploy to Cloudflare button.</p></li>
    <li><h3>Sign in</h3><p>Sign in to Cloudflare and GitHub, or create free accounts.</p></li>
    <li><h3>Deploy</h3><p>Cloudflare copies the app to your account and gives you an address.</p></li>
    <li><h3>Create your account</h3><p>Open the address and create the owner account.</p></li>
  </ol>
  <p class="actions"><a class="btn btn-primary" href="install/">Deploy free</a></p>
</div></section>

<section class="alt" id="faq"><div class="wrap narrow">
  <h2>Questions shop owners ask</h2>
  <details class="faq"><summary>Is it really free?</summary><p>Yes. There is one version with every feature in it and no paid plan. The app runs on Cloudflare's free Workers plan in your own account, so there is no hosting bill from us.</p></details>
  <details class="faq"><summary>Does the customer have to install an app?</summary><p>No. The customer scans a QR code with the phone camera and the tests run in the phone's web browser. The link works once and ends after 30 minutes.</p></details>
  <details class="faq"><summary>Does it work on iPhone?</summary><p>Yes, with a few limits that every iPhone browser shares: vibration and the charging test are not available, and thin strips under the browser bars cannot be coloured. Those are checked by hand and the report says so. <a href="what-it-can-test/">See the full list</a>.</p></details>
  <details class="faq"><summary>Can it read battery health or check if a phone is blacklisted?</summary><p>No web page can read battery health, cycle count or the IMEI. Your technician reads battery health from the phone's settings and types it in. Blacklist checks need a paid lookup service, so they are not built in.</p></details>
  <details class="faq"><summary>Who owns the data?</summary><p>You do. Everything is stored in your own Cloudflare account (or your own server). The app sends nothing to us and has no analytics. You can export everything at any time.</p></details>
  <details class="faq"><summary>Does it work with my repair POS?</summary><p>It links to OpenRepairPOS out of the box. For anything else, use webhooks, the REST API or the export.</p></details>
  <details class="faq"><summary>Why is there a parts link in it?</summary><p>When a test fails, the staff screen offers a "find this part" link to the Parts4Cells catalog. It is there to save your tech a search. It never appears on anything the customer sees, and buying is up to you. <a href="disclosure/">Why it's free</a>.</p></details>
  <details class="faq"><summary>What are you working on next?</summary><p>The phone test page already speaks English and Turkish. The words inside every phone test and the reports, including the customer's copy, are translated too. The staff app has started too: sign in, setup, the section names, Home, My account and the Checkups page. Next: the other staff pages, and a lookup connector for your own IMEI service key. We're working on it.</p></details>
</div></section>

<section><div class="wrap narrow" style="text-align:center">
  <h2>End the "it worked before you touched it" argument.</h2>
  <p class="lead" style="margin:0 auto 1rem">Free, open source, and yours to keep.</p>
  <div class="actions" style="justify-content:center"><a class="btn btn-primary" href="install/">Deploy free</a><a class="btn btn-ghost" href="{REPO}">View source</a></div>
</div></section>
'''

# ---------------------------------------------------------------- features
FEATURES = f'''
<div class="wrap narrow page">
<p class="breadcrumb"><a href="../">Home</a> &gt; Features</p>
<h1>Every check a repair counter needs. All of it free.</h1>
<p class="lead">This page lists what works today. Anything not built yet says "we're working on it".</p>

<h2 id="phone-tests">Phone tests by QR code</h2>
<p>Show the QR code on the staff screen. The customer scans it with the phone camera and the tests open in the phone's browser. No app, no login, no cable. The link works once and ends after 30 minutes. Results appear on the staff screen as they arrive.</p>
<p>For a booked repair you can also send the customer a self-test link instead. It opens the same tests at home and works for 4 to 72 hours, so you see what works before the phone arrives. You send the link from your own phone or computer with the ready message; the app sends nothing. The report marks those answers as run at home before drop-off, and you can redo any test at the counter.</p>
<p>If the shop Wi-Fi drops while the customer runs the tests, the results wait on the page and are sent when the connection is back. The screen stays on while the page is open, where the phone's browser allows it.</p>
<ul>
  <li><strong>Touch screen:</strong> every square of a grid must turn green, then two or more fingers at once.</li>
  <li><strong>Display:</strong> six solid colour screens for dead pixels, lines and patches. The person looks and confirms.</li>
  <li><strong>Loudspeaker:</strong> the phone plays 2 to 5 beeps and the customer counts them.</li>
  <li><strong>Microphone:</strong> a sound level check, then a short recording played back on the phone. The recording never leaves the phone.</li>
  <li><strong>Front and rear cameras:</strong> a live preview and one photo the customer judges. The photo is sent to the shop only if the customer ticks the box.</li>
  <li><strong>Motion sensors, vibration, battery and charging, location and network.</strong> The location test keeps only the accuracy, never where the phone is.</li>
</ul>
<figure><div class="shot"><img src="../assets/img/phone-tests.webp" width="600" height="1022" alt="The phone test page" loading="lazy" style="max-width:320px"></div><figcaption>The phone test page on the customer's phone (sample data).</figcaption></figure>

<h2 id="checklist">Guided manual checklist</h2>
<p>Everything a browser cannot reach is a checklist item with help text: ear speaker, power and volume buttons, mute switch or Action button, proximity sensor, Face ID or fingerprint, wired and wireless charging, Bluetooth, SIM and signal, battery health and cycle count, account lock and parts messages. Each item gets pass, fail, not tested or not supported, and a note.</p>
<p>Templates are yours to edit: add, remove or reword items, and every change is kept as a new version so old checkups still show the checklist they used. A check by hand can use your own words in place of Pass and Fail, such as Working and Not working, or Yes and No. Starter templates for a tablet, a watch and a laptop are one click away: tablets and laptops run the same tests in their own browser, and a watch is checked by hand. Export your templates to a file and import them on another copy, or share them with another shop.</p>

<h2 id="condition">Photos and damage marks</h2>
<p>Take photos of the front, back, sides and any damage. The staff screen shrinks them before they are sent, and the app removes their hidden details, such as where they were taken. Mark cracks, scratches, dents, chips and missing parts on a plain front and back outline, by tapping it or, from the keyboard, by picking the side and the area. Set how many months to keep photos and older ones are removed once a day; the record of each photo stays.</p>

<h2 id="signatures">Signatures that lock the record</h2>
<p>The customer reads your shop's text and signs on the counter screen with a finger or the mouse. Signing locks the checkup for good: no result, photo or detail can change afterwards, and the database itself refuses it. Each signed record carries a fingerprint (SHA-256), and the report shows whether the record still matches. Corrections are added as notes in the checkup's history.</p>

<h2 id="pickup">Pickup checkup and the before and after report</h2>
<p>At pickup, one button starts the same checklist on the same device. Anything that passed at drop-off and fails now is flagged, and staff must explain each one before the customer signs. The explanations are part of what the customer signs.</p>
<p>The before and after report shows every item side by side with the change. It carries no supplier links, so the whole page can go to the customer.</p>
<p>Every report ends with a box called "What this check cannot prove": the items your staff checked by hand, the items not checked that time, and what no browser check can prove, such as original parts, battery health, blacklist status and account locks. It prints with the report, so a dispute starts from what the check really showed.</p>
<figure><div class="shot"><img src="../assets/img/report-before-after.webp" width="1200" height="1031" alt="Before and after report" loading="lazy"></div><figcaption>The before and after report (sample data).</figcaption></figure>

<h2 id="reports">Your look, share links and labels</h2>
<ul>
  <li><strong>Your logo, colour and footer</strong> (for example warranty terms) on every report.</li>
  <li><strong>Print or save as PDF</strong> on A4 or Letter.</li>
  <li><strong>Private share links:</strong> send the customer their copy instead of paper. Read only, no customer phone number, the IMEI shortened to its last four characters, photos only if you tick the box, an end date you choose, and revoke at any time.</li>
  <li><strong>QR code on the report:</strong> on your copy it opens the checkup for staff after they sign in; on the customer's copy it opens their share link.</li>
  <li><strong>Labels</strong> for the device or its bag: checkup number, ticket, device, customer name and a QR code, on 62 mm Brother tape, 2.25 by 1.25 inch, large address, 60 by 40 mm or 4 by 2 inch thermal labels.</li>
</ul>
<figure><div class="shot" style="max-width:420px"><img src="../assets/img/label.webp" width="470" height="222" alt="A printed checkup label" loading="lazy"></div><figcaption>A 62 by 29 mm label (sample data).</figcaption></figure>

<h2 id="history">Device history and search</h2>
<p>Find any checkup by model, IMEI or serial, ticket, customer or number, with filters for state, signed, failed items and dates. Open the history of an IMEI to see every checkup of that device and the items that failed after passing before. The start form tells you when a device has been in before.</p>

<h2 id="reports">Reports and statistics</h2>
<p>Managers pick a period and see which tests fail most and how often, which models come in with the most faults and their most failed tests, each technician's checkups, failed items found and "not tested" share, items flagged at pickup and checkups per day. Download it all as CSV. A fail rate counts only passed and failed tests, and a rate from fewer than 5 tests is marked as such. No customer details are in it.</p>

<h2 id="team">Staff and roles</h2>
<p>Unlimited staff logins with three roles: tech, manager and admin. Managers see reports and export data; admins change settings, staff, API keys and connections.</p>

<h2 id="connect">Connect your other tools</h2>
<ul>
  <li><strong>OpenRepairPOS:</strong> when the customer signs, the passed and failed items go on the matching ticket with one note. <a href="{REPO}/blob/main/docs/openrepairpos.md">How it works</a>.</li>
  <li><strong>Webhooks:</strong> signed messages to Zapier, Make, n8n or your own server when a checkup starts, a test fails, a checkup is completed or the customer signs, with a delivery log and retries. <a href="{REPO}/blob/main/docs/webhooks.md">Details</a>.</li>
  <li><strong>Claude, ChatGPT and other assistants</strong> through the built-in MCP server. <a href="{REPO}/blob/main/docs/mcp.md">How to connect</a>.</li>
  <li><strong>REST API</strong> with API keys. A full API reference is on the way; we're working on it.</li>
  <li><strong>Export</strong> everything as JSON, one row per item as CSV, and the photos as a ZIP.</li>
</ul>

<h2 id="parts">Find this part</h2>
<p>When an item fails, the staff screen offers a "find this part" link for that model, and the intake report has a parts needed panel for staff. Both search the Parts4Cells catalog. They never appear on the customer's copy. <a href="../disclosure/">Why it's free</a>.</p>

<h2 id="next">What we're working on</h2>
<p>More phone tests, and the staff app in more languages. We're working on it.</p>

<p class="actions"><a class="btn btn-primary" href="../install/">Deploy free</a></p>
</div>
'''

# ---------------------------------------------------------------- limits
def row(test, ios, android, note):
    f = lambda v: f'<span class="yes">Yes</span>' if v else f'<span class="no">No</span>'
    return f'<tr><td>{test}</td><td>{f(ios)}</td><td>{f(android)}</td><td>{note}</td></tr>'

LIMITS = f'''
<div class="wrap narrow page">
<p class="breadcrumb"><a href="../">Home</a> &gt; What it can test</p>
<h1>What a browser can and cannot test.</h1>
<p class="lead">The tests run in the phone's web browser. That is why there is nothing to install. It also means some things cannot be tested from a web page. This page says plainly which is which.</p>
<div class="callout">When a test cannot run on a phone, the app records "not possible on this phone" and the item moves to the technician's checklist. It never records a pass for something it did not test.</div>
<p class="note">Checked in November 2026 against iOS Safari 26 and 27, Chrome for Android 157, Samsung Internet 29 to 31 and Firefox for Android 160. Every browser on an iPhone uses the same engine as Safari.</p>

<h2>Tests that run on the phone</h2>
<div class="table-wrap"><table>
<thead><tr><th>Test</th><th>iPhone</th><th>Android</th><th>Good to know</th></tr></thead>
<tbody>
{row('Touch grid and multitouch', True, True, 'On iPhone thin strips at the top and bottom sit under the browser bars; the technician checks those by hand and the note says so.')}
{row('Display colours and dead pixels', True, True, 'A person looks at six colour screens and confirms. The app cannot see the screen.')}
{row('Loudspeaker', True, True, 'The customer counts 2 to 5 beeps. The earpiece is a separate check by hand.')}
{row('Microphone', True, True, 'A level check and a short recording played back on the phone. The browser picks which microphone it uses.')}
{row('Front and rear camera', True, True, 'Live preview and one photo. On phones with several rear lenses the browser picks one; the others are checked by hand.')}
{row('Motion sensors', True, True, 'Tilt and turn. Compass direction is not tested.')}
{row('Vibration', False, True, 'Not available in iPhone browsers or Firefox.')}
{row('Battery level and charging', False, True, 'Not available in iPhone browsers or Firefox. Battery health is never available to a web page.')}
{row('Location', True, True, 'Keeps only the accuracy, never where the phone is.')}
{row('Network', True, True, 'Checks Wi-Fi and mobile data reach your own app. Not signal strength.')}
</tbody></table></div>

<div class="cols2">
  <div class="box good"><h3>Checked by the technician</h3><p>These cannot be tested from a web page on any phone, so they are checklist items:</p>
    <ul><li>Battery health and cycle count (read from the phone's settings)</li><li>Volume, power, mute and Action buttons</li><li>Earpiece speaker</li><li>Proximity and ambient light sensors</li><li>Face ID and fingerprint</li><li>Wired and wireless charging</li><li>Bluetooth and NFC</li><li>SIM, calls and signal</li><li>True Tone, LiDAR, stylus and fold hinge</li></ul></div>
  <div class="box bad"><h3>Not possible in this app</h3>
    <ul><li>Reading the IMEI or serial from the phone (staff types or scans it)</li><li>Detecting genuine or replaced parts</li><li>Detecting iCloud lock, MDM, FRP or carrier lock (manual checklist items)</li><li>IMEI blacklist checks (they need paid lookup services)</li><li>Storage health</li><li>Certified data erasure</li></ul>
    <p class="note">If you need those, a desktop diagnostic tool with a cable is the right tool. OpenRepair Checkup documents a device's working condition at the counter, before and after a repair.</p></div>
</div>
<p style="margin-top:1.5rem">Every report says the same in a box called "What this check cannot prove", printed with it, so the customer's copy never claims more than the check showed.</p>
<p style="margin-top:1.5rem"><a href="{REPO}/blob/main/docs/limits.md">The full technical list on GitHub</a></p>
</div>
'''

# ---------------------------------------------------------------- install
INSTALL = f'''
<div class="wrap narrow page">
<p class="breadcrumb"><a href="../">Home</a> &gt; Install on Cloudflare</p>
<h1>Install OpenRepair Checkup on Cloudflare.</h1>
<p class="lead">It runs on Cloudflare's free Workers plan, in your own account. There is nothing else to set up and nothing to pay for.</p>

<h2>Before you start</h2>
<ul><li>A free Cloudflare account (you can create it during the steps)</li><li>A free GitHub account (the deploy button puts a copy of the code there, so you can update it later)</li></ul>

<h2>Deploy in four steps</h2>
<ol>
  <li><p><strong>Click the button.</strong></p><p><a class="btn btn-primary" href="{DEPLOY}">Deploy to Cloudflare</a></p></li>
  <li><p><strong>Sign in</strong> to Cloudflare and connect GitHub when it asks.</p></li>
  <li><p><strong>Click Deploy.</strong> Cloudflare copies OpenRepair Checkup to your account and gives you an address like <code>https://openrepair-checkup.your-name.workers.dev</code>.</p></li>
  <li><p><strong>Open that address</strong> and create the owner account.</p></li>
</ol>
<div class="callout"><strong>Make sure you are the owner.</strong> The first person to open a new copy becomes its admin. To be safe, add a secret called <code>SETUP_CODE</code> in the Cloudflare dashboard (your Worker, Settings, Variables and Secrets) before you open the address. Setup then asks for that code.</div>

<h2>After you sign in</h2>
<ol>
  <li>In <strong>Shop settings</strong>, check your shop name and time zone, and set the public address to your app's address so the QR codes work on customers' phones.</li>
  <li>Add your logo, colour and warranty text for the reports.</li>
  <li>Add your staff under <strong>Staff</strong>.</li>
  <li>Look over the default phone checklist under <strong>Templates</strong> and change what you like.</li>
  <li>Start your first checkup.</li>
</ol>

<h2>Updates</h2>
<p>The deploy button made a copy of the code in your GitHub account, and Cloudflare deploys again whenever that copy changes. When a new version comes out, pull it into your copy and Cloudflare updates your app. Your data stays where it is. <a href="{REPO}/blob/main/CHANGELOG.md">See what changed</a>.</p>

<h2>Your own server instead</h2>
<p>OpenRepair Checkup also runs on Node.js 22.5 or newer, with nothing to compile:</p>
<pre><code>git clone https://github.com/turkert/openrepair-checkup.git
cd openrepair-checkup
npm install
npm start</code></pre>
<p>Data is saved in the <code>data</code> folder. Back it up. Set <code>SETUP_CODE</code> before you create the owner account if others can reach the server. The phone tests need an https address for the camera and microphone.</p>

<h2>Need help?</h2>
<p><a href="{REPO}/issues">Open an issue on GitHub</a>.</p>
</div>
'''

# ---------------------------------------------------------------- disclosure
DISCLOSURE = f'''
<section class="hero"><div class="wrap hero-grid">
  <div>
    <p class="breadcrumb"><a href="../">Home</a> &gt; Why it's free</p>
    <p class="eyebrow">Free for good, not free for now</p>
    <h1>Pro-grade device checkups. No price tag, no catch.</h1>
    <p class="lead">Paid diagnostic tools charge per device or per month. OpenRepair Checkup gives your shop the whole tool for $0, runs in your own account and keeps your data yours. Here is how that works.</p>
    <div class="actions"><a class="btn btn-primary" href="../install/">Deploy free in one click</a><a class="btn btn-ghost" href="{REPO}">See the source code</a></div>
    <ul class="checks"><li>Every feature included</li><li>No plans, no tiers, no trial</li><li>Your data in your own account</li><li>Open source (MIT)</li></ul>
  </div>
  <figure class="shot-stack">
    <div class="shot"><img src="../assets/img/report-before-after.webp" alt="Before and after report with each item at drop-off and at pickup side by side"></div>
  </figure>
</div></section>

<section class="alt"><div class="wrap">
  <p class="eyebrow">How it stays free</p>
  <h2>Nothing to rent, so nothing to bill</h2>
  <div class="cards">
    <div class="card"><h3>You host it, free</h3><p>Your copy runs in your own free Cloudflare account or on your own server. We run no servers for it, so there is no hosting bill to pass on to you.</p></div>
    <div class="card"><h3>Open source, for real</h3><p>The full code is on GitHub under the MIT license. Read it, change it, improve it. No feature is held back for a paid version, because there is no paid version.</p></div>
    <div class="card"><h3>Built with a parts partner</h3><p>Parts4Cells, the wholesale phone parts supplier, is built in as the parts partner, just like in OpenRepairPOS. When a test fails, your tech is one tap away from the right part.</p></div>
  </div>
</div></section>

<section><div class="wrap split">
  <div>
    <p class="eyebrow">The parts partner</p>
    <h2>From failed test to the right part in one tap</h2>
    <p>A failed test is the start of a repair job. When an item fails, the staff screen shows a "find this part" link for that exact model, and the intake report lists the parts needed. Your tech can look up the part while the customer is still at the counter.</p>
    <ul>
      <li><strong>Staff only.</strong> Customers never see it: not on their phone, their signed copy, the before and after report, printouts or share links.</li>
      <li><strong>You stay in charge.</strong> The links are plain catalog searches. Nothing is ordered for you.</li>
      <li><strong>Private by design.</strong> Each link carries one fixed tag, the same for every shop, so the partner can see the visit came from the app. Nothing about your shop, staff or customers goes with it.</li>
    </ul>
  </div>
  <figure><div class="shot"><img src="../assets/img/report-intake.webp" alt="Intake report with the parts needed panel shown to staff" loading="lazy"></div><figcaption>The parts needed panel on the intake report, on staff screens only (sample data).</figcaption></figure>
</div></section>

<section class="alt"><div class="wrap split flip">
  <div>
    <p class="eyebrow">Your data stays yours</p>
    <h2>Zero tracking. Not even for us.</h2>
    <p>The app sends nothing home: no analytics, no usage stats, no error reports. Checkups, photos and signatures live in your own account, where we cannot see them. Export everything as JSON, CSV and a ZIP of photos whenever you like.</p>
    <p>The only connections it makes are the ones you set up, such as your own webhooks or your OpenRepairPOS. This website uses no cookies and no analytics either.</p>
  </div>
  <figure><div class="shot"><img src="../assets/img/staff-checkup.webp" alt="The staff checkup screen with the QR code for the phone tests" loading="lazy"></div><figcaption>Everything on this screen lives in your own account (sample data).</figcaption></figure>
</div></section>

<section><div class="wrap split">
  <div>
    <p class="eyebrow">Straight talk</p>
    <h2>What you read here is what the code does</h2>
    <p>Every feature on this site matches the code and the product docs on GitHub. Anything not built yet says "we're working on it". No made-up reviews, ratings or numbers. Check it yourself: the whole app is open to read, and the parts partner code sits in one short file, <a href="{REPO}/blob/main/src/parts.js">src/parts.js</a>.</p>
    <p class="note">OpenRepair Checkup is an independent project, not affiliated with any diagnostic software vendor.</p>
  </div>
  <div class="box">
    <h3>Ready in minutes</h3>
    <p class="price">$0</p>
    <p class="note">per device, per month, per user</p>
    <p class="actions"><a class="btn btn-primary" href="../install/">Deploy free in one click</a></p>
  </div>
</div></section>
'''

NOT_FOUND = '''
<div class="wrap narrow page" style="padding-top:64px">
<h1>Page not found</h1>
<p>That page does not exist. <a href="/">Go to the home page</a>.</p>
</div>
'''

write('', 'OpenRepair Checkup: free device checkup for phone repair shops', 'Test the phone at drop-off and pickup, get it signed, keep a before and after report. Free, open source, no app on the customer phone.', HOME)
write('features/', 'Features | OpenRepair Checkup', 'Every feature of OpenRepair Checkup: phone tests by QR code, checklist, photos, signatures, before and after report, labels, history, webhooks and more.', FEATURES)
write('what-it-can-test/', 'What a browser can and cannot test | OpenRepair Checkup', 'Which device tests run in the phone browser on iPhone and Android, and which stay on the technician checklist.', LIMITS)
write('install/', 'Install on Cloudflare | OpenRepair Checkup', 'Deploy OpenRepair Checkup to your own free Cloudflare account in one click, or run it on Node.js.', INSTALL)
write('disclosure/', "Why it's free | OpenRepair Checkup", 'The full device checkup tool for $0: you host it free, the code is open, Parts4Cells is the built-in parts partner, and your data stays in your own account.', DISCLOSURE)
with open(os.path.join(ROOT, '404.html'), 'w') as f:
    f.write(page('', 'Page not found | OpenRepair Checkup', 'Page not found.', NOT_FOUND, 0).replace('href="assets/', 'href="/assets/').replace('src="assets/', 'src="/assets/').replace(f'<link rel="canonical" href="{BASE}/">\n', '<meta name="robots" content="noindex">\n'))
PAGES = ['', 'features/', 'what-it-can-test/', 'install/', 'disclosure/']
with open(os.path.join(ROOT, 'sitemap.xml'), 'w') as f:
    f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
    for p in PAGES:
        f.write(f'  <url><loc>{BASE}/{p}</loc><lastmod>{REVIEWED}</lastmod></url>\n')
    f.write('</urlset>\n')
with open(os.path.join(ROOT, 'robots.txt'), 'w') as f:
    f.write(f'User-agent: *\nAllow: /\n\nSitemap: {BASE}/sitemap.xml\n')
print('ok')
