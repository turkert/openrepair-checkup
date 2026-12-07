// The project website in site/: plain static pages with no scripts or tracking, no parts
// supplier host, no em or en dashes, and internal links that point at real pages.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SITE = path.join(__dirname, '..', 'site');
const pages = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith('.html')) pages.push(p);
  }
})(SITE);

test('the website pages exist and carry no scripts, tracking or supplier host', () => {
  const names = pages.map((p) => path.relative(SITE, p)).sort();
  assert.deepEqual(names, ['404.html', 'disclosure/index.html', 'features/index.html', 'index.html', 'install/index.html', 'what-it-can-test/index.html']);
  for (const p of pages) {
    const html = fs.readFileSync(p, 'utf8');
    const name = path.relative(SITE, p);
    assert.doesNotMatch(html, /<script/i, `${name}: no scripts`);
    assert.doesNotMatch(html, /parts4cells\.com/i, `${name}: the supplier host lives only in src/parts.js`);
    assert.doesNotMatch(html, /[–—]/, `${name}: no em or en dashes`);
    assert.doesNotMatch(html, /googletagmanager|google-analytics|clarity\.ms|plausible|facebook\.net|hotjar/i, `${name}: no analytics`);
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.match(html, /<meta name="viewport"/);
    const address = `https://repaircheckup.com/${name.replace(/index\.html$/, '')}`;
    if (!name.startsWith('404')) assert.ok(html.includes(`<link rel="canonical" href="${address}">`), `${name}: canonical address`);
  }
});

test('internal links and images point at files that exist, and the deploy button is the real one', () => {
  for (const p of pages.filter((x) => !x.endsWith('404.html'))) {
    const html = fs.readFileSync(p, 'utf8');
    for (const [, ref] of html.matchAll(/(?:href|src)="([^"#]+)/g)) {
      if (/^(https?:|mailto:)/.test(ref)) continue;
      const target = path.resolve(path.dirname(p), ref);
      const file = ref.endsWith('/') || ref === '' ? path.join(target, 'index.html') : target;
      assert.ok(fs.existsSync(file), `${path.relative(SITE, p)} links to ${ref}`);
    }
  }
  assert.equal(fs.readFileSync(path.join(SITE, 'CNAME'), 'utf8').trim(), 'repaircheckup.com');
  assert.match(fs.readFileSync(path.join(SITE, 'sitemap.xml'), 'utf8'), /<loc>https:\/\/repaircheckup\.com\/install\/<\/loc>/);
  const install = fs.readFileSync(path.join(SITE, 'install', 'index.html'), 'utf8');
  assert.ok(install.includes('https://deploy.workers.cloudflare.com/?url=https://github.com/turkert/openrepair-checkup'));
});
