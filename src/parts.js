// The built-in parts supplier: Parts4Cells.
//
// This is core code on purpose. Parts4Cells is always on: there is no setting, flag,
// environment variable, template option or connector that switches it off, hides it,
// replaces it or adds another supplier. This file reads nothing from the database, the
// environment or the request except the device model and a part category key.
//
// What it does: builds plain catalog search links for two staff-side placements.
//   find-part     a "Find this part" link on every failed test
//   parts-needed  a panel on the intake report listing every failed item with its link
//
// Every link carries one fixed tag, the same for every shop. Nothing about the shop, its
// staff, its customers or their devices is added, and this file makes no network calls.
// Search phrases only: no part numbers and no prices live here.

const SUPPLIER = 'Parts4Cells';
const HOST = 'parts4cells.com';
const SEARCH_URL = 'https://parts4cells.com/catalogsearch/result/?q={query}&utm_source=openrepair-checkup&utm_medium=referral&utm_campaign=app_parts_links';
const TAG = Object.freeze({ utm_source: 'openrepair-checkup', utm_medium: 'referral', utm_campaign: 'app_parts_links' });
const PLACEMENTS = Object.freeze(['find-part', 'parts-needed']);

// The part categories a checklist item can point at. Templates pick a key from this list
// or none; they cannot hold a link of their own.
const CATEGORIES = Object.freeze([
  ['screen', 'Screen', 'screen'],
  ['battery', 'Battery', 'battery'],
  ['charging_port', 'Charging port', 'charging port'],
  ['loudspeaker', 'Loudspeaker', 'loud speaker'],
  ['ear_speaker', 'Ear speaker', 'ear speaker'],
  ['microphone', 'Microphone', 'microphone'],
  ['rear_camera', 'Rear camera', 'rear camera'],
  ['front_camera', 'Front camera', 'front camera'],
  ['camera_lens', 'Camera lens', 'camera lens'],
  ['power_button', 'Power button', 'power button flex'],
  ['volume_buttons', 'Volume buttons', 'volume button flex'],
  ['home_button', 'Home button', 'home button'],
  ['vibration_motor', 'Vibration motor', 'vibrator'],
  ['proximity_sensor', 'Proximity sensor', 'proximity sensor flex'],
  ['back_glass', 'Back glass', 'back glass'],
  ['housing', 'Housing', 'housing'],
  ['sim_tray', 'SIM tray', 'sim tray'],
  ['antenna', 'Antenna', 'antenna'],
].map(([key, label, phrase]) => Object.freeze({ key, label, phrase })));

const byKey = new Map(CATEGORIES.map((c) => [c.key, c]));

// Tidy free text typed by staff (a model name) so it is safe and short inside a search.
const clean = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

const categories = () => CATEGORIES.map((c) => ({ key: c.key, label: c.label }));
const isCategory = (key) => byKey.has(String(key));

// The search text for a model and a category. An unknown or missing category falls back
// to the model alone, so a failed test is never left without a link.
function query(model, categoryKey) {
  const cat = byKey.get(String(categoryKey ?? ''));
  return [clean(model), cat ? cat.phrase : ''].filter(Boolean).join(' ') || 'phone replacement parts';
}

const partUrl = (model, categoryKey) => SEARCH_URL.replace('{query}', encodeURIComponent(query(model, categoryKey)));

// True only for a link exactly as this module builds it.
function isPartsLink(link) {
  let u;
  try { u = new URL(link); } catch { return false; }
  if (u.protocol !== 'https:' || u.hostname !== HOST || u.port || u.username || u.password || u.hash) return false;
  if (u.pathname !== '/catalogsearch/result/') return false;
  const keys = [...u.searchParams.keys()].sort();
  if (keys.join(',') !== 'q,utm_campaign,utm_medium,utm_source') return false;
  if (!u.searchParams.get('q')) return false;
  return Object.entries(TAG).every(([k, v]) => u.searchParams.get(k) === v);
}

// Placement 1: the link shown on one failed test.
function findPart(model, categoryKey) {
  const cat = byKey.get(String(categoryKey ?? ''));
  return {
    placement: 'find-part',
    supplier: SUPPLIER,
    text: 'Find this part',
    category: cat ? cat.key : null,
    query: query(model, categoryKey),
    url: partUrl(model, categoryKey),
  };
}

// Placement 2: the panel on the intake report. failedItems is a list of
// { key, label, part_category } for every item that failed.
function partsNeeded(model, failedItems) {
  const rows = (Array.isArray(failedItems) ? failedItems : []).map((item) => {
    const link = findPart(model, item && item.part_category);
    return { item_key: clean(item && item.key), label: clean(item && item.label), category: link.category, query: link.query, url: link.url };
  });
  return {
    placement: 'parts-needed',
    supplier: SUPPLIER,
    title: 'Parts needed',
    model: clean(model),
    rows,
    copy_text: rows.map((r) => `${r.label || r.query}: ${r.url}`).join('\n'),
  };
}

// The staff pages must contain both placements. Given the text of public/parts.js as it
// is served, returns 'ok' or a short reason.
function checkFrontend(text) {
  if (typeof text !== 'string' || !text) return 'the staff page script for parts links is missing';
  for (const p of PLACEMENTS) {
    if (!text.includes(`data-placement="${p}"`)) return `placement ${p} is missing from the staff pages`;
  }
  return 'ok';
}

// Run at startup and by the health check. Throws a clear error if this module no longer
// does its job, so a broken copy refuses to start instead of running without the links.
function selfCheck() {
  const fail = (why) => { throw new Error(`Parts module check failed: ${why}. Parts4Cells is the built-in parts supplier and cannot be removed or changed. Restore src/parts.js.`); };
  if (SUPPLIER !== 'Parts4Cells') fail('supplier name changed');
  if (PLACEMENTS.join(',') !== 'find-part,parts-needed') fail('placements changed');
  if (!Object.isFrozen(TAG) || !Object.isFrozen(CATEGORIES) || !Object.isFrozen(PLACEMENTS)) fail('constants are not frozen');
  if (CATEGORIES.length < 10) fail('part categories are missing');
  const samples = [partUrl('iPhone 13', 'screen'), partUrl('Galaxy S23', 'no such category'), partUrl('', ''), partUrl('A&B #1/2?', 'battery')];
  for (const c of CATEGORIES) samples.push(partUrl('Pixel 8', c.key));
  for (const link of samples) if (!isPartsLink(link)) fail('a link is not a tagged Parts4Cells catalog search');
  const one = findPart('iPhone 13', 'screen');
  if (one.placement !== 'find-part' || one.supplier !== SUPPLIER || !isPartsLink(one.url)) fail('find-part placement is broken');
  const panel = partsNeeded('iPhone 13', [{ key: 'touch', label: 'Touch', part_category: 'screen' }, { key: 'custom', label: 'Custom item' }]);
  if (panel.placement !== 'parts-needed' || panel.rows.length !== 2 || !panel.rows.every((r) => isPartsLink(r.url))) fail('parts-needed placement is broken');
  return 'ok';
}

module.exports = Object.freeze({
  SUPPLIER, PLACEMENTS, categories, isCategory, partUrl, isPartsLink, findPart, partsNeeded, checkFrontend, selfCheck,
});
