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
// Words come from public/i18n.js and public/locales/, in the language the shop chose
// (customer_language). Test names and help text are the shop's own template words.
//
// This page shows no customer details and no parts links, and talks only to this app.
(() => {
  const box = document.getElementById('phone');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const token = (location.pathname.match(/^\/t\/([A-Za-z0-9_-]+)$/) || [])[1] || '';
  const TESTS = window.OrcPhoneTests || {};
  const L = window.OrcI18n;
  const t = L.t;
  const tn = L.tn;
  const done = (outcome) => (['pass', 'fail', 'not_supported', 'not_tested'].includes(outcome) ? t(`outcome.${outcome}`) : '');
  const kit = window.OrcTestKit;
  let data = null;
  let ended = false;

  const noAnswer = () => t('conn.no_answer');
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
      throw fail(noAnswer(), 0, { offline: true });
    }
    let out = null;
    try { out = await res.json(); } catch { /* no body */ }
    if (res.status === 410) { ended = true; throw fail(t('end.ended'), 410, { ended: true }); }
    if (!res.ok) throw fail((out && out.error) || noAnswer(), res.status);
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
          item.photoError = t('result.photo_not_sent');
        }
      }
      return r;
    },
    onDone(item, r) {
      const x = find(item.key);
      if (!x) return;
      x.pending = false;
      x.done_by = r && r.saved ? 'device' : 'staff';
      if (!item.quiet) show([t('result.line', { label: x.label, outcome: done(item.answer.outcome) || t('outcome.saved') }), item.photoSent ? t('result.photo_sent') : '', item.photoError || ''].filter(Boolean).join(' '));
    },
    onFail(item, e) {
      const x = find(item.key);
      // A refused result is not offered again on this page; the shop checks it at the counter.
      if (x) { x.pending = false; x.outcome = null; x.done_by = 'staff'; }
      show(e.message, 'bad');
    },
    onEnded(items, e) {
      const n = items.length;
      render(n ? `${e.message} ${tn('end.unsent', n)}` : e.message);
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

  const runnable = (x) => !x.done_by && !x.pending && TESTS[x.web_test];
  function stateText(x) {
    if (x.pending) return t('state.waiting', { outcome: done(x.outcome) || t('outcome.done') });
    if (x.done_by === 'staff') return t('state.staff');
    if (x.outcome) return done(x.outcome) || t('outcome.done');
    if (!TESTS[x.web_test]) return t('state.planned');
    const ok = TESTS[x.web_test].supported();
    return ok === true ? t('state.ready') : t('state.not_possible', { reason: ok });
  }

  // The connection line at the top: shown while the phone is offline or results are waiting.
  function connectionText() {
    const n = outbox.pending();
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!offline && !outbox.waiting()) return n ? tn('conn.sending', n) : '';
    return `${t('conn.none')} ${n ? tn('conn.waiting', n) : t('conn.carry_on')}`;
  }
  function paintConnection() {
    const el = box.querySelector('#connection');
    if (!el || ended) return;
    const text = connectionText();
    el.textContent = text;
    el.hidden = !text;
    for (const x of data ? data.tests : []) {
      const li = box.querySelector(`li[data-key="${CSS.escape(x.key)}"] .state`);
      if (li) li.textContent = stateText(x);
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
      box.innerHTML = `<main><h1>${esc(t('phone.title'))}</h1><p class="msg" role="status" tabindex="-1" data-message>${esc(message || t('end.ended'))} ${esc(data && data.remote ? t('end.close') : t('end.hand_back'))}</p></main>`;
      if (lost) focusMessage();
      return;
    }
    const lost = focusLost();
    const left = data.tests.filter(runnable);
    const doneLabel = data.remote ? t('button.done_remote') : t('button.hand_back');
    box.innerHTML = `<main>
      <h1>${esc(t('phone.title'))}</h1>
      <p>${esc(t(data.remote ? 'phone.intro_remote' : 'phone.intro', { shop: data.shop_name, device: data.device || t('phone.device') }))} ${esc(t('phone.privacy'))}</p>
      <p id="connection" class="msg bad" role="status" hidden></p>
      ${message ? `<p class="msg ${kind === 'bad' ? 'bad' : 'good'}" role="${kind === 'bad' ? 'alert' : 'status'}" tabindex="-1" data-message>${esc(message)}</p>` : ''}
      <ol class="phone-tests">${data.tests.map((x) => `<li data-key="${esc(x.key)}">
        <h2 class="test-name">${esc(x.label)}</h2>
        ${x.help ? `<p class="hint">${esc(x.help)}</p>` : ''}
        <p class="state">${esc(stateText(x))}</p>
        ${runnable(x) && TESTS[x.web_test].supported() === true ? `<button type="button" class="primary" data-run="${esc(x.key)}" aria-label="${esc(t('button.start_label', { label: x.label }))}">${esc(t('button.start'))}</button>` : ''}
      </li>`).join('')}</ol>
      <p class="row"><button type="button" class="plain" data-action="finish">${esc(left.length ? doneLabel : t('button.finish'))}</button></p>
      <p class="hint">${esc(t('expiry.counter', { time: expiry() }))}${data.remote ? ` ${esc(t('expiry.remote', { done: t('button.done_remote') }))}` : ''}</p>
    </main><div id="stage" hidden></div>`;

    for (const b of box.querySelectorAll('[data-run]')) b.addEventListener('click', () => runTest(b.dataset.run));
    box.querySelector('[data-action="finish"]').addEventListener('click', async () => {
      await outbox.flush();
      const n = outbox.pending();
      if (n) { show(tn('finish.unsent', n), 'bad'); return; }
      try { await api('POST', '/finish', {}); } catch (e) { if (!e.ended && window.OrcOutbox.retryable(e)) { show(e.message, 'bad'); return; } }
      ended = true;
      render(t('finish.thanks'));
    });
    paintConnection();
    if (lost && message) focusMessage();

    // Tests a browser cannot run on this phone are reported once, so staff knows to check them.
    for (const x of data.tests) {
      if (!runnable(x)) continue;
      const ok = TESTS[x.web_test].supported();
      if (ok !== true) record(x, { outcome: 'not_supported', note: String(ok).slice(0, 300) }, true);
    }
  }

  // A camera test may hand back the photo the customer chose to send. It goes to the shop
  // after the result, as a JPEG, and is then dropped from this page.
  function record(x, result, quiet) {
    if (outbox.has(x.key)) return;
    const { photo, ...answer } = result;
    x.outcome = answer.outcome;
    x.pending = true;
    outbox.add({ key: x.key, answer, photo: photo || null, quiet: !!quiet });
    if (!quiet && x.pending) show(t('result.sending', { label: x.label, outcome: done(answer.outcome) || t('outcome.saved') }));
  }

  // Puts the page in the shop's chosen language ("auto" follows this browser).
  function speak(setting) {
    const lang = L.use(L.pick(setting, typeof navigator !== 'undefined' ? navigator.languages || [navigator.language] : []));
    document.documentElement.lang = lang;
    document.title = t('phone.title');
  }

  // When the link ends: a time today for the counter, a day and time for a home test.
  function expiry() {
    const when = new Date(data.expires_at);
    const lang = L.lang();
    return data.remote
      ? when.toLocaleString(lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      : when.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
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
    const x = data.tests.find((y) => y.key === key);
    if (!x || !runnable(x)) return;
    const stage = box.querySelector('#stage');
    const main = box.querySelector('main');
    main.hidden = true; stage.hidden = false; stage.innerHTML = '';
    const stopFollow = followFocus(stage, x.label);
    let result;
    try { result = await TESTS[x.web_test].run({ stage, label: x.label, esc, ping }); } catch (e) { result = { outcome: 'not_supported', note: String(e && e.message || e).slice(0, 300) }; }
    stopFollow();
    stage.hidden = true; main.hidden = false;
    if (!result || !result.outcome) { show(t('result.stopped')); return; }
    record(x, result);
  }

  // Opening the page needs the connection once. Without it the page waits and tries again.
  let loading = false;
  let loadTries = 0;
  async function start() {
    if (data || ended || loading) return;
    loading = true;
    try {
      data = await api('GET', '');
      speak(data.language);
      awake(true);
      render();
    } catch (e) {
      if (!e.ended && window.OrcOutbox.retryable(e)) {
        box.innerHTML = '';
        const main = document.createElement('main');
        main.innerHTML = '<h1></h1><p class="msg bad" role="status"></p>';
        main.querySelector('h1').textContent = t('phone.title');
        main.querySelector('p').textContent = t('conn.first_load');
        box.appendChild(main);
        setTimeout(start, window.OrcOutbox.delay(loadTries++));
      } else { ended = true; render(e.message); }
    } finally { loading = false; }
  }

  // Before the shop's choice is known (and when the link is broken) the page follows the
  // browser's own language.
  speak('auto');
  if (!token) { ended = true; render(t('end.incomplete')); } else start();
})();
