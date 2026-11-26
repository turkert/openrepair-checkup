// Customer signature and the checkup history on the staff checkup screen.
//
// Once a checkup is completed, the customer reads the shop's text and signs on this device
// with a finger, a stylus or a mouse. Signing locks the checkup. After that, the screen
// shows the signature, whether the record still matches what was signed, and the history
// with a form for correction notes.
//
// The pad keeps the strokes as points from 0 to 1 across its width and height, so the
// signature can be drawn again at any size. Talks only to this app's own address.
(function (root) {
  'use strict';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ASPECT = 3;
  const ACTION_TEXT = { completed: 'Completed', reopened: 'Reopened', signed: 'Signed by the customer', note: 'Correction note' };

  // Stored strokes as an SVG picture. Only numbers go into it, rounded here.
  function strokesSvg(strokes, label) {
    const n = (v, k) => (Math.round(Number(v) * k * 10) / 10) || 0;
    const marks = strokes.map((s) => (s.length === 1
      ? `<circle cx="${n(s[0][0], ASPECT * 100)}" cy="${n(s[0][1], 100)}" r="1.2"></circle>`
      : `<polyline points="${s.map((p) => `${n(p[0], ASPECT * 100)},${n(p[1], 100)}`).join(' ')}"></polyline>`)).join('');
    return `<svg class="signature-image" viewBox="0 0 ${ASPECT * 100} 100" role="img" aria-label="${esc(label)}">${marks}</svg>`;
  }

  // The pad. Pointer events cover finger, stylus and mouse alike.
  function pad(canvas, onChange) {
    const strokes = [];
    let current = null;
    const ctx = canvas.getContext('2d');
    function size() {
      const ratio = root.devicePixelRatio || 1;
      const w = canvas.clientWidth || 300;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round((w / ASPECT) * ratio);
      redraw();
    }
    function redraw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.lineWidth = Math.max(2, canvas.width / 250);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = '#111';
      for (const s of strokes) {
        ctx.beginPath();
        s.forEach((p, i) => { const x = p[0] * canvas.width; const y = p[1] * canvas.height; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        if (s.length === 1) ctx.lineTo(s[0][0] * canvas.width + 0.5, s[0][1] * canvas.height);
        ctx.stroke();
      }
    }
    const point = (e) => {
      const r = canvas.getBoundingClientRect();
      const clamp = (n) => Math.min(1, Math.max(0, n));
      return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
    };
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      current = [point(e)];
      strokes.push(current);
      redraw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!current) return;
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      for (const ev of (events.length ? events : [e])) current.push(point(ev));
      redraw();
    });
    const end = () => { if (current) { current = null; onChange(strokes.length); } };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    root.addEventListener('resize', size);
    size();
    return {
      strokes: () => strokes.map((s) => s.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000])),
      clear: () => { strokes.length = 0; redraw(); onChange(0); },
      stop: () => root.removeEventListener('resize', size),
    };
  }

  function historyHtml(log) {
    if (!log.length) return '<p class="muted">Nothing yet.</p>';
    return `<ol class="history">${log.map((e) => `<li><strong>${esc(ACTION_TEXT[e.action] || e.action)}</strong> <span class="muted">${esc(e.created_at)}${e.actor ? `, ${esc(e.actor)}` : ''}</span>${e.detail ? `<p class="note-text">${esc(e.detail)}</p>` : ''}</li>`).join('')}</ol>`;
  }

  // box: the section element; c: the checkup; api: the staff app's api(); refresh(message):
  // loads the checkup again and redraws the screen.
  async function mount(box, c, api, refresh) {
    if (box._pad) { box._pad.stop(); box._pad = null; }
    const log = await api('GET', `/checkups/${c.id}/audit`).catch(() => []);
    let top = '';
    let sig = null;
    if (c.status === 'open') {
      top = '<h2>Customer signature</h2><p class="hint">The customer signs here after you complete the checkup.</p>';
    } else if (!c.signed_at) {
      const settings = await api('GET', '/settings').catch(() => ({ terms_text: '' }));
      top = `<h2>Customer signature</h2>
        <p>Hand this screen to the customer. They read the text below and sign. Signing locks the checkup: it can no longer be reopened or changed.</p>
        <div class="terms" id="sign-terms">${settings.terms_text ? esc(settings.terms_text) : '<span class="muted">Your shop has no text for this yet. An admin can add it in Shop settings.</span>'}</div>
        <form id="sign-form">
          <label>Name of the person signing <input name="signer_name" required maxlength="100" autocomplete="off" value="${esc(c.customer_name)}"></label>
          <p class="pad-label" id="pad-label">Sign in the box with a finger, a stylus or the mouse.</p>
          <canvas class="signature-pad" aria-labelledby="pad-label"></canvas>
          <p class="row"><button type="button" class="plain" data-action="clear-signature">Clear the signature</button></p>
          <label class="check"><input type="checkbox" name="agree" value="yes"> The customer has read the text above and agrees to it</label>
          <button type="submit" class="primary" disabled>Sign and lock the checkup</button>
          <p class="msg" role="status" data-sign-msg></p>
        </form>`;
    } else {
      let s = null;
      try { s = await api('GET', `/checkups/${c.id}/signature`); } catch { /* shown below */ }
      top = `<h2>Customer signature</h2>
        ${s ? `<p>Signed by <strong>${esc(s.signer_name)}</strong> on ${esc(s.signed_at)}${s.signed_by ? `, handed over by ${esc(s.signed_by)}` : ''}. This checkup is locked.</p>
        <div class="signature-box" data-signature></div>
        <p class="msg ${s.intact ? 'good' : 'bad'}" role="status">${s.intact ? 'The record is unchanged since it was signed.' : 'Warning: the record no longer matches what was signed.'} <span class="key">SHA-256 ${esc(s.content_hash.slice(0, 16))}</span></p>
        <details><summary>Text the customer agreed to</summary><div class="terms">${s.terms_text ? esc(s.terms_text) : '<span class="muted">No text was set.</span>'}</div></details>` : '<p class="msg bad" role="alert">The signature could not be loaded.</p>'}`;
      sig = s;
    }
    box.innerHTML = `${top}
      <h2>History</h2>
      ${historyHtml(log)}
      <form id="note-form">
        <label>Correction note <small>${c.signed_at ? 'The checkup is locked. A note is added to the history; it never changes the signed record.' : 'Added to the history. It does not change the checkup.'}</small><textarea name="text" rows="2" maxlength="1000" required></textarea></label>
        <button type="submit">Add the note</button>
      </form>`;
    if (sig) box.querySelector('[data-signature]').innerHTML = strokesSvg(sig.strokes, `Signature of ${sig.signer_name}`);

    const form = box.querySelector('#sign-form');
    if (form) {
      const submit = form.querySelector('button[type="submit"]');
      const agree = form.querySelector('input[name="agree"]');
      const msg = form.querySelector('[data-sign-msg]');
      let inked = 0;
      const update = () => { submit.disabled = !(inked && agree.checked); };
      const p = pad(form.querySelector('canvas'), (n) => { inked = n; update(); });
      box._pad = p;
      agree.addEventListener('change', update);
      form.querySelector('[data-action="clear-signature"]').addEventListener('click', () => p.clear());
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        submit.disabled = true;
        try {
          await api('POST', `/checkups/${c.id}/signature`, { signer_name: form.signer_name.value, strokes: p.strokes(), agree: agree.checked });
          p.stop();
          await refresh('Signed. The checkup is now locked.');
        } catch (err) { msg.textContent = err.message; msg.className = 'msg bad'; update(); }
      });
    }
    const note = box.querySelector('#note-form');
    note.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = note.querySelector('button');
      btn.disabled = true;
      try {
        await api('POST', `/checkups/${c.id}/notes`, { text: note.text.value });
        await mount(box, c, api, refresh);
      } catch (err) { btn.disabled = false; let m = note.querySelector('.msg'); if (!m) { m = document.createElement('p'); m.className = 'msg bad'; m.setAttribute('role', 'alert'); note.appendChild(m); } m.textContent = err.message; }
    });
  }

  root.OrcSignature = { mount, strokesSvg };
})(window);
