// The "what this check cannot prove" box on every report.
//
// A report is only as useful in a dispute as it is honest. This box says, in plain words
// and on the printed copy, what the checkup did not and cannot prove:
//   by_hand      items staff checked by hand or typed in, not tested on the phone itself
//   not_checked  items with no result: not tested, not possible on this phone, or no answer
//   never        things no checkup in a web browser can prove, on any phone
// It reads only the checkup's items and carries no links of any kind.
const NEVER = Object.freeze([
  'Whether parts are original, or were replaced or repaired before.',
  'Battery health and charge cycles as measured by the phone. Staff can only read what the phone shows in its settings.',
  'Whether the IMEI or serial is blacklisted, carrier locked or under finance.',
  'Whether Activation Lock or another account lock is on.',
  'Liquid damage or damage inside the phone that cannot be seen from outside.',
  'Faults that come and go, or show only under load, heat or after some time.',
]);

// A fixed id for each line, in the same order, so a report can show the line in the
// customer's language (public/locales, keys report.never.<id>). The English text stays in
// the data for the API, webhooks and MCP.
const NEVER_IDS = Object.freeze(['parts', 'battery', 'blacklist', 'lock', 'inside', 'intermittent']);

const LIMIT = 60; // labels listed per group; the rest are counted

function group(list) {
  const labels = list.map((i) => String(i.label || i.key || ''));
  return { labels: labels.slice(0, LIMIT), more: Math.max(0, labels.length - LIMIT) };
}

function cannotCheck(items = []) {
  const answered = (i) => i.outcome === 'pass' || i.outcome === 'fail';
  return {
    by_hand: group(items.filter((i) => i.kind !== 'web' && answered(i))),
    not_checked: group(items.filter((i) => !answered(i))),
    never: [...NEVER],
    never_ids: [...NEVER_IDS],
  };
}

module.exports = { NEVER, NEVER_IDS, cannotCheck };
