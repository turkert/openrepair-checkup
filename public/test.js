// The phone test page. The customer's phone opens it from the QR code on the staff screen
// (/t/<token>), with no app and no login. It lists the phone tests of the checkup, runs
// each one that this version can run, and sends every result to the shop's own copy of
// the app straight away.
//
// Tests register themselves in window.OrcPhoneTests before this file runs:
//   OrcPhoneTests[webTestKey] = { supported(): true | 'reason it cannot run', run(ui): Promise<{ outcome, note?, detail? }> }
// ui is { stage, label, esc, ping }; ping() times one request to this app's own /health page.
// outcome is 'pass', 'fail' or 'not_supported'. Tests a browser cannot run stay with staff.
// A camera test may add photo (a JPEG Blob) when the customer chose to send it.
//
// When the connection drops, results wait in the page (public/phone-outbox.js) and are sent
// when it is back. The screen is kept on while the page is open, where the browser allows it.
//
// This page shows no customer details and no parts links, and talks only to this app.
(() => {
  const box = document.getElementById('phone');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const token = (location.pathname.match(/^\/t\/([A-Za-z0-9_-]+)$/) || [])[1] || '';
  const TESTS = window.OrcPhoneTests || {};
  const DONE = { pass: 'Passed', fail: 'Did not pass', not_supported: 'Not possible on this phone', not_tested: 'Not tested' };
  const kit = window.OrcTestKit;
  let data = null;
  let ended = false;

  const NO_ANSWER = 'The shop\'s app did not answer. Check the connection and try again.';
  function fail(message, status, extra) {
    const e = new Error(message);
    e.status = status;
    return Object.assign(e, extra || {});
  }

  // One request to this app. Errors say whether trying again can help (see OrcOutbox.retryable).
  async function request(path, init) {
    let res;
    try {
      res = await fetch(`/api/t/${encodeURIComponent(token)}${path}`, { cache: 'no-store', referrerPolicy: 'no-referrer', ...init });
    } catch {
      throw fail(NO_ANSWER, 0, { offline: true });
    }
    let out = null;
    try { out = await res.json(); } catch { /* no body */ }
    if (res.status === 410) { ended = true; throw fail((out && out.error) || 'This test link has ended.', 410, { ended: true }); }
    if (!res.ok) throw fail((out && out.error) || NO_ANSWER, res.status);
    return out;
  }
  const api = (method, path, body) => request(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });

  // Results go through the outbox. An item is { key, answer, photo }; once the result is saved
  // its reply is kept on the item, so a retry sends just the photo.
  const outbox = window.OrcOutbox.create({
    async send(item) {
      if (!item.reply) item.reply = await api('POST', `/results/${encodeURIComponent(item.key)}`, item.answer);
      const r = item.reply;
      const photo = item.photo;
      if (photo && r.saved) {
        try {
          await request(`/photos/${encodeURIComponent(item.key)}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: photo });
          item.photoSent = true;
        } catch (e) {
          if (window.OrcOutbox.retryable(e) || e.ended) throw e;
          item.photoError = 'The result was saved, but the photo was not sent.';
        }
      }
      return r;
    },
    onDone(item, r) {
      const t = find(item.key);
      if (!t) return;
      t.pending = false;
      t.done_by = r && r.saved ? 'device' : 'staff';
      if (!item.quiet) show(`${t.label}: ${DONE[item.answer.outcome] || 'saved'}.${item.photoSent ? ' The photo was sent to the shop.' : ''}${item.photoError ? ` ${item.photoError}` : ''}`);
    },
    onFail(item, e) {
      const t = find(item.key);
      // A refused result is not offered again on this page; the shop checks it at the counter.
      if (t) { t.pending = false; t.outcome = null; t.done_by = 'staff'; }
      show(e.message, 'bad');
    },
    onEnded(items, e) {
      const n = items.length;
      render(n ? `${e.message} ${n === 1 ? 'One result was' : `${n} results were`} not sent. Tell the shop, so they can check ${n === 1 ? 'it' : 'them'} at the counter.` : e.message);
    },
    onChange: () => paintConnection(),
  });
  const find = (key) => data && data.tests.find((x) => x.key === key);

  // Times one request to this app's own /health page, for the network test. Nothing outside
  // the shop's own app is contacted.
  async function ping() {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
    const t0 = performance.now();
    try {
      const res = await fetch(`/health?t=${Date.now()}`, { cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined });
      await res.text();
      return { ok: res.status > 0, ms: Math.round(performance.now() - t0) };
    } catch {
      return { ok: false, ms: null };
    } finally { if (timer) clearTimeout(timer); }
  }

  const runnable = (t) => !t.done_by && !t.pending && TESTS[t.web_test];
  function stateText(t) {
    if (t.pending) return `${DONE[t.outcome] || 'Done'}. Waiting for the connection to send it.`;
    if (t.done_by === 'staff') return 'The shop is checking this one at the counter.';
    if (t.outcome) return DONE[t.outcome] || 'Done';
    if (!TESTS[t.web_test]) return 'We\'re working on this test. The shop will check it at the counter for now.';
    const ok = TESTS[t.web_test].supported();
    return ok === true ? 'Ready' : `Not possible on this phone: ${ok}`;
  }

  // The connection line at the top: shown while the phone is offline or results are waiting.
  function connectionText() {
    const n = outbox.pending();
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!offline && !outbox.waiting()) return n ? `Sending ${n === 1 ? 'one result' : `${n} results`}...` : '';
    const what = n ? ` ${n === 1 ? 'One result is' : `${n} results are`} waiting on this page and will be sent when the connection is back. Keep this page open.` : ' You can carry on; results will be sent when the connection is back.';
    return `No connection to the shop.${what}`;
  }
  function paintConnection() {
    const el = box.querySelector('#connection');
    if (!el || ended) return;
    const text = connectionText();
    el.textContent = text;
    el.hidden = !text;
    for (const t of data ? data.tests : []) {
      const li = box.querySelector(`li[data-key="${CSS.escape(t.key)}"] .state`);
      if (li) li.textContent = stateText(t);
    }
  }
  const show = (message, kind) => render(message, kind);

  // Focus. Drawing the page again, or ending a test, removes the element that had focus. When
  // that happens the new message gets focus, so a screen reader reads the result and the next
  // tab press starts from there. Focus is never moved while the person is somewhere else on
  // the page, and the first drawing of the page leaves focus where the browser put it.
  function focusLost() {
    const a = document.activeElement;
    return !a || a === document.body || !box.contains(a) || !!a.closest('[hidden]');
  }
  function focusMessage() {
    const m = box.querySelector('[data-message]');
    if (m) m.focus({ preventScroll: false });
  }

  // While a test runs, each new screen it draws takes focus at its heading, its first line or
  // its first button, so keyboard and screen reader users land in the test, not on an empty page.
  function followFocus(stage, label) {
    stage.setAttribute('role', 'region');
    stage.setAttribute('aria-label', label);
    const place = () => {
      if (stage.hidden || stage.contains(document.activeElement)) return;
      const target = stage.querySelector('h2, .test-panel p, p, button:not(:disabled)');
      if (!target) return;
      if (!target.matches('button, a, input, select, textarea')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    };
    if (typeof MutationObserver !== 'function') { setTimeout(place, 0); return () => {}; }
    const watch = new MutationObserver(() => place());
    watch.observe(stage, { childList: true, subtree: true });
    setTimeout(place, 0);
    return () => watch.disconnect();
  }

  function render(message, kind) {
    if (ended) {
      awake(false);
      const lost = focusLost();
      box.innerHTML = `<main><h1>Phone tests</h1><p class="msg" role="status" tabindex="-1" data-message>${esc(message || 'This test link has ended.')} ${data && data.remote ? 'You can close this page.' : 'You can hand the phone back to the shop.'}</p></main>`;
      if (lost) focusMessage();
      return;
    }
    const lost = focusLost();
    const left = data.tests.filter(runnable);
    box.innerHTML = `<main>
      <h1>Phone tests</h1>
      <p>${esc(data.shop_name)} asked you to run a few quick tests on this ${esc(data.device || 'phone')}${data.remote ? ' before you bring it in. Run them on the phone that needs the repair' : ''}. Each test asks before it uses the camera, microphone or sensors, and sends only the result. A camera photo is sent only if you tick the box for it.</p>
      <p id="connection" class="msg bad" role="status" hidden></p>
      ${message ? `<p class="msg ${kind === 'bad' ? 'bad' : 'good'}" role="${kind === 'bad' ? 'alert' : 'status'}" tabindex="-1" data-message>${esc(message)}</p>` : ''}
      <ol class="phone-tests">${data.tests.map((t) => `<li data-key="${esc(t.key)}">
        <h2 class="test-name">${esc(t.label)}</h2>
        ${t.help ? `<p class="hint">${esc(t.help)}</p>` : ''}
        <p class="state">${esc(stateText(t))}</p>
        ${runnable(t) && TESTS[t.web_test].supported() === true ? `<button type="button" class="primary" data-run="${esc(t.key)}" aria-label="Start this test: ${esc(t.label)}">Start this test</button>` : ''}
      </li>`).join('')}</ol>
      <p class="row"><button type="button" class="plain" data-action="finish">${left.length ? (data.remote ? 'I am done' : 'Stop and hand the phone back') : 'Finish'}</button></p>
      <p class="hint">This link works for this checkup only and stops working after ${esc(data.remote ? new Date(data.expires_at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : new Date(data.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}.${data.remote ? ' You can leave and come back to it until then; I am done ends it.' : ''}</p>
    </main><div id="stage" hidden></div>`;

    for (const b of box.querySelectorAll('[data-run]')) b.addEventListener('click', () => runTest(b.dataset.run));
    box.querySelector('[data-action="finish"]').addEventListener('click', async () => {
      await outbox.flush();
      const n = outbox.pending();
      if (n) { show(`${n === 1 ? 'One result has' : `${n} results have`} not been sent yet. Keep this page open until the connection is back, then tap again.`, 'bad'); return; }
      try { await api('POST', '/finish', {}); } catch (e) { if (!e.ended && window.OrcOutbox.retryable(e)) { show(e.message, 'bad'); return; } }
      ended = true;
      render('Thank you. The tests are finished.');
    });
    paintConnection();
    if (lost && message) focusMessage();

    // Tests a browser cannot run on this phone are reported once, so staff knows to check them.
    for (const t of data.tests) {
      if (!runnable(t)) continue;
      const ok = TESTS[t.web_test].supported();
      if (ok !== true) record(t, { outcome: 'not_supported', note: String(ok).slice(0, 300) }, true);
    }
  }

  // A camera test may hand back the photo the customer chose to send. It goes to the shop
  // after the result, as a JPEG, and is then dropped from this page.
  function record(t, result, quiet) {
    if (outbox.has(t.key)) return;
    const { photo, ...answer } = result;
    t.outcome = answer.outcome;
    t.pending = true;
    outbox.add({ key: t.key, answer, photo: photo || null, quiet: !!quiet });
    if (!quiet && t.pending) show(`${t.label}: ${DONE[answer.outcome] || 'saved'}. Sending...`);
  }

  // Keeps the screen on while this page is open, so it does not lock between tests. The
  // browser lets go when the page is hidden, so it is asked again when the page comes back.
  let release = null;
  function awake(on) {
    if (release) { release(); release = null; }
    if (on && !ended && kit && typeof kit.keepAwake === 'function') release = kit.keepAwake();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') awake(true); });
  window.addEventListener('online', () => { if (data) { paintConnection(); outbox.flush(); } else start(); });
  window.addEventListener('offline', () => paintConnection());

  // Each test gets its own full screen area (#stage) and hands back a result.
  async function runTest(key) {
    const t = data.tests.find((x) => x.key === key);
    if (!t || !runnable(t)) return;
    const stage = box.querySelector('#stage');
    const main = box.querySelector('main');
    main.hidden = true; stage.hidden = false; stage.innerHTML = '';
    const stopFollow = followFocus(stage, t.label);
    let result;
    try { result = await TESTS[t.web_test].run({ stage, label: t.label, esc, ping }); } catch (e) { result = { outcome: 'not_supported', note: String(e && e.message || e).slice(0, 300) }; }
    stopFollow();
    stage.hidden = true; main.hidden = false;
    if (!result || !result.outcome) { show('Test stopped. Nothing was sent.'); return; }
    record(t, result);
  }

  // Opening the page needs the connection once. Without it the page waits and tries again.
  let loading = false;
  let loadTries = 0;
  async function start() {
    if (data || ended || loading) return;
    loading = true;
    try {
      data = await api('GET', '');
      awake(true);
      render();
    } catch (e) {
      if (!e.ended && window.OrcOutbox.retryable(e)) {
        box.innerHTML = '';
        const main = document.createElement('main');
        main.innerHTML = '<h1>Phone tests</h1><p class="msg bad" role="status"></p>';
        main.querySelector('p').textContent = 'No connection to the shop yet. This page will open the tests as soon as the phone is back online.';
        box.appendChild(main);
        setTimeout(start, window.OrcOutbox.delay(loadTries++));
      } else { ended = true; render(e.message); }
    } finally { loading = false; }
  }

  if (!token) { ended = true; render('This link is not complete.'); } else start();
})();
