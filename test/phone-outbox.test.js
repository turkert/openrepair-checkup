// The outbox of the phone test page (public/phone-outbox.js): results wait in the page while
// the connection is down and go out in order when it is back. Plus the page wiring in test.js:
// the screen is kept on and nothing is written to the phone.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Outbox = require('../public/phone-outbox.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const tick = () => new Promise((r) => setImmediate(r));
const offline = () => Object.assign(new Error('no connection'), { status: 0, offline: true });

// A send function that fails while `down` is true, and a timer the test fires by hand.
function harness() {
  const h = { down: false, sent: [], done: [], failed: [], ended: null, timers: [], changes: 0 };
  h.box = Outbox.create({
    async send(item) {
      if (item.refuse) throw Object.assign(new Error('refused'), { status: 400 });
      if (item.end) throw Object.assign(new Error('This test link has ended.'), { status: 410, ended: true });
      if (h.down) throw offline();
      h.sent.push(item.key);
      return { saved: true };
    },
    onDone: (item) => h.done.push(item.key),
    onFail: (item, e) => h.failed.push([item.key, e.message]),
    onEnded: (items, e) => { h.ended = [items.map((i) => i.key), e.message]; },
    onChange: () => { h.changes++; },
    later: (fn, ms) => h.timers.push({ fn, ms }),
  });
  h.fire = async () => { const t = h.timers.shift(); t.fn(); await tick(); await tick(); };
  return h;
}

test('outbox: sends straight away when the connection is up', async () => {
  const h = harness();
  h.box.add({ key: 'touch' });
  h.box.add({ key: 'display' });
  await tick(); await tick(); await tick();
  assert.deepEqual(h.sent, ['touch', 'display']);
  assert.deepEqual(h.done, ['touch', 'display']);
  assert.equal(h.box.pending(), 0);
  assert.equal(h.box.waiting(), false);
  assert.ok(h.changes > 0);
});

test('outbox: keeps results while offline, then sends them in order', async () => {
  const h = harness();
  h.down = true;
  h.box.add({ key: 'touch' });
  h.box.add({ key: 'display' });
  await tick(); await tick();
  assert.equal(h.box.pending(), 2);
  assert.equal(h.box.waiting(), true);
  assert.equal(h.timers.length, 1, 'one retry is planned, not one per result');
  assert.equal(h.timers[0].ms, 2000);
  await h.fire();
  assert.equal(h.timers[0].ms, 5000, 'waits longer each time');
  h.down = false;
  await h.fire();
  assert.deepEqual(h.sent, ['touch', 'display']);
  assert.equal(h.box.pending(), 0);
  assert.equal(h.box.waiting(), false);
});

test('outbox: the browser saying the connection is back sends at once', async () => {
  const h = harness();
  h.down = true;
  h.box.add({ key: 'mic' });
  await tick();
  h.down = false;
  await h.box.flush();
  assert.deepEqual(h.sent, ['mic']);
});

test('outbox: a refused result is dropped and the rest still go', async () => {
  const h = harness();
  h.box.add({ key: 'bad', refuse: true });
  h.box.add({ key: 'good' });
  await tick(); await tick(); await tick();
  assert.deepEqual(h.failed, [['bad', 'refused']]);
  assert.deepEqual(h.sent, ['good']);
  assert.equal(h.timers.length, 0, 'a refusal is not retried');
});

test('outbox: an ended link stops it and reports what could not be sent', async () => {
  const h = harness();
  h.down = true;
  h.box.add({ key: 'a', end: true });
  h.box.add({ key: 'b' });
  await tick(); await tick();
  assert.deepEqual(h.ended, [['a', 'b'], 'This test link has ended.']);
  assert.equal(h.box.pending(), 0);
  assert.equal(h.box.add({ key: 'c' }), false, 'nothing is queued after the link ended');
});

test('outbox: which errors are worth trying again', () => {
  assert.equal(Outbox.retryable(offline()), true);
  for (const s of [0, 408, 429, 500, 502, 503]) assert.equal(Outbox.retryable({ status: s }), true, String(s));
  for (const s of [400, 401, 403, 404, 409, 413]) assert.equal(Outbox.retryable({ status: s }), false, String(s));
  assert.equal(Outbox.retryable({ status: 410, ended: true }), false);
  assert.equal(Outbox.retryable(null), false);
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(Outbox.delay), [2000, 5000, 10000, 20000, 30000, 30000]);
});

test('the phone page keeps the screen on, waits for the connection and writes nothing to the phone', () => {
  const page = read('public/test.js');
  const box = read('public/phone-outbox.js');
  assert.match(page, /keepAwake\(\)/);
  assert.match(page, /visibilitychange/);
  assert.match(page, /addEventListener\('online'/);
  assert.match(page, /OrcOutbox\.create/);
  assert.match(require('../public/locales/en.js')['conn.waiting_other'], /Keep this page open/);
  assert.match(page, /tn\('conn\.waiting', n\)/);
  for (const [name, src] of [['test.js', page], ['phone-outbox.js', box]]) {
    assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\.open|serviceWorker/, `${name} must not keep data on the phone`);
    assert.doesNotMatch(src, /parts4cells/i, `${name} must carry no supplier links`);
  }
  assert.doesNotMatch(box, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/, 'the outbox itself makes no requests');
  // Every request of the page goes to this app's own address.
  for (const m of page.matchAll(/fetch\(\s*`([^`]+)`/g)) assert.match(m[1], /^\/(api\/t\/|health)/);
  const html = read('public/test.html');
  assert.ok(html.indexOf('/phone-outbox.js') > html.indexOf('/tests-kit.js') && html.indexOf('/phone-outbox.js') < html.indexOf('/test.js'));
});
