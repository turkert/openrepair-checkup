// Phone tests, batch 2: the loudspeaker, the microphone and the front and rear cameras.
// Loaded by public/test.html after tests-kit.js and before test.js. Each test registers
// itself in window.OrcPhoneTests and hands back { outcome, note, detail }, or null when the
// person stops it.
//
// Where a person has to judge (what they heard, whether a photo is sharp) the person answers.
// Nothing is kept on the phone: the microphone recording and the camera photo stay on the
// phone's screen for the person to judge and are thrown away when the test ends. The one
// exception is a camera photo the customer chooses to send to the shop (a box they tick,
// never ticked for them): it is handed to test.js with the result. Nothing here talks to
// the network; test.js sends the result.
(function (root) {
  'use strict';
  const T = (root.OrcPhoneTests = root.OrcPhoneTests || {});
  const kit = () => root.OrcTestKit;
  const NOTE_MAX = 300;
  const note = (...parts) => parts.filter(Boolean).join(' ').slice(0, NOTE_MAX);

  // Words on the screen come from the language files (public/locales/), in the language the
  // shop picked. Notes sent to the shop stay in English: they go into the shop's record and
  // its reports, which are in English for now.
  const t = (key, vars) => (root.OrcI18n ? root.OrcI18n.t(key, vars) : key);

  // A plain panel over the whole page. Gives back the box and a function that undoes it.
  function takeOver(stage, full) {
    const isFull = full ? kit().fullscreen(stage) : false;
    const release = kit().keepAwake();
    stage.classList.add('test-full');
    stage.innerHTML = '';
    return {
      full: isFull,
      done() {
        release();
        if (isFull) kit().exitFullscreen();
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

  function buttons(box, list, wait) {
    const row = kit().el('p', 'test-buttons');
    for (const [text, cls, fn] of list) row.append(kit().button(text, cls, fn));
    box.append(row);
    if (wait) kit().settle(row);
    return row;
  }

  const stopTracks = (stream) => { if (stream) for (const t of stream.getTracks()) { try { t.stop(); } catch { /* already stopped */ } } };

  // ---- Loudspeaker: plays 2 to 5 beeps; the person says how many they heard.

  const BEEP_HZ = 1000;
  const BEEP_S = 0.22;
  const GAP_S = 0.38;

  T.loudspeaker = {
    supported() {
      return kit().audioContextClass() ? true : 'this browser cannot play sound from a web page';
    },

    run(ui) {
      const stage = ui.stage;
      const screen = takeOver(stage, false);
      let ctx = null;

      return new Promise((resolve) => {
        let ended = false;
        let plays = 0;
        let count = 0;
        const answers = [];

        function finish(r) {
          if (ended) return;
          ended = true;
          if (ctx) ctx.close().catch(() => {});
          screen.done();
          resolve(r);
        }

        function result(outcome, text) {
          return { outcome, note: note(text), detail: { beeps_played: count, answers, plays, tone_hz: BEEP_HZ } };
        }

        // The sound must start from a tap, or phones keep it silent.
        function play() {
          try {
            if (!ctx) {
              const AC = kit().audioContextClass();
              // On iPhone this lets the sound play even when the silent switch is on, where supported.
              try { if (root.navigator.audioSession) root.navigator.audioSession.type = 'playback'; } catch { /* older browsers */ }
              ctx = new AC();
            }
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});
            count = kit().beepCount();
            plays += 1;
            const t0 = ctx.currentTime + 0.15;
            for (let i = 0; i < count; i++) {
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              const at = t0 + i * (BEEP_S + GAP_S);
              osc.frequency.value = BEEP_HZ;
              gain.gain.setValueAtTime(0, at);
              gain.gain.linearRampToValueAtTime(0.6, at + 0.02);
              gain.gain.setValueAtTime(0.6, at + BEEP_S - 0.03);
              gain.gain.linearRampToValueAtTime(0, at + BEEP_S);
              osc.connect(gain).connect(ctx.destination);
              osc.start(at);
              osc.stop(at + BEEP_S + 0.02);
            }
          } catch (e) {
            finish({ outcome: 'not_supported', note: note(`The page could not play sound (${(e && e.name) || 'error'}). The shop checks the loudspeaker at the counter.`), detail: { plays } });
            return;
          }
          listening();
          setTimeout(ask, Math.round((0.15 + count * (BEEP_S + GAP_S)) * 1000) + 300);
        }

        function intro(message) {
          const box = panel(stage, t('speaker.title'), message || t('speaker.intro'));
          buttons(box, [[t('speaker.play'), 'primary', play], [t('test.stop'), 'plain', () => finish(null)]], !!message);
        }

        function listening() {
          const box = panel(stage, t('speaker.listen_title'));
          const p = kit().el('p', '', t('speaker.playing'));
          p.setAttribute('role', 'status');
          box.append(p);
        }

        function ask() {
          if (ended) return;
          const box = panel(stage, t('speaker.ask'));
          const list = [];
          for (let n = 1; n <= 6; n++) list.push([String(n), 'plain answer', () => answer(n)]);
          buttons(box, list, true);
          buttons(box, [
            [t('speaker.none'), 'plain', () => { answers.push(0); finish(result('fail', 'No sound was heard from the loudspeaker.')); }],
            [t('speaker.crackle'), 'plain', () => { answers.push(-1); finish(result('fail', 'The loudspeaker played, but the sound crackled or buzzed.')); }],
            [t('speaker.again'), 'plain', play],
            [t('test.stop'), 'plain', () => finish(null)],
          ], true);
        }

        function answer(n) {
          answers.push(n);
          if (n === count) {
            finish(result('pass', `The person heard all ${count} beeps from the loudspeaker.`));
          } else if (answers.length >= 3) {
            finish(result('fail', `The number of beeps heard did not match three times (last: ${count} played, ${n} heard). The sound may be weak or cut out.`));
          } else {
            intro(t('speaker.mismatch', { n: count }));
          }
        }

        intro();
      });
    },
  };

  // ---- Microphone: a quiet second, then the person speaks. Then an optional playback.

  const QUIET_MS = 1200;
  const LISTEN_MS = 10000;
  const RECORD_MS = 3000;

  T.microphone = {
    supported() {
      const why = kit().mediaReason();
      if (why) return why;
      return kit().audioContextClass() ? true : 'this browser cannot measure sound from a web page';
    },

    run(ui) {
      const stage = ui.stage;
      const screen = takeOver(stage, false);
      let stream = null;
      let ctx = null;
      let timer = null;
      let playbackUrl = '';

      return new Promise((resolve) => {
        let ended = false;
        let floor = null;
        let peak = -100;
        let tries = 0;

        function finish(r) {
          if (ended) return;
          ended = true;
          clearInterval(timer);
          stopTracks(stream);
          if (ctx) ctx.close().catch(() => {});
          if (playbackUrl) URL.revokeObjectURL(playbackUrl);
          screen.done();
          resolve(r);
        }

        function detail(playback) {
          const s = stream && stream.getAudioTracks()[0] && stream.getAudioTracks()[0].getSettings ? stream.getAudioTracks()[0].getSettings() : {};
          return { quiet_db: floor, peak_db: peak, rise_db: floor === null ? null : Math.round((peak - floor) * 10) / 10, tries, playback, echo_cancellation: s.echoCancellation ?? null };
        }

        function intro() {
          const box = panel(stage, t('mic.title'), t('mic.intro'));
          buttons(box, [[t('mic.allow'), 'primary', start], [t('test.stop'), 'plain', () => finish(null)]]);
        }

        async function start() {
          try {
            ctx = new (kit().audioContextClass())();
            // Ask for the plain sound, without the phone smoothing it, so a weak microphone shows.
            stream = await root.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
          } catch (e) {
            finish(kit().mediaError(e, 'microphone'));
            return;
          }
          if (ended) { stopTracks(stream); return; }
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          listen();
        }

        function listen() {
          tries += 1;
          floor = null;
          peak = -100;
          const src = ctx.createMediaStreamSource(stream);
          const an = ctx.createAnalyser();
          an.fftSize = 2048;
          src.connect(an);
          const buf = new Float32Array(an.fftSize);
          const box = panel(stage, t('mic.quiet_title'), t('mic.quiet'));
          const say = box.lastChild;
          say.setAttribute('role', 'status');
          const meter = kit().el('div', 'test-meter');
          const bar = kit().el('span');
          meter.append(bar);
          box.append(meter);
          buttons(box, [[t('test.stop'), 'plain', () => finish(null)]]);
          const t0 = Date.now();
          let quietMin = 0;
          let shownAsk = false;
          clearInterval(timer);
          timer = setInterval(() => {
            if (ended) return;
            an.getFloatTimeDomainData(buf);
            const db = kit().levelDb(buf);
            bar.style.width = `${Math.max(0, Math.min(100, (db + 80) * 1.25))}%`;
            const ms = Date.now() - t0;
            if (ms < QUIET_MS) { quietMin = quietMin === 0 ? db : Math.min(quietMin, db); return; }
            if (floor === null) floor = quietMin;
            if (!shownAsk) {
              shownAsk = true;
              box.firstChild.textContent = t('mic.speak_title');
              say.textContent = t('mic.speak');
            }
            peak = Math.max(peak, db);
            if (kit().heard(floor, peak)) {
              clearInterval(timer);
              src.disconnect();
              playbackStep();
            } else if (ms > QUIET_MS + LISTEN_MS) {
              clearInterval(timer);
              src.disconnect();
              notHeard();
            }
          }, 50);
        }

        function notHeard() {
          const box = panel(stage, t('mic.not_heard_title'), t('mic.not_heard'));
          buttons(box, [
            [t('test.try_again'), 'primary', listen],
            [t('mic.no_sound'), 'plain', () => finish({ outcome: 'fail', note: note(`The microphone did not pick up a clear sound in ${tries} ${tries === 1 ? 'try' : 'tries'}.`), detail: detail('not_reached') })],
            [t('test.stop'), 'plain', () => finish(null)],
          ], true);
        }

        const canRecord = () => typeof root.MediaRecorder === 'function';

        function playbackStep() {
          const levelOk = 'The microphone picked up sound clearly.';
          if (!canRecord()) {
            finish({ outcome: 'pass', note: note(levelOk, 'This browser cannot make a test recording, so how the sound sounds was not checked.'), detail: detail('not_available') });
            return;
          }
          const box = panel(stage, t('mic.works_title'), t('mic.record_offer'));
          buttons(box, [
            [t('mic.record'), 'primary', record],
            [t('mic.skip'), 'plain', () => finish({ outcome: 'pass', note: note(levelOk, 'The test recording was skipped.'), detail: detail('skipped') })],
          ], true);
        }

        function record() {
          let rec;
          const chunks = [];
          try { rec = new root.MediaRecorder(stream); } catch {
            finish({ outcome: 'pass', note: note('The microphone picked up sound clearly.', 'This browser could not make a test recording.'), detail: detail('not_available') });
            return;
          }
          const box = panel(stage, t('mic.recording_title'), t('mic.recording'));
          box.lastChild.setAttribute('role', 'status');
          rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
          rec.onstop = () => {
            if (ended) return;
            stopTracks(stream); // the microphone is not needed any more
            const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
            playbackUrl = URL.createObjectURL(blob);
            listenBack();
          };
          rec.start();
          setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, RECORD_MS);
        }

        function listenBack() {
          const box = panel(stage, t('mic.listen_title'), t('mic.listen'));
          const audio = kit().el('audio');
          audio.controls = true;
          audio.src = playbackUrl;
          box.append(audio);
          buttons(box, [
            [t('mic.clear'), 'primary', () => finish({ outcome: 'pass', note: note('The microphone picked up sound clearly and the test recording sounded clear.'), detail: detail('clear') })],
            [t('mic.bad'), 'plain', () => finish({ outcome: 'fail', note: note('The microphone picks up sound, but the test recording sounded muffled, crackly or distorted.'), detail: detail('problem') })],
            [t('mic.silent'), 'plain', () => finish({ outcome: 'fail', note: note('The microphone level moved, but the test recording played back silent or could not be heard.'), detail: detail('silent') })],
            [t('test.stop'), 'plain', () => finish(null)],
          ], true);
        }

        intro();
      });
    },
  };

  // ---- Front and rear cameras: a live preview, then one photo the person judges.

  function cameraTest(facing) {
    // name goes into the notes for the shop (English); side picks the words on the screen.
    const name = facing === 'user' ? 'front camera' : 'rear camera';
    const side = facing === 'user' ? 'front' : 'rear';
    const extra = facing === 'environment' ? 'On a phone with several rear lenses, the browser picks one of them. The other lenses are checked by hand.' : '';
    return {
      supported() { return kit().mediaReason() || true; },

      run(ui) {
        const stage = ui.stage;
        const screen = takeOver(stage, false);
        let stream = null;

        return new Promise((resolve) => {
          let ended = false;
          let confirmed = true; // false when the browser could not say which camera it opened
          let shots = 0;
          let size = '';
          let reported = '';

          function finish(r) {
            if (ended) return;
            ended = true;
            stopTracks(stream);
            screen.done();
            resolve(r);
          }

          function detail(judged) {
            return { facing, facing_reported: reported || null, facing_confirmed: confirmed, resolution: size || null, photos_taken: shots, judged, photo_chosen: false };
          }

          function intro() {
            const box = panel(stage, t(`camera.${side}_title`), t('camera.intro'));
            buttons(box, [[t('camera.start'), 'primary', start], [t('test.stop'), 'plain', () => finish(null)]]);
          }

          async function open(exact) {
            const video = { facingMode: exact ? { exact: facing } : facing, width: { ideal: 1920 }, height: { ideal: 1080 } };
            return root.navigator.mediaDevices.getUserMedia({ video, audio: false });
          }

          async function start() {
            try {
              try { stream = await open(true); } catch (e) {
                if (!e || e.name !== 'OverconstrainedError') throw e;
                stream = await open(false); // some browsers do not know which way a camera faces
              }
            } catch (e) {
              finish(kit().mediaError(e, name));
              return;
            }
            if (ended) { stopTracks(stream); return; }
            const track = stream.getVideoTracks()[0];
            const s = track && track.getSettings ? track.getSettings() : {};
            reported = s.facingMode || '';
            confirmed = reported === facing;
            if (s.width && s.height) size = `${s.width}x${s.height}`;
            preview();
          }

          function preview() {
            stage.innerHTML = '';
            const video = kit().el('video', `test-video${facing === 'user' ? ' mirror' : ''}`);
            video.muted = true;
            video.autoplay = true;
            video.playsInline = true;
            video.setAttribute('playsinline', '');
            video.srcObject = stream;
            const p = video.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
            const box = kit().el('div', 'test-panel test-bottom');
            const text = confirmed
              ? t(`camera.${side}_point`)
              : t(`camera.${side}_unsure`);
            box.append(kit().el('p', '', text));
            stage.append(video, box);
            buttons(box, [
              [t('camera.shoot'), 'primary', () => shoot(video)],
              [t('camera.black'), 'plain', () => finish({ outcome: 'fail', note: note(`The ${name} opened but showed no picture.`, extra), detail: detail('no_picture') })],
              [t('test.stop'), 'plain', () => finish(null)],
            ], shots > 0);
          }

          function shoot(video) {
            const w = video.videoWidth;
            const h = video.videoHeight;
            if (!w || !h) return; // no frame yet; the person can tap again
            shots += 1;
            size = `${w}x${h}`;
            // A copy small enough to look at on the phone. It is sent to the shop only if the
            // customer ticks the box on the next screen.
            const scale = Math.min(1, 1280 / Math.max(w, h));
            const canvas = kit().el('canvas', 'test-still');
            canvas.width = Math.round(w * scale);
            canvas.height = Math.round(h * scale);
            canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
            stopTracks(stream); // the camera light goes off while the person looks at the photo
            stream = null;
            judge(canvas);
          }

          function judge(canvas) {
            const box = panel(stage, t('camera.judge_title'), t('camera.judge'));
            box.append(canvas);
            const sure = confirmed ? '' : `The browser could not confirm it opened the ${name}; the person checked the picture came from it.`;
            // Sending the photo is the customer's choice, and the box starts unticked.
            const share = kit().el('label', 'tick');
            const tick = kit().el('input');
            tick.type = 'checkbox';
            tick.name = 'send-photo';
            tick.checked = false;
            share.append(tick, ` ${t('camera.send_photo')}`);
            box.append(share);
            const answer = async (outcome, text, judged) => {
              const d = detail(judged);
              const r = { outcome, note: note(text, sure, extra), detail: d };
              if (tick.checked) {
                const photo = await new Promise((done) => { try { canvas.toBlob(done, 'image/jpeg', 0.8); } catch { done(null); } });
                if (photo) { r.photo = photo; d.photo_chosen = true; }
              }
              finish(r);
            };
            buttons(box, [
              [t('camera.good'), 'primary', () => answer('pass', `The ${name} works and the photo looked sharp and clean.`, 'good')],
              [t('camera.problem'), 'plain', () => answer('fail', `The ${name} works, but the photo showed a problem (blur, spots, patches or tint).`, 'problem')],
              [t('camera.again'), 'plain', retake],
              [t('test.stop'), 'plain', () => finish(null)],
            ], true);
          }

          async function retake() {
            await start();
          }

          intro();
        });
      },
    };
  }

  T.front_camera = cameraTest('user');
  T.rear_camera = cameraTest('environment');
})(typeof window !== 'undefined' ? window : globalThis);
