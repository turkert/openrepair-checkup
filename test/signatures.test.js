// Customer signature, locking and the audit log.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('signatures');
let base; let owner; let tech; let phone;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');
const app = !process.env.TEST_URL;

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAeACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqAooooAKKKKACiiigAooooAKKKKAP/2Q==', 'base64');
const sendPhoto = (p, cookie) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Cookie: cookie }, body: JPEG });

// A plausible signature: two strokes across the pad.
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Sam Sign', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  phone = (await ok(as(owner)('GET', '/api/templates'))).find((t) => t.name === 'Phone' && t.device_type === 'phone');
});
test.after(() => ctx.after());

// A completed checkup with one failed item, one photo and one damage mark.
async function completed() {
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, brand: 'Samsung', model: `Galaxy S21 ${uniq}`, customer_name: 'Alex Customer' }));
  const r = await sendPhoto(`/api/checkups/${c.id}/photos/front`, tech);
  assert.equal(r.status, 200);
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/marks`, { marks: [{ side: 'front', x: 0.4, y: 0.2, kind: 'crack', note: 'top left' }] }));
  for (const key of c.summary.required_missing) await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${key}`, { outcome: key === 'loudspeaker' ? 'fail' : 'pass', note: key === 'loudspeaker' ? 'crackles' : '' }));
  return ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
}

test('only a completed checkup can be signed, and the signature input is checked', async () => {
  const open = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, model: `Pixel 7 ${uniq}` }));
  await refused(as(tech)('POST', `/api/checkups/${open.id}/signature`, { signer_name: 'A', strokes: INK, agree: true }), 409, /Complete the checkup/);
  const c = await completed();
  const url = `/api/checkups/${c.id}/signature`;
  await refused(as(tech)('GET', url), 404, /not signed yet/);
  const bad = [
    [{ strokes: INK, agree: true }, /name of the person signing/],
    [{ signer_name: '   ', strokes: INK, agree: true }, /name of the person signing/],
    [{ signer_name: 'Alex', strokes: INK }, /Tick the box/],
    [{ signer_name: 'Alex', strokes: INK, agree: 'yes' }, /Tick the box/],
    [{ signer_name: 'Alex', strokes: [], agree: true }, /not signed yet/],
    [{ signer_name: 'Alex', agree: true }, /not signed yet/],
    [{ signer_name: 'Alex', strokes: [[[0.5, 0.5], [0.51, 0.5]]], agree: true }, /too small/],
    [{ signer_name: 'Alex', strokes: [[[0.1, 0.2], [1.5, 0.2]]], agree: true }, /numbers from 0 to 1/],
    [{ signer_name: 'Alex', strokes: [[['0.1', 0.2]]], agree: true }, /numbers from 0 to 1/],
    [{ signer_name: 'Alex', strokes: [[[0.1, 0.2, 0.3]]], agree: true }, /numbers from 0 to 1/],
    [{ signer_name: 'Alex', strokes: [[]], agree: true }, /list of points/],
    [{ signer_name: 'Alex', strokes: Array.from({ length: 61 }, () => [[0.1, 0.1], [0.9, 0.9]]), agree: true }, /too many strokes/],
    [{ signer_name: 'Alex', strokes: [Array.from({ length: 4001 }, (_, i) => [(i % 100) / 100, 0.5])], agree: true }, /too long/],
    [{ signer_name: 'Alex', strokes: INK, agree: true, signed_at: '2020-01-01' }, /Unknown signature field/],
    [{ signer_name: 'Alex', strokes: INK, agree: true, content_hash: 'x' }, /Unknown signature field/],
  ];
  for (const [body, msg] of bad) await refused(as(tech)('POST', url, body), 400, msg);
  const after = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  assert.equal(after.signed_at, null, 'refused signatures leave the checkup unsigned');
  assert.equal(after.locked, false);
  await refused(call(base, 'POST', url, { signer_name: 'Alex', strokes: INK, agree: true }), 401);
});

test('signing keeps the strokes, a copy of the terms and a hash, and locks the checkup for good', async () => {
  await ok(as(owner)('PUT', '/api/settings', { terms_text: `Terms ${uniq}: the results above describe my device.` }));
  const c = await completed();
  const signed = await ok(as(tech)('POST', `/api/checkups/${c.id}/signature`, { signer_name: '  Alex   Customer ', strokes: INK, agree: true }));
  assert.equal(signed.locked, true);
  assert.equal(signed.status, 'completed');
  assert.ok(signed.signed_at);
  const s = await ok(as(tech)('GET', `/api/checkups/${c.id}/signature`));
  assert.equal(s.signer_name, 'Alex Customer');
  assert.equal(s.signed_by, 'Sam Sign');
  assert.equal(s.terms_text, `Terms ${uniq}: the results above describe my device.`);
  assert.deepEqual(s.strokes, INK);
  assert.equal(s.aspect, 3);
  assert.match(s.content_hash, /^[0-9a-f]{64}$/);
  assert.equal(s.intact, true);

  // The shop changing its text later does not change what this customer agreed to.
  await ok(as(owner)('PUT', '/api/settings', { terms_text: 'New text' }));
  const again = await ok(as(tech)('GET', `/api/checkups/${c.id}/signature`));
  assert.equal(again.terms_text, s.terms_text);
  assert.equal(again.intact, true);

  // Nothing about the checkup can change any more, whatever the role.
  const id = c.id;
  const photoId = signed.photos[0].id;
  const attempts = [
    ['POST', `/api/checkups/${id}/signature`, { signer_name: 'Someone else', strokes: INK, agree: true }, /already signed/],
    ['POST', `/api/checkups/${id}/reopen`, {}, /signed and locked/],
    ['PUT', `/api/checkups/${id}/results/loudspeaker`, { outcome: 'pass' }, /signed and locked/],
    ['PUT', `/api/checkups/${id}/results/touch`, { outcome: null }, /signed and locked/],
    ['PUT', `/api/checkups/${id}`, { model: 'Something else' }, /signed and locked/],
    ['PUT', `/api/checkups/${id}/marks`, { marks: [] }, /signed and locked/],
    ['DELETE', `/api/checkups/${id}/photos/${photoId}`, undefined, /signed and locked/],
    ['POST', `/api/checkups/${id}/session`, {}, /signed and locked/],
    ['POST', `/api/checkups/${id}/complete`, {}, /already completed/],
  ];
  for (const who of [tech, owner]) for (const [m, p, body, msg] of attempts) await refused(as(who)(m, p, body), 409, msg);
  const photo = await sendPhoto(`/api/checkups/${id}/photos/back`, owner);
  assert.equal(photo.status, 409);
  assert.match((await photo.json()).error, /signed and locked/);

  const still = await ok(as(tech)('GET', `/api/checkups/${id}`));
  assert.equal(still.model, c.model);
  assert.equal(still.items.find((i) => i.key === 'loudspeaker').outcome, 'fail');
  assert.equal(still.photos.length, 1);
  assert.equal(still.damage_marks.length, 1);
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${id}/signature`))).intact, true);
});

test('corrections go in the audit log as notes, which can only be added', async () => {
  const c = await completed();
  await ok(as(tech)('POST', `/api/checkups/${c.id}/reopen`, {}));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/signature`, { signer_name: 'Alex', strokes: INK, agree: true }));
  await refused(as(tech)('POST', `/api/checkups/${c.id}/notes`, { text: '   ' }), 400, /Write the note first/);
  await refused(as(tech)('POST', `/api/checkups/${c.id}/notes`, { text: 'x', actor: 'Boss' }), 400, /Unknown note field/);
  await refused(as(tech)('POST', `/api/checkups/${c.id}/notes`, { text: 42 }), 400, /must be text/);
  const log = await ok(as(tech)('POST', `/api/checkups/${c.id}/notes`, { text: 'Loudspeaker crackle is only at full volume.\nCustomer agreed.' }));
  assert.deepEqual(log.map((e) => e.action), ['completed', 'reopened', 'completed', 'signed', 'note']);
  assert.ok(log.every((e) => e.actor === 'Sam Sign'));
  assert.match(log[3].detail, /^Signed by Alex\. Record SHA-256 [0-9a-f]{64}$/);
  assert.equal(log[4].detail, 'Loudspeaker crackle is only at full volume.\nCustomer agreed.');
  assert.deepEqual(await ok(as(tech)('GET', `/api/checkups/${c.id}/audit`)), log);
  // A note never changes the signed record.
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${c.id}/signature`))).intact, true);
  // There is no way to change or remove an entry.
  for (const m of ['PUT', 'DELETE']) assert.equal((await as(owner)(m, `/api/checkups/${c.id}/audit`, m === 'PUT' ? [] : undefined)).status, 405);
  assert.equal((await as(owner)('DELETE', `/api/checkups/${c.id}/signature`)).status, 405);
  await refused(as(tech)('GET', '/api/checkups/999999/audit'), 404);
  await refused(as(tech)('POST', '/api/checkups/999999/notes', { text: 'x' }), 404);
});

// The database itself refuses changes to a signed checkup, so a bug elsewhere cannot
// slip one through. Node only: it opens the same database the test server uses.
test('database triggers lock signed checkups and the audit log; tampering shows', { skip: !app }, async () => {
  const db = require('../src/db');
  const c = await completed();
  await ok(as(tech)('POST', `/api/checkups/${c.id}/signature`, { signer_name: 'Alex', strokes: INK, agree: true }));
  const blocked = [
    ["UPDATE results SET outcome = 'pass' WHERE checkup_id = ?", c.id],
    ['DELETE FROM results WHERE checkup_id = ?', c.id],
    ["INSERT INTO results (checkup_id, item_key, outcome) VALUES (?, 'extra', 'pass')", c.id],
    ["UPDATE checkups SET model = 'x' WHERE id = ?", c.id],
    ["UPDATE checkups SET status = 'open', signed_at = NULL WHERE id = ?", c.id],
    ["UPDATE signatures SET signer_name = 'x' WHERE checkup_id = ?", c.id],
    ['DELETE FROM signatures WHERE checkup_id = ?', c.id],
    ["UPDATE audit_log SET detail = 'x' WHERE checkup_id = ?", c.id],
    ['DELETE FROM audit_log WHERE checkup_id = ?', c.id],
    ["INSERT INTO photos (checkup_id, slot, bucket, blob_key, bytes, width, height) VALUES (?, 'front', 'b', 'k', 1, 1, 1)", c.id],
  ];
  for (const [sql, id] of blocked) assert.throws(() => db.run(sql, id), /Signed checkups are locked|The audit log cannot be changed/, sql);
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${c.id}/signature`))).intact, true);
  // Someone with direct access to the database removes a guard and edits a result: the
  // staff screen then says the record no longer matches.
  db.run('DROP TRIGGER results_locked_update');
  try {
    db.run("UPDATE results SET outcome = 'pass' WHERE checkup_id = ? AND item_key = 'loudspeaker'", c.id);
    assert.equal((await ok(as(tech)('GET', `/api/checkups/${c.id}/signature`))).intact, false);
  } finally {
    db.run("UPDATE results SET outcome = 'fail' WHERE checkup_id = ? AND item_key = 'loudspeaker'", c.id);
    db.run("CREATE TRIGGER results_locked_update BEFORE UPDATE ON results WHEN (SELECT signed_at FROM checkups WHERE id = OLD.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END");
  }
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${c.id}/signature`))).intact, true);
});

test('the hash input is stable and covers what the customer signed', () => {
  const G = require('../src/signatures');
  assert.equal(G.canonical({ b: 1, a: [{ d: null, c: 'x' }] }), '{"a":[{"c":"x","d":null}],"b":1}');
  assert.equal(G.canonical({ a: undefined }), '{"a":null}');
  const src = fs.readFileSync(path.join(ROOT, 'src/signatures.js'), 'utf8');
  for (const f of ['brand', 'model', 'imei_serial', 'customer_name', 'outcome', 'value', 'note', 'detail', 'damage_marks', 'sha256', 'signer_name', 'terms_text', 'signed_at', 'signed_by']) assert.ok(src.includes(f), f);
});

test('the staff screen loads the signature pad and keeps the rules', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  const order = ['/parts.js', '/photos.js', '/signature.js', '/app.js'].map((s) => html.indexOf(`src="${s}"`));
  assert.ok(order.every((i) => i > 0) && order.every((i, k) => !k || i > order[k - 1]), 'signature.js loads before app.js');
  const src = fs.readFileSync(path.join(ROOT, 'public/signature.js'), 'utf8');
  for (const marker of ['pointerdown', 'pointermove', 'pointerup', 'id="sign-form"', 'id="note-form"', '/signature`', '/notes`', '/audit`', 'esc(s.terms_text)', 'esc(e.detail)']) assert.ok(src.includes(marker), marker);
  assert.doesNotMatch(src, /parts4cells|data-placement|style=|onclick=|localStorage|sessionStorage/i, 'no supplier links, inline styles or storage on the signature screen');
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.ok(app.includes("c.signed_at ? '' : '<button type=\"button\" class=\"plain\" data-action=\"reopen\">"), 'a signed checkup shows no reopen button');
  assert.ok(app.includes('window.OrcSignature.mount('));
  const css = fs.readFileSync(path.join(ROOT, 'public/app.css'), 'utf8');
  assert.match(css, /canvas\.signature-pad \{[^}]*touch-action: none/);
});
