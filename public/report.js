// The report page (/report.html?id=N), for signed in staff.
//
// For an intake checkup it shows one completed checkup on one page: the shop, the device,
// every item with its answer, the damage outline and marks, the photos, the customer's
// signature with the record hash, and the history. For a pickup checkup it shows the
// before and after report: each item at drop-off and at pickup side by side, the change,
// the staff explanation for every flagged item, the condition and both signatures. Staff
// print it or save it as PDF for the customer.
//
// The parts needed panel (public/parts.js, placement parts-needed) is drawn on the intake
// report for staff on screen only. public/report.css hides it when printed, so the
// customer's copy carries no supplier links. The before and after report has no panel.
// This file draws no other parts link. Talks only to this app's own address.
//
// The same file draws the customer's copy behind a private share link (/r/<code>, page
// public/share.html). That page does not load public/parts.js, the data has no parts needed
// panel, and the staff links ("Back to the app") are left out.
//
// Both draw the shop's look from its settings: the logo (a checked PNG or JPEG sent inside
// the data), the accent colour, the footer text and a QR code. The staff copy's code opens
// the checkup on the staff screen, which needs a sign in; the customer's copy's code opens
// its own share link.
(() => {
  const box = document.getElementById('report');
  const shareMatch = /^\/r\/([A-Za-z0-9_-]{32})$/.exec(location.pathname);
  const shareCode = shareMatch ? shareMatch[1] : null;
  const photoSrc = (c, p) => (shareCode ? `/api/r/${shareCode}/photos/${encodeURIComponent(p.id)}` : `/api/checkups/${encodeURIComponent(c.id)}/photos/${encodeURIComponent(p.id)}/image`);
  const backLink = () => (shareCode ? '' : ' <a class="plain-link" href="/">Back to the app</a>');
  const noPhotos = () => (shareCode ? 'Photos are not part of this link. The shop keeps them.' : 'No photos.');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const OUTCOME = { pass: 'Pass', fail: 'Fail', not_tested: 'Not tested', not_supported: 'Not possible on this phone' };
  const ACTION = { completed: 'Completed', reopened: 'Reopened', signed: 'Signed by the customer', note: 'Correction note' };

  // Times come as ISO text or as SQLite's "YYYY-MM-DD HH:MM:SS" in UTC. Shown in the shop's
  // time zone.
  function when(v, tz) {
    if (!v) return '';
    const s = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(v) ? `${v.replace(' ', 'T')}Z` : v;
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return String(v);
    try { return d.toLocaleString(undefined, { timeZone: tz || undefined, dateStyle: 'medium', timeStyle: 'short' }); } catch { return d.toLocaleString(); }
  }

  // A short line from what a phone test measured: plain numbers, text and yes or no only.
  function detailText(detail) {
    if (!detail || typeof detail !== 'object') return '';
    const parts = [];
    for (const [k, v] of Object.entries(detail)) {
      if (parts.length >= 6) break;
      let shown;
      if (typeof v === 'number' || typeof v === 'string') shown = String(v).slice(0, 60);
      else if (typeof v === 'boolean') shown = v ? 'yes' : 'no';
      else if (Array.isArray(v)) shown = `${v.length} listed`;
      else continue;
      parts.push(`${k.replace(/_/g, ' ')}: ${shown}`);
    }
    return parts.join(', ');
  }

  const sourceText = (i) => (i.source === 'device' ? (i.remote ? "Customer's phone, at home before drop-off" : "Customer's phone") : i.source === 'staff' ? (i.updated_by || 'Staff') : '');

  function itemsHtml(items) {
    return `<table class="report-items">
      <thead><tr><th scope="col">Item</th><th scope="col">Result</th><th scope="col">Notes</th><th scope="col">Checked by</th></tr></thead>
      <tbody>${items.map((i) => {
        const value = i.value === null || i.value === undefined ? '' : `${i.value}${i.unit ? ` ${i.unit}` : ''}`;
        const notes = [value, i.note, detailText(i.detail)].filter(Boolean);
        return `<tr class="${i.outcome ? `is-${esc(i.outcome)}` : 'is-none'}" data-item="${esc(i.key)}">
          <td>${esc(i.label)}${i.required ? '' : ' <small>(optional)</small>'}</td>
          <td><strong>${esc(i.outcome ? OUTCOME[i.outcome] || i.outcome : 'No answer')}</strong></td>
          <td>${notes.map((n) => `<span class="report-note">${esc(n)}</span>`).join('')}</td>
          <td>${esc(sourceText(i))}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
  }

  function conditionHtml(c, title = 'Condition') {
    const P = window.OrcPhotos;
    const marks = c.damage_marks || [];
    const photos = c.photos || [];
    return `<section class="report-section report-condition">
      <h2>${esc(title)}</h2>
      <div class="report-condition-grid">
        <div class="outlines">${P.outlineSvg('front', marks, false)}${P.outlineSvg('back', marks, false)}</div>
        <ol class="marks">${marks.length ? marks.map((m) => `<li>${esc(P.markText(m))}</li>`).join('') : '<li class="none">No damage marked.</li>'}</ol>
      </div>
      ${photos.length ? `<ul class="photos report-photos">${photos.map((p) => `<li>
        ${p.purged ? P.removedBox() : `<img src="${esc(photoSrc(c, p))}" alt="${esc(P.slotLabel(p.slot, c.items))}" width="${esc(p.width)}" height="${esc(p.height)}">`}
        <span>${esc(P.slotLabel(p.slot, c.items))}${p.source === 'device' ? ", from the customer's phone" : ''}</span>
      </li>`).join('')}</ul>` : `<p class="muted">${esc(noPhotos())}</p>`}
    </section>`;
  }

  // ---- what this check cannot prove: printed on every copy, so a dispute starts from the
  // same honest list. The data comes from src/cannot-check.js and carries no links.
  function cannotCheckHtml(cc) {
    if (!cc) return '';
    const list = (g) => `${g.labels.map(esc).join(', ')}${g.more ? esc(`, and ${g.more} more`) : ''}.`;
    return `<section class="report-section report-limits" aria-labelledby="limits-title">
      <h2 id="limits-title">What this check cannot prove</h2>
      ${cc.by_hand && cc.by_hand.labels.length ? `<p data-limits="by-hand"><strong>Checked by hand, not tested on the phone:</strong> ${list(cc.by_hand)}</p>` : ''}
      ${cc.not_checked && cc.not_checked.labels.length ? `<p data-limits="not-checked"><strong>Not checked this time:</strong> ${list(cc.not_checked)}</p>` : ''}
      <p><strong>No check in a web browser can prove:</strong></p>
      <ul data-limits="never">${(cc.never || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </section>`;
  }

  function signatureHtml(s, tz, title = 'Customer signature', slot = 'signature') {
    if (!s) return `<section class="report-section report-signature"><h2>${esc(title)}</h2><p>Not signed yet.</p></section>`;
    return `<section class="report-section report-signature">
      <h2>${esc(title)}</h2>
      <div class="terms">${s.terms_text ? esc(s.terms_text) : '<span class="muted">No text was set.</span>'}</div>
      <div class="signature-box" data-${slot}></div>
      <p>Signed by <strong>${esc(s.signer_name)}</strong> on ${esc(when(s.signed_at, tz))}${s.signed_by ? `, handed over by ${esc(s.signed_by)}` : ''}.</p>
      <p class="report-hash">Record SHA-256: <span class="key">${esc(s.content_hash)}</span></p>
      <p class="msg ${s.intact ? 'good' : 'bad'}">${s.intact ? 'The record is unchanged since it was signed.' : 'Warning: the record no longer matches what was signed.'}</p>
    </section>`;
  }

  function historyHtml(history, tz, title = 'History') {
    if (!history.length) return '';
    return `<section class="report-section"><h2>${esc(title)}</h2><ol class="history">${history.map((e) => `<li><strong>${esc(ACTION[e.action] || e.action)}</strong> <span class="muted">${esc(when(e.created_at, tz))}${e.actor ? `, ${esc(e.actor)}` : ''}</span>${e.detail ? `<p class="note-text">${esc(e.detail)}</p>` : ''}</li>`).join('')}</ol></section>`;
  }

  // ---- the shop's look: logo, accent colour, footer text and the QR code
  // The colour is set through the style object, which the content security policy allows.
  // The colour always draws the line under the header. Headings take it only when it is dark
  // enough to read on white paper (a contrast of 4.5 to 1 or more, the WCAG AA level for text),
  // so a light brand colour never makes the report hard to read.
  function luminance(hex) {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  const contrast = (a, b) => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  function applyLook(shop) {
    if (!/^#[0-9a-f]{6}$/i.test(shop.accent || '')) return;
    const style = document.documentElement.style;
    style.setProperty('--brand', shop.accent);
    if (contrast(shop.accent, '#ffffff') >= 4.5) style.setProperty('--brand-text', shop.accent);
  }
  const logoHtml = (shop) => (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(shop.logo || '')
    ? `<img class="report-logo" src="${esc(shop.logo)}" alt="${esc(shop.name)}"${shop.logo_width ? ` width="${esc(shop.logo_width)}" height="${esc(shop.logo_height)}"` : ''}>` : '');
  function headHtml(r, meta) {
    const contact = [r.shop.address, r.shop.phone, r.shop.email].filter(Boolean);
    return `<header class="report-head">
        <div class="report-brand">${logoHtml(r.shop)}<div><strong class="report-shop">${esc(r.shop.name)}</strong>${contact.length ? `<br><span>${contact.map(esc).join('<br>')}</span>` : ''}</div></div>
        <div class="report-meta">${meta}</div>
      </header>`;
  }
  // The staff copy points at the checkup on the staff screen (a sign in is needed). The
  // customer's copy points at its own share link, so the paper copy leads back online.
  function qrTarget(r) {
    if (r.shop.show_qr === false) return null;
    if (shareCode) return { url: `${location.origin}/r/${shareCode}`, text: 'Scan to open this report online. Keep it private.' };
    return r.record_url ? { url: r.record_url, text: 'Shop record. Staff scan this to open the checkup.' } : null;
  }
  function footHtml(r) {
    const tz = r.shop.timezone;
    return `${r.shop.footer ? `<p class="report-terms">${esc(r.shop.footer)}</p>` : ''}
      <div class="report-end">
        <p class="report-foot muted">Report made ${esc(when(r.generated_at, tz))} with OpenRepair Checkup. See "What this check cannot prove" above.</p>
        <figure class="report-qr" data-qr hidden><figcaption></figcaption></figure>
      </div>`;
  }
  function drawQr(r) {
    const fig = box.querySelector('[data-qr]');
    const q = qrTarget(r);
    if (!fig || !q || !window.OrcQr) return;
    try { fig.prepend(window.OrcQr.svg(q.url, q.text)); } catch { return; } // too long for a code: left out
    fig.querySelector('figcaption').textContent = q.text;
    fig.hidden = false;
  }
  function finish(r) {
    applyLook(r.shop);
    drawQr(r);
    box.querySelector('[data-action="print"]').addEventListener('click', () => window.print());
  }

  function draw(r) {
    if (r.kind === 'pickup') return drawPickup(r);
    const c = r.checkup;
    const tz = r.shop.timezone;
    const device = [c.brand, c.model].filter(Boolean).join(' ');
    const s = c.summary;
    const staff = !shareCode && !!r.parts_needed;
    document.title = `Checkup ${c.id} report`;
    box.innerHTML = `<div class="report-tools no-print">
        <p class="row"><button type="button" class="primary" data-action="print">Print or save as PDF</button>${backLink()}</p>
        <p class="hint">${staff ? 'The parts list below is for staff only. It is left out when you print.' : esc(shareHint(r))}</p>
      </div>
      ${staff ? '<div class="no-print" data-parts></div>' : ''}
      ${headHtml(r, `<span>Checkup ${esc(c.id)}</span>${c.ticket_ref ? `<br><span>Ticket ${esc(c.ticket_ref)}</span>` : ''}<br><span>${esc(when(c.completed_at, tz))}</span>`)}
      <h1>Device check at drop-off</h1>
      <table class="report-device"><tbody>
        <tr><th scope="row">Device</th><td>${esc(device)}</td></tr>
        ${c.imei_serial ? `<tr><th scope="row">IMEI or serial</th><td class="key">${esc(c.imei_serial)}</td></tr>` : ''}
        ${c.customer_name ? `<tr><th scope="row">Customer</th><td>${esc(c.customer_name)}${c.customer_phone ? `, ${esc(c.customer_phone)}` : ''}</td></tr>` : ''}
        <tr><th scope="row">Checked by</th><td>${esc(c.created_by)}, started ${esc(when(c.created_at, tz))}</td></tr>
        <tr><th scope="row">Checklist</th><td>${esc(c.template.name)}, version ${esc(c.template.version)}</td></tr>
      </tbody></table>
      <p class="msg report-summary">${esc(`${s.pass} pass, ${s.fail} fail, ${s.not_tested} not tested, ${s.not_supported} not possible on this phone${s.no_answer ? `, ${s.no_answer} with no answer` : ''}.`)}</p>
      <section class="report-section"><h2>Results</h2>${itemsHtml(c.items)}</section>
      ${conditionHtml(c)}
      ${cannotCheckHtml(r.cannot_check)}
      ${signatureHtml(r.signature, tz)}
      ${historyHtml(r.history, tz)}
      ${footHtml(r)}`;

    if (staff) {
      const parts = box.querySelector('[data-parts]');
      parts.innerHTML = window.OrcParts.partsNeededHtml(r.parts_needed);
      window.OrcParts.bind(parts, r.parts_needed);
    }
    if (r.signature) box.querySelector('[data-signature]').innerHTML = window.OrcSignature.strokesSvg(r.signature.strokes, `Signature of ${r.signature.signer_name}`);
    finish(r);
  }

  // ---- before and after report (pickup)
  const CHANGE = { same: 'No change', better: 'Better', flagged: 'Passed at drop-off, not now', changed: 'Changed' };
  const answerText = (a, unit) => {
    const value = a.value === null || a.value === undefined ? '' : `, ${a.value}${unit ? ` ${unit}` : ''}`;
    return `${a.outcome ? OUTCOME[a.outcome] || a.outcome : 'No answer'}${value}`;
  };
  const summaryLine = (s) => `${s.pass} pass, ${s.fail} fail, ${s.not_tested} not tested, ${s.not_supported} not possible on this phone${s.no_answer ? `, ${s.no_answer} with no answer` : ''}`;

  function compareHtml(cmp) {
    return `<table class="report-items report-compare">
      <thead><tr><th scope="col">Item</th><th scope="col">At drop-off</th><th scope="col">At pickup</th><th scope="col">Change</th></tr></thead>
      <tbody>${cmp.items.map((i) => {
        const notes = (a) => [a.note, a.source === 'device' ? (a.remote ? "customer's phone, at home before drop-off" : "customer's phone") : a.updated_by].filter(Boolean).map((n) => `<span class="report-note">${esc(n)}</span>`).join('');
        return `<tr class="is-${esc(i.change)}" data-item="${esc(i.key)}">
          <td>${esc(i.label)}${i.required ? '' : ' <small>(optional)</small>'}</td>
          <td data-label="At drop-off"><strong>${esc(answerText(i.intake, i.unit))}</strong>${notes(i.intake)}</td>
          <td data-label="At pickup"><strong>${esc(answerText(i.pickup, i.unit))}</strong>${notes(i.pickup)}</td>
          <td>${esc(CHANGE[i.change] || i.change)}${i.explanation ? `<span class="report-note explanation">Staff explanation${i.explanation.written_by ? ` by ${esc(i.explanation.written_by)}` : ''}: ${esc(i.explanation.text)}</span>` : ''}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
  }

  function drawPickup(r) {
    const a = r.intake.checkup;
    const b = r.pickup.checkup;
    const cmp = r.comparison;
    const tz = r.shop.timezone;
    const device = [b.brand, b.model].filter(Boolean).join(' ');
    const k = cmp.counts;
    document.title = `Checkup ${b.id} before and after report`;
    box.innerHTML = `<div class="report-tools no-print">
        <p class="row"><button type="button" class="primary" data-action="print">Print or save as PDF</button>${backLink()}</p>
        <p class="hint">${shareCode ? esc(shareHint(r)) : 'This report carries no parts links, so the whole page can go to the customer.'}</p>
      </div>
      ${headHtml(r, `<span>Drop-off checkup ${esc(a.id)}, pickup checkup ${esc(b.id)}</span>${b.ticket_ref ? `<br><span>Ticket ${esc(b.ticket_ref)}</span>` : ''}<br><span>${esc(when(b.completed_at, tz))}</span>`)}
      <h1>Device check before and after the repair</h1>
      <table class="report-device"><tbody>
        <tr><th scope="row">Device</th><td>${esc(device)}</td></tr>
        ${b.imei_serial ? `<tr><th scope="row">IMEI or serial</th><td class="key">${esc(b.imei_serial)}</td></tr>` : ''}
        ${b.customer_name ? `<tr><th scope="row">Customer</th><td>${esc(b.customer_name)}${b.customer_phone ? `, ${esc(b.customer_phone)}` : ''}</td></tr>` : ''}
        <tr><th scope="row">At drop-off</th><td>Checked by ${esc(a.created_by)}, completed ${esc(when(a.completed_at, tz))}</td></tr>
        <tr><th scope="row">At pickup</th><td>Checked by ${esc(b.created_by)}, completed ${esc(when(b.completed_at, tz))}</td></tr>
        <tr><th scope="row">Checklist</th><td>${esc(b.template.name)}, version ${esc(b.template.version)}</td></tr>
      </tbody></table>
      <p class="msg report-summary">${esc(`At drop-off: ${summaryLine(a.summary)}. At pickup: ${summaryLine(b.summary)}.`)}</p>
      <p class="msg report-summary ${k.flagged ? 'bad' : 'good'}" data-flagged>${esc(k.flagged
    ? `${k.flagged} ${k.flagged === 1 ? 'item' : 'items'} passed at drop-off and did not pass at pickup. The staff explanation is next to each one.`
    : 'Nothing that passed at drop-off fails at pickup.')}${k.better ? esc(` ${k.better} ${k.better === 1 ? 'item that failed at drop-off now passes' : 'items that failed at drop-off now pass'}.`) : ''}</p>
      <section class="report-section"><h2>Before and after</h2>${compareHtml(cmp)}</section>
      ${conditionHtml(a, 'Condition at drop-off')}
      ${conditionHtml(b, 'Condition at pickup')}
      ${cannotCheckHtml(r.cannot_check)}
      ${signatureHtml(r.intake.signature, tz, 'Customer signature at drop-off', 'signature-intake')}
      ${signatureHtml(r.pickup.signature, tz, 'Customer signature at pickup', 'signature-pickup')}
      ${historyHtml(r.intake.history, tz, 'History at drop-off')}
      ${historyHtml(r.pickup.history, tz, 'History at pickup')}
      ${footHtml(r)}`;

    for (const [slot, s] of [['signature-intake', r.intake.signature], ['signature-pickup', r.pickup.signature]]) {
      if (s) box.querySelector(`[data-${slot}]`).innerHTML = window.OrcSignature.strokesSvg(s.strokes, `Signature of ${s.signer_name}`);
    }
    finish(r);
  }

  // The line at the top of the customer's copy.
  function shareHint(r) {
    const until = r.share && r.share.expires_at ? ` This link works until ${when(r.share.expires_at, r.shop.timezone)}.` : '';
    return `Your copy of this report from ${r.shop.name || 'the shop'}. Keep it private: anyone with this link can read it.${until}`;
  }

  // The customer's copy behind a share link. Every failure reads the same.
  async function loadShared() {
    const fail = (m) => { box.innerHTML = `<h1>Checkup report</h1><p class="msg bad" role="alert">${esc(m)}</p>`; };
    try {
      const res = await fetch(`/api/r/${shareCode}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      const data = await res.json().catch(() => null);
      if (!res.ok) return fail((data && data.error) || 'This report link does not work. Ask the shop for a new link.');
      draw(data);
    } catch { fail('The shop\'s app did not answer. Try again in a moment.'); }
  }

  async function load() {
    if (shareCode) return loadShared();
    if (/^\/r\//.test(location.pathname)) { box.innerHTML = '<h1>Checkup report</h1><p class="msg bad" role="alert">This report link does not work. Ask the shop for a new link.</p>'; return; }
    const id = Number(new URLSearchParams(location.search).get('id'));
    if (!Number.isInteger(id) || id < 1) { box.innerHTML = '<h1>Checkup report</h1><p class="msg bad" role="alert">No checkup was given. Open the report from a checkup.</p>'; return; }
    try {
      const res = await fetch(`/api/checkups/${id}/report`);
      const data = await res.json().catch(() => null);
      if (res.status === 401) { box.innerHTML = '<h1>Checkup report</h1><p class="msg bad" role="alert">Sign in first.</p><p><a href="/">Open the app to sign in</a></p>'; return; }
      if (!res.ok) throw new Error((data && data.error) || 'The app did not answer. Try again.');
      draw(data);
    } catch (err) {
      box.innerHTML = `<h1>Checkup report</h1><p class="msg bad" role="alert">${esc(err.message)}</p><p><a href="/">Back to the app</a></p>`;
    }
  }

  window.OrcReport = { detailText, when, answerText, contrast, cannotCheckHtml };
  load();
})();
