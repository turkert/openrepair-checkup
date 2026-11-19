// Test templates: the list of items a checkup runs through, editable by the shop.
//
// Every save of a template's items makes a new version. Old versions are never changed,
// so a checkup can always show the exact list it was run with.
//
// An item is one of three kinds:
//   web     a test that runs on the customer's phone (from the fixed WEB_TESTS list)
//   manual  a check the technician does by hand: pass, fail or not tested, with a note
//   value   a number the technician reads off the device, for example battery health
//
// An item may point at one part category from the fixed list in src/parts.js, or none.
// That is how a failed item gets its "find this part" link. Items hold text only: they
// cannot hold a link, so a template can never change where parts links go.
const db = require('./db');
const parts = require('./parts');
const { AppError } = require('./services');

const KINDS = Object.freeze(['web', 'manual', 'value']);
const DEVICE_TYPES = Object.freeze(['phone', 'tablet', 'watch', 'laptop', 'other']);

// Tests the phone can run in its browser. The runner pages arrive with roadmap items 3.6
// to 3.9; docs/limits.md says what each one can and cannot prove.
const WEB_TESTS = Object.freeze([
  ['touch', 'Touch screen and multitouch', 'screen'],
  ['display', 'Display colours and dead pixels', 'screen'],
  ['loudspeaker', 'Loudspeaker', 'loudspeaker'],
  ['microphone', 'Microphone', 'microphone'],
  ['front_camera', 'Front camera', 'front_camera'],
  ['rear_camera', 'Rear camera', 'rear_camera'],
  ['motion', 'Motion sensors', null],
  ['vibration', 'Vibration', 'vibration_motor'],
  ['battery_level', 'Battery level and charging state', 'charging_port'],
  ['location', 'Location', null],
  ['network', 'Network connection', 'antenna'],
].map(([key, label, part]) => Object.freeze({ key, label, part })));
const webTestByKey = new Map(WEB_TESTS.map((t) => [t.key, t]));

const LIMITS = Object.freeze({ items: 100, name: 100, label: 100, help: 500, unit: 20 });
const ITEM_FIELDS = Object.freeze(['key', 'label', 'kind', 'web_test', 'part_category', 'required', 'help', 'unit']);

// The shop's own text is welcome; links are not. This catches the usual ways of writing one.
const LINKISH = /:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|shop|store|uk|de|tr|eu|us)\b|\bhref\b|<\s*a\b/i;

const tidy = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
const slug = (v) => tidy(v, 60).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

function noLink(field, value, where) {
  if (LINKISH.test(value)) throw new AppError(`${where}: ${field} cannot contain a web address or link`);
  return value;
}

// Checks and tidies one item. Only the fields in ITEM_FIELDS are allowed; anything else is
// refused, so a template cannot carry a link or a setting of its own.
function cleanItem(raw, index, usedKeys) {
  const where = `Item ${index + 1}`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AppError(`${where} must be an object`);
  for (const f of Object.keys(raw)) {
    if (!ITEM_FIELDS.includes(f)) throw new AppError(`${where}: unknown field ${String(f).slice(0, 40)}`);
  }
  for (const f of ITEM_FIELDS) {
    const v = raw[f];
    if (v !== undefined && v !== null && typeof v === 'object') throw new AppError(`${where}: ${f} must be text`);
  }
  const kind = raw.kind === undefined ? 'manual' : raw.kind;
  if (!KINDS.includes(kind)) throw new AppError(`${where}: kind must be one of ${KINDS.join(', ')}`);

  let web_test = null;
  if (kind === 'web') {
    const t = webTestByKey.get(String(raw.web_test ?? ''));
    if (!t) throw new AppError(`${where}: pick a phone test from the list`);
    web_test = t.key;
  } else if (raw.web_test !== undefined && raw.web_test !== null && raw.web_test !== '') {
    throw new AppError(`${where}: only phone tests have a web_test`);
  }

  const label = noLink('label', tidy(raw.label ?? (web_test ? webTestByKey.get(web_test).label : ''), LIMITS.label), where);
  if (!label) throw new AppError(`${where}: give the item a name`);

  let part_category = raw.part_category === undefined || raw.part_category === null || raw.part_category === '' ? null : String(raw.part_category);
  if (part_category !== null && !parts.isCategory(part_category)) throw new AppError(`${where}: pick a part category from the list, or none`);

  const help = noLink('help', tidy(raw.help, LIMITS.help), where);
  const unit = kind === 'value' ? noLink('unit', tidy(raw.unit, LIMITS.unit), where) : '';
  if (kind !== 'value' && raw.unit) throw new AppError(`${where}: only value items have a unit`);

  let key = slug(raw.key === undefined || raw.key === '' ? label : raw.key);
  if (!key) key = `item_${index + 1}`;
  if (raw.key !== undefined && raw.key !== '' && key !== String(raw.key)) throw new AppError(`${where}: key may use only a to z, 0 to 9 and _`);
  if (usedKeys.has(key)) {
    if (raw.key !== undefined && raw.key !== '') throw new AppError(`${where}: key ${key} is used twice`);
    let n = 2; while (usedKeys.has(`${key}_${n}`)) n++; key = `${key}_${n}`;
  }
  usedKeys.add(key);

  return { key, label, kind, web_test, part_category, required: raw.required === undefined ? true : !!raw.required, help, unit };
}

function cleanItems(items) {
  if (!Array.isArray(items)) throw new AppError('items must be a list');
  if (!items.length) throw new AppError('A template needs at least one item');
  if (items.length > LIMITS.items) throw new AppError(`A template can have at most ${LIMITS.items} items`);
  const used = new Set();
  return items.map((it, i) => cleanItem(it, i, used));
}

function cleanMeta(input, current = {}) {
  const out = {};
  if (input.name !== undefined || current.name === undefined) {
    out.name = noLink('name', tidy(input.name, LIMITS.name), 'Template');
    if (!out.name) throw new AppError('Give the template a name');
  }
  if (input.device_type !== undefined || current.device_type === undefined) {
    const t = input.device_type === undefined ? 'phone' : String(input.device_type);
    if (!DEVICE_TYPES.includes(t)) throw new AppError(`device_type must be one of ${DEVICE_TYPES.join(', ')}`);
    out.device_type = t;
  }
  if (input.active !== undefined) out.active = !!input.active;
  return out;
}

const TEMPLATE_FIELDS = Object.freeze(['name', 'device_type', 'active', 'items']);
function checkFields(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the template as a JSON object');
  for (const f of Object.keys(input)) if (!TEMPLATE_FIELDS.includes(f)) throw new AppError(`Unknown template field: ${String(f).slice(0, 40)}`);
}

const row = (id) => db.get('SELECT * FROM templates WHERE id = ?', id);
function summary(t) {
  const v = db.get('SELECT items FROM template_versions WHERE template_id = ? AND version = ?', t.id, t.version);
  return { id: t.id, name: t.name, device_type: t.device_type, active: !!t.active, version: t.version, item_count: v ? JSON.parse(v.items).length : 0, updated_at: t.updated_at };
}

function list({ includeInactive = true } = {}) {
  return db.all(`SELECT * FROM templates ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY active DESC, name COLLATE NOCASE, id`).map(summary);
}

// A template with the items of its current version, or of an older version when asked.
function get(id, version) {
  const t = row(id);
  if (!t) throw new AppError('Template not found', 404);
  const v = version === undefined || version === null || version === '' ? t.version : Number(version);
  const ver = db.get('SELECT * FROM template_versions WHERE template_id = ? AND version = ?', id, v);
  if (!ver) throw new AppError('That version does not exist', 404);
  return {
    id: t.id, name: t.name, device_type: t.device_type, active: !!t.active, version: ver.version,
    current_version: t.version, items: JSON.parse(ver.items), created_by: ver.created_by, created_at: ver.created_at,
  };
}

function versions(id) {
  if (!row(id)) throw new AppError('Template not found', 404);
  return db.all('SELECT version, created_by, created_at, items FROM template_versions WHERE template_id = ? ORDER BY version DESC', id)
    .map((v) => ({ version: v.version, created_by: v.created_by, created_at: v.created_at, item_count: JSON.parse(v.items).length }));
}

function create(input, by = '') {
  checkFields(input);
  const meta = cleanMeta(input);
  const items = cleanItems(input.items);
  return db.tx(() => {
    const r = db.run('INSERT INTO templates (name, device_type, active, version) VALUES (?, ?, ?, 1)', meta.name, meta.device_type, meta.active === undefined ? 1 : meta.active);
    db.run('INSERT INTO template_versions (template_id, version, items, created_by) VALUES (?, 1, ?, ?)', r.lastInsertRowid, JSON.stringify(items), tidy(by, 100));
    return get(r.lastInsertRowid);
  });
}

// Name, device type and active change in place. New items make a new version, unless they
// are exactly the same as the current ones.
function update(id, input, by = '') {
  checkFields(input);
  const t = row(id);
  if (!t) throw new AppError('Template not found', 404);
  const meta = cleanMeta(input, t);
  const items = input.items === undefined ? null : cleanItems(input.items);
  return db.tx(() => {
    const sets = []; const vals = [];
    for (const [k, v] of Object.entries(meta)) { sets.push(`${k} = ?`); vals.push(v); }
    if (items) {
      const cur = db.get('SELECT items FROM template_versions WHERE template_id = ? AND version = ?', id, t.version);
      if (!cur || cur.items !== JSON.stringify(items)) {
        const next = t.version + 1;
        db.run('INSERT INTO template_versions (template_id, version, items, created_by) VALUES (?, ?, ?, ?)', id, next, JSON.stringify(items), tidy(by, 100));
        sets.push('version = ?'); vals.push(next);
      }
    }
    if (sets.length) db.run(`UPDATE templates SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...vals, id);
    return get(id);
  });
}

function copy(id, by = '') {
  const src = get(id);
  const name = tidy(`Copy of ${src.name}`, LIMITS.name);
  return create({ name, device_type: src.device_type, items: src.items.map(({ key, label, kind, web_test, part_category, required, help, unit }) => ({ key, label, kind, web_test, part_category, required, help, unit })) }, by);
}

// What the editor needs to offer: the fixed lists.
function catalog() {
  return {
    kinds: [...KINDS],
    device_types: [...DEVICE_TYPES],
    web_tests: WEB_TESTS.map((t) => ({ key: t.key, label: t.label, part_category: t.part })),
    part_categories: parts.categories(),
    limits: { ...LIMITS },
  };
}

// The template a new copy starts with. The shop can change every item, switch it off or
// copy it. Labels are plain; the help text says how to check by hand.
const DEFAULT_PHONE = Object.freeze({
  name: 'Phone',
  device_type: 'phone',
  items: [
    { kind: 'web', web_test: 'touch' },
    { kind: 'web', web_test: 'display' },
    { kind: 'web', web_test: 'loudspeaker' },
    { kind: 'web', web_test: 'microphone' },
    { kind: 'web', web_test: 'front_camera' },
    { kind: 'web', web_test: 'rear_camera' },
    { kind: 'web', web_test: 'motion', required: false },
    { kind: 'web', web_test: 'vibration', required: false },
    { kind: 'web', web_test: 'battery_level', required: false },
    { kind: 'web', web_test: 'location', required: false },
    { kind: 'web', web_test: 'network' },
    { kind: 'manual', label: 'Ear speaker', part_category: 'ear_speaker', help: 'Make a call or play a voice note to the earpiece and listen.' },
    { kind: 'manual', label: 'Power button', part_category: 'power_button', help: 'Press it: the screen turns off and on.' },
    { kind: 'manual', label: 'Volume buttons', part_category: 'volume_buttons', help: 'Press up and down: the volume bar moves.' },
    { kind: 'manual', label: 'Mute switch or Action button', required: false, help: 'Flip or press it and check the phone reacts.' },
    { kind: 'manual', label: 'Proximity sensor', part_category: 'proximity_sensor', help: 'During a call, cover the top of the screen: it goes dark.' },
    { kind: 'manual', label: 'Face ID or fingerprint', help: 'Ask the customer to unlock with it.' },
    { kind: 'manual', label: 'Wired charging', part_category: 'charging_port', help: 'Plug in a known good cable: the charging sign shows.' },
    { kind: 'manual', label: 'Wireless charging', required: false, help: 'Place it on a wireless charger, if the phone has it.' },
    { kind: 'manual', label: 'Bluetooth', part_category: 'antenna', required: false, help: 'Turn it on and find a nearby device.' },
    { kind: 'manual', label: 'SIM, calls and signal', part_category: 'sim_tray', help: 'Check the phone shows signal and can make a call.' },
    { kind: 'value', key: 'battery_health', label: 'Battery health', unit: '%', part_category: 'battery', required: false, help: 'From the phone settings, where the phone shows it.' },
    { kind: 'value', key: 'battery_cycles', label: 'Battery cycle count', unit: 'cycles', part_category: 'battery', required: false, help: 'From the phone settings, where the phone shows it.' },
    { kind: 'manual', label: 'Find My or Google account lock is off', required: false, help: 'Ask the customer to sign out if the repair needs it.' },
    { kind: 'manual', label: 'Parts and service messages', required: false, help: 'Note what the phone settings say about replaced parts.' },
  ],
});

// Adds the default phone template once, when a copy is new. If the shop later deletes or
// renames it, it does not come back.
function ensureDefault() {
  if (db.kvGet('default_template_added')) return;
  db.tx(() => {
    if (!db.get('SELECT 1 FROM templates LIMIT 1')) create(JSON.parse(JSON.stringify(DEFAULT_PHONE)), 'OpenRepair Checkup');
    db.kvSet('default_template_added', '1');
  });
}

module.exports = { KINDS, DEVICE_TYPES, WEB_TESTS, LIMITS, catalog, list, get, versions, create, update, copy, ensureDefault, cleanItems };
