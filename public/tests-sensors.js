// Phone tests, batch 3: motion sensors, vibration, battery level and charging, location and
// the network connection. Loaded by public/test.html after tests-media.js and before test.js.
// Each test registers itself in window.OrcPhoneTests and hands back { outcome, note, detail },
// or null when the person stops it.
//
// Where a person has to judge (how many buzzes they felt, which connection the phone uses)
// the person answers. Nothing is kept on the phone. The location test never reads where the
// phone is, only how accurate the fix was. Nothing here talks to the network itself: the
// network test asks test.js to time a request to this app's own /health page (ui.ping), and
// test.js sends the result.
(function (root) {
  'use strict';
  const T = (root.OrcPhoneTests = root.OrcPhoneTests || {});
  const kit = () => root.OrcTestKit;
  const nav = () => root.navigator || {};
  const NOTE_MAX = 300;
  const note = (...parts) => parts.filter(Boolean).join(' ').slice(0, NOTE_MAX);

  function takeOver(stage) {
    const release = kit().keepAwake();
    stage.classList.add('test-full');
    stage.innerHTML = '';
    return {
      done() {
        release();
        stage.classList.remove('test-full');
        stage.innerHTML = '';
      },
    };
  }

  function panel(stage, title, text) {
    stage.innerHTML = '';
    const box = kit().el('div', 'test-ask');
    box.append(kit().el('h2', '', title));
    if (text) box.append(kit().el('p', '', text));
    stage.append(box);
    return box;
  }

  function status(box, text) {
    const p = kit().el('p', '', text);
    p.setAttribute('role', 'status');
    box.append(p);
    return p;
  }

  function buttons(box, list, wait) {
    const row = kit().el('p', 'test-buttons');
    for (const [text, cls, fn] of list) row.append(kit().button(text, cls, fn));
    box.append(row);
    if (wait) kit().settle(row);
    return row;
  }

  // Runs one test inside a promise with a single way out, so every path cleans up once.
  function session(ui, body) {
    const screen = takeOver(ui.stage);
    const cleanups = [];
    return new Promise((resolve) => {
      let ended = false;
      const ctx = {
        stage: ui.stage,
        get ended() { return ended; },
        onEnd(fn) { cleanups.push(fn); },
        finish(r) {
          if (ended) return;
          ended = true;
          for (const fn of cleanups) { try { fn(); } catch { /* already undone */ } }
          screen.done();
          resolve(r);
        },
      };
      try { body(ctx); } catch (e) {
        ctx.finish({ outcome: 'not_supported', note: note(`The test could not start (${(e && e.name) || 'error'}). The shop checks it at the counter.`) });
      }
    });
  }

  // ---- Motion sensors: tilt and turn the phone; every sensor that gives readings must follow.

  const MOTION_WAIT_MS = 15000;
  const NO_READINGS_MS = 3000;
  const SEEN = { none: 'no readings', still: 'waiting for movement', moved: 'seen', odd: 'readings look wrong' };

  // iPhone (and newer Chrome) only gives motion readings after the person allows it from a tap.
  // Motion readings are needed; orientation angles are a bonus, so a no there only drops them.
  async function askPermission(C) {
    if (!C || typeof C.requestPermission !== 'function') return true;
    return (await C.requestPermission()) === 'granted';
  }

  T.motion = {
    supported() {
      if (typeof root.DeviceMotionEvent === 'undefined' && typeof root.DeviceOrientationEvent === 'undefined') return 'this browser does not give motion sensor readings to web pages';
      if (root.isSecureContext === false) return 'this page is not on a secure (https) address, so the browser blocks the motion sensors';
      return true;
    },

    run(ui) {
      return session(ui, (s) => {
        const stats = kit().motionStats();
        let timer = null;
        let started = 0;
        let asked = false;
        let tries = 0;

        const onMotion = (e) => {
          const a = e.accelerationIncludingGravity || {};
          const r = e.rotationRate || {};
          stats.add({ ax: a.x, ay: a.y, az: a.z, rx: r.alpha, ry: r.beta, rz: r.gamma });
        };
        const onOrientation = (e) => stats.add({ beta: e.beta, gamma: e.gamma });
        s.onEnd(() => {
          clearInterval(timer);
          root.removeEventListener('devicemotion', onMotion);
          root.removeEventListener('deviceorientation', onOrientation);
        });

        function detail(v) {
          return { accelerometer: v.accelerometer, gyroscope: v.gyroscope, orientation: v.orientation, gravity_ms2: v.gravity_ms2, readings: v.readings, permission_asked: asked, tries };
        }

        function passNote(v) {
          const parts = ['The accelerometer read gravity and followed the tilt.'];
          if (v.gyroscope === 'moved') parts.push('The gyroscope followed the turn.');
          else parts.push('The browser gave no gyroscope readings, so rotation was not checked; the shop checks it by hand if needed.');
          if (v.orientation === 'none') parts.push('No orientation readings were given.');
          return note(...parts);
        }

        function intro() {
          const box = panel(s.stage, 'Motion sensors check', 'Tap Start, then tilt the phone forward and back and turn it left and right, like a steering wheel. Hold it firmly.');
          buttons(box, [['Start', 'primary', start], ['Stop', 'plain', () => s.finish(null)]]);
        }

        async function start() {
          try {
            const before = !!((root.DeviceMotionEvent && root.DeviceMotionEvent.requestPermission) || (root.DeviceOrientationEvent && root.DeviceOrientationEvent.requestPermission));
            asked = before;
            if (!(await askPermission(root.DeviceMotionEvent))) {
              s.finish({ outcome: 'not_supported', note: note('Permission to use the motion sensors was not given, so the test could not run. The shop checks them at the counter.'), detail: { permission_asked: true } });
              return;
            }
          } catch (e) {
            s.finish({ outcome: 'not_supported', note: note(`The browser would not ask for motion sensor permission (${(e && e.name) || 'error'}). The shop checks them at the counter.`), detail: { permission_asked: true } });
            return;
          }
          let angles = true;
          try { angles = await askPermission(root.DeviceOrientationEvent); } catch { angles = false; }
          if (s.ended) return;
          root.addEventListener('devicemotion', onMotion);
          if (angles) root.addEventListener('deviceorientation', onOrientation);
          watch();
        }

        function watch() {
          tries += 1;
          started = Date.now();
          const box = panel(s.stage, 'Tilt and turn the phone');
          const lines = {
            accelerometer: status(box, ''),
            gyroscope: kit().el('p', '', ''),
            orientation: kit().el('p', '', ''),
          };
          box.append(lines.gyroscope, lines.orientation);
          buttons(box, [['Stop', 'plain', () => s.finish(null)]]);
          clearInterval(timer);
          timer = setInterval(() => {
            const v = stats.verdict();
            lines.accelerometer.textContent = `Tilt (accelerometer): ${SEEN[v.accelerometer]}`;
            lines.gyroscope.textContent = `Turn (gyroscope): ${SEEN[v.gyroscope]}`;
            lines.orientation.textContent = `Angle (orientation): ${SEEN[v.orientation]}`;
            const waited = Date.now() - started;
            if (v.done) { s.finish({ outcome: 'pass', note: passNote(v), detail: detail(v) }); return; }
            if (v.accelerometer === 'odd') {
              s.finish({ outcome: 'fail', note: note(`The accelerometer reads about ${v.gravity_ms2} m/s2 overall, where gravity alone is about 9.8. The sensor may be faulty.`), detail: detail(v) });
              return;
            }
            if (!v.readings && waited >= NO_READINGS_MS && tries === 1) {
              s.finish({ outcome: 'not_supported', note: note('The browser gave no motion sensor readings on this phone. The shop checks the sensors at the counter.'), detail: detail(v) });
              return;
            }
            if (waited >= MOTION_WAIT_MS) { clearInterval(timer); notSeen(v); }
          }, 250);
        }

        function notSeen(v) {
          const missing = ['accelerometer', 'gyroscope', 'orientation'].filter((k) => v[k] === 'still' || (k === 'accelerometer' && v[k] === 'none'));
          const box = panel(s.stage, 'Not all movement was picked up', `Not seen yet: ${missing.join(', ')}. Tilt and turn the phone further and a little faster, or mark it as a problem.`);
          buttons(box, [
            ['Try again', 'primary', watch],
            ['Mark as a problem', 'plain', () => s.finish({ outcome: 'fail', note: note(`The phone was moved, but these did not respond: ${missing.join(', ')}.`), detail: detail(v) })],
            ['Stop', 'plain', () => s.finish(null)],
          ], true);
        }

        intro();
      });
    },
  };

  // ---- Vibration: the phone buzzes 2 to 5 times; the person says how many they felt.

  const BUZZ_MS = 350;
  const BUZZ_GAP_MS = 450;

  T.vibration = {
    supported() {
      return typeof nav().vibrate === 'function' ? true : 'this browser cannot make the phone vibrate from a web page (iPhone browsers and Firefox cannot)';
    },

    run(ui) {
      return session(ui, (s) => {
        let count = 0;
        let plays = 0;
        let nothing = 0;
        const answers = [];
        s.onEnd(() => { try { nav().vibrate(0); } catch { /* nothing to stop */ } });
        const result = (outcome, text) => ({ outcome, note: note(text), detail: { buzzes: count, answers, plays } });

        function intro(message) {
          const box = panel(s.stage, 'Vibration check', message || 'Hold the phone in your hand. The phone will buzz a few times. Count the buzzes.');
          buttons(box, [['Buzz', 'primary', buzz], ['Stop', 'plain', () => s.finish(null)]], !!message);
        }

        function buzz() {
          count = kit().beepCount();
          plays += 1;
          const pattern = [];
          for (let i = 0; i < count; i++) pattern.push(BUZZ_MS, BUZZ_GAP_MS);
          pattern.pop();
          let ok = false;
          try { ok = nav().vibrate(pattern); } catch { ok = false; }
          if (ok === false) {
            s.finish(result('not_supported', 'The browser refused to vibrate the phone for this page. The shop checks the vibration motor at the counter.'));
            return;
          }
          const box = panel(s.stage, 'Count the buzzes');
          status(box, 'Buzzing...');
          setTimeout(ask, count * (BUZZ_MS + BUZZ_GAP_MS) + 300);
        }

        function ask() {
          if (s.ended) return;
          const box = panel(s.stage, 'How many buzzes did you feel?');
          const list = [];
          for (let n = 1; n <= 6; n++) list.push([String(n), 'plain answer', () => answer(n)]);
          buttons(box, list, true);
          buttons(box, [
            ['I felt nothing', 'plain', felt0],
            ['Buzz again', 'plain', buzz],
            ['Stop', 'plain', () => s.finish(null)],
          ], true);
        }

        // Vibration can be switched off in the phone's settings, so the first "nothing" asks
        // the person to check that before it counts as a fault.
        function felt0() {
          answers.push(0);
          nothing += 1;
          if (nothing >= 2) { s.finish(result('fail', 'No vibration was felt, also after checking that vibration is on in the phone settings.')); return; }
          intro('Check that vibration is turned on in the phone\'s sound or haptics settings and that battery saver is off, then try again.');
        }

        function answer(n) {
          answers.push(n);
          if (n === count) s.finish(result('pass', `The person felt all ${count} buzzes.`));
          else if (answers.length >= 3) s.finish(result('fail', `The number of buzzes felt did not match three times (last: ${count} sent, ${n} felt). The motor may be weak or cut out.`));
          else intro(`That did not match: the phone buzzed ${count} times. A new number comes next.`);
        }

        intro();
      });
    },
  };

  // ---- Battery level and charging: reads the level, then the phone must start charging
  // when the charger goes in. Health and cycle count are never available to a web page.

  const CHARGE_WAIT_MS = 30000;

  T.battery_level = {
    supported() {
      return typeof nav().getBattery === 'function' ? true : 'this browser does not share the battery level with web pages (iPhone browsers and Firefox do not)';
    },

    run(ui) {
      return session(ui, (s) => {
        let battery = null;
        let timer = null;
        let atStart = null;
        let level = null;
        let sawUnplugged = false;
        let t0 = 0;
        s.onEnd(() => clearInterval(timer));

        const pct = () => (battery ? Math.round(battery.level * 100) : null);
        const detail = (extra) => ({ level_percent: level, charging_at_start: atStart, ...extra });

        function intro() {
          const box = panel(s.stage, 'Battery and charging check', 'This reads the battery level and checks that the phone starts charging when the charger goes in. Have the charger and cable ready. Battery health and cycle count cannot be read by a web page; the shop reads them in the phone\'s settings.');
          buttons(box, [['Start', 'primary', start], ['Stop', 'plain', () => s.finish(null)]]);
        }

        async function start() {
          try { battery = await nav().getBattery(); } catch (e) {
            s.finish({ outcome: 'not_supported', note: note(`The browser would not share the battery level (${(e && e.name) || 'error'}). The shop checks charging at the counter.`) });
            return;
          }
          if (s.ended) return;
          level = pct();
          atStart = !!battery.charging;
          sawUnplugged = !atStart;
          wait();
        }

        function wait() {
          t0 = Date.now();
          const box = panel(s.stage, `Battery at ${pct()} percent`, sawUnplugged ? 'Plug in the charger now.' : 'The phone is charging. Unplug the charger, wait a moment, then plug it back in.');
          const line = status(box, '');
          buttons(box, [['Skip the charging check', 'plain', () => s.finish(null)]]);
          clearInterval(timer);
          timer = setInterval(() => {
            const charging = !!battery.charging;
            if (!charging && !sawUnplugged) { sawUnplugged = true; box.querySelector('p').textContent = 'Unplugged. Now plug the charger back in.'; }
            line.textContent = charging ? 'Charging' : 'Not charging';
            if (charging && sawUnplugged) {
              s.finish({ outcome: 'pass', note: note(`Battery at ${level} percent. The phone started charging when the charger was plugged in.`), detail: detail({ charging_seen: true, seconds: Math.round((Date.now() - t0) / 1000), judged_by: 'browser' }) });
              return;
            }
            if (Date.now() - t0 >= CHARGE_WAIT_MS) { clearInterval(timer); ask(); }
          }, 500);
        }

        // Near full charge some phones stop reporting the charger, so the person can look at
        // the phone's own charging sign instead.
        function ask() {
          const box = panel(s.stage, 'The browser did not see the phone start charging', 'Look at the phone\'s own battery sign. Does it show that it is charging?');
          buttons(box, [
            ['Yes, it shows charging', 'primary', () => s.finish({ outcome: 'pass', note: note(`Battery at ${level} percent. The browser did not report the charger, but the person saw the phone's charging sign.`), detail: detail({ charging_seen: false, judged_by: 'person' }) })],
            ['No, it is not charging', 'plain', () => s.finish({ outcome: 'fail', note: note(`Battery at ${level} percent. The phone did not start charging with the charger plugged in. Try a cable and charger known to work before blaming the port.`), detail: detail({ charging_seen: false, judged_by: 'person' }) })],
            ['Wait longer', 'plain', wait],
            ['Skip the charging check', 'plain', () => s.finish(null)],
          ], true);
        }

        intro();
      });
    },
  };

  // ---- Location: one fix with high accuracy. Only the accuracy and the time are kept,
  // never where the phone is.

  const FIX_TIMEOUT_MS = 20000;

  T.location = {
    supported() {
      if (root.isSecureContext === false) return 'this page is not on a secure (https) address, so the browser blocks location';
      return nav().geolocation && typeof nav().geolocation.getCurrentPosition === 'function' ? true : 'this browser does not give location to web pages';
    },

    run(ui) {
      return session(ui, (s) => {
        let tries = 0;
        let t0 = 0;
        let lastError = '';

        function intro(message) {
          const box = panel(s.stage, 'Location check', message || 'This checks that the phone can find its location. The phone will ask for permission. Where you are is not shown to the shop and not kept; only how accurate the fix was.');
          buttons(box, [['Find location', 'primary', locate], ['Stop', 'plain', () => s.finish(null)]], !!message);
        }

        function locate() {
          tries += 1;
          t0 = Date.now();
          const box = panel(s.stage, 'Finding the location');
          status(box, 'This can take up to 20 seconds. Near a window is quicker.');
          try {
            nav().geolocation.getCurrentPosition(found, failed, { enableHighAccuracy: true, timeout: FIX_TIMEOUT_MS, maximumAge: 0 });
          } catch (e) {
            s.finish({ outcome: 'not_supported', note: note(`The browser would not look up the location (${(e && e.name) || 'error'}). The shop checks it at the counter.`), detail: { tries } });
          }
        }

        function found(pos) {
          if (s.ended) return;
          const accuracy = Math.round(Number(pos && pos.coords && pos.coords.accuracy));
          const seconds = Math.round((Date.now() - t0) / 1000);
          const rough = !Number.isFinite(accuracy) || accuracy > 1000;
          s.finish({
            outcome: 'pass',
            note: note(
              Number.isFinite(accuracy) ? `The phone found its location to within about ${accuracy} metres in ${seconds} seconds.` : `The phone found its location in ${seconds} seconds.`,
              rough ? 'The fix was rough, so GPS may not have locked indoors.' : '',
              'This shows location works, not the GPS chip on its own. Where the phone is was not kept.',
            ),
            detail: { accuracy_m: Number.isFinite(accuracy) ? accuracy : null, seconds, tries },
          });
        }

        function failed(err) {
          if (s.ended) return;
          const code = err && err.code;
          if (code === 1) {
            s.finish({ outcome: 'not_supported', note: note('Permission to use location was not given, or location is off for this browser, so the test could not run. The shop checks it at the counter.'), detail: { error: 'permission', tries } });
            return;
          }
          lastError = code === 3 ? 'timeout' : 'unavailable';
          const box = panel(s.stage, 'No location found', 'Check that Location is turned on in the phone\'s settings, move near a window, and try again.');
          buttons(box, [
            ['Try again', 'primary', locate],
            ['Mark as a problem', 'plain', () => s.finish({ outcome: 'fail', note: note(`The phone could not find its location after ${tries} ${tries === 1 ? 'try' : 'tries'} (${lastError}).`), detail: { error: lastError, tries } })],
            ['Stop', 'plain', () => s.finish(null)],
          ], true);
        }

        intro();
      });
    },
  };

  // ---- Network: reaches this app over the connection in use, then optionally over the other
  // one (Wi-Fi or mobile data). Only this app's own /health page is contacted.

  T.network = {
    supported() { return true; },

    run(ui) {
      if (typeof ui.ping !== 'function') return Promise.resolve({ outcome: 'not_supported', note: 'This page cannot time a connection check. The shop checks it at the counter.' });
      return session(ui, (s) => {
        const local = kit().isLocalAddress(root.location && root.location.hostname);
        const state = { wifi: 'not_checked', mobile_data: 'not_checked' };
        const times = [];
        let reported = '';
        let first = '';
        let wifiOff = false;

        const label = (k) => (k === 'wifi' ? 'Wi-Fi' : 'mobile data');
        const other = (k) => (k === 'wifi' ? 'mobile_data' : 'wifi');
        const detail = () => ({ wifi: state.wifi, mobile_data: state.mobile_data, round_trip_ms: times.slice(0, 10), type_reported: reported, local_address: local });

        function result() {
          const failed = Object.keys(state).filter((k) => state[k] === 'failed');
          const works = Object.keys(state).filter((k) => state[k] === 'works');
          const best = times.length ? Math.min(...times) : null;
          if (failed.length) return { outcome: 'fail', note: note(`No connection to the shop's app over ${failed.map(label).join(' and ')}.`, works.length ? `${works.map(label).join(' and ')} worked.` : ''), detail: detail() };
          if (!works.length) return { outcome: 'pass', note: note(`The phone reached the shop's app in ${best} ms; which connection it used is not known.`, 'This shows the connection works, not signal strength.'), detail: detail() };
          const skipped = Object.keys(state).filter((k) => state[k] === 'not_checked');
          return { outcome: 'pass', note: note(`The phone reached the shop's app over ${works.map(label).join(' and ')} (fastest ${best} ms).`, skipped.length ? `Not checked: ${skipped.map(label).join(', ')}.` : '', 'This shows the connection works, not signal strength.'), detail: detail() };
        }

        // After mobile data was checked with Wi-Fi off, the result still has to reach the shop.
        function done() {
          if (!wifiOff) { s.finish(result()); return; }
          const box = panel(s.stage, 'Turn Wi-Fi back on', 'Turn Wi-Fi back on so the result reaches the shop, then tap Send result.');
          buttons(box, [['Send result', 'primary', () => s.finish(result())]], true);
        }

        async function check() {
          const box = panel(s.stage, 'Checking the connection');
          status(box, 'Contacting the shop\'s app...');
          let r = { ok: false, ms: null };
          if (nav().onLine !== false) {
            for (let i = 0; i < 2 && !r.ok; i++) r = await ui.ping();
          }
          if (s.ended) return null;
          if (r.ok && Number.isFinite(r.ms)) times.push(Math.round(r.ms));
          reported = kit().connectionType() || reported;
          return r.ok;
        }

        function intro() {
          const box = panel(s.stage, 'Network check', 'This checks that the phone can reach the shop\'s app over Wi-Fi and, if it has a SIM card with data, over mobile data. Only the shop\'s own app is contacted.');
          buttons(box, [['Check now', 'primary', step1], ['Stop', 'plain', () => s.finish(null)]]);
        }

        async function step1() {
          const ok = await check();
          if (ok === null) return;
          if (!ok) {
            const box = panel(s.stage, 'No connection', 'The phone could not reach the shop\'s app. Check that Wi-Fi or mobile data is on, then try again.');
            buttons(box, [
              ['Try again', 'primary', step1],
              ['Mark as a problem', 'plain', () => s.finish({ outcome: 'fail', note: note('The phone could not reach the shop\'s app over any connection.'), detail: { ...detail(), no_connection: true } })],
              ['Stop', 'plain', () => s.finish(null)],
            ], true);
            return;
          }
          const type = kit().connectionType();
          if (type) { via(type === 'wifi' ? 'wifi' : 'mobile_data'); return; }
          const box = panel(s.stage, 'Connected', `The phone reached the shop's app in ${times[times.length - 1]} ms. Which connection is the phone using now?`);
          buttons(box, [
            ['Wi-Fi', 'plain', () => via('wifi')],
            ['Mobile data', 'plain', () => via('mobile_data')],
            ['Not sure', 'plain', done],
          ], true);
        }

        function via(k) {
          first = k;
          state[k] = 'works';
          offerOther();
        }

        function offerOther(message) {
          const k = other(first);
          if (k === 'mobile_data' && local) {
            panel(s.stage, 'Wi-Fi works', 'The shop\'s app is on a local address, so mobile data cannot reach it. Mobile data is not checked.');
            setTimeout(done, 1500);
            return;
          }
          const ask = k === 'mobile_data'
            ? 'Now check mobile data: turn Wi-Fi off, wait for the mobile data sign at the top of the screen, then tap Check again.'
            : 'Now check Wi-Fi: join a Wi-Fi network, then tap Check again.';
          const box = panel(s.stage, `${label(first) === 'Wi-Fi' ? 'Wi-Fi' : 'Mobile data'} works`, message || ask);
          buttons(box, [
            ['Check again', 'primary', step2],
            [k === 'mobile_data' ? 'Skip: no SIM card or no data plan' : 'Skip Wi-Fi', 'plain', done],
          ], true);
        }

        async function step2() {
          const k = other(first);
          if (k === 'mobile_data') wifiOff = true;
          const ok = await check();
          if (ok === null) return;
          const type = kit().connectionType();
          if (ok && type && (type === 'wifi' ? 'wifi' : 'mobile_data') !== k) {
            offerOther(`The phone is still using ${label(first)}. ${k === 'mobile_data' ? 'Turn Wi-Fi off first' : 'Join a Wi-Fi network first'}, then tap Check again.`);
            return;
          }
          if (ok) { state[k] = 'works'; done(); return; }
          const box = panel(s.stage, `No connection over ${label(k)}`, k === 'mobile_data' ? 'Check that mobile data is on and the SIM card has data, then try again.' : 'Check the Wi-Fi password and signal, then try again.');
          buttons(box, [
            ['Try again', 'primary', step2],
            [`Mark ${label(k)} as a problem`, 'plain', () => { state[k] = 'failed'; done(); }],
            ['Skip', 'plain', done],
          ], true);
        }

        intro();
      });
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
