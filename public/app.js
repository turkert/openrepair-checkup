// Shows whether this copy of the app is healthy. Talks only to this app's own address.
(async () => {
  const el = document.getElementById('health');
  try {
    const h = await (await fetch('/health')).json();
    const bad = Object.entries(h.checks).filter(([, v]) => v !== 'ok').map(([k, v]) => `${k}: ${v}`);
    el.textContent = h.ok ? `Health check passed. Version ${h.version}.` : `Health check failed. ${bad.join(', ')}`;
  } catch {
    el.textContent = 'Health check failed. The app did not answer.';
  }
})();
