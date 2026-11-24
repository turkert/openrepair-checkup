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
// OrcTestKit.motionStats()   collects motion sensor readings and says what they showed.
// OrcTestKit.isLocalAddress(host) true for addresses only the shop's own network can reach.
// OrcTestKit.connectionType() 'wifi' or 'cellular' when the browser says so, else ''.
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

  // ---- Motion sensors

  // Readings in the units browsers use: acceleration in m/s2 including gravity, rotation in
  // degrees per second, orientation angles in degrees. A null value means the browser gave none.
  // Tilting a phone by 90 degrees moves about 9.8 m/s2 of gravity from one axis to another,
  // so a change of 5 m/s2 on any axis is a clear tilt. Resting, the total is about 9.8.
  const TILT_MS2 = 5;
  const TURN_DEG_S = 45;
  const ANGLE_DEG = 30;
  const G_LOW = 7;
  const G_HIGH = 12.5;
  const G_SAMPLES = 40;

  function motionStats() {
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const range = () => ({ min: Infinity, max: -Infinity });
    const widen = (r, v) => { if (v < r.min) r.min = v; if (v > r.max) r.max = v; };
    const span = (r) => (r.max >= r.min ? r.max - r.min : 0);
    const acc = { n: 0, x: range(), y: range(), z: range(), gSum: 0 };
    const rot = { n: 0, max: 0 };
    const ori = { n: 0, beta: range(), gamma: range() };

    return {
      add(m) {
        const ax = num(m.ax); const ay = num(m.ay); const az = num(m.az);
        if (ax !== null && ay !== null && az !== null) {
          acc.n += 1;
          widen(acc.x, ax); widen(acc.y, ay); widen(acc.z, az);
          acc.gSum += Math.hypot(ax, ay, az);
        }
        const rx = num(m.rx); const ry = num(m.ry); const rz = num(m.rz);
        if (rx !== null || ry !== null || rz !== null) {
          rot.n += 1;
          rot.max = Math.max(rot.max, Math.abs(rx || 0), Math.abs(ry || 0), Math.abs(rz || 0));
        }
        const beta = num(m.beta); const gamma = num(m.gamma);
        if (beta !== null || gamma !== null) {
          ori.n += 1;
          if (beta !== null) widen(ori.beta, beta);
          if (gamma !== null) widen(ori.gamma, gamma);
        }
      },

      // accelerometer, gyroscope, orientation: 'none' (no readings), 'still' (readings, no
      // movement yet) or 'moved'. The accelerometer can also be 'odd': its total stays far from
      // gravity over many readings. done is true when every sensor that gave readings moved.
      verdict() {
        const gravity = acc.n ? Math.round((acc.gSum / acc.n) * 10) / 10 : null;
        let accelerometer = 'none';
        if (acc.n) {
          if (acc.n >= G_SAMPLES && (gravity < G_LOW || gravity > G_HIGH)) accelerometer = 'odd';
          else accelerometer = Math.max(span(acc.x), span(acc.y), span(acc.z)) >= TILT_MS2 ? 'moved' : 'still';
        }
        const gyroscope = rot.n ? (rot.max >= TURN_DEG_S ? 'moved' : 'still') : 'none';
        const orientation = ori.n ? (Math.max(span(ori.beta), span(ori.gamma)) >= ANGLE_DEG ? 'moved' : 'still') : 'none';
        const readings = acc.n + rot.n + ori.n;
        const done = accelerometer === 'moved' && gyroscope !== 'still' && orientation !== 'still';
        return { accelerometer, gyroscope, orientation, gravity_ms2: gravity, readings, done };
      },
    };
  }

  // ---- Network

  // The phone can only reach a shop address like these over the shop's own Wi-Fi.
  function isLocalAddress(host) {
    const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1') return true;
    const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (m) {
      const a = Number(m[1]); const b = Number(m[2]);
      return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
    }
    return /^f[cd][0-9a-f]{2}:/.test(h) || h.startsWith('fe80:');
  }

  function connectionType() {
    const c = nav().connection;
    const t = c && typeof c.type === 'string' ? c.type : '';
    return t === 'wifi' || t === 'cellular' ? t : '';
  }

  const api = {
    motionStats, isLocalAddress, connectionType, TILT_MS2, TURN_DEG_S, ANGLE_DEG,
    fullscreen, fullscreenAvailable, exitFullscreen, keepAwake, button, gridSize, cellAt, cellsOnLine, isIPhone, CELL,
    levelDb, heard, beepCount, audioContextClass, mediaReason, mediaError, el, settle, RISE_DB, LOUD_DB,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OrcTestKit = api;
})(typeof window !== 'undefined' ? window : globalThis);
