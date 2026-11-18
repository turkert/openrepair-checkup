// The staff web app: first run setup, sign in, shop settings, staff accounts and API keys.
// Plain JavaScript with no build step. It talks only to this app's own address.
(() => {
  const root = document.getElementById('app');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { status: null, user: null, page: 'home', notice: null };
  const rank = { tech: 1, manager: 2, admin: 3 };
  const can = (role) => state.user && rank[state.user.role] >= rank[role];

  async function api(method, path, body) {
    const res = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (!res.ok) {
      if (res.status === 401 && state.user) { state.user = null; render(); }
      throw new Error((data && data.error) || 'The app did not answer. Try again.');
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
      <h1>Set up OpenRepair Checkup</h1>
      <p>This copy is new. Create the owner account. You can add your staff afterwards.</p>
      ${noticeHtml()}
      <form id="setup" autocomplete="on">
        <label>Shop name <input name="shop_name" required maxlength="100" autocomplete="organization"></label>
        <label>Your name <input name="name" required maxlength="100" autocomplete="name"></label>
        <label>Email <input name="email" type="email" required autocomplete="username"></label>
        <label>Password <small>At least 8 characters.</small><input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
        ${state.status.setup_code_required ? '<label>Setup code <small>The SETUP_CODE value you set when you installed the app.</small><input name="setup_code" required autocomplete="off"></label>' : ''}
        <input type="hidden" name="timezone" value="${esc(zone)}">
        <button type="submit">Create the account</button>
      </form>
    </main>`;
    onSubmit('#setup', async (data) => {
      state.user = await api('POST', '/setup', data);
      state.status = await api('GET', '/status');
      notice('Your shop is set up.');
      render();
    });
  }

  function loginView() {
    root.innerHTML = `<main>
      <h1>${esc(state.status.shop_name)}</h1>
      <p class="muted">OpenRepair Checkup</p>
      ${noticeHtml()}
      <form id="login" autocomplete="on">
        <label>Email <input name="email" type="email" required autocomplete="username"></label>
        <label>Password <input name="password" type="password" required autocomplete="current-password"></label>
        <button type="submit">Sign in</button>
      </form>
    </main>`;
    onSubmit('#login', async (data) => { state.user = await api('POST', '/login', data); state.page = 'home'; render(); });
  }

  // ---- signed in
  const PAGES = [['home', 'Home', 'tech'], ['settings', 'Shop settings', 'tech'], ['staff', 'Staff', 'manager'], ['keys', 'API keys', 'admin'], ['account', 'My account', 'tech']];

  function shell(inner) {
    root.innerHTML = `<header class="top"><strong>${esc(state.status.shop_name)}</strong><span>${esc(state.user.name)} (${esc(state.user.role)}) <button type="button" class="plain" id="signout">Sign out</button></span></header>
      <nav aria-label="Sections">${PAGES.filter(([, , role]) => can(role)).map(([id, label]) => `<button type="button" data-page="${id}"${state.page === id ? ' aria-current="page"' : ''}>${label}</button>`).join('')}</nav>
      <main>${noticeHtml()}${inner}</main>`;
    root.querySelector('#signout').addEventListener('click', async () => { try { await api('POST', '/logout', {}); } catch { /* signed out anyway */ } state.user = null; render(); });
    for (const b of root.querySelectorAll('nav button')) b.addEventListener('click', () => { state.page = b.dataset.page; render(); });
  }

  async function homeView() {
    let health = 'Health check failed. The app did not answer.';
    try {
      const h = await (await fetch('/health')).json();
      const bad = Object.entries(h.checks).filter(([, v]) => v !== 'ok').map(([k, v]) => `${k}: ${v}`);
      health = h.ok ? `Health check passed. Version ${h.version}.` : `Health check failed. ${bad.join(', ')}`;
    } catch { /* keep the failure text */ }
    shell(`<h1>Home</h1>
      <p id="health" role="status">${esc(health)}</p>
      <p>Checkups, the phone tests and reports are not in this version yet. We're working on it.</p>
      <p>What you can do today: set your shop details, add staff accounts and create API keys.</p>`);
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
        <label>Keep photos for <small>Months. 0 keeps them until you delete them.</small><input name="photo_retention_months" type="number" min="0" max="120" step="1" value="${esc(s.photo_retention_months)}"${off}></label>
        ${can('admin') ? '<button type="submit">Save</button>' : ''}
      </form>`);
    onSubmit('#settings', async (data) => {
      data.photo_retention_months = Number(data.photo_retention_months);
      const saved = await api('PUT', '/settings', data);
      state.status.shop_name = saved.shop_name;
      notice('Saved.');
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

  let freshKey = null; // shown once, right after it is created
  async function keysView() {
    const keys = await api('GET', '/api-keys');
    const shown = freshKey; freshKey = null;
    shell(`<h1>API keys</h1>
      <p class="hint">A key lets another program use this app's API as a manager. Send it as "Authorization: Bearer" followed by the key.</p>
      ${shown ? `<p class="msg" role="status">Copy this key now. It is not shown again.<br><span class="key">${esc(shown)}</span></p>` : ''}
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

  function accountView() {
    shell(`<h1>My account</h1>
      <p>${esc(state.user.name)}, ${esc(state.user.email)}, role ${esc(state.user.role)}.</p>
      <h2>Change my password</h2>
      <form id="password">
        <label>Current password <input name="current_password" type="password" required autocomplete="current-password"></label>
        <label>New password <small>At least 8 characters.</small><input name="new_password" type="password" required minlength="8" autocomplete="new-password"></label>
        <button type="submit">Change password</button>
      </form>`);
    onSubmit('#password', async (data) => { await api('PUT', '/me/password', data); notice('Password changed. Other devices were signed out.'); render(); });
  }

  const VIEWS = { home: homeView, settings: settingsView, staff: staffView, keys: keysView, account: accountView };

  async function render() {
    try {
      if (!state.status) state.status = await api('GET', '/status');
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
    try { state.user = await api('GET', '/me'); } catch { state.user = null; }
    state.notice = null;
    render();
  })();
})();
