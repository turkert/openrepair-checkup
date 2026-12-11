// The printable label (/label.html?id=N), for signed in staff. It goes on the device or its
// bag at the counter: shop name, checkup number, ticket, device, customer name, the last
// four characters of the IMEI or serial, the date and the results so far, and a QR code
// that opens the checkup on the staff screen (a staff sign in is needed).
//
// It carries no parts links and no customer phone number. The label size comes from Shop
// settings; public/label.css has one named page for each size. Talks only to this app's
// own address.
(() => {
  const box = document.getElementById('label-page');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SIZES = { '62x29mm': '62 by 29 mm', '57x32mm': '57 by 32 mm (2.25 by 1.25 inch)', '89x36mm': '89 by 36 mm', '60x40mm': '60 by 40 mm', '102x51mm': '102 by 51 mm (4 by 2 inch)' };

  function day(v, tz) {
    const s = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(v || '') ? `${v.replace(' ', 'T')}Z` : v;
    const d = new Date(s);
    if (!v || Number.isNaN(d.getTime())) return '';
    try { return d.toLocaleDateString(undefined, { timeZone: tz || undefined, dateStyle: 'medium' }); } catch { return d.toLocaleDateString(); }
  }

  function draw(l) {
    const c = l.checkup;
    const size = SIZES[l.size] ? l.size : '62x29mm';
    const device = [c.brand, c.model].filter(Boolean).join(' ');
    const s = c.summary;
    const results = c.status === 'completed' || s.pass || s.fail ? `${s.pass} pass, ${s.fail} fail` : 'Not tested yet';
    document.title = `Checkup ${c.id} label`;
    document.body.classList.add(`size-${size}`);
    box.innerHTML = `<div class="label-tools no-print">
        <p class="row"><button type="button" class="primary" data-action="print">Print the label</button> <a class="plain-link" href="/">Back to the app</a></p>
        <p class="hint">Label size ${esc(SIZES[size])}. Pick the same size in your printer's settings. You can change it in Shop settings.</p>
      </div>
      <article class="label" aria-label="Label for checkup ${esc(c.id)}">
        <div class="label-text">
          <strong class="label-shop">${esc(l.shop_name)}</strong>
          <span class="label-no">No. ${esc(c.id)}${c.stage === 'pickup' ? ' pickup' : ''}${c.ticket_ref ? `, ticket ${esc(c.ticket_ref)}` : ''}</span>
          <span>${esc(device)}${c.imei_last4 ? `, ends <span class="key">${esc(String(c.imei_last4).slice(-4))}</span>` : ''}</span>
          ${c.customer_name ? `<span>${esc(c.customer_name)}</span>` : ''}
          <span>${esc(day(c.created_at, l.timezone))}, ${esc(results)}</span>
        </div>
        <div class="label-qr" data-qr></div>
      </article>`;
    const q = box.querySelector('[data-qr]');
    if (l.show_qr !== false && l.record_url && window.OrcQr) {
      try { q.appendChild(window.OrcQr.svg(l.record_url, `QR code for checkup ${c.id}`)); } catch { q.remove(); }
    } else q.remove();
    box.querySelector('[data-action="print"]').addEventListener('click', () => window.print());
  }

  async function load() {
    const id = Number(new URLSearchParams(location.search).get('id'));
    const fail = (m, signIn) => { box.innerHTML = `<h1>Checkup label</h1><p class="msg bad" role="alert">${esc(m)}</p><p><a href="/">${signIn ? 'Open the app to sign in' : 'Back to the app'}</a></p>`; };
    if (!Number.isInteger(id) || id < 1) return fail('No checkup was given. Open the label from a checkup.');
    try {
      const res = await fetch(`/api/checkups/${id}/label`);
      const data = await res.json().catch(() => null);
      if (res.status === 401) return fail('Sign in first.', true);
      if (!res.ok) return fail((data && data.error) || 'The app did not answer. Try again.');
      draw(data);
    } catch { fail('The app did not answer. Try again.'); }
  }

  load();
})();
