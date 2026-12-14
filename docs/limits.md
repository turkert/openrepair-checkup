# What OpenRepair Checkup can and cannot test

OpenRepair Checkup runs its on-device tests in the phone's web browser. That is why there is nothing to install. It also means some things cannot be tested automatically, because browsers do not let a web page reach them. This page says plainly which is which.

When a test cannot run on a phone, the app records "not supported on this phone" and the item moves to the technician's manual checklist. The app never records a pass for something it did not test.

Browser behaviour changes over time. This page was last checked in November 2026 against iOS Safari 26 and 27, Chrome for Android 157, Samsung Internet 29 to 31 and Firefox for Android 160. Every browser on an iPhone uses the same engine as Safari, so the iPhone column applies to all of them.

Every test in the table below is built. See the README for the rest of the app.

## Tests that run on the phone

| Test | iPhone | Android (Chrome, Samsung Internet) | Good to know |
|---|---|---|---|
| Touch grid and multitouch | Yes | Yes | The phone shows a grid of squares of about 48 pixels; every square must turn green, then two or more fingers must register at once. A phone that reports only one touch point skips the multitouch step and the note says so. iPhone browsers cannot go fully fullscreen, so thin strips at the top and bottom of the screen sit under the browser bars. The result note says so and the technician checks those strips by hand. |
| Display colours and dead pixels | Yes | Yes | The phone shows six solid colour screens (black, white, red, green, blue, grey). A person looks and confirms, and picks the colours where they saw a problem. The app cannot see the screen. On iPhone the strips under the browser bars stay uncoloured, and the note says so. |
| Loudspeaker | Yes | Yes | After a tap the phone plays 2 to 5 short beeps, a number chosen at random, and the person counts the beeps. A right count passes; "I heard nothing", "it crackled or buzzed" or three wrong counts fail. Headphones and Bluetooth speakers must be off. On iPhone the silent switch can mute web page sound on older versions, so the page asks for silent mode to be off. The earpiece is a separate check by hand. |
| Microphone | Yes | Yes | The page measures the quiet level for about a second, then asks the person to speak. It passes the level step when the sound rises at least 15 dB above the quiet level and is louder than -50 dBFS, measured without the phone's noise smoothing. Then the person can record 3 seconds and play it back to hear whether it is clear. The recording stays on the phone and is deleted when the test ends. Browsers without recording skip that step and the note says so. The page cannot choose between the top, bottom and rear microphones; it uses the one the phone picks. |
| Front and back camera | Yes | Yes | The page shows a live preview, the person takes one photo and says whether it is sharp and clean. The photo stays on the phone unless the customer ticks the box to send it to the shop with the result. When the browser cannot say which way a camera faces, the person checks the picture comes from the right one and the note says so. On a phone with several rear lenses the browser picks one of them; the other lenses are checked by hand. Flash and autofocus speed are not tested. |
| Motion sensors (accelerometer, gyroscope) | Yes | Yes | After a tap the phone asks for permission where the browser needs it (iPhone). The person is asked to tilt the phone and turn it. It passes when the accelerometer reads gravity and follows the tilt, and every other motion sensor the browser reports follows too. Readings far from gravity fail. When the browser gives no gyroscope readings the note says rotation was not checked. Compass direction is not tested. |
| Vibration | No | Yes | Not available in iPhone browsers or Firefox. The phone buzzes 2 to 5 times, a number chosen at random, and the person counts the buzzes. "I felt nothing" first asks the person to check that vibration is on in the phone settings; a second "nothing" or three wrong counts fail. |
| Battery level and charging state | No | Yes | Not available in iPhone browsers or Firefox. The page reads the level, then the phone must report charging once the charger is plugged in (if it is already charging, the person unplugs and plugs it back in). Near full charge some phones stop reporting the charger, so after 30 seconds the person can look at the phone's own charging sign instead, and the note says the person judged it. A slow or failing charge can also be the cable or charger. See battery health below. |
| Location | Yes | Yes | The phone looks for one location fix with high accuracy. It passes with the accuracy in metres; a fix rougher than 1,000 metres is noted. Where the phone is, is never kept or shown: only the accuracy and the time it took. It proves the phone can find its location, not that the GPS chip works on its own, because phones also use Wi-Fi and cell towers. Saying no to the permission is recorded as not possible on this phone. |
| Network | Yes | Yes | The page times a request to only the shop's own app. Then the person can switch to the other connection (Wi-Fi or mobile data) and check again; a phone with no SIM card or data plan skips that step. Where the browser reports the connection type (Chrome on Android) it is used, elsewhere the person says which one is on. It shows the connection works, not signal strength. A shop app on a local address cannot be reached over mobile data, so that step is skipped. |

The camera and microphone tests need the app on a secure https address (a Cloudflare deploy always is) and the customer's permission on the phone. If the customer says no, or another app is using the camera or microphone, the item is recorded as not possible on this phone and the technician checks it at the counter. Only a phone that reports no camera or microphone at all is recorded as a fail.

The same tests can run at home before drop-off through a self-test link the shop sends. The app cannot prove that the phone that ran them is the one handed in later: the staff screen shows only the browser and system that opened the link, and the report marks those answers as run at home before drop-off. Check the IMEI or serial at the counter, and redo any test that matters there; a counter answer replaces the one from home.

## Checked by the technician

These cannot be tested from a web page on any phone. They are items in the manual checklist, with pass, fail or not tested and a note.

- Battery health and cycle count. The technician reads them from the phone's settings and types them in.
- Volume, power, mute and Action buttons.
- Earpiece speaker.
- Proximity sensor and ambient light sensor.
- Face ID and fingerprint.
- Wired and wireless charging.
- Bluetooth and NFC.
- SIM, calls and signal.
- True Tone, LiDAR, stylus and fold hinge.

## Tablets, laptops and watches

- **Tablets and laptops** run the same tests in their own browser: open the link shown under the QR code on the device. What each test can and cannot prove is the same as on a phone. Most tablets and laptops cannot vibrate, and many laptops have no touch screen or rear camera, so the starter templates leave those out or make them optional.
- **Laptop keyboard, trackpad, hinges, ports, fans and storage health** are checks by hand in the laptop starter template. The app does not read storage health or battery cycles from the laptop; the technician types what the system shows.
- **Watches** have no browser we can rely on, so every item in the watch starter template is checked by hand, including the screen, crown, sensors and charging.

## Connection and screen lock on the test page

- If the connection drops, results wait in the open page and are sent when it is back. They are not saved on the phone, so closing the page or the browser before the connection returns loses them; the page says to keep it open, and staff can record those items by hand.
- The page keeps the screen on with the Screen Wake Lock feature of the browser. Current Safari, Chrome, Samsung Internet and Firefox have it. Where a browser does not, or turns it down (for example in low power mode), the phone may lock between tests if its auto-lock time is short; unlocking it carries on where it was.

## On the report

Every report (the intake report, the before and after report and the customer's copy behind a share link) has a box called "What this check cannot prove". It lists the items staff checked by hand, the items not checked that time, and the things in the list below that no browser check can prove. It prints with the report and cannot be switched off, so the customer's copy always says the same as this page.

## Not possible in this app

- **IMEI or serial number read from the phone.** A browser cannot read either. Staff types it or scans it.
- **Genuine or replaced parts detection.** The technician can note what the phone's own settings say about parts and service history.
- **iCloud lock, MDM, FRP and carrier lock detection.** These are manual checklist items.
- **IMEI blacklist checks.** These rely on paid lookup services.
- **Storage health.**
- **Certified data erasure.** This app does not erase devices and issues no erasure certificate.

If you need those, a desktop diagnostic tool with a cable is the right tool. OpenRepair Checkup is for documenting a device's working condition at the counter, before and after a repair.
