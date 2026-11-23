# What OpenRepair Checkup can and cannot test

OpenRepair Checkup runs its on-device tests in the phone's web browser. That is why there is nothing to install. It also means some things cannot be tested automatically, because browsers do not let a web page reach them. This page says plainly which is which.

When a test cannot run on a phone, the app records "not supported on this phone" and the item moves to the technician's manual checklist. The app never records a pass for something it did not test.

Browser behaviour changes over time. This page was last checked in November 2026 against iOS Safari 26 and 27, Chrome for Android 157, Samsung Internet 29 to 31 and Firefox for Android 160. Every browser on an iPhone uses the same engine as Safari, so the iPhone column applies to all of them.

The tests listed here describe the plan. See the README for what is built today.

## Tests that run on the phone

| Test | iPhone | Android (Chrome, Samsung Internet) | Good to know |
|---|---|---|---|
| Touch grid and multitouch | Yes | Yes | The phone shows a grid of squares of about 48 pixels; every square must turn green, then two or more fingers must register at once. A phone that reports only one touch point skips the multitouch step and the note says so. iPhone browsers cannot go fully fullscreen, so thin strips at the top and bottom of the screen sit under the browser bars. The result note says so and the technician checks those strips by hand. |
| Display colours and dead pixels | Yes | Yes | The phone shows six solid colour screens (black, white, red, green, blue, grey). A person looks and confirms, and picks the colours where they saw a problem. The app cannot see the screen. On iPhone the strips under the browser bars stay uncoloured, and the note says so. |
| Loudspeaker | Yes | Yes | After a tap the phone plays 2 to 5 short beeps, a number chosen at random, and the person counts the beeps. A right count passes; "I heard nothing", "it crackled or buzzed" or three wrong counts fail. Headphones and Bluetooth speakers must be off. On iPhone the silent switch can mute web page sound on older versions, so the page asks for silent mode to be off. The earpiece is a separate check by hand. |
| Microphone | Yes | Yes | The page measures the quiet level for about a second, then asks the person to speak. It passes the level step when the sound rises at least 15 dB above the quiet level and is louder than -50 dBFS, measured without the phone's noise smoothing. Then the person can record 3 seconds and play it back to hear whether it is clear. The recording stays on the phone and is deleted when the test ends. Browsers without recording skip that step and the note says so. The page cannot choose between the top, bottom and rear microphones; it uses the one the phone picks. |
| Front and back camera | Yes | Yes | The page shows a live preview, the person takes one photo and says whether it is sharp and clean. The photo stays on the phone and is not saved with the checkup yet (we're working on that with the cosmetic photos). When the browser cannot say which way a camera faces, the person checks the picture comes from the right one and the note says so. On a phone with several rear lenses the browser picks one of them; the other lenses are checked by hand. Flash and autofocus speed are not tested. |
| Motion sensors (accelerometer, gyroscope) | Yes | Yes | The phone asks for permission first. |
| Vibration | No | Yes | Not available in iPhone browsers or Firefox. A person confirms they felt it. |
| Battery level and charging state | No | Yes | Level and "charging or not" only. See battery health below. |
| Location | Yes | Yes | Proves the phone can find its location. It does not prove the GPS chip works on its own, because phones also use Wi-Fi and cell towers. |
| Network | Yes | Yes | A timed download. It shows the connection works, not signal strength. |

The camera and microphone tests need the app on a secure https address (a Cloudflare deploy always is) and the customer's permission on the phone. If the customer says no, or another app is using the camera or microphone, the item is recorded as not possible on this phone and the technician checks it at the counter. Only a phone that reports no camera or microphone at all is recorded as a fail.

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

## Not possible in this app

- **IMEI or serial number read from the phone.** A browser cannot read either. Staff types it or scans it.
- **Genuine or replaced parts detection.** The technician can note what the phone's own settings say about parts and service history.
- **iCloud lock, MDM, FRP and carrier lock detection.** These are manual checklist items.
- **IMEI blacklist checks.** These rely on paid lookup services.
- **Storage health.**
- **Certified data erasure.** This app does not erase devices and issues no erasure certificate.

If you need those, a desktop diagnostic tool with a cable is the right tool. OpenRepair Checkup is for documenting a device's working condition at the counter, before and after a repair.
