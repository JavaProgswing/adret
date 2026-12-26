// What the text reader leaves out, taken from the pixels: raised digits,
// signs, short options, and whether a question has a picture.
const { shapesAt, signOf, spans } = require("./arithmetic.cjs");
const LOST = "\ufffd";

// {at(x,y), w, h} over a captured picture's BGRA pixels.
function pixels(img) {
  const data = img.toBitmap(), { width: w, height: h } = img.getSize();
  return { w, h, at: (x, y) => { const i = (y * w + x) * 4; return (data[i] + 2 * data[i + 1] + data[i + 2]) >> 2; } };
}
// Ink test for a small area holding one background and one text colour.
function inkIn(page, x0, y0, x1, y1) {
  const count = new Uint32Array(256);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) count[page.at(x, y)]++;
  let bg = 0, best = 0;
  for (let v = 0; v < 256; v++) {
    const near = count[v] + (count[v - 1] || 0) + (count[v + 1] || 0);
    if (near > best) (best = near), (bg = v);
  }
  let far = 0;
  for (let v = 0, seen = 0; v < 256; v++) if (count[v] && Math.abs(v - bg) > far && (seen += count[v]) > 3) far = Math.abs(v - bg);
  const need = Math.max(36, far * 0.42);
  return (x, y) => x >= 0 && y >= 0 && x < page.w && y < page.h && Math.abs(page.at(x, y) - bg) > need;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

const SIGN = /^[-+=*:~/xX×÷−–—•·.]$/;
const PLAIN = /^[\p{L}\p{N}\s.,;:!?'"()[\]{}<>&$€£₹@#_|\\-]+$/u;
// A line's text with "3²" as 3^(2) and its signs checked. Anything the reader
// lost or mistook is marked, so that no sum is worked out from a wrong copy.
function mathText(page, line) {
  if (!line.words || !/\d/.test(line.text)) return null;
  const pad = line.h * 0.35;
  const y0 = clamp(line.y - pad, 0, page.h), y1 = clamp(line.y + line.h + pad * 0.7, 0, page.h);
  const x0 = clamp(line.x - line.h * 1.2, 0, page.w), x1 = clamp(line.x + line.w + line.h * 1.2, 0, page.w);
  if (y1 - y0 < 8 || x1 - x0 < 8) return null;
  const ink = inkIn(page, x0, y0, x1, y1);
  // Borders and neighbouring lines reach the edge of the strip; text does not.
  const shapes = shapesAt(ink, x0, x1, y0, y1).filter((g) => g.h < y1 - y0 && g.x > x0 && g.x + g.w < x1);
  const words = line.words.map((w) => ({ ...w, t: w.t.replace(/^(?:\\\/|[dVv])(?=\d)/, "√") })), inside = (w) => (g) => g.x + g.w / 2 >= w.x - 1 && g.x + g.w / 2 <= w.x + w.w + 1;
  const dark = (g, fx0, fx1, fy0, fy1) => {
    for (let y = Math.floor(g.y + fy0 * g.h); y < g.y + fy1 * g.h; y++)
      for (let x = Math.floor(g.x + fx0 * g.w); x < g.x + fx1 * g.w; x++) if (ink(x, y)) return true;
    return false;
  };
  const rootSign = (g) => !dark(g, 0, 0.25, 0, 0.3) && !dark(g, 0.72, 1, 0.55, 1) && dark(g, 0.6, 1, 0, 0.25) && dark(g, 0.2, 0.65, 0.8, 1) && g.w > g.h * 0.4;
  const own = words.map((w) => shapes.filter(inside(w)));
  words.forEach((w, i) => {
    if (/^[a-z]$/i.test(w.t) && own[i].length === 1 && /^\d/.test(words[i + 1]?.t || "") && words[i + 1].x - w.x - w.w < line.h * 0.35 && rootSign(own[i][0])) w.t = "√";
  });
  const digits = words.flatMap((w, i) => ([...w.t].length === own[i].length ? own[i].filter((_, k) => /\d/.test(w.t[k])) : []));
  const tall = (digits.length ? digits : own.flat()).map((g) => g.h).sort((a, b) => a - b);
  const H = tall[Math.floor(tall.length * 0.8)];
  if (!H) return null;
  const full = (digits.length ? digits : own.flat()).filter((g) => g.h > H * 0.85).map((g) => g.y + g.h).sort((a, b) => a - b);
  const base = full[full.length >> 1];
  const raised = (g) => g.h < H * 0.82 && g.h > H * 0.3 && g.y + g.h < base - H * 0.22;
  const lowered = (g) => g.h < H * 0.82 && g.h > H * 0.3 && g.y + g.h > base + H * 0.1;
  const slash = (g) => g.w > g.h * 0.25 && !dark(g, 0, 0.3, 0, 0.3) && !dark(g, 0.7, 1, 0.7, 1) && dark(g, 0.6, 1, 0, 0.2) && dark(g, 0, 0.4, 0.8, 1);
  const crossbar = (g) => {
    for (let y = Math.floor(g.y + g.h * 0.5); y < g.y + g.h * 0.92; y++) {
      let n = 0;
      for (let x = g.x; x < g.x + g.w; x++) if (ink(x, y)) n++;
      if (n >= g.w * 0.8) return true;
    }
    return false;
  };
  const caret = (g) => g.h < H * 0.6 && g.w > g.h * 0.5 && g.y + g.h < base - H * 0.35 && dark(g, 0.35, 0.65, 0, 0.3) && !dark(g, 0.4, 0.6, 0.8, 1) && dark(g, 0, 0.3, 0.75, 1) && dark(g, 0.7, 1, 0.75, 1);
  function character(c, g) {
    if (c === "^") return caret(g) ? "\ue000" : LOST;
    if (/\d/.test(c)) {
      if (lowered(g)) return LOST;
      if (raised(g)) return "^" + c;
      if (c === "1" && slash(g)) return "/";
      if (c === "4" && !crossbar(g)) return "√";
      // A closing question mark is sometimes read as one more zero.
      if (c === "0" && !(dark(g, 0, 0.35, 0.45, 0.6) && dark(g, 0.65, 1, 0.45, 0.6))) return "?";
      return c;
    }
    if (/[lI|/]/.test(c)) return slash(g) ? "/" : c;
    // Whether an x multiplies depends on what is around it, not on its shape.
    if (!SIGN.test(c) || /[.xX]/.test(c)) return c;
    const sign = signOf(ink, g, H);
    if (sign) return sign === "*" ? "×" : sign === "/" ? "÷" : sign;
    return /[:•·/]/.test(c) ? c : LOST;
  }
  const out = [];
  const covered = new Set(own.flat());
  const extra = shapes.filter((g) => !covered.has(g) && (g.h > H * 0.3 || g.w > H * 0.3));
  let last = -Infinity;
  const between = (from, to) => {
    for (const g of extra) {
      const c = g.x + g.w / 2;
      if (c <= from || c > to) continue;
      const sign = signOf(ink, g, H);
      out.push({ t: sign ? { "*": "×", "/": "÷" }[sign] || sign : LOST });
    }
  };
  words.forEach((w, i) => {
    between(last, w.x);
    last = w.x + w.w;
    const chars = [...w.t], gs = own[i];
    // "2^10" is read as "210".
    const up = gs.length === chars.length + 1 && !w.t.includes("^") ? gs.findIndex(caret) : -1;
    if (up > 0) chars.splice(up, 0, "^");
    // ... or as "2AlO".
    if (chars.length === gs.length && /^\d+[A^][\dlIO]+$/.test(w.t)) {
      const at = chars.findIndex((c) => /[A^]/.test(c));
      if (caret(gs[at])) chars.splice(at, chars.length, "^", ...chars.slice(at + 1).map((c) => (/[lI]/.test(c) ? "1" : c === "O" ? "0" : c)));
    }
    if (chars.length === gs.length) {
      // "√1764" is read as "M1764", "MI764" or "d1764".
      if (chars.length > 1 && /^[a-z(][\dIlO]+[^\p{L}\d)]*$/iu.test(w.t) && /\d/.test(w.t) && rootSign(gs[0]))
        chars.splice(0, chars.length, "√", ...chars.slice(1).map((c) => (/[Il]/.test(c) ? "1" : c === "O" ? "0" : c)));
      let t = chars.map((c, k) => character(c, gs[k])).join("");
      t = t.replace(/(?:\^\d)+/g, (m) => (m === "^0" ? "°" : "^(" + m.replace(/\^/g, "") + ")")).replace("\ue000", "^");
      out.push({ t });
    } else if (/^\d+0\/0[?.,]?$/.test(w.t) && gs.length === chars.length - 2) {
      // How "30%" is often read.
      const digits = [...w.t.slice(0, w.t.indexOf("0/0"))].map((c, k) => character(c, gs[k])).join("");
      out.push({ t: /^\d+$/.test(digits) ? digits + "%" : LOST });
    } else if (/\d/.test(w.t) || !PLAIN.test(w.t)) {
      const odd = gs.some(raised) || gs.some(lowered) || (!PLAIN.test(w.t) && !/^[\d.,]+%[.,?]?$/.test(w.t) && !(/^\d+\/\d+[.,?]?$/.test(w.t) && gs.length === chars.length - 1)) || (gs.length > chars.length && gs.some((g) => signOf(ink, g, H) && !/[-+=*/xX]/.test(w.t)));
      out.push({ t: odd ? LOST : w.t });
    } else out.push({ t: w.t });
  });
  between(last, Infinity);
  return out.map((o) => o.t).join(" ").replace(/ (?=\^\()/g, "");
}

// Rows of text in a column that the reader did not return, such as "A) 3".
function unreadRows(page, lines, x, top, bottom, height) {
  const x0 = clamp(x - 2, 0, page.w), x1 = clamp(x + height * 3.2, 0, page.w);
  const y0 = clamp(top, 0, page.h), y1 = clamp(bottom, 0, page.h);
  if (y1 - y0 < height || x1 - x0 < 8) return [];
  // Each part of the page may have its own background.
  const rows = [], step = Math.round(height * 2);
  const strip = new Uint8Array(y1 - y0);
  for (let a = y0; a < y1; a += step) {
    const b = Math.min(y1, a + step), ink = inkIn(page, x0, Math.max(y0, a - step), x1, Math.min(y1, b + step));
    for (let y = a; y < b; y++) {
      let n = 0;
      for (let i = x0; i < x1; i++) if (ink(i, y)) n++;
      // A border runs the whole way across; letters never do.
      strip[y - y0] = n && n < (x1 - x0) * 0.9 ? 1 : 0;
    }
  }
  for (const [a, b] of spans(0, strip.length, (y) => strip[y])) {
    const h = b - a, y = a + y0;
    if (h < height * 0.5 || h > height * 1.5) continue;
    if (lines.some((l) => l.x < x1 && l.x + l.w > x0 && l.y < y + h && l.y + l.h > y)) continue;
    rows.push({ x, y, h });
  }
  return rows;
}

// Ink of an area whose parts have their own backgrounds, at 1/k of its size.
function inkMap(page, area, k) {
  const x0 = clamp(area.x, 0, page.w), y0 = clamp(area.y, 0, page.h);
  const w = Math.floor((clamp(area.x + area.w, 0, page.w) - x0) / k), h = Math.floor((clamp(area.y + area.h, 0, page.h) - y0) / k);
  if (w < 20 || h < 20) return null;
  const v = new Uint8Array(w * h), ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[y * w + x] = page.at(x0 + x * k, y0 + y * k);
  const T = 24;
  for (let ty = 0; ty < h; ty += T) for (let tx = 0; tx < w; tx += T) {
    const count = new Uint16Array(32), y1 = Math.min(h, ty + T), x1 = Math.min(w, tx + T);
    for (let y = ty; y < y1; y++) for (let x = tx; x < x1; x++) count[v[y * w + x] >> 3]++;
    const bg = count.indexOf(Math.max(...count)) * 8 + 4;
    for (let y = ty; y < y1; y++) for (let x = tx; x < x1; x++) ink[y * w + x] = Math.abs(v[y * w + x] - bg) > 30 ? 1 : 0;
  }
  return { ink, w, h, x0, y0 };
}
// Connected shapes as { at: [indexes], ax, ay, bx, by }. Uses up the map.
function shapesOf({ ink, w, h }) {
  const out = [], stack = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start]) continue;
    const g = { at: [], ax: w, ay: h, bx: 0, by: 0 };
    ink[start] = 0;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i - x) / w;
      g.at.push(i);
      g.ax = Math.min(g.ax, x); g.bx = Math.max(g.bx, x); g.ay = Math.min(g.ay, y); g.by = Math.max(g.by, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, n = ny * w + nx;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && ink[n]) (ink[n] = 0), stack.push(n);
      }
    }
    out.push(g);
  }
  return out;
}
// Rows of letter-sized shapes, for when the reader returned nothing at all.
function textRows(page, area, height) {
  const k = Math.max(1, Math.round(height / 20)), map = inkMap(page, area, k);
  if (!map) return [];
  const rows = [];
  for (const g of shapesOf(map).sort((a, b) => a.ax - b.ax)) {
    const w = (g.bx - g.ax + 1) * k, h = (g.by - g.ay + 1) * k;
    if (h < height * 0.35 || h > height * 1.35 || w > height * 1.5) continue;
    const x = map.x0 + g.ax * k, y = map.y0 + g.ay * k;
    const r = rows.find((r) => Math.min(r.y + r.h, y + h) - Math.max(r.y, y) > Math.min(h, r.h) * 0.5 && x - r.x - r.w < height * 1.6);
    if (!r) rows.push({ x, y, w, h, n: 1 });
    else {
      const top = Math.min(r.y, y);
      r.h = Math.max(r.y + r.h, y + h) - top;
      r.y = top;
      r.w = x + w - r.x;
      r.n++;
    }
  }
  return rows.filter((r) => r.h > height * 0.45).sort((a, b) => a.y - b.y);
}

// Is there a drawing, chart, table or photo between these rows? Buttons and
// boxes around text do not count.
function hasPicture(page, area, lines, height) {
  const k = Math.max(1, Math.round(height / 14)), map = inkMap(page, area, k);
  if (!map) return false;
  const { w, h, x0, y0 } = map;
  // The pictures' own labels are text too, so text is only left out of the total.
  const text = lines.map((l) => [(l.x - x0) / k - 2, (l.y - y0) / k - 2, (l.x + l.w - x0) / k + 2, (l.y + l.h - y0) / k + 2]);
  const row = height / k;
  let loose = 0;
  for (const { at, ax, ay, bx, by } of shapesOf(map)) {
    const W = bx - ax + 1, H = by - ay + 1;
    const cx = (ax + bx) / 2, cy = (ay + by) / 2;
    if (!text.some(([a, b, c, d]) => cx > a && cx < c && cy > b && cy < d)) loose += at.length;
    if (!((H > row * 2.1 && W > row * 1.2) || (W > row * 4 && H > row * 1.25))) continue;
    const edge = Math.max(2, Math.min(W, H) * 0.12);
    const border = at.filter((i) => { const x = i % w, y = (i - x) / w; return x - ax < edge || bx - x < edge || y - ay < edge || by - y < edge; }).length;
    const boxed = text.some(([a, b, c, d]) => (a + c) / 2 > ax && (a + c) / 2 < bx && (b + d) / 2 > ay && (b + d) / 2 < by);
    // Part of a box that runs out of the area is a box as well.
    if (border > at.length * 0.85 && (boxed || ax === 0 || ay === 0 || bx === w - 1 || by === h - 1 || H < row * 2.6)) continue;
    return true;
  }
  return loose > w * h * 0.06;
}
// A blank to fill in ("is the ____") is ink the reader never reports.
function blankAfter(page, l) {
  const area = { x: l.x + l.w + 2, y: l.y - l.h * 0.3, w: l.h * 9, h: l.h * 1.7 }, map = inkMap(page, area, 1);
  if (!map) return false;
  const all = shapesOf(map).filter((g) => g.at.length > 6);
  const thin = all.filter((g) => g.by - g.ay < l.h * 0.2 && g.bx - g.ax > (g.by - g.ay + 1) * 3 && g.ay + area.y > l.y + l.h * 0.45);
  return thin.reduce((n, g) => n + g.bx - g.ax, 0) > l.h * 1.3 && all.every((g) => thin.includes(g) || g.by - g.ay < l.h * 0.3);
}
// A name for text that could not be read, so that "15% of 80" and "25% of 80"
// are never taken for the same question.
const named = [];
let count = 0;
function shapeName(page, area) {
  const map = inkMap(page, area, 1);
  if (!map) return "0";
  const { ink, w, h } = map;
  let ax = w, ay = h, bx = -1, by = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) (ax = Math.min(ax, x)), (bx = Math.max(bx, x)), (ay = Math.min(ay, y)), (by = Math.max(by, y));
  if (bx < ax || by < ay) return "0";
  const W = bx - ax + 1, H = by - ay + 1, cells = (cols) => {
    const dark = new Float32Array(cols * 8), all = new Uint32Array(cols * 8);
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
      const i = Math.floor(((y - ay) * 8) / H) * cols + Math.floor(((x - ax) * cols) / W);
      all[i]++;
      dark[i] += ink[y * w + x];
    }
    return dark.map((n, i) => n / (all[i] || 1));
  };
  // Video is never quite the same twice; another digit fills or empties a cell.
  for (const k of named) {
    if (Math.abs(W / H - k.shape) > k.shape * 0.05) continue;
    const now = cells(k.cols);
    if (now.every((v, i) => Math.abs(v - k.cells[i]) < 0.5)) return k.name;
  }
  const cols = Math.min(96, Math.max(4, Math.round((W / H) * 8)));
  named.unshift({ name: "shape" + ++count, shape: W / H, cols, cells: cells(cols) });
  named.length = Math.min(named.length, 60);
  return named[0].name;
}
module.exports = { shapeName, blankAfter, pixels, mathText, unreadRows, textRows, hasPicture, LOST };
