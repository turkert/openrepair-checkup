// Staff pages only: draws the two parts placements from data the server built.
// The server builds every link (src/parts.js). This file never builds or changes one,
// and it is not loaded on the customer's test pages, signed copy or share link.
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Placement 1: one link under a failed test. link comes from the API as parts_link.
  const findPartHtml = (link) => `<a class="parts-link" data-placement="find-part" target="_blank" rel="noopener" href="${esc(link.url)}">${esc(link.text)} on ${esc(link.supplier)}</a>`;

  // Placement 2: the panel on the intake report. panel comes from the API as parts_needed.
  const partsNeededHtml = (panel) => `<section class="parts-panel" data-placement="parts-needed">
    <h2>${esc(panel.title)}</h2>
    ${panel.rows.length ? `<ul>${panel.rows.map((r) => `<li><span>${esc(r.label || r.query)}</span> <a target="_blank" rel="noopener" href="${esc(r.url)}">Find this part on ${esc(panel.supplier)}</a></li>`).join('')}</ul>
    <button type="button" data-action="copy-parts">Copy list</button>` : '<p>No failed tests, so no parts are needed.</p>'}
  </section>`;

  // Wires the "Copy list" button inside root for the given panel.
  const bind = (root, panel) => {
    const btn = root.querySelector('[data-action="copy-parts"]');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(panel.copy_text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Copy failed'; }
    });
  };

  window.OrcParts = Object.freeze({ findPartHtml, partsNeededHtml, bind });
})();
