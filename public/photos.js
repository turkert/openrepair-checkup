// Condition photos and damage marks on the staff checkup screen.
//
// Photos are shrunk on this device before they are sent: the long edge to at most 1280
// pixels, saved as a JPEG of about 150 KB. Drawing the photo again on a canvas also drops
// its metadata, such as the place it was taken. The server checks and strips it again.
//
// Damage marks are points on a plain outline of the front and back of the device. Tap the
// outline to add a mark of the chosen kind, or, without a pointer, pick the side and one of
// nine areas and press Add mark (keyboard and screen reader users). Each mark is listed
// below with its area and a button to remove it. They are saved as soon as they change.
//
// Talks only to this app's own address.
(function (root) {
  'use strict';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SLOTS = [['front', 'Front'], ['back', 'Back'], ['left', 'Left side'], ['right', 'Right side'], ['top', 'Top edge'], ['bottom', 'Bottom edge'], ['damage', 'Damage close-up'], ['other', 'Other']];
  const KINDS = [['crack', 'Crack'], ['scratch', 'Scratch'], ['dent', 'Dent'], ['chip', 'Chip'], ['missing', 'Missing part'], ['other', 'Other']];
  const MAX_EDGE = 1280;
  const TARGET_BYTES = 200000;
  const kindLabel = (k) => (KINDS.find((x) => x[0] === k) || [k, k])[1];
  // Nine areas of the outline for placing a mark without a pointer, and for naming where a
  // mark is in words. Row by row from the top left; x and y are the centre of each area.
  const AREAS = [['top-left', 'Top left'], ['top', 'Top middle'], ['top-right', 'Top right'], ['left', 'Middle left'], ['middle', 'Centre'], ['right', 'Middle right'], ['bottom-left', 'Bottom left'], ['bottom', 'Bottom middle'], ['bottom-right', 'Bottom right']]
    .map(([key, label], i) => ({ key, label, x: [1 / 6, 1 / 2, 5 / 6][i % 3], y: [1 / 6, 1 / 2, 5 / 6][Math.floor(i / 3)] }));
  const third = (v) => Math.min(2, Math.max(0, Math.floor(Number(v) * 3)));
  // The area a mark falls in, in words, for lists and screen readers.
  const areaOf = (m) => AREAS[third(m.y) * 3 + third(m.x)];
  const areaLabel = (m) => areaOf(m).label.toLowerCase();
  // The area's key ("top-left"), so a report can name it in the customer's language.
  const areaKey = (m) => areaOf(m).key;
  const sideLabel = (m) => (m.side === 'front' ? 'front' : 'back');
  const markText = (m) => `${kindLabel(m.kind)}, ${sideLabel(m)}, ${areaLabel(m)}${m.note ? `: ${m.note}` : ''}`;

  // A photo whose bytes were removed under the shop's keep-photos rule. Its record stays.
  // A report in another language passes its own words; the staff screen uses the English ones.
  const removedBox = (text = 'Photo removed', label = 'Photo removed under the keep-photos rule') => `<span class="photo-removed" role="img" aria-label="${esc(label)}">${esc(text)}</span>`;

  function slotLabel(slot, items) {
    const own = SLOTS.find((s) => s[0] === slot);
    if (own) return own[1];
    const key = String(slot).replace(/^test:/, '');
    const item = (items || []).find((i) => i.key === key);
    return `${item ? item.label : 'Camera test'}, from the customer's phone`;
  }

  // Long edge to 1280 pixels at most, then JPEG at the highest quality that stays near the
  // target size.
  async function decode(file) {
    if (typeof root.createImageBitmap === 'function') {
      try { return await root.createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* try the image element */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return img;
    } finally { URL.revokeObjectURL(url); }
  }
  const toJpeg = (canvas, q) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
  async function shrink(file) {
    let pic;
    try { pic = await decode(file); } catch { throw new Error('This file is not a photo this browser can open.'); }
    const w = pic.width || pic.naturalWidth;
    const h = pic.height || pic.naturalHeight;
    if (!w || !h) throw new Error('This file is not a photo this browser can open.');
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext('2d').drawImage(pic, 0, 0, canvas.width, canvas.height);
    if (typeof pic.close === 'function') pic.close();
    let blob = null;
    for (const q of [0.82, 0.72, 0.6, 0.5]) {
      blob = await toJpeg(canvas, q);
      if (blob && blob.size <= TARGET_BYTES) break;
    }
    if (!blob) throw new Error('This browser could not prepare the photo.');
    return blob;
  }

  async function upload(checkupId, slot, blob) {
    const res = await fetch(`/api/checkups/${encodeURIComponent(checkupId)}/photos/${encodeURIComponent(slot)}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (!res.ok) throw new Error((data && data.error) || 'The photo was not saved. Try again.');
    return data;
  }

  // A plain outline of a phone, 100 by 200 units. Marks are drawn on top, numbered.
  // words (optional, from a report in another language): { caption, label } for this side.
  function outlineSvg(side, marks, open, words) {
    const camera = side === 'back' ? '<rect class="outline-detail" x="12" y="12" width="26" height="26" rx="6"/>' : '<rect class="outline-detail" x="38" y="9" width="24" height="4" rx="2"/>';
    const dots = marks.map((m, i) => (m.side === side ? `<g class="mark mark-${esc(m.kind)}"><circle cx="${(m.x * 100).toFixed(1)}" cy="${(m.y * 200).toFixed(1)}" r="5"/><text x="${(m.x * 100).toFixed(1)}" y="${(m.y * 200 + 2.5).toFixed(1)}">${i + 1}</text></g>` : '')).join('');
    const count = marks.filter((m) => m.side === side).length;
    return `<figure class="outline"><svg viewBox="0 0 100 200" role="img" aria-label="${words ? esc(words.label) : `${side === 'front' ? 'Front' : 'Back'} of the device with ${count} damage mark${count === 1 ? '' : 's'}, listed below`}" data-side="${side}"${open ? ' data-tap' : ''}>
      <rect class="outline-body" x="2" y="2" width="96" height="196" rx="14"/>${camera}${dots}</svg><figcaption>${words ? esc(words.caption) : side === 'front' ? 'Front' : 'Back'}</figcaption></figure>`;
  }

  function html(c, open) {
    const photos = c.photos || [];
    const marks = c.damage_marks || [];
    return `<h2>Condition and photos</h2>
      <p class="hint">Photos and marks are kept in your own copy of the app, next to this checkup.</p>
      <p class="saved" data-condition-msg role="status"></p>
      ${open ? `<form id="photo-form" class="inline">
        <label>What the photo shows <select name="slot">${SLOTS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Take or choose photos <input name="files" type="file" accept="image/*" multiple></label>
      </form>
      <p class="saved" data-photo-state role="status"></p>` : ''}
      <ul class="photos">${photos.length ? photos.map((p) => `<li>
        ${p.purged ? removedBox() : `<a href="/api/checkups/${esc(c.id)}/photos/${esc(p.id)}/image" target="_blank" rel="noopener"><img src="/api/checkups/${esc(c.id)}/photos/${esc(p.id)}/image" alt="${esc(slotLabel(p.slot, c.items))}" loading="lazy" width="${esc(p.width)}" height="${esc(p.height)}"></a>`}
        <span>${esc(slotLabel(p.slot, c.items))}<br><small>${esc(p.created_by)}, ${esc(p.created_at)}</small></span>
        ${open ? `<button type="button" class="plain" data-delete-photo="${esc(p.id)}">Delete</button>` : ''}
      </li>`).join('') : '<li class="none">No photos yet.</li>'}</ul>
      <h3>Damage marks</h3>
      ${open ? `<form id="mark-form" class="inline marks-form">
        <label>Kind <select name="kind">${KINDS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Note <small>Optional, for the next mark.</small><input name="note" maxlength="80" autocomplete="off"></label>
        <label>Side <select name="side"><option value="front">Front</option><option value="back">Back</option></select></label>
        <label>Area <select name="area">${AREAS.map((a) => `<option value="${a.key}"${a.key === 'middle' ? ' selected' : ''}>${esc(a.label)}</option>`).join('')}</select></label>
        <button type="submit">Add mark</button>
      </form>
      <p class="hint">Pick the kind, then tap the outline where the damage is. Or pick the side and the area and press Add mark.</p>` : ''}
      <div class="outlines">${outlineSvg('front', marks, open)}${outlineSvg('back', marks, open)}</div>
      <ol class="marks">${marks.length ? marks.map((m, i) => `<li>${esc(markText(m))}${open ? ` <button type="button" class="plain" data-remove-mark="${i}" aria-label="Remove mark ${i + 1}, ${esc(markText(m))}">Remove</button>` : ''}</li>`).join('') : '<li class="none">No damage marked.</li>'}</ol>
      <p class="saved" data-mark-state role="status"></p>`;
  }

  // box: the element to draw into. c: the checkup. api(method, path, body): the staff app's
  // JSON helper. redraw(message, focus): draws this section again with fresh data, shows the
  // message and puts the keyboard focus on the element the focus selector names, if any.
  function mount(box, c, open, api, redraw) {
    box.innerHTML = html(c, open);
    if (!open) return;
    const state = box.querySelector('[data-photo-state]');
    const input = box.querySelector('input[name="files"]');
    input.addEventListener('change', async () => {
      const files = [...input.files];
      const slot = box.querySelector('select[name="slot"]').value;
      input.disabled = true;
      let done = 0;
      try {
        for (const f of files) {
          state.textContent = `Preparing photo ${done + 1} of ${files.length}...`;
          const blob = await shrink(f);
          state.textContent = `Sending photo ${done + 1} of ${files.length} (${Math.round(blob.size / 1024)} KB)...`;
          await upload(c.id, slot, blob);
          done++;
        }
        await redraw(`${done} photo${done === 1 ? '' : 's'} saved.`);
      } catch (err) {
        input.disabled = false;
        state.textContent = done ? `${done} saved. ${err.message}` : err.message;
        state.classList.add('bad');
      }
    });
    for (const b of box.querySelectorAll('[data-delete-photo]')) {
      b.addEventListener('click', async () => {
        b.disabled = true;
        try { await api('DELETE', `/checkups/${c.id}/photos/${b.dataset.deletePhoto}`); await redraw('Photo deleted.'); } catch (err) { b.disabled = false; state.textContent = err.message; state.classList.add('bad'); }
      });
    }

    const marks = (c.damage_marks || []).slice();
    const markState = box.querySelector('[data-mark-state]');
    // focus: what gets the keyboard focus after the section is drawn again, so a keyboard
    // user is not sent back to the top of the page.
    const save = async (next, message, focus) => {
      markState.textContent = 'Saving...';
      try { await api('PUT', `/checkups/${c.id}/marks`, { marks: next }); await redraw(message, focus); } catch (err) { markState.textContent = err.message; markState.classList.add('bad'); }
    };
    for (const svg of box.querySelectorAll('svg[data-tap]')) {
      svg.addEventListener('click', (e) => {
        const r = svg.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
        const kind = box.querySelector('#mark-form select[name="kind"]').value;
        const note = box.querySelector('#mark-form input[name="note"]').value.trim();
        save([...marks, { side: svg.dataset.side, x, y, kind, note }], `${kindLabel(kind)} marked on the ${svg.dataset.side}.`);
      });
    }
    // The same mark without a pointer: the centre of the chosen area.
    const form = box.querySelector('#mark-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const area = AREAS.find((a) => a.key === form.elements.area.value) || AREAS[4];
      const side = form.elements.side.value === 'back' ? 'back' : 'front';
      const kind = form.elements.kind.value;
      const note = form.elements.note.value.trim();
      save([...marks, { side, x: area.x, y: area.y, kind, note }], `${kindLabel(kind)} marked on the ${side}, ${area.label.toLowerCase()}.`, '#mark-form button[type="submit"]');
    });
    for (const b of box.querySelectorAll('[data-remove-mark]')) {
      b.addEventListener('click', () => save(marks.filter((_, i) => i !== Number(b.dataset.removeMark)), 'Mark removed.', '#mark-form select[name="kind"]'));
    }
  }

  root.OrcPhotos = { mount, shrink, slotLabel, kindLabel, areaLabel, areaKey, markText, outlineSvg, removedBox, SLOTS, KINDS, AREAS, MAX_EDGE };
})(typeof window !== 'undefined' ? window : globalThis);
