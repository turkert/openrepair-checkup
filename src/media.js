// The photo store and the JPEG check.
//
// Photo bytes are kept apart from the main database so the checklist data stays small and
// fast. On Cloudflare each month gets its own Durable Object of the Media class (see
// src/worker.mjs), so a whole month can be dropped at once when the shop's keep-photos rule
// says so. On Node.js they go to a second SQLite file next to the main one. Both stores live
// in the shop's own account or machine; nothing is sent anywhere else.
//
// A store provides async put(bucket, key, bytes), get(bucket, key) -> Uint8Array or null,
// and del(bucket, key).
let store = null;
function setStore(s) { store = s; }
function need() { if (!store) throw new Error('Photo store not set'); return store; }

const put = (bucket, key, bytes) => need().put(bucket, key, bytes);
const get = (bucket, key) => need().get(bucket, key);
const del = (bucket, key) => need().del(bucket, key);

const MAX_BYTES = 1000000; // the staff screen shrinks photos to about 150 KB first
const MAX_EDGE = 4096;

// Reads a JPEG, checks it is one, and gives back a copy without its metadata blocks
// (EXIF, which can hold the place a photo was taken and the camera serial, XMP and
// comments), plus its width and height. Returns null for anything that is not a complete
// baseline or progressive JPEG.
function cleanJpeg(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const n = u8.length;
  if (n < 4 || u8[0] !== 0xff || u8[1] !== 0xd8 || u8[n - 2] !== 0xff || u8[n - 1] !== 0xd9) return null;
  const keep = [u8.subarray(0, 2)];
  let width = 0; let height = 0;
  let i = 2;
  while (i + 4 <= n) {
    if (u8[i] !== 0xff) return null;
    const m = u8[i + 1];
    if (m === 0xff) { i++; continue; } // fill byte
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { keep.push(u8.subarray(i, i + 2)); i += 2; continue; }
    const len = (u8[i + 2] << 8) | u8[i + 3];
    if (len < 2 || i + 2 + len > n) return null;
    const seg = u8.subarray(i, i + 2 + len);
    // Start of frame (not DHT, JPG or DAC): holds the size.
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (len < 7) return null;
      height = (u8[i + 5] << 8) | u8[i + 6];
      width = (u8[i + 7] << 8) | u8[i + 8];
    }
    if (m === 0xda) { // start of scan: the image data runs to the end
      if (!width || !height) return null;
      keep.push(u8.subarray(i));
      break;
    }
    // APP1 to APP15 and comments are metadata. APP0 (JFIF) stays.
    const meta = (m >= 0xe1 && m <= 0xef) || m === 0xfe;
    if (!meta) keep.push(seg);
    i += 2 + len;
  }
  if (!width || !height || width > MAX_EDGE || height > MAX_EDGE) return null;
  if (keep.length < 2 || keep[keep.length - 1][1] !== 0xda) return null; // never reached the image data
  const size = keep.reduce((s, p) => s + p.length, 0);
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const p of keep) { bytes.set(p, at); at += p.length; }
  return { bytes, width, height };
}

module.exports = { setStore, put, get, del, cleanJpeg, MAX_BYTES, MAX_EDGE };
