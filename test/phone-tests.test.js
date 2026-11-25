// The phone tests themselves (public/tests-*.js): grid maths, how the files are loaded,
// what each test registers, and that their results fit what the server accepts.
// The tests run in a browser; a smoke test in a real browser covers the screens.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const kit = require('../public/tests-kit.js');
const { WEB_TESTS } = require('../src/templates');
const { cleanDetail } = require('../src/sessions');

const ROOT = path.join(__dirname, '..');
const testFiles = fs.readdirSync(path.join(ROOT, 'public')).filter((n) => /^tests-.*\.js$/.test(n) && n !== 'tests-kit.js');

// Loads the test files into a fake browser window and returns what they registered.
function load(win) {
  const w = { navigator: { maxTouchPoints: 5, userAgent: 'test' }, PointerEvent: function PointerEvent() {}, ...win };
  w.window = w;
  const context = vm.createContext(w);
  for (const f of ['tests-kit.js', ...testFiles]) vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), context, { filename: f });
  return w;
}

test('touch grid: squares of about 48 pixels, with sensible limits', () => {
  assert.deepEqual({ ...kit.gridSize(390, 844), cellW: undefined, cellH: undefined }, { cols: 8, rows: 18, cellW: undefined, cellH: undefined });
  assert.equal(kit.gridSize(100, 100).cols, 6, 'never fewer than 6 across');
  assert.equal(kit.gridSize(100, 100).rows, 8, 'never fewer than 8 down');
  assert.equal(kit.gridSize(5000, 9000).cols, 30);
  assert.equal(kit.gridSize(5000, 9000).rows, 40);
  const g = kit.gridSize(390, 844);
  assert.ok(Math.abs(g.cellW * g.cols - 390) < 1e-9 && Math.abs(g.cellH * g.rows - 844) < 1e-9, 'the grid covers the whole screen');
});

test('touch grid: points map to the right square, edges included', () => {
  const g = kit.gridSize(400, 800); // 8 x 17
  assert.equal(kit.cellAt(g, 0, 0), 0);
  assert.equal(kit.cellAt(g, 399.9, 0), g.cols - 1);
  assert.equal(kit.cellAt(g, 0, 799.9), (g.rows - 1) * g.cols);
  assert.equal(kit.cellAt(g, 399.9, 799.9), g.cols * g.rows - 1);
  assert.equal(kit.cellAt(g, -1, 10), -1);
  assert.equal(kit.cellAt(g, 400, 10), -1);
  assert.equal(kit.cellAt(g, 10, 800), -1);
});

test('touch grid: a fast swipe fills in every square it crossed', () => {
  const g = kit.gridSize(400, 800);
  // Two points only, from the left edge to the right edge of the first row.
  const row = kit.cellsOnLine(g, 1, 1, 399, 1).sort((a, b) => a - b);
  assert.deepEqual(row, Array.from({ length: g.cols }, (_, i) => i));
  // A diagonal from corner to corner touches both corners and nothing off the grid.
  const diag = kit.cellsOnLine(g, 0, 0, 399.9, 799.9);
  assert.ok(diag.includes(0) && diag.includes(g.cols * g.rows - 1));
  assert.ok(diag.every((k) => k >= 0 && k < g.cols * g.rows));
  // A line that runs off the screen keeps only the squares on it.
  assert.ok(kit.cellsOnLine(g, 390, 10, 900, 10).every((k) => k >= 0));
});

test('iPhone is recognised, because pages there cannot go fully fullscreen', () => {
  const w = load({ navigator: { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15' } });
  assert.equal(w.OrcTestKit.isIPhone(), true);
  const a = load({ navigator: { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 7) Chrome/157.0' } });
  assert.equal(a.OrcTestKit.isIPhone(), false);
  // Without a document there is no fullscreen, and asking for it says so instead of failing.
  assert.equal(a.OrcTestKit.fullscreen({}), false);
});

test('the phone test files register only tests from the fixed list, each with supported and run', () => {
  const w = load({});
  const keys = Object.keys(w.OrcPhoneTests);
  assert.ok(keys.includes('touch') && keys.includes('display'), 'batch 1 is registered');
  assert.ok(keys.includes('loudspeaker') && keys.includes('microphone') && keys.includes('front_camera') && keys.includes('rear_camera'), 'batch 2 is registered');
  const known = new Set(WEB_TESTS.map((t) => t.key));
  for (const k of keys) {
    assert.ok(known.has(k), `${k} is not in the fixed phone test list`);
    assert.equal(typeof w.OrcPhoneTests[k].supported, 'function');
    assert.equal(typeof w.OrcPhoneTests[k].run, 'function');
  }
});

test('touch test says plainly when it cannot run', () => {
  assert.equal(load({}).OrcPhoneTests.touch.supported(), true);
  const desk = load({ navigator: { maxTouchPoints: 0, userAgent: 'desk' } });
  assert.match(desk.OrcPhoneTests.touch.supported(), /no touch screen/);
  const old = load({ PointerEvent: undefined });
  assert.match(old.OrcPhoneTests.touch.supported(), /too old/);
  assert.equal(load({}).OrcPhoneTests.display.supported(), true);
});

test('display test shows six plain colours, black and white first', () => {
  const c = load({}).OrcPhoneTests.display.COLOURS.map((x) => x[0]);
  assert.deepEqual(c, ['black', 'white', 'red', 'green', 'blue', 'grey']);
});

test('the biggest result a test can send fits what the server accepts', () => {
  // Largest grid, every square missed (the test keeps the first 400 square numbers).
  const missed = Array.from({ length: 1200 }, (_, i) => i).slice(0, 400);
  const touch = { cols: 30, rows: 40, squares: 1200, squares_missed: 1200, missed, most_fingers: 10, touch_points_reported: 10, fullscreen: false, restarted: true, viewport: '1440x3200' };
  assert.deepEqual(cleanDetail(touch), touch);
  const display = { colours: ['black', 'white', 'red', 'green', 'blue', 'grey'], problem_on: ['black', 'white', 'red', 'green', 'blue', 'grey'], fullscreen: true, rounds: 3 };
  assert.deepEqual(cleanDetail(display), display);
  const src = fs.readFileSync(path.join(ROOT, 'public/tests-screen.js'), 'utf8');
  assert.match(src, /\.slice\(0, 400\)/, 'the touch test caps the list of missed squares');
  assert.match(src, /\.slice\(0, NOTE_MAX\)/, 'notes are capped');
});

test('test.html loads the helpers, then every phone test file, then the runner', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/test.html'), 'utf8');
  const order = [...html.matchAll(/<script src="\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.equal(order[0], 'tests-kit.js');
  assert.equal(order[order.length - 1], 'test.js');
  for (const f of testFiles) assert.ok(order.includes(f), `${f} is not loaded by test.html`);
  assert.equal(new Set(order).size, order.length);
});

test('phone test files make no network calls, write no inline markup from results and keep no data', () => {
  for (const f of ['tests-kit.js', ...testFiles]) {
    const src = fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, `${f} must not talk to the network; test.js sends results`);
    assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|document\.cookie/, `${f} must not keep data on the phone`);
    assert.doesNotMatch(src, /setAttribute\(\s*'style'|\.style\.cssText|style="/, `${f} must not use inline style attributes (the CSP blocks them)`);
    // innerHTML is only ever cleared, never filled.
    for (const m of src.matchAll(/innerHTML\s*=\s*([^;]+);/g)) assert.equal(m[1].trim(), "''", `${f} fills innerHTML`);
  }
});

test('the honest limits are stated where a test cannot cover the whole screen', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/tests-screen.js'), 'utf8');
  assert.match(src, /under the browser bars/);
  const limits = fs.readFileSync(path.join(ROOT, 'docs/limits.md'), 'utf8');
  assert.match(limits, /Touch grid and multitouch/);
  assert.match(limits, /A person looks and confirms/);
});

// ---- Batch 2: loudspeaker, microphone, cameras (public/tests-media.js)

test('batch 2 is registered: loudspeaker, microphone, front and rear camera', () => {
  const w = load({ AudioContext: function AudioContext() {}, isSecureContext: true, navigator: { maxTouchPoints: 5, userAgent: 'test', mediaDevices: { getUserMedia() {} } } });
  for (const k of ['loudspeaker', 'microphone', 'front_camera', 'rear_camera']) {
    assert.ok(w.OrcPhoneTests[k], `${k} is registered`);
    assert.equal(w.OrcPhoneTests[k].supported(), true, `${k} can run on a phone with sound, camera and https`);
  }
});

test('sound and camera tests say plainly why they cannot run', () => {
  const none = load({});
  assert.match(none.OrcPhoneTests.loudspeaker.supported(), /cannot play sound/);
  assert.match(none.OrcPhoneTests.microphone.supported(), /camera or microphone/);
  assert.match(none.OrcPhoneTests.front_camera.supported(), /camera or microphone/);
  const plainHttp = load({ AudioContext: function AudioContext() {}, isSecureContext: false, navigator: { maxTouchPoints: 5, userAgent: 'test', mediaDevices: { getUserMedia() {} } } });
  assert.match(plainHttp.OrcPhoneTests.rear_camera.supported(), /secure \(https\) address/);
  assert.match(plainHttp.OrcPhoneTests.microphone.supported(), /secure \(https\) address/);
  assert.equal(plainHttp.OrcPhoneTests.loudspeaker.supported(), true, 'playing a tone needs no https');
  // Older iPhones only have the prefixed audio class.
  const oldIos = load({ webkitAudioContext: function webkitAudioContext() {} });
  assert.equal(oldIos.OrcPhoneTests.loudspeaker.supported(), true);
});

test('sound level: silence, a quiet room and a voice', () => {
  assert.equal(kit.levelDb(new Float32Array(1024)), -100);
  assert.equal(kit.levelDb([]), -100);
  const sine = (amp) => Float32Array.from({ length: 2048 }, (_, i) => amp * Math.sin((i / 2048) * 2 * Math.PI * 20));
  assert.ok(Math.abs(kit.levelDb(sine(1)) - -3) < 0.1, 'a full scale sine is about -3 dBFS');
  assert.ok(Math.abs(kit.levelDb(sine(0.1)) - -23) < 0.1);
  // Heard needs a clear rise over the quiet level, and enough loudness.
  assert.equal(kit.heard(-70, -40), true);
  assert.equal(kit.heard(-70, -60), false, 'a 10 dB rise is not enough');
  assert.equal(kit.heard(-90, -55), false, 'too quiet to count, however silent the room');
  assert.equal(kit.heard(-45, -35), false, 'a noisy room needs a louder sound');
  assert.equal(kit.heard(null, -20), false);
  assert.equal(kit.heard(-70, NaN), false);
});

test('loudspeaker: the number of beeps is 2 to 5 and not guessable from the page', () => {
  assert.equal(kit.beepCount(0), 2);
  assert.equal(kit.beepCount(0.2499), 2);
  assert.equal(kit.beepCount(0.25), 3);
  assert.equal(kit.beepCount(0.9999), 5);
  assert.equal(kit.beepCount(1), 5);
  const seen = new Set();
  for (let i = 0; i < 400; i++) { const n = kit.beepCount(); assert.ok(n >= 2 && n <= 5); seen.add(n); }
  assert.equal(seen.size, 4, 'every count from 2 to 5 comes up');
  const src = fs.readFileSync(path.join(ROOT, 'public/tests-media.js'), 'utf8');
  assert.match(src, /answers\.length >= 3/, 'three wrong answers end in a fail, not a pass');
});

test('camera and microphone errors become honest results', () => {
  assert.equal(kit.mediaError({ name: 'NotAllowedError' }, 'microphone').outcome, 'not_supported', 'saying no is not a broken part');
  assert.match(kit.mediaError({ name: 'NotAllowedError' }, 'microphone').note, /Permission/);
  assert.equal(kit.mediaError({ name: 'NotFoundError' }, 'rear camera').outcome, 'fail');
  assert.match(kit.mediaError({ name: 'NotFoundError' }, 'rear camera').note, /no working rear camera/);
  assert.equal(kit.mediaError({ name: 'NotReadableError' }, 'front camera').outcome, 'not_supported', 'in use by another app is not a fail');
  assert.equal(kit.mediaError(undefined, 'camera').outcome, 'not_supported');
  for (const n of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'AbortError']) {
    const r = kit.mediaError({ name: n }, 'microphone');
    assert.ok(r.note.length <= 300);
    assert.doesNotMatch(r.note, /[–—]/);
    assert.deepEqual(cleanDetail(r.detail), r.detail);
  }
});

test('batch 2 results fit what the server accepts; a camera photo leaves only by the customer\'s choice', () => {
  const mic = { quiet_db: -71.2, peak_db: -18.4, rise_db: 52.8, tries: 9, playback: 'clear', echo_cancellation: false };
  assert.deepEqual(cleanDetail(mic), mic);
  const speaker = { beeps_played: 5, answers: [6, 4, 1], plays: 99, tone_hz: 1000 };
  assert.deepEqual(cleanDetail(speaker), speaker);
  const cam = { facing: 'environment', facing_reported: 'environment', facing_confirmed: true, resolution: '1920x1080', photos_taken: 12, judged: 'problem', photo_chosen: true };
  assert.deepEqual(cleanDetail(cam), cam);
  const src = fs.readFileSync(path.join(ROOT, 'public/tests-media.js'), 'utf8');
  // Changed on purpose in 3.10: the camera still may now be sent to the shop, but only as a
  // JPEG made after the customer ticks a box that starts unticked, and never as a data URL.
  assert.doesNotMatch(src, /toDataURL/, 'the camera photo is never turned into a data URL');
  assert.equal((src.match(/toBlob\(/g) || []).length, 1, 'the photo is encoded in one place only');
  assert.match(src, /tick\.checked = false;/, 'the send photo box starts unticked');
  assert.match(src, /if \(tick\.checked\) \{\s*const photo = await new Promise\(\(done\) => \{ try \{ canvas\.toBlob\(/, 'the photo is encoded only when the box is ticked');
  const runner = fs.readFileSync(path.join(ROOT, 'public/test.js'), 'utf8');
  assert.match(runner, /const \{ photo, \.\.\.answer \} = result;/, 'the photo is never sent inside the JSON result');
  assert.match(runner, /if \(photo && r\.saved\)/, 'a photo goes only with a result the phone was allowed to save');
  assert.match(src, /revokeObjectURL\(playbackUrl\)/, 'the test recording is thrown away when the test ends');
  assert.match(src, /stopTracks\(stream\)/, 'the camera and microphone are switched off');
  assert.match(src, /echoCancellation: false, noiseSuppression: false, autoGainControl: false/, 'the microphone is measured without smoothing');
  assert.match(src, /\.slice\(0, NOTE_MAX\)/, 'notes are capped');
});

test('limits page describes the sound and camera tests as they work', () => {
  const limits = fs.readFileSync(path.join(ROOT, 'docs/limits.md'), 'utf8');
  assert.match(limits, /counts the beeps/);
  assert.match(limits, /cannot choose between the top, bottom and rear microphones/);
  assert.match(limits, /several rear lenses/);
});

// ---- Batch 3: motion sensors, vibration, battery, location, network (public/tests-sensors.js)

const SENSORS = ['motion', 'vibration', 'battery_level', 'location', 'network'];

test('batch 3 is registered: motion sensors, vibration, battery, location and network', () => {
  const android = load({
    DeviceMotionEvent: function DeviceMotionEvent() {}, DeviceOrientationEvent: function DeviceOrientationEvent() {}, isSecureContext: true,
    navigator: { maxTouchPoints: 5, userAgent: 'test', vibrate() { return true; }, getBattery() {}, geolocation: { getCurrentPosition() {} } },
  });
  for (const k of SENSORS) {
    assert.ok(android.OrcPhoneTests[k], `${k} is registered`);
    assert.equal(android.OrcPhoneTests[k].supported(), true, `${k} can run on an Android phone over https`);
  }
  // Every test in the fixed list now has a phone test.
  for (const t of WEB_TESTS) assert.ok(android.OrcPhoneTests[t.key], `${t.key} has no phone test`);
});

test('batch 3 says plainly why a test cannot run, as on an iPhone', () => {
  const iphone = load({ DeviceMotionEvent: function DeviceMotionEvent() {}, isSecureContext: true, navigator: { maxTouchPoints: 5, userAgent: 'iPhone', geolocation: { getCurrentPosition() {} } } });
  assert.match(iphone.OrcPhoneTests.vibration.supported(), /iPhone browsers and Firefox cannot/);
  assert.match(iphone.OrcPhoneTests.battery_level.supported(), /does not share the battery level/);
  assert.equal(iphone.OrcPhoneTests.motion.supported(), true);
  assert.equal(iphone.OrcPhoneTests.location.supported(), true);
  const none = load({});
  assert.match(none.OrcPhoneTests.motion.supported(), /motion sensor readings/);
  assert.match(none.OrcPhoneTests.location.supported(), /does not give location/);
  const plainHttp = load({ DeviceMotionEvent: function DeviceMotionEvent() {}, isSecureContext: false, navigator: { maxTouchPoints: 5, userAgent: 'test', geolocation: { getCurrentPosition() {} } } });
  assert.match(plainHttp.OrcPhoneTests.motion.supported(), /secure \(https\) address/);
  assert.match(plainHttp.OrcPhoneTests.location.supported(), /secure \(https\) address/);
  for (const w of [iphone, none, plainHttp]) for (const k of SENSORS) {
    const r = w.OrcPhoneTests[k].supported();
    if (r !== true) assert.doesNotMatch(r, /[–—]/);
  }
});

test('motion sensors: gravity at rest, a tilt, a turn, and readings that look wrong', () => {
  const still = kit.motionStats();
  for (let i = 0; i < 50; i++) still.add({ ax: 0.1, ay: 9.7, az: 0.4, rx: 1, ry: 0, rz: 2, beta: 80, gamma: 1 });
  let v = still.verdict();
  assert.deepEqual([v.accelerometer, v.gyroscope, v.orientation, v.done], ['still', 'still', 'still', false]);
  assert.ok(Math.abs(v.gravity_ms2 - 9.7) < 0.1);

  const moved = kit.motionStats();
  // Tilted from upright to flat: gravity moves from y to z. Turned at 90 degrees a second.
  moved.add({ ax: 0, ay: 9.8, az: 0, rx: 0, ry: 0, rz: 0, beta: 90, gamma: 0 });
  moved.add({ ax: 0, ay: 0.2, az: 9.8, rx: 90, ry: 10, rz: 0, beta: 5, gamma: 0 });
  v = moved.verdict();
  assert.deepEqual([v.accelerometer, v.gyroscope, v.orientation, v.done], ['moved', 'moved', 'moved', true]);

  // A browser with no gyroscope readings can still pass on the accelerometer, and says so.
  const noGyro = kit.motionStats();
  noGyro.add({ ax: 0, ay: 9.8, az: 0, rx: null, ry: null, rz: null });
  noGyro.add({ ax: 9.8, ay: 0, az: 0, rx: null, ry: null, rz: null });
  v = noGyro.verdict();
  assert.deepEqual([v.accelerometer, v.gyroscope, v.orientation, v.done], ['moved', 'none', 'none', true]);

  // A desktop browser fires the event with empty values: no readings at all.
  const empty = kit.motionStats();
  for (let i = 0; i < 20; i++) empty.add({ ax: null, ay: null, az: null, rx: null, ry: null, rz: null });
  assert.equal(empty.verdict().readings, 0);
  assert.equal(empty.verdict().done, false);

  // An accelerometer stuck near zero is wrong, but only after enough readings to be sure.
  const stuck = kit.motionStats();
  for (let i = 0; i < 39; i++) stuck.add({ ax: 0, ay: 0, az: 0.1 });
  assert.equal(stuck.verdict().accelerometer, 'still');
  stuck.add({ ax: 0, ay: 0, az: 0.1 });
  assert.equal(stuck.verdict().accelerometer, 'odd');
  assert.equal(stuck.verdict().done, false);
});

test('network: local addresses and the connection type', () => {
  for (const h of ['localhost', '127.0.0.1', '10.0.0.5', '192.168.1.20', '172.16.0.1', '172.31.255.1', 'shop.local', '[::1]', 'fd12:3456::1', '169.254.1.1']) assert.equal(kit.isLocalAddress(h), true, h);
  for (const h of ['checkup.shop.example', 'openrepair-checkup.your-name.workers.dev', '172.32.0.1', '8.8.8.8', '192.169.0.1']) assert.equal(kit.isLocalAddress(h), false, h);
  const w = (type) => load({ navigator: { maxTouchPoints: 5, userAgent: 'test', connection: { type } } }).OrcTestKit.connectionType();
  assert.equal(w('wifi'), 'wifi');
  assert.equal(w('cellular'), 'cellular');
  assert.equal(w('ethernet'), '');
  assert.equal(load({}).OrcTestKit.connectionType(), '');
});

test('batch 3 results fit what the server accepts and keep no location', () => {
  const details = [
    { accelerometer: 'moved', gyroscope: 'none', orientation: 'moved', gravity_ms2: 9.8, readings: 4000, permission_asked: true, tries: 9 },
    { buzzes: 5, answers: [6, 0, 4], plays: 99 },
    { level_percent: 100, charging_at_start: true, charging_seen: false, seconds: 30, judged_by: 'person' },
    { accuracy_m: 12000, seconds: 20, tries: 9 },
    { wifi: 'works', mobile_data: 'failed', round_trip_ms: Array(10).fill(8000), type_reported: 'cellular', local_address: false, no_connection: true },
  ];
  for (const d of details) assert.deepEqual(cleanDetail(d), d);
  const src = fs.readFileSync(path.join(ROOT, 'public/tests-sensors.js'), 'utf8');
  assert.doesNotMatch(src, /latitude|longitude|watchPosition/, 'the location test never reads where the phone is');
  assert.match(src, /round_trip_ms: times\.slice\(0, 10\)/, 'the list of timings is capped');
  assert.match(src, /requestPermission\(\)/, 'motion asks for permission where the browser needs it (iPhone)');
  assert.match(src, /removeEventListener\('devicemotion'/, 'the sensors are let go when the test ends');
  assert.match(src, /vibrate\(0\)/, 'vibration stops when the test ends');
  assert.match(src, /answers\.length >= 3/, 'three wrong counts end in a fail, not a pass');
  assert.match(src, /\.slice\(0, NOTE_MAX\)/, 'notes are capped');
});

test('the network test contacts only this app, through test.js', () => {
  const runner = fs.readFileSync(path.join(ROOT, 'public/test.js'), 'utf8');
  const urls = [...runner.matchAll(/fetch\(\s*`([^`]*)`/g)].map((m) => m[1]);
  assert.ok(urls.length >= 2);
  for (const u of urls) assert.match(u, /^\/(api\/t\/|health\?)/, `test.js fetches ${u}`);
  assert.match(runner, /run\(\{ stage, label: t\.label, esc, ping \}\)/, 'the tests get ping from the runner');
});

test('limits page describes the sensor tests as they work', () => {
  const limits = fs.readFileSync(path.join(ROOT, 'docs/limits.md'), 'utf8');
  assert.match(limits, /tilt the phone/);
  assert.match(limits, /counts the buzzes/);
  assert.match(limits, /plugged in/);
  assert.match(limits, /never kept/);
  assert.match(limits, /only the shop's own app/);
});
