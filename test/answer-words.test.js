// The shop's own words for pass and fail on a check by hand (for example Working and Not
// working, or Yes and No). Results are still stored as pass and fail.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('answer-words');
let base; let owner; let tech; let tpl;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];
test.before(async () => {
  await ctx.before(); base = ctx.base; owner = await ownerCookie(base);
  const email = `aw-tech-${uniq}@shop.test`;
  await call(base, 'POST', '/api/users', { name: 'Wren Words', email, password: 'tech password 1' }, { cookie: owner });
  tech = await login(base, email, 'tech password 1');
});
test.after(() => ctx.after());

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (method, p, body, cookie = owner) => {
  const r = await as(cookie)(method, p, body);
  assert.equal(r.status, 200, `${method} ${p}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const refused = async (body, re) => {
  const r = await as(owner)('POST', '/api/templates', body);
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.error, re);
};
const ITEMS = [
  { label: 'Power button', kind: 'manual', pass_word: '  Working ', fail_word: 'Not working' },
  { label: 'Case has a dent', kind: 'manual', required: false, pass_word: 'No', fail_word: 'Yes' },
  { label: 'Ear speaker', kind: 'manual' },
  { label: 'Battery health', kind: 'value', unit: '%', required: false },
];

test('templates take both words or neither, on checks by hand only, as text only', async () => {
  tpl = await ok('POST', '/api/templates', { name: `Words ${uniq}`, items: ITEMS });
  const [power, dent, ear, battery] = tpl.items;
  assert.deepEqual([power.pass_word, power.fail_word], ['Working', 'Not working'], 'tidied');
  assert.deepEqual([dent.pass_word, dent.fail_word], ['No', 'Yes']);
  assert.ok(!('pass_word' in ear) && !('fail_word' in ear), 'an item without words carries no empty fields');
  assert.ok(!('pass_word' in battery));
  assert.equal((await ok('GET', '/api/templates/catalog')).limits.word, 30);

  const name = `Bad ${uniq}`;
  await refused({ name, items: [{ label: 'A', pass_word: 'Working' }] }, /give both words/);
  await refused({ name, items: [{ label: 'A', fail_word: 'Broken' }] }, /give both words/);
  await refused({ name, items: [{ label: 'A', pass_word: 'Yes', fail_word: ' yes ' }] }, /must be different/);
  await refused({ name, items: [{ label: 'A', kind: 'value', pass_word: 'Good', fail_word: 'Low' }] }, /only checks by hand/);
  await refused({ name, items: [{ kind: 'web', web_test: 'touch', pass_word: 'Good', fail_word: 'Bad' }] }, /only checks by hand/);
  await refused({ name, items: [{ label: 'A', pass_word: 'See www.example.com', fail_word: 'No' }] }, /cannot contain a web address/);
  await refused({ name, items: [{ label: 'A', pass_word: { x: 1 }, fail_word: 'No' }] }, /must be text/);
  const long = await ok('POST', '/api/templates', { name: `Long ${uniq}`, active: false, items: [{ label: 'A', pass_word: 'W'.repeat(80), fail_word: 'N' }] });
  assert.equal(long.items[0].pass_word.length, 30);

  // Saving the same items again makes no new version; the words travel with copies and files.
  const same = await ok('PUT', `/api/templates/${tpl.id}`, { items: tpl.items });
  assert.equal(same.version, tpl.version);
  const copy = await ok('POST', `/api/templates/${tpl.id}/copy`, {});
  assert.deepEqual(copy.items, tpl.items);
  const file = await ok('GET', `/api/templates/export?id=${tpl.id}`);
  assert.equal(file.templates[0].items[0].fail_word, 'Not working');
  const imported = await ok('POST', '/api/templates/import', file);
  assert.deepEqual((await ok('GET', `/api/templates/${imported.templates[0].id}`)).items, tpl.items);

  // The starters and the default template have no own words: nothing changes for a shop
  // until it sets them.
  for (const s of await ok('GET', '/api/templates/starters')) {
    const t = await ok('POST', `/api/templates/starters/${s.key}`, {});
    assert.ok(t.items.every((i) => !('pass_word' in i)), s.key);
  }
});

test('results are stored as pass and fail; the words reach the checkup, the reports and the signed record', async () => {
  const intake = await ok('POST', '/api/checkups', { template_id: tpl.id, brand: 'Apple', model: `iPhone 11 ${uniq}`, imei_serial: '356938035643809', customer_name: 'Jo' }, tech);
  const key = (c, label) => c.items.find((i) => i.label === label).key;
  await ok('PUT', `/api/checkups/${intake.id}/results/${key(intake, 'Power button')}`, { outcome: 'pass' }, tech);
  await ok('PUT', `/api/checkups/${intake.id}/results/${key(intake, 'Case has a dent')}`, { outcome: 'fail' }, tech);
  await ok('PUT', `/api/checkups/${intake.id}/results/${key(intake, 'Ear speaker')}`, { outcome: 'pass' }, tech);
  const bad = await as(tech)('PUT', `/api/checkups/${intake.id}/results/${key(intake, 'Power button')}`, { outcome: 'Working' });
  assert.equal(bad.status, 400, 'the word is not an outcome');

  let c = await ok('GET', `/api/checkups/${intake.id}`, undefined, tech);
  const power = c.items.find((i) => i.label === 'Power button');
  assert.deepEqual([power.outcome, power.pass_word, power.fail_word], ['pass', 'Working', 'Not working']);
  const dent = c.items.find((i) => i.label === 'Case has a dent');
  assert.equal(dent.outcome, 'fail');
  assert.equal(dent.fail_word, 'Yes');
  assert.equal(c.summary.pass, 2);
  assert.equal(c.summary.fail, 1, 'statistics count the stored outcome');

  await ok('POST', `/api/checkups/${intake.id}/complete`, {}, tech);
  const report = await ok('GET', `/api/checkups/${intake.id}/report`, undefined, tech);
  const rp = report.checkup.items.find((i) => i.label === 'Power button');
  assert.deepEqual([rp.pass_word, rp.fail_word], ['Working', 'Not working']);
  assert.ok(!('pass_word' in report.checkup.items.find((i) => i.label === 'Ear speaker')));

  // The customer signs what the report shows, words included.
  await ok('POST', `/api/checkups/${intake.id}/signature`, { signer_name: 'Jo', strokes: INK, agree: true }, tech);
  assert.equal((await ok('GET', `/api/checkups/${intake.id}/signature`, undefined, tech)).intact, true);

  const share = await ok('POST', `/api/checkups/${intake.id}/shares`, {}, tech);
  const code = share.url.split('/r/')[1];
  const copy = await call(base, 'GET', `/api/r/${code}`);
  assert.equal(copy.status, 200, JSON.stringify(copy.body));
  assert.equal(copy.body.checkup.items.find((i) => i.label === 'Case has a dent').fail_word, 'Yes', 'the customer copy shows the shop words');

  // Pickup: both sides of the comparison carry the words.
  const p = await ok('POST', `/api/checkups/${intake.id}/pickup`, {}, tech);
  await ok('PUT', `/api/checkups/${p.id}/results/${key(p, 'Power button')}`, { outcome: 'pass' }, tech);
  const cmp = await ok('GET', `/api/checkups/${p.id}/compare`, undefined, tech);
  const row = cmp.items.find((i) => i.label === 'Power button');
  assert.equal(row.intake.pass_word, 'Working');
  assert.equal(row.pickup.fail_word, 'Not working');
  assert.equal(row.change, 'same');
  c = await ok('GET', `/api/checkups/${intake.id}`, undefined, tech);
  assert.ok(c.locked);
});

test('the staff app and the report page show the words, and a signed record keeps its hash', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const app = read('public/app.js');
  assert.match(app, /data-f="pass_word"/);
  assert.match(app, /data-f="fail_word"/);
  assert.match(app, /\$\{esc\(wordFor\(o, item\)\)\}<\/label>/, 'the choice buttons use the words, escaped');
  assert.match(app, /outcomeText\(a\.outcome, a\)/, 'the comparison uses the words');
  const report = read('public/report.js');
  assert.match(report, /outcomeText\(i\.outcome, i\)/);
  assert.match(report, /outcomeText\(a\.outcome, a\)/);
  // Records signed before the words existed keep their hash: the fields are added only when set.
  const T = require('../src/templates');
  assert.deepEqual(T.answerWordsOf({ pass_word: '', fail_word: '' }), {});
  assert.deepEqual(T.answerWordsOf({}), {});
  assert.deepEqual(T.answerWordsOf({ pass_word: 'Yes', fail_word: 'No' }), { pass_word: 'Yes', fail_word: 'No' });
});
