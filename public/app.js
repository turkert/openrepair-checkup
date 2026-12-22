// The staff web app: first run setup, sign in, checkups, templates, shop settings, staff
// accounts, API keys, export and webhooks.
// Plain JavaScript with no build step. It talks only to this app's own address.
(() => {
  const root = document.getElementById('app');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { status: null, user: null, page: 'home', notice: null };
  const rank = { tech: 1, manager: 2, admin: 3 };
  const can = (role) => state.user && rank[state.user.role] >= rank[role];
  // Words for the staff app come from public/locales/ (keys staff.*, nav.*, role.* and the
  // page keys), in the language the shop picks under Language for staff. Without the
  // language files a word shows as its key. Server messages and the pages not moved yet
  // are still English.
  const t = (key, vars) => (window.OrcI18n ? window.OrcI18n.t(key, vars) : key);
  const roleName = (role) => (rank[role] ? t(`role.${role}`) : role);
  function useStaffLanguage() {
    if (!window.OrcI18n || !state.status) return;
    const code = window.OrcI18n.use(window.OrcI18n.pick(state.status.staff_language, navigator.languages || [navigator.language]));
    document.documentElement.lang = code;
  }

  async function api(method, path, body) {
    const res = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (!res.ok) {
      if (res.status === 401 && state.user) { state.user = null; render(); }
      throw new Error((data && data.error) || t('staff.no_answer'));
    }
    return data;
  }

  const formData = (form) => Object.fromEntries(new FormData(form));
  const notice = (text, kind = 'good') => { state.notice = { text, kind }; };
  const noticeHtml = () => {
    const n = state.notice; state.notice = null;
    return n ? `<p class="msg ${n.kind === 'bad' ? 'bad' : 'good'}" role="${n.kind === 'bad' ? 'alert' : 'status'}">${esc(n.text)}</p>` : '';
  };
  // Runs a form's action and shows a plain message if it fails.
  function onSubmit(selector, fn) {
    const form = root.querySelector(selector);
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try { await fn(formData(form), form); } catch (err) { notice(err.message, 'bad'); render(); }
      btn.disabled = false;
    });
  }

  // ---- signed out
  function setupView() {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    root.innerHTML = `<main>
      <h1>${esc(t('setup.title'))}</h1>
      <p>${esc(t('setup.intro'))}</p>
      ${noticeHtml()}
      <form id="setup" autocomplete="on">
        <label>${esc(t('setup.shop_name'))} <input name="shop_name" required maxlength="100" autocomplete="organization"></label>
        <label>${esc(t('setup.your_name'))} <input name="name" required maxlength="100" autocomplete="name"></label>
        <label>${esc(t('staff.email'))} <input name="email" type="email" required autocomplete="username"></label>
        <label>${esc(t('staff.password'))} <small>${esc(t('staff.password_hint'))}</small><input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
        ${state.status.setup_code_required ? `<label>${esc(t('setup.code'))} <small>${esc(t('setup.code_hint', { name: 'SETUP_CODE' }))}</small><input name="setup_code" required autocomplete="off"></label>` : ''}
        <input type="hidden" name="timezone" value="${esc(zone)}">
        <button type="submit">${esc(t('setup.create'))}</button>
      </form>
    </main>`;
    onSubmit('#setup', async (data) => {
      state.user = await api('POST', '/setup', data);
      state.status = await api('GET', '/status');
      notice(t('setup.done'));
      render();
    });
  }

  function loginView() {
    root.innerHTML = `<main>
      <h1>${esc(state.status.shop_name)}</h1>
      <p class="muted">OpenRepair Checkup</p>
      ${noticeHtml()}
      <form id="login" autocomplete="on">
        <label>${esc(t('staff.email'))} <input name="email" type="email" required autocomplete="username"></label>
        <label>${esc(t('staff.password'))} <input name="password" type="password" required autocomplete="current-password"></label>
        <button type="submit">${esc(t('login.sign_in'))}</button>
      </form>
    </main>`;
    onSubmit('#login', async (data) => { state.user = await api('POST', '/login', data); state.page = checkupId ? 'checkups' : 'home'; render(); });
  }

  // ---- signed in
  const PAGES = [['home', 'Home', 'tech'], ['checkups', 'Checkups', 'tech'], ['reports', 'Reports', 'manager'], ['templates', 'Templates', 'tech'], ['settings', 'Shop settings', 'tech'], ['staff', 'Staff', 'manager'], ['export', 'Export', 'manager'], ['keys', 'API keys', 'admin'], ['webhooks', 'Webhooks', 'admin'], ['pos', 'OpenRepairPOS', 'admin'], ['account', 'My account', 'tech']];

  // A wide table scrolls sideways on a phone. One with no button in it gets a tab stop, so
  // it can be scrolled from the keyboard too.
  function scrollTables() {
    for (const w of root.querySelectorAll('.table-wrap')) {
      if (w.querySelector('a, button, input, select')) continue;
      const title = [...root.querySelectorAll('main h1, main h2')].filter((el) => el.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
      w.tabIndex = 0;
      w.setAttribute('role', 'group');
      w.setAttribute('aria-label', title ? title.textContent : t(`nav.${state.page}`));
    }
  }

  function shell(inner) {
    root.innerHTML = `<a class="skip" href="#main">${esc(t('staff.skip'))}</a><header class="top"><strong>${esc(state.status.shop_name)}</strong><span>${esc(state.user.name)} (${esc(roleName(state.user.role))}) <button type="button" class="plain" id="signout">${esc(t('staff.sign_out'))}</button></span></header>
      <nav aria-label="${esc(t('staff.sections'))}">${PAGES.filter(([, , role]) => can(role)).map(([id]) => `<button type="button" data-page="${id}"${state.page === id ? ' aria-current="page"' : ''}>${esc(t(`nav.${id}`))}</button>`).join('')}</nav>
      <main id="main" tabindex="-1">${noticeHtml()}${inner}</main>`;
    scrollTables();
    if (state.focusMain) {
      // After a change of section, start keyboard and screen reader users at its heading.
      state.focusMain = false;
      const h = root.querySelector('main h1');
      if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
    }
    root.querySelector('#signout').addEventListener('click', async () => { try { await api('POST', '/logout', {}); } catch { /* signed out anyway */ } state.user = null; render(); });
    for (const b of root.querySelectorAll('nav button')) b.addEventListener('click', () => { state.page = b.dataset.page; state.focusMain = true; render(); });
  }

  async function homeView() {
    let health = t('home.health_no_answer');
    try {
      const h = await (await fetch('/health')).json();
      const bad = Object.entries(h.checks).filter(([, v]) => v !== 'ok').map(([k, v]) => `${k}: ${v}`);
      health = h.ok ? t('home.health_ok', { version: h.version }) : t('home.health_bad', { problems: bad.join(', ') });
    } catch { /* keep the failure text */ }
    const lines = ['home.today', 'home.share', 'home.manager', 'home.admin_links', 'home.admin_mcp'];
    shell(`<h1>${esc(t('nav.home'))}</h1>
      <p id="health" role="status">${esc(health)}</p>
      ${lines.map((k) => `<p>${esc(t(k))}</p>`).join('\n      ')}
      <p><button type="button" class="primary" data-action="go-checkups">${esc(t('home.go_checkups'))}</button></p>`);
    root.querySelector('[data-action="go-checkups"]').addEventListener('click', () => { state.page = 'checkups'; render(); });
  }

  async function settingsView() {
    const s = await api('GET', '/settings');
    const off = can('admin') ? '' : ' disabled';
    shell(`<h1>Shop settings</h1>
      ${can('admin') ? '' : '<p class="hint">Only an admin can change these.</p>'}
      <form id="settings">
        <label>Shop name <input name="shop_name" maxlength="100" value="${esc(s.shop_name)}"${off}></label>
        <label>Phone <input name="shop_phone" maxlength="40" value="${esc(s.shop_phone)}"${off}></label>
        <label>Email <input name="shop_email" type="email" value="${esc(s.shop_email)}"${off}></label>
        <label>Address <input name="shop_address" maxlength="300" value="${esc(s.shop_address)}"${off}></label>
        <label>Time zone <small>For example America/Chicago or Europe/London.</small><input name="timezone" value="${esc(s.timezone)}"${off}></label>
        <label>Public address <small>The address your customers reach this app at. It is used for QR codes and report links.</small><input name="public_url" value="${esc(s.public_url)}"${off}></label>
        <label>Text above the signature <textarea name="terms_text" maxlength="5000"${off}>${esc(s.terms_text)}</textarea></label>
        <label>Language for customers <small>The words on the phone test pages. Test names and help text are your own template words, so write them in the same language. Automatic follows the language of the customer's phone, and English when we do not have it.</small><select name="customer_language"${off}>${CUSTOMER_LANGUAGES.map(([v, w]) => `<option value="${v}"${s.customer_language === v ? ' selected' : ''}>${w}</option>`).join('')}</select></label>
        <label>${esc(t('settings.staff_language'))} <small>${esc(t('settings.staff_language_hint'))}</small><select name="staff_language"${off}>${STAFF_LANGUAGES.map((v) => `<option value="${v}"${s.staff_language === v ? ' selected' : ''}>${esc(t(`settings.staff_language.${v}`))}</option>`).join('')}</select></label>
        <label>Keep photos for <small>Months. 0 keeps them until you delete them.</small><input name="photo_retention_months" type="number" min="0" max="120" step="1" value="${esc(s.photo_retention_months)}"${off}></label>
        <h2>Reports and labels</h2>
        <p class="hint">Your logo, colour and footer appear on the intake report, the before and after report and the customer's copy behind a share link.</p>
        <label class="choice"><input type="checkbox" name="use_accent"${s.report_accent ? ' checked' : ''}${off}> Use an accent colour for headings and the line under the shop name</label>
        <label>Accent colour <input name="accent_value" type="color" value="${esc(s.report_accent || '#1a6bcc')}"${off}><small>Headings use it only when it is dark enough to read on white. A lighter colour still draws the line.</small></label>
        <label>Footer text <small>Printed at the end of every report, for example your warranty terms. Up to 1,000 characters.</small><textarea name="report_footer" maxlength="1000"${off}>${esc(s.report_footer)}</textarea></label>
        <label class="choice"><input type="checkbox" name="report_qr"${s.report_qr !== false ? ' checked' : ''}${off}> Print a QR code on reports and labels. On your copy and the label it opens the checkup here, after a staff sign in. On the customer's copy it opens their share link.</label>
        <label>Label size <small>For the label you stick on the device or its bag.</small><select name="label_size"${off}>${LABEL_SIZES.map(([v, t]) => `<option value="${v}"${s.label_size === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        ${can('admin') ? '<button type="submit">Save</button>' : ''}
      </form>
      <h2>Logo</h2>
      <div id="logo"><p class="hint">Loading...</p></div>`);
    onSubmit('#settings', async (data, form) => {
      data.photo_retention_months = Number(data.photo_retention_months);
      data.report_accent = form.querySelector('[name="use_accent"]').checked ? data.accent_value : '';
      data.report_qr = form.querySelector('[name="report_qr"]').checked;
      delete data.use_accent; delete data.accent_value;
      const saved = await api('PUT', '/settings', data);
      state.status.shop_name = saved.shop_name;
      state.status.staff_language = saved.staff_language;
      useStaffLanguage();
      notice('Saved.');
      render();
    });
    drawLogo();
  }

  // The shop's logo for reports. PNG or JPEG; a large picture is made smaller here first.
  const LABEL_SIZES = [['62x29mm', '62 by 29 mm (Brother 62 mm tape)'], ['57x32mm', '57 by 32 mm (2.25 by 1.25 inch)'], ['89x36mm', '89 by 36 mm (large address label)'], ['60x40mm', '60 by 40 mm (thermal label)'], ['102x51mm', '102 by 51 mm (4 by 2 inch thermal label)']];
  // Language for staff: every language we have, plus auto (each browser's own language).
  const STAFF_LANGUAGES = ['en', 'tr', 'auto'];
  const CUSTOMER_LANGUAGES = [['en', 'English'], ['tr', 'Turkish (Türkçe)'], ['auto', 'Automatic (the customer\'s phone language)']];
  const LOGO_MAX = 150000;
  async function logoBlob(file) {
    if (['image/png', 'image/jpeg'].includes(file.type) && file.size <= LOGO_MAX) return file;
    const img = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture this browser can read. Use a PNG or JPEG.'); });
    const scale = Math.min(1, 800 / img.width, 400 / img.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = (type, q) => new Promise((resolve) => canvas.toBlob(resolve, type, q));
    let out = await blob('image/png');
    if (out && out.size <= LOGO_MAX) return out;
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    out = await blob('image/jpeg', 0.85);
    if (!out || out.size > LOGO_MAX) throw new Error('That logo is still too large after making it smaller. Try a simpler picture.');
    return out;
  }
  async function drawLogo() {
    const box = root.querySelector('#logo');
    if (!box) return;
    let l;
    try { l = await api('GET', '/settings/logo'); } catch (err) { box.innerHTML = `<p class="msg bad">${esc(err.message)}</p>`; return; }
    box.innerHTML = `${l.logo ? `<p><img class="logo-preview" src="${esc(l.logo)}" alt="Your logo" width="${esc(l.width)}" height="${esc(l.height)}"></p><p class="hint">${esc(l.width)} by ${esc(l.height)} pixels${l.updated_by ? `, set by ${esc(l.updated_by)}` : ''}.</p>` : '<p>No logo yet. The reports show the shop name only.</p>'}
      ${can('admin') ? `<label>Choose a logo <small>PNG or JPEG. Pictures over 150 KB are made smaller first. Its hidden details (like the camera or place) are removed when it is saved.</small><input type="file" accept="image/png,image/jpeg" data-logo-file></label>
      <p class="row">${l.logo ? '<button type="button" class="plain" data-action="remove-logo">Remove the logo</button>' : ''}</p>
      <p class="msg" role="status" data-logo-status></p>` : ''}`;
    const input = box.querySelector('[data-logo-file]');
    const status = box.querySelector('[data-logo-status]');
    if (input) input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      status.textContent = 'Saving...'; status.classList.remove('bad');
      try {
        const body = await logoBlob(file);
        const res = await fetch('/api/settings/logo', { method: 'PUT', headers: { 'Content-Type': body.type }, body });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error((data && data.error) || t('staff.no_answer'));
        notice('Logo saved.'); render();
      } catch (err) { status.textContent = err.message; status.classList.add('bad'); }
    });
    const rm = box.querySelector('[data-action="remove-logo"]');
    if (rm) rm.addEventListener('click', async () => {
      try { await api('DELETE', '/settings/logo'); notice('Logo removed.'); } catch (err) { notice(err.message, 'bad'); }
      render();
    });
  }

  async function staffView() {
    const users = await api('GET', '/users');
    const admin = can('admin');
    const roleSelect = (name, value) => `<select name="${name}">${['tech', 'manager', 'admin'].map((r) => `<option${r === value ? ' selected' : ''}>${r}</option>`).join('')}</select>`;
    shell(`<h1>Staff</h1>
      <p class="hint">A tech runs checkups. A manager also sees staff. An admin also changes settings, staff and API keys.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>State</th>${admin ? '<th>Change</th>' : ''}</tr></thead>
        <tbody>${users.map((u) => `<tr>
          <td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${u.active ? 'Active' : 'Switched off'}</td>
          ${admin ? `<td><button type="button" class="plain" data-edit="${u.id}">Edit</button></td>` : ''}
        </tr>`).join('')}</tbody>
      </table></div>
      ${admin ? `<div id="edit"></div>
      <h2>Add a staff member</h2>
      <form id="add-user">
        <label>Name <input name="name" required maxlength="100"></label>
        <label>Email <input name="email" type="email" required></label>
        <label>Password <small>At least 8 characters. They can change it after signing in.</small><input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
        <label>Role ${roleSelect('role', 'tech')}</label>
        <button type="submit">Add</button>
      </form>` : ''}`);
    onSubmit('#add-user', async (data) => { await api('POST', '/users', data); notice('Staff member added.'); render(); });
    for (const b of root.querySelectorAll('[data-edit]')) {
      b.addEventListener('click', () => {
        const u = users.find((x) => x.id === Number(b.dataset.edit));
        root.querySelector('#edit').innerHTML = `<h2>Edit ${esc(u.name)}</h2>
          <form id="edit-user">
            <label>Name <input name="name" required maxlength="100" value="${esc(u.name)}"></label>
            <label>Email <input name="email" type="email" required value="${esc(u.email)}"></label>
            <label>Role ${roleSelect('role', u.role)}</label>
            <label>State <select name="active"><option value="1"${u.active ? ' selected' : ''}>Active</option><option value="0"${u.active ? '' : ' selected'}>Switched off</option></select></label>
            <label>New password <small>Leave empty to keep the current one.</small><input name="password" type="password" minlength="8" autocomplete="new-password"></label>
            <button type="submit">Save</button>
          </form>`;
        onSubmit('#edit-user', async (data) => {
          const body = { name: data.name, email: data.email, role: data.role, active: data.active === '1' };
          if (data.password) body.password = data.password;
          const saved = await api('PUT', '/users/' + u.id, body);
          if (saved.id === state.user.id) state.user = saved;
          notice('Saved.');
          render();
        });
        root.querySelector('#edit-user input').focus();
      });
    }
  }

  // ---- export and the keep-photos rule
  // Each download is one page. A repeat press of the same button carries on after the last
  // page, until there is nothing more; changing the dates starts again.
  const exportNext = { json: null, csv: null, zip: null };
  let exportRange = '';
  const EXPORTS = [['json', 'checkups.json', 'Checkups as JSON'], ['csv', 'checkups.csv', 'Checklist rows as CSV'], ['zip', 'photos.zip', 'Photos as ZIP']];

  async function download(kind, file, from, to) {
    const range = `${from}|${to}`;
    if (range !== exportRange) { exportRange = range; for (const k of Object.keys(exportNext)) exportNext[k] = null; }
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    if (exportNext[kind]) q.set('after_id', exportNext[kind]);
    const res = await fetch(`/api/export/${file}?${q}`);
    if (!res.ok) {
      let msg = 'The export did not work. Try again.';
      try { msg = (await res.json()).error || msg; } catch { /* keep the plain text */ }
      if (res.status === 401) { state.user = null; render(); }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const name = (/filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '') || [])[1] || file;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    exportNext[kind] = res.headers.get('x-next-after-id');
    return { name, more: !!exportNext[kind] };
  }

  async function exportView() {
    const r = await api('GET', '/retention');
    const [from, to] = exportRange ? exportRange.split('|') : ['', ''];
    const last = r.last_run ? `${r.last_run.at.replace('T', ' ').slice(0, 16)} UTC, ${r.last_run.by === 'schedule' ? 'on schedule' : `by ${r.last_run.by}`}, ${r.last_run.removed} removed` : 'Not run yet';
    shell(`<h1>Export</h1>
      <p class="hint">Your data, in files you can open anywhere. Leave the dates empty to export everything. Dates are days in UTC and count when the checkup was started.</p>
      <form id="export-form">
        <label>From <input name="from" type="date" value="${esc(from)}"></label>
        <label>To <input name="to" type="date" value="${esc(to)}"></label>
      </form>
      <p class="export-buttons">${EXPORTS.map(([k, , label]) => `<button type="button" class="primary" data-export="${k}">${esc(label)}${exportNext[k] ? ' (next part)' : ''}</button>`).join(' ')}</p>
      <p class="saved" data-export-state role="status"></p>
      <p class="hint">Large exports come in parts of up to 200 checkups (or 200 photos). When a part is not the last one, press the same button again for the next part. The JSON file holds everything: device and customer details, every result, photo details with their SHA-256, signatures, staff explanations, the history, share links (never their codes), your settings and every template version. Parts links are not part of the export.</p>
      <h2>Keep-photos rule</h2>
      <p>${r.months ? `Photos are kept for ${esc(r.months)} month${r.months === 1 ? '' : 's'}. Older photos are removed once a day.` : 'Photos are kept until you delete them. Set "Keep photos for" in Shop settings to remove old photos automatically.'}</p>
      <div class="table-wrap"><table>
        <tbody>
          <tr><th scope="row">Due for removal now</th><td>${esc(r.due)}</td></tr>
          <tr><th scope="row">Photos kept</th><td>${esc(r.kept)}</td></tr>
          <tr><th scope="row">Removed so far</th><td>${esc(r.removed)}</td></tr>
          <tr><th scope="row">Last run</th><td>${esc(last)}</td></tr>
        </tbody>
      </table></div>
      <p class="hint">A removed photo's record stays: what it showed, its size and its SHA-256, so a signed checkup still shows as unchanged. Each checkup that lost photos gets a note in its history.</p>
      ${can('admin') ? '<p><button type="button" data-action="run-retention">Run it now</button></p>' : ''}`);
    const form = root.querySelector('#export-form');
    const stateBox = root.querySelector('[data-export-state]');
    for (const b of root.querySelectorAll('[data-export]')) {
      b.addEventListener('click', async () => {
        const [, file] = EXPORTS.find(([k]) => k === b.dataset.export);
        const f = formData(form);
        stateBox.classList.remove('bad');
        if (f.from && f.to && f.from > f.to) { stateBox.textContent = 'The from date must not be after the to date.'; stateBox.classList.add('bad'); return; }
        b.disabled = true;
        stateBox.textContent = 'Preparing the file...';
        try {
          const out = await download(b.dataset.export, file, f.from || '', f.to || '');
          for (const x of root.querySelectorAll('[data-export]')) {
            const [k, , label] = EXPORTS.find(([key]) => key === x.dataset.export);
            x.textContent = `${label}${exportNext[k] ? ' (next part)' : ''}`;
          }
          stateBox.textContent = out.more ? `Saved ${out.name}. There is more: press the same button again for the next part.` : `Saved ${out.name}.`;
        } catch (err) { stateBox.textContent = err.message; stateBox.classList.add('bad'); }
        b.disabled = false;
      });
    }
    const runBtn = root.querySelector('[data-action="run-retention"]');
    if (runBtn) {
      runBtn.addEventListener('click', async () => {
        runBtn.disabled = true;
        try {
          const out = await api('POST', '/retention/run', {});
          notice(out.months ? `${out.removed} photo${out.removed === 1 ? '' : 's'} removed.${out.more ? ' More are due; they go on the next run.' : ''}` : 'The keep-photos rule is off, so nothing was removed.');
        } catch (err) { notice(err.message, 'bad'); }
        render();
      });
    }
  }

  // ---- webhooks (admin)
  // Each webhook gets a signing secret, shown once. The delivery log shows every message
  // and its attempts; a message can be sent again.
  let freshSecret = null; // { id, secret }, shown once
  let hookOpen = null; // the webhook whose delivery log is shown
  const when = (iso) => (iso ? String(iso).replace('T', ' ').slice(0, 16) + ' UTC' : '');
  const STATE_LABEL = { pending: 'Waiting', delivered: 'Delivered', failed: 'Not delivered' };

  async function webhooksView() {
    const [hooks, events] = await Promise.all([api('GET', '/webhooks'), api('GET', '/webhooks/events')]);
    const shown = freshSecret; freshSecret = null;
    if (hookOpen && !hooks.some((h) => h.id === hookOpen)) hookOpen = null;
    const log = hookOpen ? await api('GET', `/webhooks/${hookOpen}/deliveries?limit=50`) : [];
    const evLabel = (list) => (list.includes('*') ? 'All events' : list.join(', '));
    shell(`<h1>Webhooks</h1>
      <p class="hint">A webhook sends a short signed message to another app (for example Zapier, Make, n8n or your own server) when something happens to a checkup. Messages hold the device, the ticket reference, the counts and the failed items. They never hold the customer's name or phone number. Only https addresses on the public internet are allowed. See docs/webhooks.md for the message format and how to check the signature.</p>
      ${shown ? `<p class="msg" role="status">Copy the signing secret for "${esc(shown.name || shown.url)}" now. It is not shown again.<br><span class="key">${esc(shown.secret)}</span></p>` : ''}
      ${hooks.length ? hooks.map((h) => `<section class="hook" aria-label="${esc(h.name || 'Webhook')}">
        <h2>${esc(h.name || 'Webhook')}</h2>
        <p class="key">${esc(h.url)}</p>
        <p>Events: ${esc(evLabel(h.events))}<br>State: ${h.active ? 'On' : 'Switched off'}${h.pending ? `, ${esc(h.pending)} waiting` : ''}${h.failed ? `, ${esc(h.failed)} not delivered` : ''}${h.last_delivered_at ? `<br>Last delivered ${esc(when(h.last_delivered_at))}` : ''}<br>Secret ends with <span class="key">${esc(h.secret_hint.slice(3))}</span></p>
        <p class="actions">
          <button type="button" data-hook-act="log" data-id="${h.id}">${hookOpen === h.id ? 'Hide the log' : 'Delivery log'}</button>
          <button type="button" data-hook-act="test" data-id="${h.id}">Send a test</button>
          <button type="button" data-hook-act="toggle" data-id="${h.id}" data-on="${h.active ? '1' : ''}">${h.active ? 'Switch off' : 'Switch on'}</button>
          <button type="button" data-hook-act="secret" data-id="${h.id}">New secret</button>
          <button type="button" data-hook-act="delete" data-id="${h.id}">Delete</button>
        </p></section>`).join('') : '<p>No webhooks yet.</p>'}
      ${hookOpen ? `<h2>Delivery log</h2>
      <p class="hint">The last 50 messages to "${esc(hooks.find((h) => h.id === hookOpen).name || hooks.find((h) => h.id === hookOpen).url)}". A message that fails is tried again after 1, 5, 30, 120 and 480 minutes, 6 tries in all. The log keeps 30 days.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Made</th><th>Event</th><th>State</th><th>Last answer</th><th>Send again</th></tr></thead>
        <tbody>${log.length ? log.map((d) => `<tr>
          <td>${esc(when(d.created_at))}</td><td>${esc(d.event)}</td>
          <td>${esc(STATE_LABEL[d.state] || d.state)}<br><small>${esc(d.attempts)} ${d.attempts === 1 ? 'try' : 'tries'}</small>${d.state === 'pending' && d.next_attempt_at ? `<br><small>Next try ${esc(when(d.next_attempt_at))}</small>` : ''}</td>
          <td>${d.last_status ? esc(d.last_status) : ''}${d.last_error ? `${d.last_status ? '<br>' : ''}<small>${esc(d.last_error)}</small>` : ''}${d.last_duration_ms !== null ? `<br><small>${esc(d.last_duration_ms)} ms</small>` : ''}</td>
          <td><button type="button" class="plain" data-redeliver="${d.id}">Send again</button></td></tr>`).join('') : '<tr><td colspan="5">No messages yet.</td></tr>'}</tbody>
      </table></div>
      <p><button type="button" data-hook-act="refresh">Refresh the log</button></p>` : ''}
      <h2>Add a webhook</h2>
      <form id="add-hook">
        <label>Name <small>What it is for, for example "Zapier: failed tests".</small><input name="name" maxlength="60"></label>
        <label>Address <small>Starts with https://</small><input name="url" type="url" required maxlength="500" inputmode="url" autocomplete="off"></label>
        <fieldset class="item"><legend>Events</legend>
          <label class="check"><input type="checkbox" name="ev" value="*" checked> All events, including ones added later</label>
          ${events.map((e) => `<label class="check"><input type="checkbox" name="ev" value="${esc(e.key)}"> ${esc(e.label)} <small class="key">${esc(e.key)}</small></label>`).join('')}
        </fieldset>
        <button type="submit">Add the webhook</button>
      </form>`);
    onSubmit('#add-hook', async (data, form) => {
      const evs = [...form.querySelectorAll('input[name="ev"]:checked')].map((x) => x.value);
      const made = await api('POST', '/webhooks', { name: data.name || '', url: data.url, events: evs.includes('*') ? ['*'] : evs });
      freshSecret = made;
      notice('Webhook added. Use "Send a test" to check it.');
      render();
    });
    for (const b of root.querySelectorAll('[data-hook-act]')) {
      b.addEventListener('click', async () => {
        const id = Number(b.dataset.id);
        const act = b.dataset.hookAct;
        try {
          if (act === 'log') hookOpen = hookOpen === id ? null : id;
          else if (act === 'test') { await api('POST', `/webhooks/${id}/test`, {}); hookOpen = id; notice('Test message queued. Refresh the log in a moment to see the answer.'); }
          else if (act === 'toggle') { await api('PUT', `/webhooks/${id}`, { active: !b.dataset.on }); notice(b.dataset.on ? 'Switched off. Waiting messages will not be sent.' : 'Switched on.'); }
          else if (act === 'secret') {
            if (!window.confirm('Make a new signing secret? The receiving app has to be given the new one.')) return;
            freshSecret = await api('POST', `/webhooks/${id}/secret`, {});
          } else if (act === 'delete') {
            if (!window.confirm('Delete this webhook and its delivery log?')) return;
            await api('DELETE', `/webhooks/${id}`); notice('Webhook deleted.');
          }
        } catch (err) { notice(err.message, 'bad'); }
        render();
      });
    }
    for (const b of root.querySelectorAll('[data-redeliver]')) {
      b.addEventListener('click', async () => {
        try { await api('POST', `/webhooks/${hookOpen}/deliveries/${b.dataset.redeliver}/redeliver`, {}); notice('Queued to send again.'); } catch (err) { notice(err.message, 'bad'); }
        render();
      });
    }
    // "All events" and single events exclude each other.
    const boxes = [...root.querySelectorAll('input[name="ev"]')];
    for (const x of boxes) {
      x.addEventListener('change', () => {
        if (x.value === '*' && x.checked) for (const y of boxes) { if (y !== x) y.checked = false; }
        if (x.value !== '*' && x.checked) boxes.find((y) => y.value === '*').checked = false;
      });
    }
  }

  // ---- OpenRepairPOS link (admin)
  // The shop's own OpenRepairPOS address and an API key made there. The key is never shown
  // again; the page shows its last four characters.
  const POS_STATE = { pending: 'Waiting', sent: 'Sent', failed: 'Not sent' };
  const POS_REASON = { signed: 'Customer signed', staff: 'Sent by staff' };
  let posCheck = null; // the answer of the last "Check the link"
  async function posView() {
    const [cfg, log] = await Promise.all([api('GET', '/openrepairpos'), api('GET', '/openrepairpos/log?limit=30')]);
    const checked = posCheck; posCheck = null;
    shell(`<h1>OpenRepairPOS</h1>
      <p class="hint">Link this app to your own OpenRepairPOS. When the customer signs a checkup that has a ticket number, the passed and failed items go on that ticket's pre-repair check (drop-off) or post-repair check (pickup), with one note that sums up the result. Staff can also send a completed checkup from its screen. Nothing else is sent: no customer name or phone number, no photos, no signature and no parts links.</p>
      <p class="hint">In OpenRepairPOS, make an API key in Settings and paste it here. The ticket number on the checkup must match the OpenRepairPOS ticket number.</p>
      ${checked ? `<p class="msg${checked.ok ? '' : ' bad'}" role="status">${esc(checked.ok ? checked.message : checked.error)}</p>` : ''}
      <p>State: ${cfg.active ? 'On' : 'Off'}${cfg.pending ? `, ${esc(cfg.pending)} waiting` : ''}${cfg.failed ? `, ${esc(cfg.failed)} not sent` : ''}${cfg.last_sent_at ? `. Last sent ${esc(when(cfg.last_sent_at))}` : ''}</p>
      <form id="pos-form">
        <label>OpenRepairPOS address <small>The address you open OpenRepairPOS at. Starts with https://</small><input name="url" type="url" maxlength="500" inputmode="url" autocomplete="off" value="${esc(cfg.url)}"></label>
        <label>API key <small>${cfg.key_set ? `Saved, ends with <span class="key">${esc(cfg.key_hint.slice(3))}</span>. Leave empty to keep it.` : 'Starts with orp_'}</small><input name="api_key" type="password" autocomplete="off" maxlength="130"></label>
        <label>Note on the ticket <select name="note_type">
          <option value="internal"${cfg.note_type === 'internal' ? ' selected' : ''}>Internal: staff only</option>
          <option value="diagnostic"${cfg.note_type === 'diagnostic' ? ' selected' : ''}>Diagnostic: the customer also sees it on the tracking page</option>
        </select></label>
        <label class="choice"><input type="checkbox" name="active"${cfg.active ? ' checked' : ''}> Send signed checkups to OpenRepairPOS</label>
        <button type="submit">Save</button>
      </form>
      <p class="actions">${cfg.key_set ? '<button type="button" data-pos-act="check">Check the link</button>' : ''}${cfg.url || cfg.key_set ? ' <button type="button" data-pos-act="remove">Remove the link</button>' : ''}</p>
      <h2>Last sends</h2>
      <p class="hint">A send that cannot reach OpenRepairPOS is tried again after 1, 5, 30, 120 and 480 minutes. A missing ticket or a refused key is not tried again. The log keeps 90 days.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Made</th><th>Checkup</th><th>Ticket</th><th>Why</th><th>State</th></tr></thead>
        <tbody>${log.length ? log.map((p) => `<tr><td>${esc(when(p.created_at))}</td><td>${esc(p.checkup_id)}</td><td>${esc(p.ticket_ref)}</td><td>${esc(POS_REASON[p.reason] || p.reason)}${p.created_by && p.reason === 'staff' ? `<br><small>${esc(p.created_by)}</small>` : ''}</td>
          <td>${esc(POS_STATE[p.state] || p.state)}${p.last_error ? `<br><small>${esc(p.last_error)}</small>` : ''}${p.state === 'pending' && p.next_attempt_at ? `<br><small>Next try ${esc(when(p.next_attempt_at))}</small>` : ''}</td></tr>`).join('') : '<tr><td colspan="5">Nothing sent yet.</td></tr>'}</tbody>
      </table></div>`);
    onSubmit('#pos-form', async (data, form) => {
      const body = { url: data.url || '', note_type: data.note_type, active: form.elements.active.checked };
      if (data.api_key) body.api_key = data.api_key;
      if (!body.url && !cfg.url) delete body.url;
      await api('PUT', '/openrepairpos', body);
      notice(body.active ? 'Saved. Use "Check the link" to test it.' : 'Saved.');
      render();
    });
    for (const b of root.querySelectorAll('[data-pos-act]')) b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        if (b.dataset.posAct === 'check') posCheck = await api('POST', '/openrepairpos/check', {});
        else {
          if (!window.confirm('Remove the OpenRepairPOS address and API key? Waiting sends are dropped. The log stays.')) { b.disabled = false; return; }
          await api('DELETE', '/openrepairpos'); notice('Link removed.');
        }
      } catch (err) { notice(err.message, 'bad'); }
      render();
    });
  }

  // On a completed checkup: what was sent to the OpenRepairPOS ticket, and a button to send.
  async function drawPos(c) {
    const box = root.querySelector('#pos');
    if (!box) return;
    let r;
    try { r = await api('GET', `/checkups/${c.id}/openrepairpos`); } catch { box.remove(); return; }
    if (checkupId !== c.id) return;
    if (!r.link_active && !r.sends.length) { box.remove(); return; }
    box.innerHTML = `<h2>OpenRepairPOS ticket</h2>
      ${r.ticket_ref ? `<p>Ticket ${esc(r.ticket_ref)}. ${c.signed_at ? 'The results were queued for the ticket when the customer signed.' : 'The results go on the ticket when the customer signs, or send them now.'}</p>` : '<p class="hint">Enter the ticket number under Device and customer to send the results to OpenRepairPOS.</p>'}
      ${r.sends.length ? `<ul>${r.sends.map((p) => `<li>${esc(when(p.created_at))}: ${esc(POS_STATE[p.state] || p.state)}${p.last_error ? `. ${esc(p.last_error)}` : ''}</li>`).join('')}</ul>` : ''}
      ${r.link_active && r.ticket_ref ? '<p class="row"><button type="button" data-action="pos-send">Send to the ticket now</button></p>' : ''}`;
    const btn = box.querySelector('[data-action="pos-send"]');
    if (btn) btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await api('POST', `/checkups/${c.id}/openrepairpos`, {}); setTimeout(() => { if (checkupId === c.id) drawPos(c); }, 1500); await drawPos(c); } catch (err) { btn.disabled = false; box.insertAdjacentHTML('beforeend', `<p class="msg bad" role="alert">${esc(err.message)}</p>`); }
    });
  }

  let freshKey = null; // shown once, right after it is created
  async function keysView() {
    const keys = await api('GET', '/api-keys');
    const shown = freshKey; freshKey = null;
    shell(`<h1>API keys</h1>
      <p class="hint">A key lets another program use this app's API as a manager. Send it as "Authorization: Bearer" followed by the key.</p>
      <p class="hint">The same key connects Claude, ChatGPT or another assistant through the MCP server at <span class="key">${esc(location.origin)}/mcp</span>. Give each assistant its own key. See docs/mcp.md in the project for the steps.</p>
      ${shown ? `<p class="msg" role="status">Copy this key now. It is not shown again.<br><span class="key">${esc(shown)}</span><br>MCP address for clients that only take an address (treat it like a password):<br><span class="key">${esc(location.origin)}/mcp/${esc(shown)}</span></p>` : ''}
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Starts with</th><th>Created</th><th>Last used</th><th>Remove</th></tr></thead>
        <tbody>${keys.length ? keys.map((k) => `<tr><td>${esc(k.name)}</td><td class="key">${esc(k.prefix)}</td><td>${esc(k.created_at)}</td><td>${esc(k.last_used_at || 'Never')}</td><td><button type="button" class="plain" data-del="${k.id}">Delete</button></td></tr>`).join('') : '<tr><td colspan="5">No keys yet.</td></tr>'}</tbody>
      </table></div>
      <h2>Create a key</h2>
      <form id="add-key"><label>Name <small>What will use it, for example "Front desk tablet".</small><input name="name" required maxlength="60"></label><button type="submit">Create</button></form>`);
    onSubmit('#add-key', async (data) => { freshKey = (await api('POST', '/api-keys', data)).key; render(); });
    for (const b of root.querySelectorAll('[data-del]')) {
      b.addEventListener('click', async () => {
        if (!window.confirm('Delete this key? Anything using it stops working.')) return;
        try { await api('DELETE', '/api-keys/' + b.dataset.del); notice('Key deleted.'); } catch (err) { notice(err.message, 'bad'); }
        render();
      });
    }
  }

  // ---- templates
  // The list of templates, and an editor for one. A tech can read them; a manager edits.
  // Saving new items makes a new version on the server; old versions can be opened read only.
  let tpl = null; // { id, name, device_type, active, version, current_version, items, readOnly }
  let catalog = null;
  const KIND_LABEL = { web: 'Phone test', manual: 'Checked by hand', value: 'Number read off the device' };

  async function templatesView() {
    if (!catalog) catalog = await api('GET', '/templates/catalog');
    if (tpl) return templateEditor();
    const [list, starters] = await Promise.all([api('GET', '/templates'), can('manager') ? api('GET', '/templates/starters') : []]);
    shell(`<h1>Templates</h1>
      <p class="hint">A template is the list of tests and checks a checkup runs through. Every change you save is kept as a new version, so old checkups still show the list they used.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Device</th><th>Items</th><th>Version</th><th>State</th><th>Open</th></tr></thead>
        <tbody>${list.length ? list.map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(t.device_type)}</td><td>${esc(t.item_count)}</td><td>${esc(t.version)}</td><td>${t.active ? 'In use' : 'Switched off'}</td><td><button type="button" class="plain" data-open="${esc(t.id)}">Open</button></td></tr>`).join('') : '<tr><td colspan="6">No templates yet.</td></tr>'}</tbody>
      </table></div>
      ${can('manager') ? '<p><button type="button" class="primary" data-action="new-template">New template</button></p>' : ''}
      ${can('manager') ? `<h2>Starter templates</h2>
      <p class="hint">Ready lists for other devices. Adding one makes a new template you can change like any other. A tablet or laptop runs the phone tests in its own browser: open the link shown under the QR code on it. A watch has no browser we can rely on, so every watch item is checked by hand.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Starter</th><th>Device</th><th>Items</th><th>Tests in its browser</th><th>Add</th></tr></thead>
        <tbody>${starters.map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(t.device_type)}</td><td>${esc(t.item_count)}</td><td>${esc(t.phone_tests)}</td><td><button type="button" class="plain" data-starter="${esc(t.key)}">Add</button></td></tr>`).join('')}</tbody>
      </table></div>` : ''}
      <h2>Template files</h2>
      <p class="hint">Save your templates to a file to keep a copy, move them to another copy of OpenRepair Checkup or share them with another shop. An import adds new templates, switched off so you can look them over first, and never changes the ones you have. Files hold text only: no links and no parts settings.</p>
      <p class="row"><button type="button" data-action="export-templates"${list.length ? '' : ' disabled'}>Export all templates</button></p>
      ${can('manager') ? `<form id="import-templates" class="wide">
        <label>Template file <input type="file" name="file" accept="application/json,.json" required></label>
        <button type="submit">Import</button>
      </form>` : ''}`);
    for (const b of root.querySelectorAll('[data-open]')) b.addEventListener('click', async () => { await openTemplate(Number(b.dataset.open)); });
    for (const b of root.querySelectorAll('[data-starter]')) {
      b.addEventListener('click', async () => {
        b.disabled = true;
        try { const made = await api('POST', `/templates/starters/${encodeURIComponent(b.dataset.starter)}`, {}); notice(`Added the template ${made.name}. It is in use; open it to change it.`); } catch (err) { notice(err.message, 'bad'); }
        render();
      });
    }
    const exp = root.querySelector('[data-action="export-templates"]');
    if (exp) exp.addEventListener('click', async () => {
      try { saveTemplateFile(await api('GET', '/templates/export'), 'all'); } catch (err) { notice(err.message, 'bad');  render(); }
    });
    const imp = root.querySelector('#import-templates');
    if (imp) imp.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = imp.elements.file.files[0];
      if (!file) return;
      try {
        if (file.size > 2e6) throw new Error('That file is too large for a template file.');
        let body;
        try { body = JSON.parse(await file.text()); } catch { throw new Error('That file is not a template file (it is not JSON).'); }
        const out = await api('POST', '/templates/import', body);
        notice(`Imported ${out.imported} template${out.imported === 1 ? '' : 's'}: ${out.templates.map((t) => t.name).join(', ')}. ${out.imported === 1 ? 'It is' : 'They are'} switched off until you switch ${out.imported === 1 ? 'it' : 'them'} on.`);
      } catch (err) { notice(err.message, 'bad'); }
      render();
    });
    const add = root.querySelector('[data-action="new-template"]');
    if (add) add.addEventListener('click', () => { tpl = { id: null, name: '', device_type: 'phone', active: true, version: 0, current_version: 0, items: [{ kind: 'manual', label: '', part_category: null, required: true, help: '', unit: '', web_test: null }], readOnly: false }; render(); });
  }

  // Saves a template file made by the server as a download; nothing leaves the browser.
  function saveTemplateFile(file, what) {
    const day = new Date().toISOString().slice(0, 10);
    const slugName = what === 'all' ? 'templates' : `template-${String(what).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'template'}`;
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${slugName}-${day}.json`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function openTemplate(id, version) {
    try {
      const t = await api('GET', `/templates/${id}${version ? `?version=${encodeURIComponent(version)}` : ''}`);
      tpl = { ...t, readOnly: !can('manager') || t.version !== t.current_version };
    } catch (err) { notice(err.message, 'bad'); }
    render();
  }

  const options = (list, value, none) => (none ? `<option value=""${value ? '' : ' selected'}>${esc(none)}</option>` : '')
    + list.map(([v, label]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(label)}</option>`).join('');

  function itemHtml(item, i, count, off) {
    const kinds = catalog.kinds.map((k) => [k, KIND_LABEL[k] || k]);
    const tests = catalog.web_tests.map((w) => [w.key, w.label]);
    const cats = catalog.part_categories.map((c) => [c.key, c.label]);
    return `<fieldset class="item" data-i="${i}">
      <legend>Item ${i + 1}</legend>
      <label>Name <input data-f="label" maxlength="${catalog.limits.label}" value="${esc(item.label)}"${off}></label>
      <label>Type <select data-f="kind"${off}>${options(kinds, item.kind)}</select></label>
      ${item.kind === 'web' ? `<label>Phone test <select data-f="web_test"${off}>${options(tests, item.web_test, 'Pick a test')}</select></label>` : ''}
      ${item.kind === 'value' ? `<label>Unit <small>For example % or cycles.</small><input data-f="unit" maxlength="${catalog.limits.unit}" value="${esc(item.unit)}"${off}></label>` : ''}
      ${item.kind === 'manual' ? `<fieldset class="words"><legend>Words for pass and fail <small>Optional. For example Working and Not working, or Yes and No. Leave both empty to show Pass and Fail. Results are still saved as pass and fail.</small></legend>
        <label>Word for pass <input data-f="pass_word" maxlength="${catalog.limits.word}" value="${esc(item.pass_word || '')}"${off}></label>
        <label>Word for fail <input data-f="fail_word" maxlength="${catalog.limits.word}" value="${esc(item.fail_word || '')}"${off}></label>
      </fieldset>` : ''}
      <label>Part if it fails <small>Used for the "find this part" link on a failed item.</small><select data-f="part_category"${off}>${options(cats, item.part_category, 'None')}</select></label>
      <label class="check"><input type="checkbox" data-f="required"${item.required ? ' checked' : ''}${off}> Required</label>
      <label>Help for the technician <textarea data-f="help" maxlength="${catalog.limits.help}"${off}>${esc(item.help)}</textarea></label>
      ${off ? '' : `<p class="row">
        <button type="button" class="plain" data-move="up"${i === 0 ? ' disabled' : ''}>Move up</button>
        <button type="button" class="plain" data-move="down"${i === count - 1 ? ' disabled' : ''}>Move down</button>
        <button type="button" class="plain" data-move="remove"${count === 1 ? ' disabled' : ''}>Remove</button>
      </p>`}
    </fieldset>`;
  }

  // Copies what is typed in the editor back into tpl, so moving items keeps the edits.
  function readItems() {
    for (const fs of root.querySelectorAll('fieldset.item')) {
      const item = tpl.items[Number(fs.dataset.i)];
      for (const el of fs.querySelectorAll('[data-f]')) {
        const f = el.dataset.f;
        item[f] = el.type === 'checkbox' ? el.checked : (f === 'part_category' || f === 'web_test') ? (el.value || null) : el.value;
      }
    }
    const form = root.querySelector('#template-form');
    if (form) { tpl.name = form.elements.name.value; tpl.device_type = form.elements.device_type.value; tpl.active = form.elements.active.value === '1'; }
  }

  async function templateEditor() {
    const off = tpl.readOnly ? ' disabled' : '';
    const versions = tpl.id ? await api('GET', `/templates/${tpl.id}/versions`) : [];
    const types = catalog.device_types.map((d) => [d, d]);
    shell(`<p><button type="button" class="plain" data-action="back">Back to templates</button></p>
      <h1>${tpl.id ? esc(tpl.name) : 'New template'}</h1>
      ${tpl.id && tpl.version !== tpl.current_version ? `<p class="msg" role="status">You are looking at version ${esc(tpl.version)}. It is read only. The current version is ${esc(tpl.current_version)}.</p>` : ''}
      ${tpl.readOnly && tpl.version === tpl.current_version ? '<p class="hint">Only a manager or admin can change templates.</p>' : ''}
      <form id="template-form" class="wide">
        <label>Template name <input name="name" required maxlength="${catalog.limits.name}" value="${esc(tpl.name)}"${off}></label>
        <label>Device type <select name="device_type"${off}>${options(types, tpl.device_type)}</select></label>
        <label>State <select name="active"${off}><option value="1"${tpl.active ? ' selected' : ''}>In use</option><option value="0"${tpl.active ? '' : ' selected'}>Switched off</option></select></label>
        <h2>Items</h2>
        <p class="hint">Phone tests run on the customer's phone by QR code. Everything a browser cannot test is checked by hand. See the list of limits in the docs.</p>
        ${tpl.items.map((it, i) => itemHtml(it, i, tpl.items.length, off)).join('')}
        ${off ? '' : `<p class="row"><button type="button" class="plain" data-action="add-item">Add an item</button></p>
        <button type="submit">${tpl.id ? 'Save as a new version' : 'Create template'}</button>`}
      </form>
      ${tpl.id ? `<p class="row">${can('manager') ? '<button type="button" class="plain" data-action="copy-template">Make a copy</button> ' : ''}<button type="button" class="plain" data-action="export-template">Export to a file</button></p>` : ''}
      ${versions.length ? `<h2>Versions</h2><div class="table-wrap"><table>
        <thead><tr><th>Version</th><th>Items</th><th>Saved by</th><th>Saved</th><th>Open</th></tr></thead>
        <tbody>${versions.map((v) => `<tr><td>${esc(v.version)}${v.version === tpl.current_version ? ' (current)' : ''}</td><td>${esc(v.item_count)}</td><td>${esc(v.created_by)}</td><td>${esc(v.created_at)}</td><td><button type="button" class="plain" data-version="${esc(v.version)}"${v.version === tpl.version ? ' disabled' : ''}>Open</button></td></tr>`).join('')}</tbody>
      </table></div>` : ''}`);

    root.querySelector('[data-action="back"]').addEventListener('click', () => { tpl = null; render(); });
    for (const b of root.querySelectorAll('[data-version]')) b.addEventListener('click', () => openTemplate(tpl.id, Number(b.dataset.version)));
    const expOne = root.querySelector('[data-action="export-template"]');
    if (expOne) expOne.addEventListener('click', async () => {
      try { saveTemplateFile(await api('GET', `/templates/export?id=${encodeURIComponent(tpl.id)}`), tpl.name); } catch (err) { notice(err.message, 'bad');  render(); }
    });
    const copyBtn = root.querySelector('[data-action="copy-template"]');
    if (copyBtn) copyBtn.addEventListener('click', async () => {
      try { const c = await api('POST', `/templates/${tpl.id}/copy`, {}); tpl = { ...c, readOnly: false }; notice('Copy made. You are now editing the copy.'); } catch (err) { notice(err.message, 'bad'); }
      render();
    });
    if (tpl.readOnly) return;
    // Changing an item's type redraws it with the right fields.
    for (const el of root.querySelectorAll('[data-f="kind"]')) el.addEventListener('change', () => { readItems(); render(); });
    for (const b of root.querySelectorAll('[data-move]')) {
      b.addEventListener('click', () => {
        readItems();
        const i = Number(b.closest('fieldset').dataset.i);
        const move = b.dataset.move;
        if (move === 'remove') tpl.items.splice(i, 1);
        else {
          const j = move === 'up' ? i - 1 : i + 1;
          [tpl.items[i], tpl.items[j]] = [tpl.items[j], tpl.items[i]];
        }
        render();
      });
    }
    root.querySelector('[data-action="add-item"]').addEventListener('click', () => {
      readItems();
      tpl.items.push({ kind: 'manual', label: '', part_category: null, required: true, help: '', unit: '', web_test: null });
      render();
    });
    onSubmit('#template-form', async () => {
      readItems();
      const items = tpl.items.map((it) => {
        const out = { label: it.label, kind: it.kind, part_category: it.part_category || null, required: !!it.required, help: it.help || '' };
        if (it.key) out.key = it.key;
        if (it.kind === 'web') out.web_test = it.web_test || null;
        if (it.kind === 'value') out.unit = it.unit || '';
        if (it.kind === 'manual' && (it.pass_word || it.fail_word)) { out.pass_word = it.pass_word || ''; out.fail_word = it.fail_word || ''; }
        return out;
      });
      const body = { name: tpl.name, device_type: tpl.device_type, active: tpl.active, items };
      const saved = tpl.id ? await api('PUT', `/templates/${tpl.id}`, body) : await api('POST', '/templates', body);
      tpl = { ...saved, readOnly: false };
      notice(`Saved. This is version ${saved.version}.`);
      render();
    });
  }

  // ---- checkups
  // A list with search, a form to start one, and the checklist for one checkup. Each answer
  // is saved as soon as it is given. A failed item shows its "find this part" link, which
  // the server built (public/parts.js draws it).
  let checkupId = null;
  let historyKey = null; // the IMEI or serial whose device history is open
  let checkupFind = {}; // q, status, stage, signed, failed, from, to
  const OUTCOME_LABEL = { pass: 'checkup.outcome.pass', fail: 'checkup.outcome.fail', not_tested: 'checkup.outcome.not_tested', not_supported: 'checkup.outcome.not_supported' };
  // An item may have the shop's own words for pass and fail (Working and Not working, say).
  // Those are the shop's words and are never translated.
  const wordFor = (o, item) => (item && item.pass_word && item.fail_word && (o === 'pass' || o === 'fail') ? item[`${o}_word`] : t(OUTCOME_LABEL[o]));
  const outcomeText = (o, item) => (o ? wordFor(o, item) : t('checkup.no_answer_yet'));
  // Each filter: its name, the key of its label, and its choices as [value, key].
  const FILTERS = [
    ['status', 'checkups.filter.status', [['', 'checkups.any'], ['open', 'checkups.status.open'], ['completed', 'checkups.status.completed']]],
    ['stage', 'checkups.filter.stage', [['', 'checkups.any'], ['intake', 'checkups.stage.intake'], ['pickup', 'checkups.stage.pickup']]],
    ['signed', 'checkups.filter.signed', [['', 'checkups.any'], ['yes', 'checkups.signed.yes'], ['no', 'checkups.signed.no']]],
    ['failed', 'checkups.filter.failed', [['', 'checkups.any'], ['yes', 'checkups.failed.yes'], ['no', 'checkups.failed.no']]],
  ];
  const tn = (key, n, vars) => t(`${key}_${n === 1 ? 'one' : 'other'}`, { n, ...(vars || {}) });
  // Times from the database are UTC without a zone mark; show them on the staff clock.
  const dbTime = (v) => shortTime(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(v)) ? `${String(v).replace(' ', 'T')}Z` : v);
  const openHistory = (k) => { stopPolling(); historyKey = k; checkupId = null; render(); };
  // The state column of the list: "Pickup, Completed, signed".
  const rowState = (c) => [c.stage === 'pickup' ? t('checkups.stage.pickup') : '', t(c.status === 'completed' ? 'checkups.status.completed' : 'checkups.status.open'), c.signed_at ? t('checkups.signed_word') : ''].filter(Boolean).join(', ');

  async function checkupsView() {
    if (historyKey) return historyView();
    if (checkupId) return checkupDetail();
    const query = new URLSearchParams(Object.entries(checkupFind).filter(([, v]) => v)).toString();
    const filtered = Object.entries(checkupFind).some(([k, v]) => v && k !== 'q');
    const [list, templates] = await Promise.all([
      api('GET', `/checkups${query ? `?${query}` : ''}`),
      api('GET', '/templates?active=1'),
    ]);
    shell(`<h1>${esc(t('nav.checkups'))}</h1>
      <form id="find-checkup" class="inline" role="search">
        <label>${esc(t('checkups.find'))} <small>${esc(t('checkups.find_hint'))}</small><input name="q" type="search" maxlength="60" value="${esc(checkupFind.q || '')}"></label>
        <details${filtered ? ' open' : ''}><summary>${esc(t('checkups.more_filters'))}</summary>
          ${FILTERS.map(([name, label, opts]) => `<label>${esc(t(label))} <select name="${name}">${opts.map(([v, k]) => `<option value="${v}"${(checkupFind[name] || '') === v ? ' selected' : ''}>${esc(t(k))}</option>`).join('')}</select></label>`).join('')}
          <label>${esc(t('checkups.from'))} <small>${esc(t('checkups.from_hint'))}</small><input name="from" type="date" value="${esc(checkupFind.from || '')}"></label>
          <label>${esc(t('checkups.to'))} <small>${esc(t('checkups.to_hint'))}</small><input name="to" type="date" value="${esc(checkupFind.to || '')}"></label>
        </details>
        <button type="submit">${esc(t('checkups.search'))}</button>
        ${query ? `<button type="button" class="plain" data-action="clear-find">${esc(t('checkups.clear'))}</button>` : ''}
      </form>
      <div class="table-wrap"><table>
        <thead><tr><th>${esc(t('checkups.col.no'))}</th><th>${esc(t('checkups.col.device'))}</th><th>${esc(t('checkups.col.imei'))}</th><th>${esc(t('checkups.col.customer'))}</th><th>${esc(t('checkups.col.failed'))}</th><th>${esc(t('checkups.col.state'))}</th><th>${esc(t('checkups.col.open'))}</th></tr></thead>
        <tbody>${list.length ? list.map((c) => `<tr><td>${esc(c.id)}</td><td>${esc([c.brand, c.model].filter(Boolean).join(' '))}</td><td class="key">${esc(c.imei_serial)}${c.visits > 1 ? ` <button type="button" class="plain" data-history="${esc(c.imei_serial)}">${esc(t('checkups.history_n', { n: c.visits }))}</button>` : ''}</td><td>${esc(c.customer_name)}</td><td>${esc(c.failed)}</td><td>${esc(rowState(c))}</td><td><button type="button" class="plain" data-open-checkup="${esc(c.id)}">${esc(t('checkups.open'))}</button></td></tr>`).join('') : `<tr><td colspan="7">${esc(t(query ? 'checkups.nothing_found' : 'checkups.none_yet'))}</td></tr>`}</tbody>
      </table></div>
      <h2>${esc(t('checkups.start_title'))}</h2>
      ${templates.length ? `<form id="start-checkup">
        <label>${esc(t('checkups.template'))} <select name="template_id">${templates.map((tp) => `<option value="${esc(tp.id)}">${esc(`${tp.name} (${tp.device_type})`)}</option>`).join('')}</select></label>
        <label>${esc(t('checkup.brand'))} <input name="brand" maxlength="60" autocomplete="off"></label>
        <label>${esc(t('checkup.model'))} <input name="model" required maxlength="80" autocomplete="off"></label>
        <label>${esc(t('checkup.imei'))} <small>${esc(t('checkups.imei_hint'))}</small><input name="imei_serial" maxlength="40" autocomplete="off" inputmode="text"></label>
        <p id="seen-before" class="hint" role="status"></p>
        <label>${esc(t('checkup.ticket'))} <small>${esc(t('checkups.ticket_hint'))}</small><input name="ticket_ref" maxlength="40" autocomplete="off"></label>
        <label>${esc(t('checkup.customer_name'))} <small>${esc(t('checkups.optional'))}</small><input name="customer_name" maxlength="100" autocomplete="off"></label>
        <label>${esc(t('checkup.customer_phone'))} <small>${esc(t('checkups.optional'))}</small><input name="customer_phone" type="tel" maxlength="40" autocomplete="off"></label>
        <button type="submit">${esc(t('checkups.start'))}</button>
      </form>` : `<p>${esc(t('checkups.no_template'))}</p>`}`);
    onSubmit('#find-checkup', async (data) => {
      checkupFind = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v));
      render();
    });
    const clear = root.querySelector('[data-action="clear-find"]');
    if (clear) clear.addEventListener('click', () => { checkupFind = {}; render(); });
    onSubmit('#start-checkup', async (data) => {
      const c = await api('POST', '/checkups', { ...data, template_id: Number(data.template_id), stage: 'intake' });
      checkupId = c.id;
      notice(t('checkups.started', { id: c.id }));
      render();
    });
    // Tells staff at drop-off when this shop has seen the device before.
    const serial = root.querySelector('#start-checkup [name="imei_serial"]');
    if (serial) serial.addEventListener('change', async () => {
      const out = root.querySelector('#seen-before');
      out.textContent = '';
      const v = serial.value.trim();
      if (v.length < 4) return;
      let h;
      try { h = await api('GET', `/devices/history?imei_serial=${encodeURIComponent(v)}`); } catch { return; }
      if (!h.count || serial.value.trim() !== v) return;
      out.innerHTML = `${esc(tn('checkups.seen_before', h.count, { date: dbTime(h.last_seen) }))} <button type="button" class="plain" data-history="${esc(h.imei_serial)}">${esc(t('checkups.device_history'))}</button>`;
      out.querySelector('[data-history]').addEventListener('click', () => openHistory(h.imei_serial));
    });
    for (const b of root.querySelectorAll('[data-open-checkup]')) b.addEventListener('click', () => { checkupId = Number(b.dataset.openCheckup); render(); });
    for (const b of root.querySelectorAll('[data-history]')) b.addEventListener('click', () => openHistory(b.dataset.history));
  }

  // Reports and statistics (src/stats.js), for managers: which tests fail most, which models
  // come in with faults, how each technician works, and checkups per day. Only this shop's
  // own numbers; no customer details and no parts links.
  let reportQuery = ''; // the last period asked for, kept while the app is open
  const pct = (v) => (v === null || v === undefined ? 'No tests' : `${v}%`);
  const mins = (v) => (v === null || v === undefined ? 'None yet' : v < 120 ? `${v} min` : `${Math.round(v / 6) / 10} h`);
  async function reportsView() {
    const q = new URLSearchParams(reportQuery);
    let r;
    try { r = await api('GET', `/stats?${q}`); } catch (err) { reportQuery = ''; notice(err.message, 'bad'); r = await api('GET', '/stats'); }
    const t = r.totals;
    const few = (row, rateText) => (row.few ? `${rateText} <small>(few tests)</small>` : rateText);
    const peak = Math.max(1, ...r.by_day.map((d) => d.checkups));
    shell(`<h1>Reports</h1>
      <p class="hint">Your own checkups, counted by the day they were started (${esc(r.time_zone)}). A fail rate is failed / (passed + failed); "not tested" and "not supported" are counted apart and never as a pass or a fail. A rate from fewer than ${esc(r.few_below)} tests is marked "few tests".</p>
      <form id="report-form" class="inline-form">
        <label>From <input name="from" type="date" value="${esc(r.from)}"></label>
        <label>To <input name="to" type="date" value="${esc(r.to)}"></label>
        <label>Checkups <select name="stage"><option value="">Drop-off and pickup</option><option value="intake"${r.stage === 'intake' ? ' selected' : ''}>Drop-off only</option><option value="pickup"${r.stage === 'pickup' ? ' selected' : ''}>Pickup only</option></select></label>
        <button type="submit">Show</button>
      </form>
      <p><a href="/api/stats.csv?${esc(new URLSearchParams({ from: r.from, to: r.to, ...(r.stage === 'all' ? {} : { stage: r.stage }) }))}" download>Download as CSV</a></p>
      <h2>${esc(r.from)} to ${esc(r.to)}</h2>
      <div class="table-wrap"><table>
        <tbody>
          <tr><th scope="row">Checkups started</th><td>${esc(t.checkups)} (${esc(t.intake)} drop-off, ${esc(t.pickup)} pickup)</td></tr>
          <tr><th scope="row">Completed</th><td>${esc(t.completed)}, of which ${esc(t.signed)} signed. ${esc(t.open)} still open.</td></tr>
          <tr><th scope="row">Completed with a failed item</th><td>${esc(t.with_fail)} (${esc(pct(t.with_fail_rate))})</td></tr>
          <tr><th scope="row">Tests failed</th><td>${esc(t.items.fail)} of ${esc(t.items.pass + t.items.fail)} (${esc(pct(t.fail_rate))})</td></tr>
          <tr><th scope="row">Not tested</th><td>${esc(t.items.not_tested)} of ${esc(t.items.answered)} answers (${esc(pct(t.not_tested_rate))})</td></tr>
          <tr><th scope="row">Not supported by the phone</th><td>${esc(t.items.not_supported)}</td></tr>
          <tr><th scope="row">Flagged at pickup</th><td>${esc(t.flagged_at_pickup)} <small>Items that passed at drop-off and did not pass at pickup.</small></td></tr>
          <tr><th scope="row">Median time to complete</th><td>${esc(mins(t.median_minutes))}</td></tr>
        </tbody>
      </table></div>
      <h2>Checkups per day</h2>
      <div class="day-bars" role="img" aria-label="Checkups per day, from ${esc(r.from)} to ${esc(r.to)}. Busiest day: ${esc(peak)}.">${r.by_day.map((d) => `<span title="${esc(d.day)}: ${esc(d.checkups)} checkup${d.checkups === 1 ? '' : 's'}, ${esc(d.with_fail)} with a failed item" data-h="${esc(Math.round((d.checkups / peak) * 100))}" data-f="${esc(d.checkups ? Math.round((d.with_fail / d.checkups) * 100) : 0)}"><i></i></span>`).join('')}</div>
      <p class="hint">Each bar is one day; the darker part is checkups completed with a failed item. Busiest day: ${esc(peak)}.</p>
      <h2>Tests</h2>
      ${r.tests.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Test</th><th>Tested</th><th>Failed</th><th>Fail rate</th><th>Not tested</th><th>Not supported</th><th>By the phone</th><th>Flagged at pickup</th></tr></thead>
        <tbody>${r.tests.map((x) => `<tr><th scope="row">${esc(x.label)}</th><td>${esc(x.tested)}</td><td>${esc(x.fail)}</td><td>${few(x, esc(pct(x.fail_rate)))}</td><td>${esc(x.not_tested)}</td><td>${esc(x.not_supported)}</td><td>${esc(x.by_phone)}</td><td>${esc(x.flagged_at_pickup)}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p>No test results in this period.</p>'}
      <h2>Models</h2>
      ${r.models.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Model</th><th>Checkups</th><th>Completed with a failed item</th><th>Most failed tests</th></tr></thead>
        <tbody>${r.models.map((m) => `<tr><th scope="row">${esc(m.model)}</th><td>${esc(m.checkups)}</td><td>${esc(m.with_fail)} of ${esc(m.completed)}${m.completed ? ` (${esc(pct(m.with_fail_rate))})` : ''}</td><td>${m.top_fails.length ? esc(m.top_fails.map((f) => `${f.label} (${f.fails})`).join(', ')) : 'None'}</td></tr>`).join('')}</tbody>
      </table></div>${r.models_total > r.models.length ? `<p class="hint">The ${esc(r.models.length)} models with the most checkups are shown. The CSV has them too.</p>` : ''}` : '<p>No checkups in this period.</p>'}
      <h2>Technicians</h2>
      ${r.technicians.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Started by</th><th>Checkups</th><th>Completed</th><th>Signed</th><th>Failed items found</th><th>Not tested</th><th>Flagged at pickup</th><th>Median time</th></tr></thead>
        <tbody>${r.technicians.map((x) => `<tr><th scope="row">${esc(x.name)}</th><td>${esc(x.checkups)}</td><td>${esc(x.completed)}</td><td>${esc(x.signed)}</td><td>${esc(x.items.fail)} (${esc(pct(x.fail_rate))})</td><td>${esc(x.items.not_tested)} (${esc(pct(x.not_tested_rate))})</td><td>${esc(x.flagged_at_pickup)}</td><td>${esc(mins(x.median_minutes))}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="hint">A checkup counts for the person who started it. Checkups started through an API key or an assistant count under the key's name. A high "not tested" share can mean tests are being skipped.</p>` : '<p>No checkups in this period.</p>'}`);
    // Bar heights are set here, not in the HTML: the page allows no inline style attributes.
    for (const b of root.querySelectorAll('.day-bars span')) {
      b.style.height = `${Math.max(Number(b.dataset.h), 1)}%`;
      b.querySelector('i').style.height = `${Number(b.dataset.f)}%`;
    }
    onSubmit('#report-form', async (data) => {
      if (data.from && data.to && data.from > data.to) throw new Error('The from day must not be after the to day.');
      reportQuery = new URLSearchParams(Object.entries(data).filter(([, v]) => v)).toString();
      render();
    });
  }
  // end of reports

  // Device history: every checkup of one IMEI or serial number, and each item across them.
  // Staff only. It shows no parts links: it is a record of the device, not a parts list.
  const HISTORY_COLS = 6; // checkups shown side by side in the item table
  const OUTCOME_SHORT = { pass: 'Pass', fail: 'Fail', not_tested: 'Not tested', not_supported: 'Not supported' };
  async function historyView() {
    let h;
    try { h = await api('GET', `/devices/history?imei_serial=${encodeURIComponent(historyKey)}`); } catch (err) { historyKey = null; notice(err.message, 'bad'); return checkupsView(); }
    const cols = h.checkups.slice(0, HISTORY_COLS);
    const stageText = (v) => (v.stage === 'pickup' ? 'Pickup' : 'Drop-off');
    const stateText = (v) => `${v.status === 'completed' ? 'Completed' : 'Open'}${v.signed_at ? ', signed' : ''}`;
    shell(`<p><button type="button" class="plain" data-action="back">Back to checkups</button></p>
      <h1>Device history: <span class="key">${esc(h.imei_serial)}</span></h1>
      <p class="hint">Every checkup your shop has run on this IMEI or serial number, newest first. It comes from your own records only.</p>
      ${h.count ? `<p>${esc(h.count)} checkup${h.count === 1 ? '' : 's'} over ${esc(h.repairs)} drop-off${h.repairs === 1 ? '' : 's'}. First seen ${esc(dbTime(h.first_seen))}, last seen ${esc(dbTime(h.last_seen))}.${h.models.length ? ` Recorded as ${esc(h.models.join(', '))}.` : ''}${h.more ? ' Only the newest are shown.' : ''}</p>
      <div class="table-wrap"><table>
        <thead><tr><th>No.</th><th>Started</th><th>Stage</th><th>Ticket</th><th>Customer</th><th>Results</th><th>Failed</th><th>State</th><th>Open</th></tr></thead>
        <tbody>${h.checkups.map((v) => `<tr><td>${esc(v.id)}</td><td>${esc(dbTime(v.created_at))}</td><td>${stageText(v)}</td><td>${esc(v.ticket_ref)}</td><td>${esc(v.customer_name)}</td><td>${esc(v.summary.pass)} pass, ${esc(v.summary.fail)} fail${v.summary.not_tested ? `, ${esc(v.summary.not_tested)} not tested` : ''}</td><td>${v.failed.length ? esc(v.failed.map((f) => f.label).join(', ')) : 'None'}</td><td>${stateText(v)}${v.correction_notes ? `, ${esc(v.correction_notes)} note${v.correction_notes === 1 ? '' : 's'}` : ''}</td><td><button type="button" class="plain" data-open-checkup="${esc(v.id)}">Open</button></td></tr>`).join('')}</tbody>
      </table></div>
      <h2>Each item over time</h2>
      <p class="hint">The newest ${esc(cols.length)} checkup${cols.length === 1 ? '' : 's'}, newest on the left. Items marked "failed after a pass" passed on an earlier checkup and failed on a later one.</p>
      <div class="table-wrap"><table class="history-grid">
        <thead><tr><th>Item</th>${cols.map((v) => `<th>No. ${esc(v.id)}<br><small>${stageText(v)}</small></th>`).join('')}</tr></thead>
        <tbody>${h.items.map((it) => `<tr${it.failed_after_pass ? ' class="is-flagged"' : ''}><th scope="row">${esc(it.label)}${it.failed_after_pass ? ' <small>(failed after a pass)</small>' : ''}</th>${cols.map((v) => { const r = it.results.find((x) => x.checkup_id === v.id); return `<td class="${r && r.outcome ? `is-${esc(r.outcome)}` : ''}">${r ? esc(r.outcome ? OUTCOME_SHORT[r.outcome] : 'No answer') : 'Not on the list'}</td>`; }).join('')}</tr>`).join('')}</tbody>
      </table></div>` : '<p>No checkups for this IMEI or serial number yet.</p>'}`);
    root.querySelector('[data-action="back"]').addEventListener('click', () => { historyKey = null; render(); });
    for (const b of root.querySelectorAll('[data-open-checkup]')) b.addEventListener('click', () => { historyKey = null; checkupId = Number(b.dataset.openCheckup); render(); });
  }
  // end of device history

  const summaryText = (s) => t('checkup.summary', { pass: s.pass, fail: s.fail, not_tested: s.not_tested, not_supported: s.not_supported, no_answer: s.no_answer });
  // Who saved an answer: staff by name, or the customer's phone at the counter or at home.
  const savedBy = (item) => (item.source === 'device' ? t(item.remote ? 'checkup.by_phone_home' : 'checkup.by_phone') : t('checkup.by_staff', { name: item.updated_by }));

  function resultItemHtml(item, open) {
    const off = open ? '' : ' disabled';
    const name = 'o-' + item.key; // escaped where it is used
    const choices = ['pass', 'fail', 'not_tested', 'not_supported'];
    const saved = item.updated_by ? (item.source === 'device' && item.note
      ? t('checkup.saved_line_note', { outcome: outcomeText(item.outcome, item), who: savedBy(item), note: item.note })
      : t('checkup.saved_line', { outcome: outcomeText(item.outcome, item), who: savedBy(item) })) : '';
    return `<fieldset class="item result ${item.outcome ? `is-${item.outcome}` : 'is-none'}" data-key="${esc(item.key)}">
      <legend>${esc(item.label)}${item.required ? '' : ` <small>${esc(t('checkup.optional_item'))}</small>`}</legend>
      ${item.kind === 'web' ? `<p class="hint">${esc(t('checkup.web_hint'))}</p>` : ''}
      ${item.help ? `<p class="hint">${esc(item.help)}</p>` : ''}
      <div class="choices" role="radiogroup" aria-label="${esc(t('checkup.result_for', { label: item.label }))}">
        ${choices.map((o) => `<label class="choice"><input type="radio" name="${esc(name)}" value="${o}"${item.outcome === o ? ' checked' : ''}${off}> ${esc(wordFor(o, item))}</label>`).join('')}
      </div>
      ${item.kind === 'value' ? `<label>${esc(item.unit ? t('checkup.value_unit', { unit: item.unit }) : t('checkup.value'))} <input data-r="value" type="number" inputmode="decimal" min="0" step="any" value="${item.value === null ? '' : esc(item.value)}"${off}></label>` : ''}
      <label>${esc(t('checkup.note'))} <input data-r="note" maxlength="1000" value="${esc(item.note)}"${off}></label>
      ${item.outcome === 'fail' && item.parts_link ? `<p>${window.OrcParts.findPartHtml(item.parts_link)}</p>` : ''}
      <p class="saved" role="status">${esc(saved)}</p>
    </fieldset>`;
  }

  async function checkupDetail() {
    let c;
    try { c = await api('GET', `/checkups/${checkupId}`); } catch (err) { checkupId = null; notice(err.message, 'bad'); return checkupsView(); }
    const open = c.status === 'open';
    const pickup = c.stage === 'pickup';
    const devOpen = open && !pickup; // a pickup checkup keeps the intake checkup's details
    const dis = devOpen ? '' : ' disabled';
    const device = [c.brand, c.model].filter(Boolean).join(' ');
    const about = [
      t('checkup.about', { stage: t(pickup ? 'checkups.stage.pickup' : 'checkups.stage.intake'), template: c.template.name, version: c.template.version, name: c.created_by, date: c.created_at }),
      c.completed_at ? t('checkup.completed_on', { date: c.completed_at }) : '',
      c.signed_at ? t('checkup.signed_on', { date: c.signed_at }) : '',
    ].filter(Boolean).join(' ');
    const hours = [4, 24, 48, 72];
    shell(`<p><button type="button" class="plain" data-action="back">${esc(t('checkup.back'))}</button></p>
      <h1>${esc(t('checkup.title', { id: c.id, device }))}</h1>
      ${pickup ? `<p class="row">${esc(t('checkup.pickup_for', { id: c.intake_id }))} <button type="button" class="plain" data-open-pair="${esc(c.intake_id)}">${esc(t('checkup.open_n', { id: c.intake_id }))}</button></p>` : ''}
      <p>${esc(about)}</p>
      <p id="summary" class="msg" role="status">${esc(summaryText(c.summary))}</p>
      ${c.imei_serial ? '<p id="device-history" class="row"></p>' : ''}
      <details${open && !c.model ? ' open' : ''}><summary>${esc(t('checkup.device_customer'))}</summary>
        <form id="device-form">
          ${pickup ? `<p class="hint">${esc(t('checkup.from_intake'))}</p>` : ''}
          <label>${esc(t('checkup.brand'))} <input name="brand" maxlength="60" value="${esc(c.brand)}"${dis}></label>
          <label>${esc(t('checkup.model'))} <input name="model" required maxlength="80" value="${esc(c.model)}"${dis}></label>
          <label>${esc(t('checkup.imei'))} <input name="imei_serial" maxlength="40" value="${esc(c.imei_serial)}"${dis}></label>
          <label>${esc(t('checkup.ticket'))} <input name="ticket_ref" maxlength="40" value="${esc(c.ticket_ref)}"${dis}></label>
          <label>${esc(t('checkup.customer_name'))} <input name="customer_name" maxlength="100" value="${esc(c.customer_name)}"${dis}></label>
          <label>${esc(t('checkup.customer_phone'))} <input name="customer_phone" type="tel" maxlength="40" value="${esc(c.customer_phone)}"${dis}></label>
          ${devOpen ? `<button type="submit">${esc(t('checkup.save_details'))}</button>` : ''}
        </form>
      </details>
      ${open && c.items.some((i) => i.kind === 'web') ? `<h2>${esc(t('checkup.phone_tests'))}</h2>
      <div id="phone-session"><p>${esc(t('checkup.phone_intro'))}</p>
        <p class="row"><button type="button" class="primary" data-action="session">${esc(t('checkup.show_qr'))}</button></p>
        ${pickup ? '' : `<details class="remote-test"><summary>${esc(t('checkup.remote_title'))}</summary>
          <p class="hint">${esc(t('checkup.remote_hint'))}</p>
          <p class="row"><label>${esc(t('checkup.remote_for'))} <select name="remote-hours">${hours.map((h) => `<option value="${h}"${h === 24 ? ' selected' : ''}>${esc(tn('checkup.hours', h))}</option>`).join('')}</select></label>
          <button type="button" data-action="remote-session">${esc(t('checkup.make_link'))}</button></p>
        </details>`}</div>` : ''}
      <h2>${esc(t('checkup.checklist'))}</h2>
      <div id="items" class="results">${c.items.map((i) => resultItemHtml(i, open)).join('')}</div>
      ${pickup ? '<section id="compare" class="compare" aria-live="polite"></section>' : ''}
      <section id="condition" class="condition"></section>
      <p class="row">${open ? `<button type="button" class="primary" data-action="complete">${esc(t('checkup.complete'))}</button>` : c.signed_at ? '' : `<button type="button" class="plain" data-action="reopen">${esc(t('checkup.reopen'))}</button>`}</p>
      <section id="signature" class="signature"></section>
      <p class="row"><a class="button-link" data-action="label" href="/label.html?id=${esc(c.id)}" target="_blank" rel="noopener">${esc(t('checkup.print_label'))}</a></p>
      ${reportBlockHtml(c, open, pickup)}
      ${open ? '' : '<section id="shares" class="shares"></section>'}
      ${open ? '' : '<section id="pos" class="shares"></section>'}
      ${!pickup && c.status === 'completed' ? pickupBlockHtml(c) : ''}`);
    drawCondition(c);
    if (c.imei_serial) drawHistoryLine(c);
    if (!open) { drawShares(c); drawPos(c); }
    drawSignature(c);
    if (pickup) drawCompare(c.id, c.locked);
    for (const b of root.querySelectorAll('[data-open-pair]')) b.addEventListener('click', () => { stopPolling(); checkupId = Number(b.dataset.openPair); render(); });
    const startPickup = root.querySelector('[data-action="start-pickup"]');
    if (startPickup) startPickup.addEventListener('click', async () => {
      startPickup.disabled = true;
      try {
        const p = await api('POST', `/checkups/${c.id}/pickup`, {});
        stopPolling(); checkupId = p.id; notice(t('checkup.pickup_started', { id: p.id }));
      } catch (err) { notice(err.message, 'bad'); }
      render();
    });

    root.querySelector('[data-action="back"]').addEventListener('click', () => { stopPolling(); checkupId = null; render(); });
    onSubmit('#device-form', async (data) => { await api('PUT', `/checkups/${c.id}`, data); notice(t('checkup.saved')); render(); });
    const done = root.querySelector('[data-action="complete"]');
    if (done) done.addEventListener('click', async () => {
      try { await api('POST', `/checkups/${c.id}/complete`, {}); notice(t('checkup.completed')); } catch (err) { notice(err.message, 'bad'); }
      render();
    });
    const again = root.querySelector('[data-action="reopen"]');
    if (again) again.addEventListener('click', async () => {
      try { await api('POST', `/checkups/${c.id}/reopen`, {}); notice(t('checkup.reopened')); } catch (err) { notice(err.message, 'bad'); }
      render();
    });
    if (open) for (const fs of root.querySelectorAll('fieldset.result')) bindResult(c.id, fs);
    const qrBtn = root.querySelector('[data-action="session"]');
    const remoteBtn = root.querySelector('[data-action="remote-session"]');
    if (remoteBtn) remoteBtn.addEventListener('click', () => startRemoteSession(c, Number(root.querySelector('[name="remote-hours"]').value)));
    if (qrBtn) {
      qrBtn.addEventListener('click', () => startPhoneSession(c));
      api('GET', `/checkups/${c.id}/session`).then((s) => { if (s.active && checkupId === c.id) showSessionState(c, s); }).catch(() => {});
    }
  }

  // One line on the checkup screen: how many other checkups this device has here.
  async function drawHistoryLine(c) {
    const box = root.querySelector('#device-history');
    let h;
    try { h = await api('GET', `/devices/history?imei_serial=${encodeURIComponent(c.imei_serial)}`); } catch { box.remove(); return; }
    if (checkupId !== c.id || !box.isConnected) return;
    const others = h.count - 1;
    box.innerHTML = `${esc(others > 0 ? tn('checkup.others', others) : t('checkup.first_here'))} <button type="button" class="plain" data-history="${esc(h.imei_serial)}">${esc(t('checkups.device_history'))}</button>`;
    box.querySelector('[data-history]').addEventListener('click', () => openHistory(h.imei_serial));
  }

  function reportBlockHtml(c, open, pickup) {
    const kind = pickup ? 'pickup' : 'intake';
    if (open) return `<p class="hint">${esc(t(`checkup.report.waits_${kind}`))}</p>`;
    const link = `<p class="row"><a class="button-link" data-action="report" href="/report.html?id=${esc(c.id)}" target="_blank" rel="noopener">${esc(t(`checkup.report.open_${kind}`))}</a></p>`;
    return `<h2>${esc(t(`checkup.report.title_${kind}`))}</h2><p>${esc(t(`checkup.report.text_${kind}`))}</p>${link}`;
  }

  // Private share links: the customer's copy of the report by link instead of on paper. The
  // link is shown once, right after it is made; the list shows every link with Revoke.
  const SHARE_STATE = { live: 'Works', expired: 'Ended', revoked: 'Revoked' };
  const shortTime = (v) => { const d = new Date(v); return v && !Number.isNaN(d.getTime()) ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : String(v || ''); };
  async function drawShares(c, made = null) {
    const box = root.querySelector('#shares');
    if (!box) return;
    let links = [];
    try { links = await api('GET', `/checkups/${c.id}/shares`); } catch (err) { box.innerHTML = `<p class="msg bad">${esc(err.message)}</p>`; return; }
    if (checkupId !== c.id) return;
    const what = c.stage === 'pickup' ? 'the before and after report' : 'the intake report';
    box.innerHTML = `<h2>Share link for the customer</h2>
      <p>Send the customer a private link to ${what} instead of paper. It is read only, carries no parts links and leaves out the customer's phone number. Anyone with the link can read it, so you can end it at any time.</p>
      <form id="share-form">
        <label>The link works for <select name="days">
          <option value="1">1 day</option><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option><option value="365">1 year</option><option value="0">No end date</option>
        </select></label>
        <label class="choice"><input type="checkbox" name="photos"> Include the condition photos</label>
        <button type="submit">Make a share link</button>
      </form>
      ${made ? `<div class="share-made" role="status"><p><strong>Copy this link now.</strong> It is shown only once.</p>
        <p class="row"><input class="key" readonly value="${esc(made.url)}" aria-label="Share link" data-share-url> <button type="button" class="plain" data-action="copy-share">Copy</button></p></div>` : ''}
      ${links.length ? `<div class="table-wrap"><table class="share-links"><thead><tr><th>Made</th><th>Photos</th><th>Ends</th><th>Opened</th><th>State</th><th></th></tr></thead>
        <tbody>${links.map((l) => `<tr><td>${esc(shortTime(l.created_at))}${l.created_by ? `, ${esc(l.created_by)}` : ''}</td><td>${l.photos ? 'Yes' : 'No'}</td><td>${esc(l.expires_at ? shortTime(l.expires_at) : 'No end date')}</td><td>${esc(l.opened_count)}${l.last_opened_at ? `, last ${esc(shortTime(l.last_opened_at))}` : ''}</td><td>${esc(SHARE_STATE[l.state] || l.state)}${l.revoked_by ? ` by ${esc(l.revoked_by)}` : ''}</td>
          <td>${l.state === 'live' ? `<button type="button" class="plain" data-revoke-share="${esc(l.id)}">Revoke</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">No share links yet.</p>'}`;
    const form = box.querySelector('#share-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const l = await api('POST', `/checkups/${c.id}/shares`, { days: Number(form.days.value), photos: form.photos.checked });
        await drawShares(c, l);
      } catch (err) { btn.disabled = false; box.insertAdjacentHTML('beforeend', `<p class="msg bad" role="alert">${esc(err.message)}</p>`); }
    });
    const copy = box.querySelector('[data-action="copy-share"]');
    if (copy) copy.addEventListener('click', async () => {
      const input = box.querySelector('[data-share-url]');
      input.select();
      try { await navigator.clipboard.writeText(input.value); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select and copy it'; }
    });
    for (const b of box.querySelectorAll('[data-revoke-share]')) b.addEventListener('click', async () => {
      b.disabled = true;
      try { await api('DELETE', `/checkups/${c.id}/shares/${b.dataset.revokeShare}`); await drawShares(c); } catch (err) { b.disabled = false; box.insertAdjacentHTML('beforeend', `<p class="msg bad" role="alert">${esc(err.message)}</p>`); }
    });
  }

  // On a completed intake checkup: start the pickup checkup once the customer has signed,
  // or open the one that exists.
  function pickupBlockHtml(c) {
    const title = `<h2>${esc(t('checkup.pickup_title'))}</h2>`;
    if (c.pickup_id) return `${title}<p class="row">${esc(t('checkup.pickup_belongs', { id: c.pickup_id }))} <button type="button" class="plain" data-open-pair="${esc(c.pickup_id)}">${esc(t('checkup.open_n', { id: c.pickup_id }))}</button></p>`;
    if (!c.signed_at) return `${title}<p class="hint">${esc(t('checkup.pickup_wait'))}</p>`;
    return `${title}<p>${esc(t('checkup.pickup_text'))}</p>
      <p class="row"><button type="button" class="primary" data-action="start-pickup">${esc(t('checkup.start_pickup'))}</button></p>`;
  }

  // The before and after comparison on a pickup checkup. A flagged item (passed at drop-off,
  // not now) needs a written explanation before the customer signs. Drawn again after
  // every answer, without touching the checklist.
  const CHANGES = ['same', 'better', 'flagged', 'changed'];
  const changeText = (v) => (CHANGES.includes(v) ? t(`compare.change.${v}`) : v);
  const answerLabel = (a, unit) => `${outcomeText(a.outcome, a)}${a.value === null || a.value === undefined ? '' : `, ${a.value}${unit ? ` ${unit}` : ''}`}`;
  async function drawCompare(id, locked) {
    const box = root.querySelector('#compare');
    if (!box) return;
    let cmp;
    try { cmp = await api('GET', `/checkups/${id}/compare`); } catch (err) { box.innerHTML = `<p class="msg bad" role="alert">${esc(err.message)}</p>`; return; }
    if (checkupId !== id) return;
    const open = cmp.unexplained.length;
    const msg = open ? tn('compare.unexplained', open) : t(cmp.flagged.length ? 'compare.all_explained' : 'compare.nothing');
    box.innerHTML = `<h2>${esc(t('compare.title'))}</h2>
      <p class="msg ${open ? 'bad' : cmp.flagged.length ? '' : 'good'}" data-compare-msg>${esc(msg)}</p>
      <div class="table-wrap"><table class="compare-table">
        <thead><tr><th>${esc(t('compare.item'))}</th><th>${esc(t('compare.at_dropoff'))}</th><th>${esc(t('compare.now'))}</th><th>${esc(t('compare.change'))}</th></tr></thead>
        <tbody>${cmp.items.map((i) => `<tr class="is-${esc(i.change)}"><td>${esc(i.label)}</td><td>${esc(answerLabel(i.intake, i.unit))}</td><td>${esc(answerLabel(i.pickup, i.unit))}</td><td>${esc(changeText(i.change))}</td></tr>`).join('')}</tbody>
      </table></div>
      ${cmp.items.filter((i) => i.change === 'flagged').map((i) => `<form class="explain" data-explain="${esc(i.key)}">
        <label>${esc(t('compare.what_happened', { label: i.label }))} <small>${esc(t('compare.shown'))}</small>
          <textarea name="text" maxlength="1000" required${locked ? ' disabled' : ''}>${esc(i.explanation ? i.explanation.text : '')}</textarea></label>
        ${locked ? '' : `<button type="submit">${esc(t('compare.save'))}</button>`}
        <p class="saved" role="status">${esc(i.explanation ? t('compare.saved_by', { name: i.explanation.written_by }) : t('compare.none'))}</p>
      </form>`).join('')}`;
    scrollTables();
    for (const f of box.querySelectorAll('form[data-explain]')) {
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const st = f.querySelector('.saved');
        st.textContent = t('checkup.saving');
        try { await api('PUT', `/checkups/${id}/explanations/${encodeURIComponent(f.dataset.explain)}`, { text: f.text.value }); drawCompare(id, locked); } catch (err) { st.textContent = err.message; st.classList.add('bad'); }
      });
    }
  }

  // Condition photos and damage marks (public/photos.js). After a change only this section
  // is drawn again, so answers being typed in the checklist are not touched.
  function drawCondition(c) {
    const box = root.querySelector('#condition');
    if (!box) return;
    window.OrcPhotos.mount(box, c, c.status === 'open', api, async (message, focus) => {
      const fresh = await api('GET', `/checkups/${c.id}`);
      if (checkupId !== c.id) return;
      drawCondition(fresh);
      const msg = root.querySelector('[data-condition-msg]');
      if (msg && message) msg.textContent = message;
      const target = focus && root.querySelector(`#condition ${focus}`);
      if (target) target.focus();
    });
  }

  // Customer signature, locking and history (public/signature.js).
  function drawSignature(c) {
    const box = root.querySelector('#signature');
    if (!box) return;
    window.OrcSignature.mount(box, c, api, async (message) => { notice(message); render(); }).catch((err) => {
      box.innerHTML = `<p class="msg bad" role="alert">${esc(err.message)}</p>`;
    });
  }

  // Phone tests: shows the QR code with the one-time link, then checks for new results
  // every few seconds until the session ends. The link is shown once; starting again
  // makes a new link and ends the old one.
  let pollTimer = null;
  const stopPolling = () => { if (pollTimer) clearTimeout(pollTimer); pollTimer = null; };
  const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  async function startPhoneSession(c) {
    const box = root.querySelector('#phone-session');
    let s;
    try { s = await api('POST', `/checkups/${c.id}/session`, {}); } catch (err) { notice(err.message, 'bad'); return render(); }
    box.innerHTML = `<div class="qr-box">
        <p>Ask the customer to scan this with their phone camera. The link works for ${esc(s.minutes)} minutes, until ${esc(clock(s.expires_at))}.</p>
        <div data-qr></div>
        <p class="hint">Or open this link on the phone: <span class="key">${esc(s.url)}</span></p>
        <p class="muted" data-session-state role="status">Waiting for the phone to open the link.</p>
        <p class="row"><button type="button" class="plain" data-action="end-session">End the phone session</button></p>
      </div>`;
    try { box.querySelector('[data-qr]').appendChild(window.OrcQr.svg(s.url, 'QR code with the phone test link')); } catch (err) { box.querySelector('[data-qr]').textContent = err.message; }
    if (/^http:\/\/(localhost|127\.)/.test(s.url)) box.querySelector('[data-session-state]').insertAdjacentHTML('beforebegin', '<p class="msg bad">This address only works on this computer. Set the public address under Settings so a phone can reach it.</p>');
    box.querySelector('[data-action="end-session"]').addEventListener('click', async () => {
      stopPolling();
      try { await api('DELETE', `/checkups/${c.id}/session`); notice('Phone session ended.'); } catch (err) { notice(err.message, 'bad'); }
      render();
    });
    poll(c);
  }

  // Remote self-test: the link is shown once with a ready message staff can copy into their
  // own text or chat app. Nothing is sent from here.
  const dayTime = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  async function startRemoteSession(c, hours) {
    const box = root.querySelector('#phone-session');
    let s;
    try { s = await api('POST', `/checkups/${c.id}/session`, { remote: true, hours }); } catch (err) { notice(err.message, 'bad'); return render(); }
    // Plain text for the customer's message; it is escaped where it is shown below.
    const shopName = String(state.status.shop_name || '');
    const message = `${shopName}: before you bring in your ${c.model || 'phone'}, please open this link on it and run the quick tests. ${s.url} The link works until ${dayTime(s.expires_at)}.`;
    box.innerHTML = `<div class="qr-box">
        <p>Send this link to the customer. It works until ${esc(dayTime(s.expires_at))}, for this checkup only, and stops when you show the QR code or make a new link.</p>
        <p><span class="key" data-remote-url>${esc(s.url)}</span></p>
        <label>Message you can send <textarea rows="4" readonly data-remote-message>${esc(message)}</textarea></label>
        <p class="row"><button type="button" class="primary" data-action="copy-remote">Copy the message</button>
          ${navigator.share ? '<button type="button" data-action="share-remote">Share</button>' : ''}</p>
        <p class="muted" data-session-state role="status">Waiting for the customer to open the link.</p>
        <p class="row"><button type="button" class="plain" data-action="end-session">End the link</button></p>
      </div>`;
    if (/^http:\/\/(localhost|127\.)/.test(s.url)) box.querySelector('[data-session-state]').insertAdjacentHTML('beforebegin', '<p class="msg bad">This address only works on this computer. Set the public address under Settings so a phone can reach it.</p>');
    box.querySelector('[data-action="copy-remote"]').addEventListener('click', async () => {
      const area = box.querySelector('[data-remote-message]');
      try { await navigator.clipboard.writeText(area.value); notice('Message copied.'); } catch { area.select(); notice('Select the message and copy it.', 'bad'); }
    });
    const shareBtn = box.querySelector('[data-action="share-remote"]');
    if (shareBtn) shareBtn.addEventListener('click', () => { navigator.share({ text: message }).catch(() => {}); });
    box.querySelector('[data-action="end-session"]').addEventListener('click', async () => {
      stopPolling();
      try { await api('DELETE', `/checkups/${c.id}/session`); notice('Link ended.'); } catch (err) { notice(err.message, 'bad'); }
      render();
    });
    poll(c);
  }

  // A session started earlier (for example before the page was reloaded) is shown without
  // its link, which is never stored.
  function showSessionState(c, s) {
    const box = root.querySelector('#phone-session');
    if (!box) return;
    const text = s.mode === 'remote'
      ? `A self-test link for home is open until ${esc(dayTime(s.expires_at))}${s.opened_at ? `; the customer opened it on ${esc(s.device || 'an unknown browser')}` : ''}. Showing the QR code or making a new link ends it.`
      : `A phone session is running until ${esc(clock(s.expires_at))}${s.device ? ` on ${esc(s.device)}` : ''}. Show the QR code again to make a new link; the old one then stops working.`;
    box.insertAdjacentHTML('afterbegin', `<p class="msg" role="status">${text}</p>`);
    poll(c);
  }

  function poll(c) {
    stopPolling();
    const seen = new Map(c.items.map((i) => [i.key, `${i.outcome}|${i.updated_at}`]));
    const tick = async () => {
      if (checkupId !== c.id || !root.querySelector('#phone-session')) return stopPolling();
      try {
        const [s, fresh] = await Promise.all([api('GET', `/checkups/${c.id}/session`), api('GET', `/checkups/${c.id}`)]);
        const state = root.querySelector('[data-session-state]');
        if (state) state.textContent = s.active ? (s.opened_at ? `The phone is connected (${s.device || 'unknown browser'}).` : (s.mode === 'remote' ? 'Waiting for the customer to open the link.' : 'Waiting for the phone to open the link.')) : (s.end_reason === 'finished' ? 'The customer finished the phone tests.' : 'The phone session has ended.');
        for (const item of fresh.items) {
          const sig = `${item.outcome}|${item.updated_at}`;
          if (seen.get(item.key) === sig) continue;
          seen.set(item.key, sig);
          const fs = [...root.querySelectorAll('fieldset.result')].find((f) => f.dataset.key === item.key);
          if (!fs || fs.contains(document.activeElement)) continue; // never redraw what staff is typing in
          const holder = document.createElement('div');
          holder.innerHTML = resultItemHtml(item, fresh.status === 'open');
          const next = holder.firstElementChild;
          fs.replaceWith(next);
          if (fresh.status === 'open') bindResult(c.id, next);
        }
        const sum = root.querySelector('#summary');
        if (sum) sum.textContent = summaryText(fresh.summary);
        if (!s.active) return stopPolling();
      } catch { /* try again on the next tick */ }
      pollTimer = setTimeout(tick, 4000);
    };
    pollTimer = setTimeout(tick, 2000);
  }

  // Saves one item as soon as its answer changes, then redraws only that item.
  function bindResult(id, fs) {
    const key = fs.dataset.key;
    const save = async () => {
      const picked = fs.querySelector('input[type="radio"]:checked');
      const valueEl = fs.querySelector('[data-r="value"]');
      const body = { outcome: picked ? picked.value : null, note: fs.querySelector('[data-r="note"]').value };
      if (valueEl) {
        body.value = valueEl.value === '' ? null : Number(valueEl.value);
        if (body.value !== null && !['pass', 'fail'].includes(body.outcome)) {
          fs.querySelector('.saved').textContent = t('checkup.value_needs');
          return;
        }
      }
      const status = fs.querySelector('.saved');
      status.textContent = t('checkup.saving');
      try {
        const c = await api('PUT', `/checkups/${id}/results/${encodeURIComponent(key)}`, body);
        const item = c.items.find((i) => i.key === key);
        const fresh = document.createElement('div');
        fresh.innerHTML = resultItemHtml(item, true);
        const next = fresh.firstElementChild;
        fs.replaceWith(next);
        bindResult(id, next);
        const sum = root.querySelector('#summary');
        if (sum) sum.textContent = summaryText(c.summary);
        if (c.stage === 'pickup') drawCompare(id, false);
      } catch (err) {
        status.textContent = err.message;
        status.classList.add('bad');
      }
    };
    for (const r of fs.querySelectorAll('input[type="radio"]')) r.addEventListener('change', save);
    for (const el of fs.querySelectorAll('[data-r]')) el.addEventListener('change', save);
  }

  function accountView() {
    shell(`<h1>${esc(t('nav.account'))}</h1>
      <p>${esc(t('account.who', { name: state.user.name, email: state.user.email, role: roleName(state.user.role) }))}</p>
      <h2>${esc(t('account.change_title'))}</h2>
      <form id="password">
        <label>${esc(t('account.current'))} <input name="current_password" type="password" required autocomplete="current-password"></label>
        <label>${esc(t('account.new'))} <small>${esc(t('staff.password_hint'))}</small><input name="new_password" type="password" required minlength="8" autocomplete="new-password"></label>
        <button type="submit">${esc(t('account.change'))}</button>
      </form>`);
    onSubmit('#password', async (data) => { await api('PUT', '/me/password', data); notice(t('account.changed')); render(); });
  }

  const VIEWS = { home: homeView, checkups: checkupsView, reports: reportsView, templates: templatesView, settings: settingsView, staff: staffView, export: exportView, keys: keysView, webhooks: webhooksView, pos: posView, account: accountView };

  async function render() {
    try {
      if (!state.status) state.status = await api('GET', '/status');
      useStaffLanguage();
      if (state.status.setup_required) return setupView();
      if (!state.user) return loginView();
      const page = PAGES.find(([id, , role]) => id === state.page && can(role)) ? state.page : 'home';
      state.page = page;
      await VIEWS[page]();
    } catch (err) {
      if (state.user === null && state.status && !state.status.setup_required) return loginView();
      root.innerHTML = `<main><h1>OpenRepair Checkup</h1><p class="msg bad" role="alert">${esc(err.message)}</p></main>`;
    }
  }

  (async () => {
    // A QR code on a report or label opens /?checkup=N: show that checkup after sign in.
    const wanted = Number(new URLSearchParams(location.search).get('checkup'));
    if (Number.isInteger(wanted) && wanted > 0) {
      checkupId = wanted; state.page = 'checkups';
      try { history.replaceState(null, '', '/'); } catch { /* the address keeps the number */ }
    }
    try { state.user = await api('GET', '/me'); } catch { state.user = null; }
    state.notice = null;
    render();
  })();
})();
