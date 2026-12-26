// Reads digit shapes. Windows OCR is asked once per new shape; after that the
// same font is matched directly, which takes well under a millisecond.
const COLS = 16, ROWS = 24;
// Different digits of one font sit 0.11 or more apart, the same digit under 0.04.
const SAME = 0.06, LIMIT = 120;

// A glyph lifted out from under its neighbour carries its own pixels.
function signature(page, bg, g) {
  const light = g.light || page;
  const v = new Float32Array(COLS * ROWS);
  let peak = 1;
  for (let j = 0; j < ROWS; j++) {
    const y0 = g.y + Math.floor((j * g.h) / ROWS), y1 = Math.max(y0 + 1, g.y + Math.floor(((j + 1) * g.h) / ROWS));
    for (let i = 0; i < COLS; i++) {
      const x0 = g.x + Math.floor((i * g.w) / COLS), x1 = Math.max(x0 + 1, g.x + Math.floor(((i + 1) * g.w) / COLS));
      let sum = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += Math.abs(light(x, y) - bg);
      peak = Math.max(peak, (v[j * COLS + i] = sum / ((x1 - x0) * (y1 - y0))));
    }
  }
  for (let i = 0; i < v.length; i++) v[i] /= peak;
  return { ratio: g.w / g.h, v };
}
function distance(a, b) {
  if (Math.abs(a.ratio - b.ratio) > 0.09) return 1;
  let sum = 0;
  for (let i = 0; i < a.v.length; i++) sum += Math.abs(a.v[i] - b.v[i]);
  return sum / a.v.length;
}
const alike = (a, b) => distance(a, b) < SAME;

// OCR returns nothing at all for a lone 1. Its shape is unmistakable: one
// full-height stem, with nothing else beside it below the flag.
function isOne(page, g) {
  const ink = g.ink || page;
  if (g.w > g.h * 0.66) return false;
  let stem = false;
  for (let x = g.x; x < g.x + g.w && !stem; x++) {
    let n = 0;
    for (let y = g.y; y < g.y + g.h; y++) if (ink(x, y)) n++;
    stem = n >= g.h * 0.94;
  }
  if (!stem) return false;
  for (let y = g.y + Math.round(g.h * 0.45); y < g.y + g.h * 0.82; y++) {
    // From first to last ink: a narrow 0 has two thin sides, not one stem.
    let from = -1, to = -1;
    for (let x = g.x; x < g.x + g.w; x++) if (ink(x, y)) { if (from < 0) from = x; to = x + 1; }
    if (from < 0 || to - from > g.h * 0.32) return false;
  }
  return true;
}

// Repeated short runs, because OCR often finds nothing in one or two digits.
const copies = (n) => Math.max(1, Math.ceil(8 / n));
// A black on white bitmap with every glyph at two sizes. Both must read alike.
function strip(glyphs, ink, height) {
  if (!glyphs.length || glyphs.length > 36) return null;
  const all = Array(copies(glyphs.length)).fill(glyphs).flat();
  const w = 40 + all.reduce((n, g) => n + Math.ceil((44 * g.w) / height) + 6, 0), h = 142;
  const buf = Buffer.alloc(54 + 4 * w * h, 255);
  buf.fill(0, 0, 54);
  buf.write("BM");
  for (const [offset, value] of [[2, buf.length], [10, 54], [14, 40], [18, w], [22, h], [34, w * h * 4]]) buf.writeUInt32LE(value, offset);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(32, 28);
  for (const [y0, scale] of [[14, 44], [88, 32]]) {
    let x0 = 16;
    for (const g of all) {
      const width = Math.ceil((g.w * scale) / height);
      for (let y = 0; y < scale; y++) for (let x = 0; x < width; x++) {
        if (!(g.ink || ink)(g.x + Math.floor((x * g.w) / width), g.y + Math.floor((y * g.h) / scale))) continue;
        const i = 54 + ((h - 1 - y - y0) * w + x + x0) * 4;
        buf[i] = buf[i + 1] = buf[i + 2] = 0;
      }
      x0 += width + (scale === 44 ? 5 : 3);
    }
  }
  return buf;
}
function parseStrip(count, lines) {
  const reads = ["", ""];
  for (const word of lines.flat()) reads[word.y < 74 ? 0 : 1] += word.t.replace(/\s/g, "").replace(/[oO]/g, "0");
  const once = reads[0].slice(0, count);
  return reads[0] === reads[1] && /^\d+$/.test(once) && reads[0] === once.repeat(copies(count)) ? [...once] : null;
}

function digitReader(ocr) {
  let known = [];
  function find(sig) {
    let best = SAME, digit = null;
    for (const k of known) {
      const d = distance(k, sig);
      if (d < best) { best = d; digit = k.digit; }
    }
    return digit;
  }
  // card: { glyphs, ink, light, bg, height }
  const attempt = (card) => card.glyphs.map((g) => (isOne(card.ink, g) ? "1" : find(signature(card.light, card.bg, g))));
  async function fromOcr(card, glyphs) {
    const image = strip(glyphs, card.ink, card.height);
    const digits = image && parseStrip(glyphs.length, await ocr(image));
    // OCR now and then overlooks a whole line. One digit at a time is easier.
    if (digits || glyphs.length < 2) return digits;
    const each = [];
    for (const g of glyphs) {
      const one = await fromOcr(card, [g]);
      if (!one) return null;
      each.push(one[0]);
    }
    return each;
  }
  return {
    // Digits if every shape has been seen before, else null. Synchronous.
    known(card) {
      const out = attempt(card);
      return out.includes(null) ? null : out.join("");
    },
    async read(card) {
      const out = attempt(card), missing = card.glyphs.filter((_, i) => out[i] === null);
      if (!missing.length) return out.join("");
      const digits = await fromOcr(card, missing);
      if (!digits) return null;
      missing.forEach((g, i) => {
        const sig = signature(card.light, card.bg, g);
        if (find(sig) === null) known.push({ ...sig, digit: digits[i] });
      });
      known = known.slice(-LIMIT);
      let next = 0;
      return out.map((d) => d ?? digits[next++]).join("");
    },
  };
}
module.exports = { signature, distance, alike, isOne, digitReader };
