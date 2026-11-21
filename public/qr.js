// A small QR code maker, written for this app, so no outside library or QR web service is
// needed. It makes byte mode codes at error correction level M, versions 1 to 10, which
// hold up to 213 bytes: enough for a test link. It follows the QR code standard
// (ISO/IEC 18004).
//
// OrcQr.matrix(text) returns { size, version, mask, dark(x, y) }.
// OrcQr.svg(text, label) returns an <svg> element (browser only), drawn with plain shapes
// so it works under the strict content security policy.
// The same file loads in Node.js for the tests.
(function (root) {
  'use strict';

  // Level M, versions 1 to 10: error correction codewords per block, and number of blocks.
  const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  const MAX_VERSION = 10;
  const FORMAT_LEVEL_M = 0; // the two level bits for M are 00

  // ---- arithmetic in GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1
  const EXP = new Array(512);
  const LOG = new Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = x; LOG[x] = i;
    x <<= 1; if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

  // Generator polynomial for n error correction codewords, highest power first, leading 1 left out.
  function generator(n) {
    let g = [1];
    for (let i = 0; i < n; i++) {
      const next = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= mul(g[j], EXP[i]); }
      g = next;
    }
    return g.slice(1);
  }
  function remainder(data, gen) {
    const r = new Array(gen.length).fill(0);
    for (const b of data) {
      const f = b ^ r.shift();
      r.push(0);
      for (let i = 0; i < gen.length; i++) r[i] ^= mul(gen[i], f);
    }
    return r;
  }

  // ---- sizes
  const sizeOf = (v) => v * 4 + 17;
  // Modules left for data and error correction once the fixed patterns are placed.
  function rawModules(v) {
    let n = (16 * v + 128) * v + 64;
    if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
    return n;
  }
  const totalCodewords = (v) => Math.floor(rawModules(v) / 8);
  const dataCodewords = (v) => totalCodewords(v) - ECC_PER_BLOCK[v] * BLOCKS[v];
  function alignmentCenters(v) {
    if (v === 1) return [];
    const count = Math.floor(v / 7) + 2;
    const step = Math.ceil((v * 4 + 4) / (count * 2 - 2)) * 2;
    const out = [6];
    for (let pos = sizeOf(v) - 7; out.length < count; pos -= step) out.splice(1, 0, pos);
    return out;
  }

  function utf8(text) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(String(text)));
    return Array.from(Buffer.from(String(text), 'utf8'));
  }

  // ---- the data codewords with error correction, interleaved
  function codewords(bytes, v) {
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(0b0100, 4); // byte mode
    put(bytes.length, v < 10 ? 8 : 16);
    for (const b of bytes) put(b, 8);
    const capacity = dataCodewords(v) * 8;
    put(0, Math.min(4, capacity - bits.length));
    while (bits.length % 8) bits.push(0);
    for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

    const nBlocks = BLOCKS[v];
    const ecc = ECC_PER_BLOCK[v];
    const total = totalCodewords(v);
    const shortBlocks = nBlocks - (total % nBlocks);
    const shortLen = Math.floor(total / nBlocks) - ecc; // data codewords in a short block
    const gen = generator(ecc);
    const blocks = [];
    for (let i = 0, k = 0; i < nBlocks; i++) {
      const len = shortLen + (i < shortBlocks ? 0 : 1);
      const d = data.slice(k, k + len); k += len;
      blocks.push({ d, e: remainder(d, gen) });
    }
    const out = [];
    for (let i = 0; i <= shortLen; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
    for (let i = 0; i < ecc; i++) for (const b of blocks) out.push(b.e[i]);
    return out;
  }

  // ---- the grid
  function build(bytes, v, mask) {
    const size = sizeOf(v);
    const grid = Array.from({ length: size }, () => new Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, dark) => { grid[y][x] = !!dark; fixed[y][x] = true; };

    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); } // timing lines
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx; const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    const centers = alignmentCenters(v);
    for (const cy of centers) for (const cx of centers) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    format(set, size, mask); // reserves the format areas and sets the dark module
    if (v >= 7) {
      let rem = v;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const bitsV = (v << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = (bitsV >>> i) & 1; const a = size - 11 + (i % 3); const b = Math.floor(i / 3);
        set(a, b, bit); set(b, a, bit);
      }
    }

    // Data, in two module wide columns from the bottom right, going up and down in turn.
    const words = codewords(bytes, v);
    let bit = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = ((right + 1) & 2) === 0;
      for (let n = 0; n < size; n++) {
        const y = upward ? size - 1 - n : n;
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          if (fixed[y][x]) continue;
          const dark = bit < words.length * 8 ? ((words[bit >>> 3] >>> (7 - (bit & 7))) & 1) === 1 : false;
          bit++;
          grid[y][x] = dark !== maskBit(mask, x, y);
        }
      }
    }
    return grid;
  }

  function maskBit(m, x, y) {
    switch (m) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    }
  }

  function formatBits(mask) {
    const data = (FORMAT_LEVEL_M << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  }
  function format(set, size, mask) {
    const b = formatBits(mask);
    const bit = (i) => (b >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, 1);
  }

  // Penalty score from the standard, used to pick the easiest mask to read.
  function penalty(g) {
    const n = g.length; let score = 0;
    const lines = [];
    for (let i = 0; i < n; i++) { lines.push(g[i]); lines.push(g.map((r) => r[i])); }
    for (const line of lines) {
      let run = 1;
      for (let i = 1; i <= n; i++) {
        if (i < n && line[i] === line[i - 1]) { run++; continue; }
        if (run >= 5) score += run - 2;
        run = 1;
      }
      const s = line.map((d) => (d ? '1' : '0')).join('');
      for (const p of ['10111010000', '00001011101']) for (let i = s.indexOf(p); i !== -1; i = s.indexOf(p, i + 1)) score += 40;
    }
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
      const c = g[y][x];
      if (c === g[y][x + 1] && c === g[y + 1][x] && c === g[y + 1][x + 1]) score += 3;
    }
    const dark = g.reduce((a, r) => a + r.filter(Boolean).length, 0);
    score += Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
    return score;
  }

  // mask is for the tests only; normally the mask with the lowest penalty is used.
  function matrix(text, mask) {
    const bytes = utf8(text);
    let v = 1;
    while (v <= MAX_VERSION && dataCodewords(v) - (v < 10 ? 2 : 3) < bytes.length) v++;
    if (v > MAX_VERSION) throw new Error('This text is too long for a QR code here');
    let best = null;
    for (let m = 0; m < 8; m++) {
      if (mask !== undefined && m !== mask) continue;
      const g = build(bytes, v, m);
      const p = penalty(g);
      if (!best || p < best.p) best = { g, p, m };
    }
    const g = best.g;
    return { size: g.length, version: v, mask: best.m, dark: (x, y) => !!(g[y] && g[y][x]) };
  }

  // An <svg> with a light margin of four modules, as the standard asks.
  function svg(text, label) {
    const q = matrix(text);
    const NS = 'http://www.w3.org/2000/svg';
    const full = q.size + 8;
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('viewBox', `0 0 ${full} ${full}`);
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', label || 'QR code');
    el.setAttribute('shape-rendering', 'crispEdges');
    el.setAttribute('class', 'qr');
    const bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('width', full); bg.setAttribute('height', full); bg.setAttribute('fill', '#fff');
    el.appendChild(bg);
    let d = '';
    for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.dark(x, y)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d); path.setAttribute('fill', '#000');
    el.appendChild(path);
    return el;
  }

  const api = { matrix, svg, MAX_VERSION, _internal: { formatBits, alignmentCenters, dataCodewords, totalCodewords, generator, remainder } };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OrcQr = api;
})(typeof window !== 'undefined' ? window : globalThis);
