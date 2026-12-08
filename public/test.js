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
// This page shows no customer details and no parts links, and talks only to this app.
(() => {
  const box = document.getElementById('phone');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const token = (location.pathname.match(/^\/t\/([A-Za-z0-9_-]+)$/) || [])[1] || '';
  const TESTS = window.OrcPhoneTests || {};
  const DONE = { pass: 'Passed', fail: 'Did not pass', not_supported: 'Not possible on this phone', not_tested: 'Not tested' };
  let data = null;
  let ended = false;

  async function api(method, path, body) {
    const res = await fetch(`/api/t/${encodeURIComponent(token)}${path}`, {
      method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', referrerPolicy: 'no-referrer',
    });
    let out = null;
    try { out = await res.json(); } catch { /* no body */ }
    if (res.status === 410) { ended = true; throw new Error((out && out.error) || 'This test link has ended.'); }
    if (!res.ok) throw new Error((out && out.error) || 'The shop\'s app did not answer. Check the connection and try again.');
    return out;
  }

  // Sends one result, trying again a few times if the connection drops.
  async function send(key, result) {
    for (let attempt = 0; ; attempt++) {
      try { return await api('POST', `/results/${encodeURIComponent(key)}`, result); } catch (e) {
        if (ended || attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
  }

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

  const runnable = (t) => !t.done_by && TESTS[t.web_test];
  function stateText(t) {
    if (t.done_by === 'staff') return 'The shop is checking this one at the counter.';
    if (t.outcome) return DONE[t.outcome] || 'Done';
    if (!TESTS[t.web_test]) return 'We\'re working on this test. The shop will check it at the counter for now.';
    const ok = TESTS[t.web_test].supported();
    return ok === true ? 'Ready' : `Not possible on this phone: ${ok}`;
  }

  function render(message, kind) {
    if (ended) {
      box.innerHTML = `<main><h1>Phone tests</h1><p class="msg" role="status">${esc(message || 'This test link has ended.')} ${data && data.remote ? 'You can close this page.' : 'You can hand the phone back to the shop.'}</p></main>`;
      return;
    }
    const left = data.tests.filter(runnable);
    box.innerHTML = `<main>
      <h1>Phone tests</h1>
      <p>${esc(data.shop_name)} asked you to run a few quick tests on this ${esc(data.device || 'phone')}${data.remote ? ' before you bring it in. Run them on the phone that needs the repair' : ''}. Each test asks before it uses the camera, microphone or sensors, and sends only the result. A camera photo is sent only if you tick the box for it.</p>
      ${message ? `<p class="msg ${kind === 'bad' ? 'bad' : 'good'}" role="${kind === 'bad' ? 'alert' : 'status'}">${esc(message)}</p>` : ''}
      <ol class="phone-tests">${data.tests.map((t) => `<li data-key="${esc(t.key)}">
        <strong>${esc(t.label)}</strong>
        ${t.help ? `<p class="hint">${esc(t.help)}</p>` : ''}
        <p class="state">${esc(stateText(t))}</p>
        ${runnable(t) && TESTS[t.web_test].supported() === true ? `<button type="button" class="primary" data-run="${esc(t.key)}">Start this test</button>` : ''}
      </li>`).join('')}</ol>
      <p class="row"><button type="button" class="plain" data-action="finish">${left.length ? (data.remote ? 'I am done' : 'Stop and hand the phone back') : 'Finish'}</button></p>
      <p class="hint">This link works for this checkup only and stops working after ${esc(data.remote ? new Date(data.expires_at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : new Date(data.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}.${data.remote ? ' You can leave and come back to it until then; I am done ends it.' : ''}</p>
    </main><div id="stage" hidden></div>`;

    for (const b of box.querySelectorAll('[data-run]')) b.addEventListener('click', () => runTest(b.dataset.run));
    box.querySelector('[data-action="finish"]').addEventListener('click', async () => {
      try { await api('POST', '/finish', {}); } catch { /* the link may have ended already */ }
      ended = true;
      render('Thank you. The tests are finished.');
    });

    // Tests a browser cannot run on this phone are reported once, so staff knows to check them.
    for (const t of data.tests) {
      if (!runnable(t)) continue;
      const ok = TESTS[t.web_test].supported();
      if (ok !== true) record(t, { outcome: 'not_supported', note: String(ok).slice(0, 300) }, true);
    }
  }

  // A camera test may hand back the photo the customer chose to send. It goes to the shop
  // after the result, as a JPEG, and is then dropped from this page.
  async function sendPhoto(key, photo) {
    const res = await fetch(`/api/t/${encodeURIComponent(token)}/photos/${encodeURIComponent(key)}`, {
      method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: photo, cache: 'no-store', referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw new Error('The result was saved, but the photo was not sent.');
  }

  async function record(t, result, quiet) {
    const { photo, ...answer } = result;
    try {
      const r = await send(t.key, answer);
      t.outcome = answer.outcome;
      t.done_by = r.saved ? 'device' : 'staff';
      let extra = '';
      if (photo && r.saved) {
        try { await sendPhoto(t.key, photo); extra = ' The photo was sent to the shop.'; } catch (e) { extra = ` ${e.message}`; }
      }
      if (!quiet) render(`${t.label}: ${DONE[answer.outcome] || 'saved'}.${extra}`);
    } catch (e) { render(e.message, 'bad'); }
  }

  // Each test gets its own full screen area (#stage) and hands back a result.
  async function runTest(key) {
    const t = data.tests.find((x) => x.key === key);
    if (!t || !runnable(t)) return;
    const stage = box.querySelector('#stage');
    const main = box.querySelector('main');
    main.hidden = true; stage.hidden = false; stage.innerHTML = '';
    let result;
    try { result = await TESTS[t.web_test].run({ stage, label: t.label, esc, ping }); } catch (e) { result = { outcome: 'not_supported', note: String(e && e.message || e).slice(0, 300) }; }
    stage.hidden = true; main.hidden = false;
    if (!result || !result.outcome) { render('Test stopped. Nothing was sent.'); return; }
    await record(t, result);
  }

  (async () => {
    if (!token) { ended = true; return render('This link is not complete.'); }
    try { data = await api('GET', ''); render(); } catch (e) { ended = true; render(e.message); }
  })();
})();
