// Phone tests, batch 1: the touch screen (grid and multitouch) and the display (solid colour
// screens for dead pixels, lines and patches). Loaded by public/test.html after tests-kit.js
// and before test.js. Each test registers itself in window.OrcPhoneTests.
//
// A test hands back { outcome: 'pass' | 'fail' | 'not_supported', note, detail }, or null
// when the person stops it (nothing is sent then). Nothing here talks to the network;
// test.js sends the result to the shop's own copy of the app.
(function (root) {
  'use strict';
  const T = (root.OrcPhoneTests = root.OrcPhoneTests || {});
  const kit = () => root.OrcTestKit;
  const NOTE_MAX = 300;

  const IPHONE_EDGES = 'Not full screen on this phone, so the thin strips under the browser bars at the top and bottom were not tested. Check those by hand.';

  // Sets the stage up for a full screen test and gives back a function that undoes it.
  function takeOver(stage) {
    const full = kit().fullscreen(stage); // first, while the tap that started the test still counts
    const release = kit().keepAwake();
    stage.classList.add('test-full');
    stage.innerHTML = '';
    return {
      full,
      done() {
        release();
        kit().exitFullscreen();
        stage.classList.remove('test-full');
        stage.style.backgroundColor = '';
        stage.innerHTML = '';
      },
    };
  }

  // A tap that ends one step must not land on a button that just appeared under the finger.
  function settle(row) {
    const list = [...row.querySelectorAll('button')];
    for (const b of list) b.disabled = true;
    setTimeout(() => { for (const b of list) b.disabled = false; }, 600);
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // ---- Touch screen: every square of a grid must light up, then two or more fingers at once.

  T.touch = {
    supported() {
      const n = root.navigator || {};
      const touch = (Number(n.maxTouchPoints) || 0) > 0 || 'ontouchstart' in root;
      if (!touch) return 'this browser reports no touch screen';
      if (typeof root.PointerEvent !== 'function') return 'this browser is too old for the touch test';
      return true;
    },

    run(ui) {
      const stage = ui.stage;
      const screen = takeOver(stage);
      const maxPoints = Number((root.navigator || {}).maxTouchPoints) || 0;

      return new Promise((resolve) => {
        const canvas = el('canvas', 'test-canvas');
        canvas.setAttribute('aria-hidden', 'true');
        const panel = el('div', 'test-panel');
        const say = el('p', 'test-say');
        const count = el('p', 'test-count');
        count.setAttribute('role', 'status');
        const buttons = el('p', 'test-buttons');
        panel.append(say, count, buttons);
        stage.append(canvas, panel);
        const ctx = canvas.getContext('2d');

        let step = 'grid';
        let g = null;
        let touched = new Set();
        let restarted = false;
        const last = new Map(); // pointer id -> { x, y }
        let most = 0;
        let finishShown = false;
        let ended = false;

        function finish(result) {
          if (ended) return;
          ended = true;
          stage.removeEventListener('pointerdown', down);
          stage.removeEventListener('pointermove', move);
          stage.removeEventListener('pointerup', up);
          stage.removeEventListener('pointercancel', up);
          root.removeEventListener('resize', resized);
          screen.done();
          resolve(result);
        }

        function size() {
          const dpr = root.devicePixelRatio || 1;
          const w = stage.clientWidth || root.innerWidth;
          const h = stage.clientHeight || root.innerHeight;
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          return { w, h };
        }

        function setButtons(list) {
          buttons.innerHTML = '';
          for (const [text, cls, fn] of list) buttons.append(kit().button(text, cls, fn));
        }

        function drawGrid() {
          const { w, h } = size();
          ctx.fillStyle = '#1b1d22';
          ctx.fillRect(0, 0, w, h);
          for (let k = 0; k < g.cols * g.rows; k++) {
            const c = k % g.cols;
            const r = Math.floor(k / g.cols);
            ctx.fillStyle = touched.has(k) ? '#1b7a3d' : '#3a3f48';
            ctx.fillRect(c * g.cellW + 1, r * g.cellH + 1, g.cellW - 2, g.cellH - 2);
          }
        }

        function paintCells(list) {
          ctx.fillStyle = '#1b7a3d';
          for (const k of list) {
            const c = k % g.cols;
            const r = Math.floor(k / g.cols);
            ctx.fillRect(c * g.cellW + 1, r * g.cellH + 1, g.cellW - 2, g.cellH - 2);
          }
        }

        function showProgress() {
          const total = g.cols * g.rows;
          count.textContent = `${touched.size} of ${total} squares`;
        }

        function startGrid(message) {
          step = 'grid';
          const { w, h } = size();
          g = kit().gridSize(w, h);
          touched = new Set();
          drawGrid();
          say.textContent = message || 'Slide one finger over every grey square until it turns green. Go right up to the edges and corners. You can slide under this box too.';
          showProgress();
          setButtons([
            ['Some squares do not respond', 'plain', () => {
              const total = g.cols * g.rows;
              const missed = [];
              for (let k = 0; k < total; k++) if (!touched.has(k)) missed.push(k);
              finish(result('fail', `${missed.length} of ${total} squares did not respond to touch.`, { missed }));
            }],
            ['Stop', 'plain', () => finish(null)],
          ]);
        }

        function startMulti() {
          step = 'multi';
          most = last.size;
          finishShown = false;
          const { w, h } = size();
          ctx.fillStyle = '#1b1d22';
          ctx.fillRect(0, 0, w, h);
          if (maxPoints === 1) {
            finish(result('pass', 'Every square responded. This phone reports one touch point only, so multitouch was not tested.', {}));
            return;
          }
          say.textContent = 'Now put two fingers on the screen at the same time, anywhere. Try three or more if you like.';
          count.textContent = 'Most fingers at once: 0';
          setButtons([
            ['Two fingers do not register', 'plain', () => finish(result('fail', `Every square responded, but two fingers at once did not register (most seen: ${most}).`, {}))],
            ['Stop', 'plain', () => finish(null)],
          ]);
          settle(buttons);
        }

        function drawFingers() {
          const w = stage.clientWidth || root.innerWidth;
          const h = stage.clientHeight || root.innerHeight;
          ctx.fillStyle = '#1b1d22';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#8ab4ff';
          for (const p of last.values()) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 36, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        function result(outcome, text, extra) {
          const total = g ? g.cols * g.rows : 0;
          const note = [text, screen.full ? '' : IPHONE_EDGES].filter(Boolean).join(' ').slice(0, NOTE_MAX);
          const missed = (extra.missed || []).slice(0, 400);
          return {
            outcome,
            note,
            detail: {
              cols: g ? g.cols : 0,
              rows: g ? g.rows : 0,
              squares: total,
              squares_missed: extra.missed ? extra.missed.length : 0,
              missed,
              most_fingers: most,
              touch_points_reported: maxPoints,
              fullscreen: screen.full,
              restarted,
              viewport: `${Math.round(stage.clientWidth || 0)}x${Math.round(stage.clientHeight || 0)}`,
            },
          };
        }

        function point(e) {
          const r = stage.getBoundingClientRect();
          return { x: e.clientX - r.left, y: e.clientY - r.top };
        }

        function down(e) {
          if (e.target && e.target.closest && e.target.closest('button')) return;
          if (e.pointerType === 'mouse' && !(e.buttons & 1)) return;
          const p = point(e);
          last.set(e.pointerId, p);
          if (step === 'grid') {
            const k = kit().cellAt(g, p.x, p.y);
            if (k >= 0 && !touched.has(k)) { touched.add(k); paintCells([k]); showProgress(); }
          } else {
            most = Math.max(most, last.size);
            count.textContent = `Most fingers at once: ${most}`;
            drawFingers();
            if (most >= 2 && !finishShown) {
              finishShown = true;
              setButtons([
                ['Finish', 'primary', () => finish(result('pass', `Every square responded. Up to ${most} fingers at once registered.`, {}))],
                ['Stop', 'plain', () => finish(null)],
              ]);
            }
          }
          if (e.cancelable) e.preventDefault();
        }

        function move(e) {
          if (!last.has(e.pointerId)) return;
          const p = point(e);
          const from = last.get(e.pointerId);
          last.set(e.pointerId, p);
          if (step === 'grid') {
            const fresh = kit().cellsOnLine(g, from.x, from.y, p.x, p.y).filter((k) => !touched.has(k));
            if (fresh.length) {
              for (const k of fresh) touched.add(k);
              paintCells(fresh);
              showProgress();
            }
          } else {
            drawFingers();
          }
          if (e.cancelable) e.preventDefault();
        }

        function up(e) {
          last.delete(e.pointerId);
          if (step === 'grid' && g && touched.size === g.cols * g.rows) setTimeout(() => { if (step === 'grid') startMulti(); }, 250);
          if (step === 'multi') drawFingers();
        }

        // Turning the phone or entering fullscreen changes the size: the grid starts again.
        let timer = null;
        function resized() {
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (ended) return;
            if (step === 'grid') {
              if (touched.size) restarted = true;
              startGrid(touched.size ? 'The screen size changed, so the grid started again. Slide one finger over every grey square.' : undefined);
            } else size();
          }, 200);
        }

        stage.addEventListener('pointerdown', down);
        stage.addEventListener('pointermove', move);
        stage.addEventListener('pointerup', up);
        stage.addEventListener('pointercancel', up);
        root.addEventListener('resize', resized);
        startGrid();
      });
    },
  };

  // ---- Display: solid colour screens. A person looks; the app cannot see the screen.

  const COLOURS = Object.freeze([
    ['black', 'Black', '#000000'],
    ['white', 'White', '#ffffff'],
    ['red', 'Red', '#ff0000'],
    ['green', 'Green', '#00ff00'],
    ['blue', 'Blue', '#0000ff'],
    ['grey', 'Grey', '#808080'],
  ]);

  T.display = {
    COLOURS,
    supported() { return true; },

    run(ui) {
      const stage = ui.stage;
      const screen = takeOver(stage);

      return new Promise((resolve) => {
        let ended = false;
        let i = -1;
        let rounds = 0;

        function finish(r) {
          if (ended) return;
          ended = true;
          stage.removeEventListener('pointerup', next);
          screen.done();
          resolve(r);
        }

        function panel(title, text) {
          stage.innerHTML = '';
          stage.style.backgroundColor = '';
          stage.classList.remove('test-colour');
          const box = el('div', 'test-ask');
          box.append(el('h2', '', title));
          if (text) box.append(el('p', '', text));
          stage.append(box);
          return box;
        }

        function intro() {
          const box = panel('Display check', `You will see ${COLOURS.length} plain colour screens. Look closely at each one for dots, lines, dark or bright patches, shadows of old images, or uneven colour. Tap anywhere to go to the next colour.`);
          const row = el('p', 'test-buttons');
          row.append(kit().button('Show the first colour', 'primary', (e) => { e.stopPropagation(); i = -1; rounds += 1; showNext(); }));
          row.append(kit().button('Stop', 'plain', (e) => { e.stopPropagation(); finish(null); }));
          box.append(row);
        }

        function showNext() {
          i += 1;
          if (i >= COLOURS.length) return ask();
          stage.innerHTML = '';
          stage.classList.add('test-colour');
          stage.style.backgroundColor = COLOURS[i][2];
          const sr = el('p', 'visually-hidden', `${COLOURS[i][1]} screen, ${i + 1} of ${COLOURS.length}. Tap to continue.`);
          sr.setAttribute('role', 'status');
          stage.append(sr);
        }

        // Taps are taken on pointerup: some phones drop the click after a full screen change.
        function next(e) {
          if (e && e.isPrimary === false) return;
          if (e && e.pointerType === 'mouse' && e.button !== 0) return;
          if (e && e.target && e.target.closest && e.target.closest('button, label, input')) return;
          if (stage.classList.contains('test-colour')) showNext();
        }

        function note(text) {
          return [text, screen.full ? '' : IPHONE_EDGES.replace('were not tested', 'were not shown in colour')].filter(Boolean).join(' ').slice(0, NOTE_MAX);
        }

        function ask() {
          const box = panel('What did you see?', 'Did any colour screen show dots, lines, patches, shadows or uneven colour?');
          const row = el('p', 'test-buttons');
          row.append(kit().button('No, every screen looked clean', 'primary', () => finish({
            outcome: 'pass', note: note('Every colour screen looked clean.'), detail: { colours: COLOURS.map((c) => c[0]), problem_on: [], fullscreen: screen.full, rounds },
          })));
          row.append(kit().button('Yes, I saw a problem', 'plain', pick));
          row.append(kit().button('Show the colours again', 'plain', () => { i = -1; rounds += 1; showNext(); }));
          row.append(kit().button('Stop', 'plain', () => finish(null)));
          box.append(row);
          settle(row);
        }

        function pick() {
          const box = panel('On which colours?', 'Tick every colour where you saw the problem.');
          const list = el('div', 'test-ticks');
          for (const [key, name] of COLOURS) {
            const label = el('label', 'tick');
            const input = el('input');
            input.type = 'checkbox';
            input.value = key;
            label.append(input, document.createTextNode(` ${name}`));
            list.append(label);
          }
          box.append(list);
          const row = el('p', 'test-buttons');
          row.append(kit().button('Send', 'primary', () => {
            const on = [...list.querySelectorAll('input:checked')].map((x) => x.value);
            const names = COLOURS.filter((c) => on.includes(c[0])).map((c) => c[1].toLowerCase());
            finish({
              outcome: 'fail',
              note: note(names.length ? `Display problem seen on: ${names.join(', ')}.` : 'Display problem seen; the colour was not chosen.'),
              detail: { colours: COLOURS.map((c) => c[0]), problem_on: on, fullscreen: screen.full, rounds },
            });
          }));
          row.append(kit().button('Back', 'plain', ask));
          box.append(row);
        }

        stage.addEventListener('pointerup', next);
        intro();
      });
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
