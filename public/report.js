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
// Words: every word this file writes comes from the language files (public/i18n.js and
// public/locales/, keys report.* and mark.*), in the shop's Language for customers setting.
// The staff copy has a Report language box (not printed) to print in another language for
// one customer; nothing is stored. What the shop wrote stays as written: item names, notes,
// the terms text, the footer and the history notes. So do the measurements a phone test sent.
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
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = window.OrcI18n;
  const t = (key, vars) => (I ? I.t(key, vars) : key);
  const tn = (key, n, vars) => (I ? I.tn(key, n, vars) : key);
  // Words with values put in as HTML: the words and every value are escaped; the values
  // named in bold are wrapped in <strong>.
  function tHtml(key, vars, bold = []) {
    const keep = [];
    const holes = {};
    for (const [k, v] of Object.entries(vars)) { holes[k] = `\u0000${keep.length}\u0000`; keep.push(bold.includes(k) ? `<strong>${esc(v)}</strong>` : esc(v)); }
    return esc(t(key, holes)).replace(/\u0000(\d+)\u0000/g, (m, i) => keep[Number(i)]);
  }
  const has = (key) => t(key) !== key;
  const backLink = () => (shareCode ? '' : ` <a class="plain-link" href="/">${esc(t('report.back'))}</a>`);
  const noPhotos = () => t(shareCode ? 'report.no_photos_link' : 'report.no_photos');
  const OUTCOMES = ['pass', 'fail', 'not_tested', 'not_supported'];
  // The shop's own words for pass and fail on an item are shown as written, never translated.
  const ownWord = (o, i) => (i && i.pass_word && i.fail_word && (o === 'pass' || o === 'fail') ? i[`${o}_word`] : '');
  const outcomeText = (o, i) => (o ? (ownWord(o, i) || (OUTCOMES.includes(o) ? t(`report.outcome.${o}`) : o)) : t('report.no_answer'));
  const ACTIONS = ['completed', 'reopened', 'signed', 'note'];
  const actionText = (a) => (ACTIONS.includes(a) ? t(`report.action.${a}`) : a);

  // The language of this page: the shop's setting, or the browser's language for "auto".
  let lang = 'en';
  let last = null;
  function chooseLanguage(r, code) {
    if (!I) return;
    const asked = typeof navigator !== 'undefined' && navigator ? navigator.languages || [navigator.language] : [];
    lang = I.use(code || I.pick(r.shop && r.shop.language, asked));
    if (document.documentElement) document.documentElement.lang = lang;
  }
  // The staff copy only: pick another language for this one print. Not printed, not stored.
  function languageBox() {
    if (shareCode || !I || I.languages().length < 2) return '';
    return ` <label class="report-language">${esc(t('report.language'))} <select data-action="language">${I.languages().map((c) => `<option value="${esc(c)}"${c === lang ? ' selected' : ''}>${esc(I.name(c))}</option>`).join('')}</select></label>`;
  }

  // Damage marks and photo names in this page's language.
  const markText = (m) => {
    const P = window.OrcPhotos;
    const vars = { kind: has(`mark.kind.${m.kind}`) ? t(`mark.kind.${m.kind}`) : P.kindLabel(m.kind), side: t(m.side === 'front' ? 'mark.side.front' : 'mark.side.back'), area: t(`mark.area.${P.areaKey(m).replace('-', '_')}`) };
    return m.note ? t('report.mark_note', { ...vars, note: m.note }) : t('report.mark', vars);
  };
  function slotText(slot, items) {
    const own = window.OrcPhotos.SLOTS.find((x) => x[0] === slot);
    if (own) return t(`report.slot.${own[0]}`);
    const key = String(slot).replace(/^test:/, '');
    const item = (items || []).find((i) => i.key === key);
    return t('report.from_phone', { label: item ? item.label : t('report.camera_test') });
  }
  const removed = () => window.OrcPhotos.removedBox(t('report.photo_removed'), t('report.photo_removed_label'));

  // Times come as ISO text or as SQLite's "YYYY-MM-DD HH:MM:SS" in UTC. Shown in the shop's
  // time zone.
  function when(v, tz) {
    if (!v) return '';
    const s = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(v) ? `${v.replace(' ', 'T')}Z` : v;
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return String(v);
    try { return d.toLocaleString(lang, { timeZone: tz || undefined, dateStyle: 'medium', timeStyle: 'short' }); } catch { return d.toLocaleString(); }
  }

  // A short line from what a phone test measured: plain numbers, text and yes or no only.
  function detailText(detail) {
    if (!detail || typeof detail !== 'object') return '';
    const parts = [];
    for (const [k, v] of Object.entries(detail)) {
      if (parts.length >= 6) break;
      let shown;
      if (typeof v === 'number' || typeof v === 'string') shown = String(v).slice(0, 60);
      else if (typeof v === 'boolean') shown = t(v ? 'report.yes' : 'report.no');
      else if (Array.isArray(v)) shown = t('report.listed', { n: v.length });
      else continue;
      parts.push(`${k.replace(/_/g, ' ')}: ${shown}`);
    }
    return parts.join(', ');
  }

  const sourceText = (i) => (i.source === 'device' ? t(i.remote ? 'report.source_remote' : 'report.source_device') : i.source === 'staff' ? (i.updated_by || t('report.source_staff')) : '');
  const optional = (i) => (i.required ? '' : ` <small>${esc(t('report.optional'))}</small>`);

  function itemsHtml(items) {
    return `<table class="report-items">
      <thead><tr><th scope="col">${esc(t('report.col_item'))}</th><th scope="col">${esc(t('report.col_result'))}</th><th scope="col">${esc(t('report.col_notes'))}</th><th scope="col">${esc(t('report.col_by'))}</th></tr></thead>
      <tbody>${items.map((i) => {
        const value = i.value === null || i.value === undefined ? '' : `${i.value}${i.unit ? ` ${i.unit}` : ''}`;
        const notes = [value, i.note, detailText(i.detail)].filter(Boolean);
        return `<tr class="${i.outcome ? `is-${esc(i.outcome)}` : 'is-none'}" data-item="${esc(i.key)}">
          <td>${esc(i.label)}${optional(i)}</td>
          <td><strong>${esc(outcomeText(i.outcome, i))}</strong></td>
          <td>${notes.map((n) => `<span class="report-note">${esc(n)}</span>`).join('')}</td>
          <td>${esc(sourceText(i))}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
  }

  function outline(side, marks) {
    const n = marks.filter((m) => m.side === side).length;
    return window.OrcPhotos.outlineSvg(side, marks, false, { caption: t(`mark.side_title.${side}`), label: tn(`report.outline_${side}`, n) });
  }

  function conditionHtml(c, title = t('report.condition')) {
    const marks = c.damage_marks || [];
    const photos = c.photos || [];
    return `<section class="report-section report-condition">
      <h2>${esc(title)}</h2>
      <div class="report-condition-grid">
        <div class="outlines">${outline('front', marks)}${outline('back', marks)}</div>
        <ol class="marks">${marks.length ? marks.map((m) => `<li>${esc(markText(m))}</li>`).join('') : `<li class="none">${esc(t('report.no_damage'))}</li>`}</ol>
      </div>
      ${photos.length ? `<ul class="photos report-photos">${photos.map((p) => `<li>
        ${p.purged ? removed() : `<img src="${esc(photoSrc(c, p))}" alt="${esc(slotText(p.slot, c.items))}" width="${esc(p.width)}" height="${esc(p.height)}">`}
        <span>${esc(p.source === 'device' && !/^test:/.test(String(p.slot)) ? t('report.from_phone', { label: slotText(p.slot, c.items) }) : slotText(p.slot, c.items))}</span>
      </li>`).join('')}</ul>` : `<p class="muted">${esc(noPhotos())}</p>`}
    </section>`;
  }

  // ---- what this check cannot prove: printed on every copy, so a dispute starts from the
  // same honest list. The data comes from src/cannot-check.js and carries no links.
  function cannotCheckHtml(cc) {
    if (!cc) return '';
    const list = (g) => esc(g.more ? t('report.limits_list_more', { list: g.labels.join(', '), n: g.more }) : t('report.limits_list', { list: g.labels.join(', ') }));
    // Each fixed line in this page's language by its id; the English text when a line has none.
    const never = (cc.never || []).map((text, i) => {
      const id = cc.never_ids && cc.never_ids[i];
      return id && has(`report.never.${id}`) ? t(`report.never.${id}`) : text;
    });
    return `<section class="report-section report-limits" aria-labelledby="limits-title">
      <h2 id="limits-title">${esc(t('report.limits_title'))}</h2>
      ${cc.by_hand && cc.by_hand.labels.length ? `<p data-limits="by-hand"><strong>${esc(t('report.limits_by_hand'))}</strong> ${list(cc.by_hand)}</p>` : ''}
      ${cc.not_checked && cc.not_checked.labels.length ? `<p data-limits="not-checked"><strong>${esc(t('report.limits_not_checked'))}</strong> ${list(cc.not_checked)}</p>` : ''}
      <p><strong>${esc(t('report.limits_never'))}</strong></p>
      <ul data-limits="never">${never.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
    </section>`;
  }

  function signatureHtml(s, tz, title = t('report.signature'), slot = 'signature') {
    if (!s) return `<section class="report-section report-signature"><h2>${esc(title)}</h2><p>${esc(t('report.not_signed'))}</p></section>`;
    return `<section class="report-section report-signature">
      <h2>${esc(title)}</h2>
      <div class="terms">${s.terms_text ? esc(s.terms_text) : `<span class="muted">${esc(t('report.no_terms'))}</span>`}</div>
      <div class="signature-box" data-${slot}></div>
      <p>${s.signed_by
    ? tHtml('report.signed_by_staff', { name: s.signer_name, when: when(s.signed_at, tz), staff: s.signed_by }, ['name'])
    : tHtml('report.signed_by', { name: s.signer_name, when: when(s.signed_at, tz) }, ['name'])}</p>
      <p class="report-hash">${esc(t('report.hash'))} <span class="key">${esc(s.content_hash)}</span></p>
      <p class="msg ${s.intact ? 'good' : 'bad'}">${esc(t(s.intact ? 'report.intact' : 'report.not_intact'))}</p>
    </section>`;
  }

  function historyHtml(history, tz, title = t('report.history')) {
    if (!history.length) return '';
    return `<section class="report-section"><h2>${esc(title)}</h2><ol class="history">${history.map((e) => `<li><strong>${esc(actionText(e.action))}</strong> <span class="muted">${esc(when(e.created_at, tz))}${e.actor ? `, ${esc(e.actor)}` : ''}</span>${e.detail ? `<p class="note-text">${esc(e.detail)}</p>` : ''}</li>`).join('')}</ol></section>`;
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
    if (shareCode) return { url: `${location.origin}/r/${shareCode}`, text: t('report.qr_share') };
    return r.record_url ? { url: r.record_url, text: t('report.qr_staff') } : null;
  }
  function footHtml(r) {
    const tz = r.shop.timezone;
    return `${r.shop.footer ? `<p class="report-terms">${esc(r.shop.footer)}</p>` : ''}
      <div class="report-end">
        <p class="report-foot muted">${esc(t('report.made', { when: when(r.generated_at, tz), box: t('report.limits_title') }))}</p>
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
    const pickLang = box.querySelector('[data-action="language"]');
    if (pickLang) {
      pickLang.addEventListener('change', () => {
        chooseLanguage(last, pickLang.value);
        draw(last);
        const again = box.querySelector('[data-action="language"]');
        if (again && again.focus) again.focus(); // keep keyboard users on the box after the redraw
      });
    }
  }
  const tools = (hint) => `<div class="report-tools no-print">
        <p class="row"><button type="button" class="primary" data-action="print">${esc(t('report.print'))}</button>${backLink()}${languageBox()}</p>
        <p class="hint">${esc(hint)}</p>
      </div>`;
  const summaryLine = (s) => (s.no_answer ? t('report.summary_with_none', s) : t('report.summary', s));
  const signedBy = (name) => t('report.signature_of', { name });

  function draw(r) {
    if (last !== r) { last = r; chooseLanguage(r); }
    if (r.kind === 'pickup') return drawPickup(r);
    const c = r.checkup;
    const tz = r.shop.timezone;
    const device = [c.brand, c.model].filter(Boolean).join(' ');
    const s = c.summary;
    const staff = !shareCode && !!r.parts_needed;
    document.title = t('report.title_intake', { id: c.id });
    box.innerHTML = `${tools(staff ? t('report.parts_hint') : shareHint(r))}
      ${staff ? '<div class="no-print" data-parts></div>' : ''}
      ${headHtml(r, `<span>${esc(t('report.checkup_no', { id: c.id }))}</span>${c.ticket_ref ? `<br><span>${esc(t('report.ticket', { ref: c.ticket_ref }))}</span>` : ''}<br><span>${esc(when(c.completed_at, tz))}</span>`)}
      <h1>${esc(t('report.h1_intake'))}</h1>
      <table class="report-device"><tbody>
        <tr><th scope="row">${esc(t('report.device'))}</th><td>${esc(device)}</td></tr>
        ${c.imei_serial ? `<tr><th scope="row">${esc(t('report.imei'))}</th><td class="key">${esc(c.imei_serial)}</td></tr>` : ''}
        ${c.customer_name ? `<tr><th scope="row">${esc(t('report.customer'))}</th><td>${esc(c.customer_name)}${c.customer_phone ? `, ${esc(c.customer_phone)}` : ''}</td></tr>` : ''}
        <tr><th scope="row">${esc(t('report.col_by'))}</th><td>${esc(t('report.started', { name: c.created_by, when: when(c.created_at, tz) }))}</td></tr>
        <tr><th scope="row">${esc(t('report.checklist'))}</th><td>${esc(t('report.checklist_value', { name: c.template.name, version: c.template.version }))}</td></tr>
      </tbody></table>
      <p class="msg report-summary">${esc(t('report.sentence', { text: summaryLine(s) }))}</p>
      <section class="report-section"><h2>${esc(t('report.results'))}</h2>${itemsHtml(c.items)}</section>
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
    if (r.signature) box.querySelector('[data-signature]').innerHTML = window.OrcSignature.strokesSvg(r.signature.strokes, signedBy(r.signature.signer_name));
    finish(r);
  }

  // ---- before and after report (pickup)
  const CHANGES = ['same', 'better', 'flagged', 'changed'];
  const changeText = (c) => (CHANGES.includes(c) ? t(`report.change.${c}`) : c);
  const answerText = (a, unit) => {
    const value = a.value === null || a.value === undefined ? '' : `, ${a.value}${unit ? ` ${unit}` : ''}`;
    return `${outcomeText(a.outcome, a)}${value}`;
  };

  function compareHtml(cmp) {
    return `<table class="report-items report-compare">
      <thead><tr><th scope="col">${esc(t('report.col_item'))}</th><th scope="col">${esc(t('report.at_dropoff'))}</th><th scope="col">${esc(t('report.at_pickup'))}</th><th scope="col">${esc(t('report.col_change'))}</th></tr></thead>
      <tbody>${cmp.items.map((i) => {
        const notes = (a) => [a.note, a.source === 'device' ? t(a.remote ? 'report.note_remote' : 'report.note_device') : a.updated_by].filter(Boolean).map((n) => `<span class="report-note">${esc(n)}</span>`).join('');
        const expl = i.explanation && (i.explanation.written_by
          ? t('report.explanation_by', { name: i.explanation.written_by, text: i.explanation.text })
          : t('report.explanation', { text: i.explanation.text }));
        return `<tr class="is-${esc(i.change)}" data-item="${esc(i.key)}">
          <td>${esc(i.label)}${optional(i)}</td>
          <td data-label="${esc(t('report.at_dropoff'))}"><strong>${esc(answerText(i.intake, i.unit))}</strong>${notes(i.intake)}</td>
          <td data-label="${esc(t('report.at_pickup'))}"><strong>${esc(answerText(i.pickup, i.unit))}</strong>${notes(i.pickup)}</td>
          <td>${esc(changeText(i.change))}${expl ? `<span class="report-note explanation">${esc(expl)}</span>` : ''}</td>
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
    document.title = t('report.title_pickup', { id: b.id });
    box.innerHTML = `${tools(shareCode ? shareHint(r) : t('report.pickup_hint'))}
      ${headHtml(r, `<span>${esc(t('report.pair', { a: a.id, b: b.id }))}</span>${b.ticket_ref ? `<br><span>${esc(t('report.ticket', { ref: b.ticket_ref }))}</span>` : ''}<br><span>${esc(when(b.completed_at, tz))}</span>`)}
      <h1>${esc(t('report.h1_pickup'))}</h1>
      <table class="report-device"><tbody>
        <tr><th scope="row">${esc(t('report.device'))}</th><td>${esc(device)}</td></tr>
        ${b.imei_serial ? `<tr><th scope="row">${esc(t('report.imei'))}</th><td class="key">${esc(b.imei_serial)}</td></tr>` : ''}
        ${b.customer_name ? `<tr><th scope="row">${esc(t('report.customer'))}</th><td>${esc(b.customer_name)}${b.customer_phone ? `, ${esc(b.customer_phone)}` : ''}</td></tr>` : ''}
        <tr><th scope="row">${esc(t('report.at_dropoff'))}</th><td>${esc(t('report.completed', { name: a.created_by, when: when(a.completed_at, tz) }))}</td></tr>
        <tr><th scope="row">${esc(t('report.at_pickup'))}</th><td>${esc(t('report.completed', { name: b.created_by, when: when(b.completed_at, tz) }))}</td></tr>
        <tr><th scope="row">${esc(t('report.checklist'))}</th><td>${esc(t('report.checklist_value', { name: b.template.name, version: b.template.version }))}</td></tr>
      </tbody></table>
      <p class="msg report-summary">${esc(t('report.both', { a: summaryLine(a.summary), b: summaryLine(b.summary) }))}</p>
      <p class="msg report-summary ${k.flagged ? 'bad' : 'good'}" data-flagged>${esc(k.flagged ? tn('report.flagged', k.flagged) : t('report.no_flagged'))}${k.better ? esc(` ${tn('report.better', k.better)}`) : ''}</p>
      <section class="report-section"><h2>${esc(t('report.before_after'))}</h2>${compareHtml(cmp)}</section>
      ${conditionHtml(a, t('report.condition_dropoff'))}
      ${conditionHtml(b, t('report.condition_pickup'))}
      ${cannotCheckHtml(r.cannot_check)}
      ${signatureHtml(r.intake.signature, tz, t('report.signature_dropoff'), 'signature-intake')}
      ${signatureHtml(r.pickup.signature, tz, t('report.signature_pickup'), 'signature-pickup')}
      ${historyHtml(r.intake.history, tz, t('report.history_dropoff'))}
      ${historyHtml(r.pickup.history, tz, t('report.history_pickup'))}
      ${footHtml(r)}`;

    for (const [slot, s] of [['signature-intake', r.intake.signature], ['signature-pickup', r.pickup.signature]]) {
      if (s) box.querySelector(`[data-${slot}]`).innerHTML = window.OrcSignature.strokesSvg(s.strokes, signedBy(s.signer_name));
    }
    finish(r);
  }

  // The line at the top of the customer's copy.
  function shareHint(r) {
    const until = r.share && r.share.expires_at ? ` ${t('report.share_until', { when: when(r.share.expires_at, r.shop.timezone) })}` : '';
    return `${t('report.share_hint', { shop: r.shop.name || t('report.the_shop') })}${until}`;
  }

  // The customer's copy behind a share link. Every failure reads the same.
  async function loadShared() {
    const fail = (m) => { box.innerHTML = `<h1>${esc(t('report.heading'))}</h1><p class="msg bad" role="alert">${esc(m)}</p>`; };
    try {
      const res = await fetch(`/api/r/${shareCode}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      const data = await res.json().catch(() => null);
      if (!res.ok) return fail((data && data.error) || t('report.link_broken'));
      draw(data);
    } catch { fail(t('report.no_reply')); }
  }

  async function load() {
    if (shareCode) return loadShared();
    if (/^\/r\//.test(location.pathname)) { box.innerHTML = `<h1>${esc(t('report.heading'))}</h1><p class="msg bad" role="alert">${esc(t('report.link_broken'))}</p>`; return; }
    const id = Number(new URLSearchParams(location.search).get('id'));
    if (!Number.isInteger(id) || id < 1) { box.innerHTML = `<h1>${esc(t('report.heading'))}</h1><p class="msg bad" role="alert">${esc(t('report.no_id'))}</p>`; return; }
    try {
      const res = await fetch(`/api/checkups/${id}/report`);
      const data = await res.json().catch(() => null);
      if (res.status === 401) { box.innerHTML = `<h1>${esc(t('report.heading'))}</h1><p class="msg bad" role="alert">${esc(t('report.sign_in'))}</p><p><a href="/">${esc(t('report.open_app'))}</a></p>`; return; }
      if (!res.ok) throw new Error((data && data.error) || t('report.no_reply_staff'));
      draw(data);
    } catch (err) {
      box.innerHTML = `<h1>${esc(t('report.heading'))}</h1><p class="msg bad" role="alert">${esc(err.message)}</p><p><a href="/">${esc(t('report.back'))}</a></p>`;
    }
  }

  window.OrcReport = { detailText, when, answerText, contrast, cannotCheckHtml };
  load();
})();
