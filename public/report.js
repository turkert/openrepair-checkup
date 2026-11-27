// The intake report page (/report.html?id=N), for signed in staff.
//
// It shows one completed checkup on one page: the shop, the device, every item with its
// answer, the damage outline and marks, the photos, the customer's signature with the
// record hash, and the history. Staff print it or save it as PDF for the customer.
//
// The parts needed panel (public/parts.js, placement parts-needed) is drawn for staff on
// screen only. public/report.css hides it when printed, so the customer's copy carries no
// supplier links. This file draws no other parts link. Talks only to this app's own address.
(() => {
  const box = document.getElementById('report');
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

  const sourceText = (i) => (i.source === 'device' ? "Customer's phone" : i.source === 'staff' ? (i.updated_by || 'Staff') : '');

  function itemsHtml(items) {
    return `<table class="report-items">
      <thead><tr><th>Item</th><th>Result</th><th>Notes</th><th>Checked by</th></tr></thead>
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

  function conditionHtml(c) {
    const P = window.OrcPhotos;
    const marks = c.damage_marks || [];
    const photos = c.photos || [];
    return `<section class="report-section report-condition">
      <h2>Condition</h2>
      <div class="report-condition-grid">
        <div class="outlines">${P.outlineSvg('front', marks, false)}${P.outlineSvg('back', marks, false)}</div>
        <ol class="marks">${marks.length ? marks.map((m) => `<li>${esc(P.kindLabel(m.kind))}, ${m.side === 'front' ? 'front' : 'back'}${m.note ? `: ${esc(m.note)}` : ''}</li>`).join('') : '<li class="none">No damage marked.</li>'}</ol>
      </div>
      ${photos.length ? `<ul class="photos report-photos">${photos.map((p) => `<li>
        <img src="/api/checkups/${esc(c.id)}/photos/${esc(p.id)}/image" alt="${esc(P.slotLabel(p.slot, c.items))}" width="${esc(p.width)}" height="${esc(p.height)}">
        <span>${esc(P.slotLabel(p.slot, c.items))}${p.source === 'device' ? ", from the customer's phone" : ''}</span>
      </li>`).join('')}</ul>` : '<p class="muted">No photos.</p>'}
    </section>`;
  }

  function signatureHtml(r) {
    const s = r.signature;
    if (!s) return `<section class="report-section report-signature"><h2>Customer signature</h2><p>Not signed yet.</p></section>`;
    return `<section class="report-section report-signature">
      <h2>Customer signature</h2>
      <div class="terms">${s.terms_text ? esc(s.terms_text) : '<span class="muted">No text was set.</span>'}</div>
      <div class="signature-box" data-signature></div>
      <p>Signed by <strong>${esc(s.signer_name)}</strong> on ${esc(when(s.signed_at, r.shop.timezone))}${s.signed_by ? `, handed over by ${esc(s.signed_by)}` : ''}.</p>
      <p class="report-hash">Record SHA-256: <span class="key">${esc(s.content_hash)}</span></p>
      <p class="msg ${s.intact ? 'good' : 'bad'}">${s.intact ? 'The record is unchanged since it was signed.' : 'Warning: the record no longer matches what was signed.'}</p>
    </section>`;
  }

  function historyHtml(r) {
    if (!r.history.length) return '';
    return `<section class="report-section"><h2>History</h2><ol class="history">${r.history.map((e) => `<li><strong>${esc(ACTION[e.action] || e.action)}</strong> <span class="muted">${esc(when(e.created_at, r.shop.timezone))}${e.actor ? `, ${esc(e.actor)}` : ''}</span>${e.detail ? `<p class="note-text">${esc(e.detail)}</p>` : ''}</li>`).join('')}</ol></section>`;
  }

  function draw(r) {
    const c = r.checkup;
    const tz = r.shop.timezone;
    const device = [c.brand, c.model].filter(Boolean).join(' ');
    const contact = [r.shop.address, r.shop.phone, r.shop.email].filter(Boolean);
    const s = c.summary;
    document.title = `Checkup ${c.id} report`;
    box.innerHTML = `<div class="report-tools no-print">
        <p class="row"><button type="button" class="primary" data-action="print">Print or save as PDF</button> <a class="plain-link" href="/">Back to the app</a></p>
        <p class="hint">The parts list below is for staff only. It is left out when you print.</p>
      </div>
      <div class="no-print" data-parts></div>
      <header class="report-head">
        <div><strong class="report-shop">${esc(r.shop.name)}</strong>${contact.length ? `<br><span>${contact.map(esc).join('<br>')}</span>` : ''}</div>
        <div class="report-meta"><span>Checkup ${esc(c.id)}</span>${c.ticket_ref ? `<br><span>Ticket ${esc(c.ticket_ref)}</span>` : ''}<br><span>${esc(when(c.completed_at, tz))}</span></div>
      </header>
      <h1>Device check at drop-off</h1>
      <table class="report-device"><tbody>
        <tr><th>Device</th><td>${esc(device)}</td></tr>
        ${c.imei_serial ? `<tr><th>IMEI or serial</th><td class="key">${esc(c.imei_serial)}</td></tr>` : ''}
        ${c.customer_name ? `<tr><th>Customer</th><td>${esc(c.customer_name)}${c.customer_phone ? `, ${esc(c.customer_phone)}` : ''}</td></tr>` : ''}
        <tr><th>Checked by</th><td>${esc(c.created_by)}, started ${esc(when(c.created_at, tz))}</td></tr>
        <tr><th>Checklist</th><td>${esc(c.template.name)}, version ${esc(c.template.version)}</td></tr>
      </tbody></table>
      <p class="msg report-summary">${esc(`${s.pass} pass, ${s.fail} fail, ${s.not_tested} not tested, ${s.not_supported} not possible on this phone${s.no_answer ? `, ${s.no_answer} with no answer` : ''}.`)}</p>
      <section class="report-section"><h2>Results</h2>${itemsHtml(c.items)}</section>
      ${conditionHtml(c)}
      ${signatureHtml(r)}
      ${historyHtml(r)}
      <p class="report-foot muted">Report made ${esc(when(r.generated_at, tz))} with OpenRepair Checkup. A browser cannot test everything; items marked "not possible on this phone" were not checked by this tool.</p>`;

    const parts = box.querySelector('[data-parts]');
    parts.innerHTML = window.OrcParts.partsNeededHtml(r.parts_needed);
    window.OrcParts.bind(parts, r.parts_needed);
    if (r.signature) box.querySelector('[data-signature]').innerHTML = window.OrcSignature.strokesSvg(r.signature.strokes, `Signature of ${r.signature.signer_name}`);
    box.querySelector('[data-action="print"]').addEventListener('click', () => window.print());
  }

  async function load() {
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

  window.OrcReport = { detailText, when };
  load();
})();
