// Translations for the pages customers see. Each language is one file in public/locales/
// that calls OrcI18n.add(code, words). English (public/locales/en.js) is the source: every
// other language has exactly its keys and its {placeholders}, which test/i18n.test.js checks.
// A word missing from a language falls back to English, so a page never shows a bare key.
//
// The shop picks the language in Shop settings (customer_language). "auto" follows the
// language the customer's browser asks for, when we have it, and English otherwise.
//
// This file only looks words up. It keeps nothing on the phone and talks to no one.
(function (root) {
  const LANGS = {};
  let current = 'en';

  function add(code, words) { LANGS[code] = Object.freeze({ ...words }); }
  const has = (code) => Object.prototype.hasOwnProperty.call(LANGS, code);

  // The first language from the browser's list that we have, by full code and then by its
  // first part ("tr-TR" finds "tr").
  function pick(setting, asked) {
    if (setting && setting !== 'auto') return has(setting) ? setting : 'en';
    for (const a of asked || []) {
      const code = String(a || '').toLowerCase();
      if (has(code)) return code;
      const base = code.split('-')[0];
      if (has(base)) return base;
    }
    return 'en';
  }

  function use(code) { current = has(code) ? code : 'en'; return current; }

  // t('key', { name: 'value' }) fills each {name}. Values are put in as text; the caller
  // escapes the result before it goes into HTML, as with any other text.
  function t(key, vars) {
    const words = (has(current) && LANGS[current][key]) ?? (LANGS.en && LANGS.en[key]) ?? key;
    return String(words).replace(/\{(\w+)\}/g, (m, name) => (vars && Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m));
  }

  // Counted words: key_one for 1, key_other for anything else.
  const tn = (key, n, vars) => t(`${key}_${n === 1 ? 'one' : 'other'}`, { n, ...(vars || {}) });

  // The language's own name for itself ("English", "Türkçe"), from its file.
  const name = (code) => (has(code) && LANGS[code]['lang.name']) || code;

  const api = { add, pick, use, t, tn, name, lang: () => current, languages: () => Object.keys(LANGS) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OrcI18n = api;
})(typeof window !== 'undefined' ? window : this);
