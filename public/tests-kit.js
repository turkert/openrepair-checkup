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
// OrcTestKit.levelDb(samples) loudness of a block of audio samples in dBFS (0 is the loudest).
// OrcTestKit.heard(floor, peak) true when the microphone clearly picked up a sound.
// OrcTestKit.beepCount(rnd)  how many beeps the loudspeaker test plays (2 to 5, chosen at random).
// OrcTestKit.mediaReason()   why this page cannot use the camera or microphone, or '' when it can.
// OrcTestKit.mediaError(e, what) turns a camera or microphone error into a result.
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

  // ---- Sound

  // Root mean square of the samples, in dBFS. Silence comes out as -100.
  function levelDb(samples) {
    let sum = 0;
    const n = samples ? samples.length : 0;
    for (let i = 0; i < n; i++) sum += samples[i] * samples[i];
    if (!n || sum <= 0) return -100;
    return Math.max(-100, Math.round(10 * Math.log10(sum / n) * 10) / 10);
  }

  // A sound counts as heard when it is at least 15 dB above the quiet level and not a whisper
  // from far away (louder than -50 dBFS). Room noise alone stays well under that.
  const RISE_DB = 15;
  const LOUD_DB = -50;
  function heard(floorDb, peakDb) {
    return Number.isFinite(floorDb) && Number.isFinite(peakDb) && peakDb >= LOUD_DB && peakDb - floorDb >= RISE_DB;
  }

  // The loudspeaker test plays a number of beeps the person has not seen, so the answer
  // shows they really heard them. rnd is a number from 0 to 1 (Math.random by default).
  function beepCount(rnd) {
    const r = Number.isFinite(rnd) ? rnd : Math.random();
    return 2 + Math.min(3, Math.max(0, Math.floor(r * 4)));
  }

  function audioContextClass() {
    const r = typeof window !== 'undefined' ? window : root;
    return r.AudioContext || r.webkitAudioContext || null;
  }

  // ---- Camera and microphone

  function mediaReason() {
    const r = typeof window !== 'undefined' ? window : root;
    if (r.isSecureContext === false) return 'this page is not on a secure (https) address, so the browser blocks the camera and microphone';
    const md = nav().mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function') return 'this browser does not let web pages use the camera or microphone';
    return '';
  }

  // what is 'camera' or 'microphone'. Saying no to the permission is not a broken part, so it
  // is reported as not possible, and the shop checks it at the counter.
  function mediaError(e, what) {
    const name = String((e && e.name) || '');
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return { outcome: 'not_supported', note: `Permission to use the ${what} was not given, so the test could not run. The shop checks it at the counter.`, detail: { error: name } };
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      return { outcome: 'fail', note: `The phone reported no working ${what}.`, detail: { error: name } };
    }
    return { outcome: 'not_supported', note: `The ${what} could not be started (${name || 'unknown error'}). It may be in use by another app. The shop checks it at the counter.`, detail: { error: name || 'unknown' } };
  }

  function el(tag, cls, text) {
    const e = doc().createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // A tap that ends one step must not land on a button that just appeared under the finger.
  function settle(row, ms = 600) {
    const list = [...row.querySelectorAll('button')];
    for (const b of list) b.disabled = true;
    setTimeout(() => { for (const b of list) b.disabled = false; }, ms);
  }

  const api = {
    fullscreen, fullscreenAvailable, exitFullscreen, keepAwake, button, gridSize, cellAt, cellsOnLine, isIPhone, CELL,
    levelDb, heard, beepCount, audioContextClass, mediaReason, mediaError, el, settle, RISE_DB, LOUD_DB,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OrcTestKit = api;
})(typeof window !== 'undefined' ? window : globalThis);
