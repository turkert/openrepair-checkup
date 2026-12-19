// Test templates: the list of items a checkup runs through, editable by the shop.
//
// Every save of a template's items makes a new version. Old versions are never changed,
// so a checkup can always show the exact list it was run with.
//
// An item is one of three kinds:
//   web     a test that runs on the customer's phone (from the fixed WEB_TESTS list)
//   manual  a check the technician does by hand: pass, fail or not tested, with a note.
//           The shop may give it its own words for pass and fail (pass_word and fail_word,
//           for example Working and Not working, or Yes and No). Results are still stored
//           as pass and fail, so reports, statistics and parts links work the same.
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

// Tests the phone can run in its browser (public/tests-*.js); docs/limits.md says what each
// one can and cannot prove.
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

const LIMITS = Object.freeze({ items: 100, name: 100, label: 100, help: 500, unit: 20, word: 30 });
const ITEM_FIELDS = Object.freeze(['key', 'label', 'kind', 'web_test', 'part_category', 'required', 'help', 'unit', 'pass_word', 'fail_word']);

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
  const words = answerWords(raw, kind, where);

  let key = slug(raw.key === undefined || raw.key === '' ? label : raw.key);
  if (!key) key = `item_${index + 1}`;
  if (raw.key !== undefined && raw.key !== '' && key !== String(raw.key)) throw new AppError(`${where}: key may use only a to z, 0 to 9 and _`);
  if (usedKeys.has(key)) {
    if (raw.key !== undefined && raw.key !== '') throw new AppError(`${where}: key ${key} is used twice`);
    let n = 2; while (usedKeys.has(`${key}_${n}`)) n++; key = `${key}_${n}`;
  }
  usedKeys.add(key);

  // The answer words are added only when set, so items saved before they existed stay the
  // same and a template saved again unchanged makes no new version.
  return { key, label, kind, web_test, part_category, required: raw.required === undefined ? true : !!raw.required, help, unit, ...words };
}

// The shop's own words for pass and fail on a check by hand: both or neither, short, text
// only, and not the same word twice. They change what staff and the customer read, never
// what is stored.
function answerWords(raw, kind, where) {
  const pass_word = noLink('pass word', tidy(raw.pass_word, LIMITS.word), where);
  const fail_word = noLink('fail word', tidy(raw.fail_word, LIMITS.word), where);
  if (!pass_word && !fail_word) return {};
  if (kind !== 'manual') throw new AppError(`${where}: only checks by hand can have their own words for pass and fail`);
  if (!pass_word || !fail_word) throw new AppError(`${where}: give both words, for pass and for fail, or leave both empty`);
  if (pass_word.toLowerCase() === fail_word.toLowerCase()) throw new AppError(`${where}: the words for pass and fail must be different`);
  return { pass_word, fail_word };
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
  return create({ name, device_type: src.device_type, items: src.items.map(({ key, label, kind, web_test, part_category, required, help, unit, pass_word, fail_word }) => ({ key, label, kind, web_test, part_category, required, help, unit, pass_word, fail_word })) }, by);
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

// Starter templates for the other device types. The shop adds one when it wants it (the
// phone template is added on its own to a new copy) and can then change every item.
// A tablet and a laptop have a browser, so they run the same tests as a phone, through the
// link shown under the QR code. A watch has no browser we can rely on, so every watch item
// is checked by hand. Help text says how to check; it never claims what a browser cannot do.
const STARTER_TABLET = Object.freeze({
  name: 'Tablet',
  device_type: 'tablet',
  items: [
    { kind: 'web', web_test: 'touch' },
    { kind: 'web', web_test: 'display' },
    { kind: 'web', web_test: 'loudspeaker' },
    { kind: 'web', web_test: 'microphone' },
    { kind: 'web', web_test: 'front_camera' },
    { kind: 'web', web_test: 'rear_camera' },
    { kind: 'web', web_test: 'motion', required: false },
    { kind: 'web', web_test: 'battery_level', required: false },
    { kind: 'web', web_test: 'network' },
    { kind: 'manual', label: 'Power button', part_category: 'power_button', help: 'Press it: the screen turns off and on.' },
    { kind: 'manual', label: 'Volume buttons', part_category: 'volume_buttons', help: 'Press up and down: the volume bar moves.' },
    { kind: 'manual', label: 'Home button', part_category: 'home_button', required: false, help: 'On models with one: press it and check the tablet reacts.' },
    { kind: 'manual', label: 'Face ID or fingerprint', required: false, help: 'Ask the customer to unlock with it, where the tablet has it.' },
    { kind: 'manual', label: 'Wired charging', part_category: 'charging_port', help: 'Plug in a known good cable: the charging sign shows.' },
    { kind: 'manual', label: 'Wi-Fi and Bluetooth', part_category: 'antenna', help: 'Join a network and find a nearby Bluetooth device.' },
    { kind: 'manual', label: 'Mobile data and SIM', part_category: 'sim_tray', required: false, help: 'On cellular models: check it shows signal.' },
    { kind: 'manual', label: 'Stylus or keyboard connection', required: false, help: 'If the customer brought one, pair it and try it.' },
    { kind: 'value', key: 'battery_health', label: 'Battery health', unit: '%', part_category: 'battery', required: false, help: 'From the tablet settings, where the tablet shows it.' },
    { kind: 'value', key: 'battery_cycles', label: 'Battery cycle count', unit: 'cycles', part_category: 'battery', required: false, help: 'From the tablet settings, where the tablet shows it.' },
    { kind: 'manual', label: 'Find My or Google account lock is off', required: false, help: 'Ask the customer to sign out if the repair needs it.' },
    { kind: 'manual', label: 'Parts and service messages', required: false, help: 'Note what the tablet settings say about replaced parts.' },
  ],
});

const STARTER_WATCH = Object.freeze({
  name: 'Watch',
  device_type: 'watch',
  items: [
    { kind: 'manual', label: 'Screen and touch', part_category: 'screen', help: 'Swipe and tap across the whole screen: every part reacts.' },
    { kind: 'manual', label: 'Display: no dead pixels, lines or marks', part_category: 'screen', help: 'Look at a white and a dark screen at full brightness.' },
    { kind: 'manual', label: 'Crown or rotating bezel', help: 'Turn and press it: the screen scrolls and reacts.' },
    { kind: 'manual', label: 'Side button', part_category: 'power_button', help: 'Press it and check the watch reacts.' },
    { kind: 'manual', label: 'Speaker', part_category: 'loudspeaker', required: false, help: 'Play a sound or ring the watch from the paired phone.' },
    { kind: 'manual', label: 'Microphone', part_category: 'microphone', required: false, help: 'Record a voice memo or make a call and play it back.' },
    { kind: 'manual', label: 'Vibration', part_category: 'vibration_motor', help: 'Send a notification or tap feedback and feel for it.' },
    { kind: 'manual', label: 'Heart rate and other sensors', required: false, help: 'Wear it and open the heart rate app: a reading appears.' },
    { kind: 'manual', label: 'Charging', part_category: 'battery', help: 'Put it on a known good charger: the charging sign shows.' },
    { kind: 'manual', label: 'Pairs with the phone', part_category: 'antenna', help: 'Check it is connected to the paired phone and syncs.' },
    { kind: 'manual', label: 'Back and sensor glass', part_category: 'back_glass', help: 'Look for cracks or chips on the back.' },
    { kind: 'manual', label: 'Case and band locks', part_category: 'housing', help: 'Bands click in and hold; note dents and scratches.' },
    { kind: 'value', key: 'battery_health', label: 'Battery health', unit: '%', part_category: 'battery', required: false, help: 'From the watch or phone settings, where it is shown.' },
    { kind: 'manual', label: 'Activation lock is off', required: false, help: 'Ask the customer to unpair it if the repair needs it.' },
  ],
});

const STARTER_LAPTOP = Object.freeze({
  name: 'Laptop',
  device_type: 'laptop',
  items: [
    { kind: 'web', web_test: 'display' },
    { kind: 'web', web_test: 'touch', required: false, help: 'Only on laptops with a touch screen.' },
    { kind: 'web', web_test: 'loudspeaker' },
    { kind: 'web', web_test: 'microphone' },
    { kind: 'web', web_test: 'front_camera', label: 'Webcam' },
    { kind: 'web', web_test: 'battery_level', required: false },
    { kind: 'web', web_test: 'network' },
    { kind: 'manual', label: 'Keyboard: every key', help: 'Open a text editor and press every key, including the function keys.' },
    { kind: 'manual', label: 'Keyboard backlight', required: false, help: 'Turn it on, where the laptop has one.' },
    { kind: 'manual', label: 'Trackpad and click', help: 'Move, click, right click and scroll with two fingers.' },
    { kind: 'manual', label: 'Screen while the lid moves', part_category: 'screen', help: 'Open and close the lid slowly: no flicker, lines or blackout.' },
    { kind: 'manual', label: 'Hinges and lid', part_category: 'housing', help: 'The lid holds its angle; note loose or cracked hinges.' },
    { kind: 'manual', label: 'Charging with its charger', part_category: 'charging_port', help: 'Plug in a known good charger: the charging sign shows.' },
    { kind: 'manual', label: 'USB and other ports', help: 'Try a USB stick or cable in each port.' },
    { kind: 'manual', label: 'Headphone jack', required: false, help: 'Plug in headphones and play a sound, where it has one.' },
    { kind: 'manual', label: 'Bluetooth', part_category: 'antenna', required: false, help: 'Turn it on and find a nearby device.' },
    { kind: 'manual', label: 'Fingerprint or face sign in', required: false, help: 'Ask the customer to sign in with it, where it has one.' },
    { kind: 'manual', label: 'Fans and heat', required: false, help: 'Listen for grinding or a fan that never stops; feel for hot spots.' },
    { kind: 'manual', label: 'Storage health', required: false, help: 'Note what the system disk tool says, where it shows it.' },
    { kind: 'value', key: 'battery_health', label: 'Battery health', unit: '%', part_category: 'battery', required: false, help: 'From the system settings or battery report, where it is shown.' },
    { kind: 'value', key: 'battery_cycles', label: 'Battery cycle count', unit: 'cycles', part_category: 'battery', required: false, help: 'From the system settings or battery report, where it is shown.' },
    { kind: 'manual', label: 'Find My or account lock is off', required: false, help: 'Ask the customer to sign out if the repair needs it.' },
  ],
});

const STARTERS = Object.freeze({ phone: DEFAULT_PHONE, tablet: STARTER_TABLET, watch: STARTER_WATCH, laptop: STARTER_LAPTOP });

// A name not used yet: "Tablet", then "Tablet (2)", or "Phone (imported)" for imports.
function freeName(name, word, taken) {
  const has = (n) => taken.has(n.toLowerCase());
  const base = tidy(name, LIMITS.name - 16);
  if (!has(base)) return base;
  let n = 1; let out;
  do { out = word ? `${base} (${word}${n > 1 ? ` ${n}` : ''})` : `${base} (${n + 1})`; n++; } while (has(out));
  return out;
}
const takenNames = () => new Set(db.all('SELECT name FROM templates').map((r) => r.name.toLowerCase()));

function starters() {
  return Object.entries(STARTERS).map(([key, s]) => {
    const items = cleanItems(JSON.parse(JSON.stringify(s.items)));
    return { key, name: s.name, device_type: s.device_type, item_count: items.length, phone_tests: items.filter((i) => i.kind === 'web').length };
  });
}

function addStarter(key, by = '') {
  const s = Object.prototype.hasOwnProperty.call(STARTERS, String(key)) ? STARTERS[key] : null;
  if (!s) throw new AppError('There is no starter template with that name', 404);
  const t = JSON.parse(JSON.stringify(s));
  t.name = freeName(t.name, '', takenNames());
  return create(t, by);
}

// ---- template files: export and import
// One file shape for one template or all of them, so a shop can keep a backup, move its
// templates to a second copy or share them with another shop. The file holds text only;
// an import goes through the same checks as the editor, so it cannot carry a link, a parts
// setting or a field this app does not know.
const FILE_FORMAT = 'openrepair-checkup-templates';
const FILE_VERSION = 1;
const FILE_FIELDS = Object.freeze(['format', 'format_version', 'app_version', 'exported_at', 'templates']);
const FILE_TEMPLATE_FIELDS = Object.freeze(['name', 'device_type', 'active', 'items']);
const IMPORT_MAX = 50;

function exportFile(id, appVersion = '') {
  const ids = id === undefined || id === null || id === '' ? db.all('SELECT id FROM templates ORDER BY id').map((r) => r.id) : [Number(id)];
  const templates = ids.map((i) => {
    const t = get(i);
    return { name: t.name, device_type: t.device_type, active: t.active, items: t.items };
  });
  return { format: FILE_FORMAT, format_version: FILE_VERSION, app_version: String(appVersion), exported_at: new Date().toISOString(), templates };
}

// Adds every template in the file as a new template, switched off, so staff can look it
// over before it is used. Nothing already here is changed. All or nothing: one bad item
// stops the whole import with a message that names it.
function importFile(file, by = '') {
  if (!file || typeof file !== 'object' || Array.isArray(file)) throw new AppError('Send the template file as a JSON object');
  for (const f of Object.keys(file)) if (!FILE_FIELDS.includes(f)) throw new AppError(`This is not a template file: unknown field ${String(f).slice(0, 40)}`);
  if (file.format !== FILE_FORMAT) throw new AppError('This is not an OpenRepair Checkup template file');
  if (file.format_version !== FILE_VERSION) throw new AppError('This template file comes from a newer version of the app. Update this copy first.');
  if (!Array.isArray(file.templates) || !file.templates.length) throw new AppError('The file has no templates');
  if (file.templates.length > IMPORT_MAX) throw new AppError(`A file can hold at most ${IMPORT_MAX} templates`);
  const clean = file.templates.map((raw, n) => {
    const where = `Template ${n + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AppError(`${where} must be an object`);
    for (const f of Object.keys(raw)) if (!FILE_TEMPLATE_FIELDS.includes(f)) throw new AppError(`${where}: unknown field ${String(f).slice(0, 40)}`);
    try {
      const meta = cleanMeta({ name: raw.name, device_type: raw.device_type });
      return { ...meta, items: cleanItems(raw.items) };
    } catch (e) {
      if (e instanceof AppError) throw new AppError(`${where}: ${e.message}`, e.status);
      throw e;
    }
  });
  return db.tx(() => {
    const taken = takenNames();
    const added = clean.map((t) => {
      const name = freeName(t.name, 'imported', taken);
      taken.add(name.toLowerCase());
      const out = create({ name, device_type: t.device_type, active: false, items: t.items }, by);
      return summary(row(out.id));
    });
    return { imported: added.length, templates: added };
  });
}

// An item's answer words, as the fields other modules copy onto results and reports: only
// when the item has them.
const answerWordsOf = (i) => (i && i.pass_word && i.fail_word ? { pass_word: i.pass_word, fail_word: i.fail_word } : {});

// Adds the default phone template once, when a copy is new. If the shop later deletes or
// renames it, it does not come back.
function ensureDefault() {
  if (db.kvGet('default_template_added')) return;
  db.tx(() => {
    if (!db.get('SELECT 1 FROM templates LIMIT 1')) create(JSON.parse(JSON.stringify(DEFAULT_PHONE)), 'OpenRepair Checkup');
    db.kvSet('default_template_added', '1');
  });
}

module.exports = { answerWordsOf, KINDS, DEVICE_TYPES, WEB_TESTS, LIMITS, FILE_FORMAT, catalog, list, get, versions, create, update, copy, ensureDefault, cleanItems, starters, addStarter, exportFile, importFile };
