// Shared helpers for the phone tests (public/tests-*.js). Loaded by public/test.html before
// the tests and before test.js. Nothing here talks to the network.
//
// OrcTestKit.fullscreen(el)  asks for fullscreen; returns true when the browser allows it.
//                            Must be called straight from the tap that started the test.
// OrcTestKit.exitFullscreen()
// OrcTestKit.keepAwake()     asks the browser to keep the screen on; returns a release function.
// OrcTestKit.button(text, cls, onClick) makes a <button>.
// OrcTestKit.gridSize(w, h)  how many columns and rows a touch grid gets for a screen size.
// OrcTestKit.cellsOnLine(...) the grid cells a finger crossed between two points.
// OrcTestKit.isIPhone()      true on an iPhone or iPod, where pages cannot go fully fullscreen.
//
// The same file loads in Node.js for the tests.
(function (root) {
  'use strict';

  const doc = () => (typeof document !== 'undefined' ? document : null);
  const nav = () => (typeof navigator !== 'undefined' ? navigator : {});

  function fullscreenAvailable(el) {
    const d = doc();
    return !!(d && d.fullscreenEnabled && el && typeof el.requestFullscreen === 'function');
  }

  function fullscreen(el) {
    if (!fullscreenAvailable(el)) return false;
    try {
      const p = el.requestFullscreen({ navigationUI: 'hide' });
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return true;
    } catch { return false; }
  }

  function exitFullscreen() {
    const d = doc();
    if (d && d.fullscreenElement && typeof d.exitFullscreen === 'function') {
      try { const p = d.exitFullscreen(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* already out */ }
    }
  }

  // Wake Lock keeps the screen on while a test runs. Browsers without it just carry on.
  function keepAwake() {
    let lock = null;
    let stopped = false;
    const n = nav();
    if (n.wakeLock && typeof n.wakeLock.request === 'function') {
      n.wakeLock.request('screen').then((l) => { if (stopped) l.release().catch(() => {}); else lock = l; }).catch(() => {});
    }
    return () => { stopped = true; if (lock) lock.release().catch(() => {}); lock = null; };
  }

  function button(text, cls, onClick) {
    const b = doc().createElement('button');
    b.type = 'button';
    b.className = cls || '';
    b.textContent = text;
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  // Cells of roughly 48 CSS pixels, never fewer than 6 across or 8 down.
  const CELL = 48;
  function gridSize(width, height) {
    const w = Math.max(1, Number(width) || 0);
    const h = Math.max(1, Number(height) || 0);
    const cols = Math.min(30, Math.max(6, Math.round(w / CELL)));
    const rows = Math.min(40, Math.max(8, Math.round(h / CELL)));
    return { cols, rows, cellW: w / cols, cellH: h / rows };
  }

  // Index of the cell under a point, or -1 when it is off the grid.
  function cellAt(g, x, y) {
    const c = Math.floor(x / g.cellW);
    const r = Math.floor(y / g.cellH);
    if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return -1;
    return r * g.cols + c;
  }

  // A fast swipe sends few points, so the cells between two points are filled in too.
  function cellsOnLine(g, x0, y0, x1, y1) {
    const out = new Set();
    const step = Math.max(1, Math.min(g.cellW, g.cellH) / 3);
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 0; i <= n; i++) {
      const k = cellAt(g, x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
      if (k >= 0) out.add(k);
    }
    return [...out];
  }

  function isIPhone() {
    const ua = String(nav().userAgent || '');
    return /\b(iPhone|iPod)\b/.test(ua);
  }

  const api = { fullscreen, fullscreenAvailable, exitFullscreen, keepAwake, button, gridSize, cellAt, cellsOnLine, isIPhone, CELL };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OrcTestKit = api;
})(typeof window !== 'undefined' ? window : globalThis);
