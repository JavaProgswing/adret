// Flash sums: numbers shown alone, one after another, then an answer screen.
// Works on small gray frames so that every video frame can be looked at.
const { spans, numberAt, sideBySide } = require("./arithmetic.cjs");
const { signature, alike } = require("./digits.cjs");

const FADED = 45; // contrast below this counts as an empty screen

// What one frame shows: "blank", "number" (with its glyphs) or "other".
// The top fifth is left out: a timer, score or notification there is not part
// of the round. So are the gesture bar and the edge-panel handle.
function look({ data, w, h }) {
  const top = Math.round(h * 0.2), bottom = Math.round(h * 0.955), left = Math.round(w * 0.025), right = w - left;
  const counts = new Uint32Array(256);
  let samples = 0;
  for (let y = top; y < bottom; y += 6) for (let x = left; x < right; x += 6) { counts[data[y * w + x]]++; samples++; }
  let bg = 0;
  for (let i = 1; i < 256; i++) if (counts[i] > counts[bg]) bg = i;
  let near = 0;
  for (let i = Math.max(0, bg - 6); i <= Math.min(255, bg + 6); i++) near += counts[i];
  if (near < samples * 0.7) return { kind: "other" };
  let peak = 0;
  for (let y = top; y < bottom; y++) for (let i = y * w + left, end = y * w + right; i < end; i++) {
    const d = data[i] > bg ? data[i] - bg : bg - data[i];
    if (d > peak) peak = d;
  }
  if (peak < FADED) return { kind: "blank" };
  const cut = peak / 2;
  let light = (x, y) => data[y * w + x];
  let ink = (x, y) => Math.abs(data[y * w + x] - bg) > cut;
  const bands = spans(top, bottom, (y) => {
    for (let x = left; x < right; x++) if (ink(x, y)) return true;
    return false;
  });
  const [a, b] = bands[0], height = b - a, middle = (a + b) / 2 / h;
  // Anything besides one centred line of large text belongs to another screen.
  if (bands.length !== 1 || height < w * 0.05 || height > w * 0.6 || middle < 0.25 || middle > 0.75) return { kind: "other" };
  // Long numbers can fill the width, so along their own rows look right up to
  // the edges of the screen.
  const strict = (cut2) => numberAt((x, y) => Math.abs(data[y * w + x] - bg) > peak * cut2, 1, w - 1, a, b, height);
  const whole = numberAt(ink, 1, w - 1, a, b, height, 5), split = separate(whole, strict, ink, height);
  // A 4 can be nearly as wide as it is tall. Only what no single digit can be
  // is split for certain; otherwise the split is kept for when reading fails.
  const single = whole?.glyphs.every((g) => g.w <= height * WIDEST);
  let row = single ? whole : split;
  let edges = row && [row.glyphs[0].x, row.glyphs.at(-1).x + row.glyphs.at(-1).w];
  // In 74 the arm of the 7 reaches over the 4: separate shapes, but without a
  // clear column between them. Copy them out side by side and read that.
  if (whole?.glyphs.some((g) => g.w > height * WIDE)) {
    const spread = sideBySide(light, ink, bg, w, a, b);
    if (spread.shapes > whole.glyphs.length + (whole.signed ? 1 : 0)) {
      const { data: copy, w: cw, h: ch } = spread;
      const light2 = (x, y) => copy[y * cw + x], ink2 = (x, y) => Math.abs(copy[y * cw + x] - bg) > cut;
      const apart = numberAt(ink2, 0, cw, 0, ch, height);
      if (apart) {
        const sign = apart.signed ? 1 : 0;
        edges = [spread.boxes[sign][0], spread.boxes.at(-1)[1]];
        row = apart;
        light = light2;
        ink = ink2;
      }
    }
  }
  // With a sign in front, either the digits or the whole text may be centred.
  if (!row || !"+-".includes(row.op) || Math.abs((edges[0] + edges[1]) / 2 - w / 2) > w * 0.04 + (row.signed ? height * 0.6 : 0)) return { kind: "smear" };
  // Video sharpens over a few frames. Prefer the frame with the cleanest edges.
  let solid = 0, any = 0;
  for (let y = a; y < b; y++) for (let x = edges[0]; x < edges[1]; x++) {
    const d = Math.abs(data[y * w + x] - bg);
    if (d > peak * 0.8) solid++;
    if (d > peak * 0.2) any++;
  }
  return { kind: "number", sign: row.sign, glyphs: row.glyphs, split: row === whole && split !== whole ? split?.glyphs : null, height, ink, light, bg, clean: (peak * solid) / any, shapes: row.glyphs.map((g) => signature(light, bg, g)) };
}
// Digits that touch come out as one wide shape. A stricter cut parts the ones
// joined by a blur; the rest are split where the joint is thinnest.
const WIDE = 0.86, WIDEST = 1.05;
function separate(row, strict, ink, height) {
  const wide = (r) => r.glyphs.some((g) => g.w > height * WIDE);
  if (!row || !wide(row)) return row;
  for (const cut of [0.7, 0.85]) {
    const again = strict(cut);
    if (again && again.sign === row.sign && !wide(again)) return again;
  }
  const glyphs = [];
  const queue = [...row.glyphs];
  while (queue.length) {
    const g = queue.shift();
    if (g.w <= height * WIDE) { glyphs.push(g); continue; }
    let at = 0, least = Infinity;
    const from = g.x + Math.round(height * 0.28), to = Math.min(g.x + g.w - Math.round(height * 0.28), g.x + Math.round(height * 0.86));
    for (let x = from; x <= to; x++) {
      let n = 0;
      for (let y = g.y; y < g.y + g.h; y++) if (ink(x, y)) n++;
      if (n < least) { least = n; at = x; }
    }
    if (least > height * 0.3) return undefined;
    const part = (x0, x1) => {
      let y0 = g.y + g.h, y1 = g.y;
      for (let y = g.y; y < g.y + g.h; y++) for (let x = x0; x < x1; x++) if (ink(x, y)) { y0 = Math.min(y0, y); y1 = y + 1; break; }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    };
    glyphs.push(part(g.x, at));
    queue.unshift(part(at + (least ? 0 : 1), g.x + g.w));
    if (glyphs.length > 8) return undefined;
  }
  return glyphs.every((g) => g.h >= height * 0.82) ? { ...row, glyphs } : undefined;
}
const same = (a, b) => a.sign === b.sign && a.shapes.length === b.shapes.length && a.shapes.every((s, i) => alike(s, b.shapes[i]));

const median = (list) => [...list].sort((x, y) => x - y)[list.length >> 1];
// How often each number was shown. The same number twice with no gap between
// looks like one number that stayed on for twice as long.
function repeats(durations) {
  if (durations.length < 3) return durations.map(() => 1);
  const usual = median(durations);
  return durations.map((ms) => (usual >= 90 && ms >= usual * 1.75 ? Math.round(ms / usual) : 1));
}
// A 3, 2, 1 before the first number, told apart by being drawn at another size.
function countdownLength(items, values) {
  const n = values.indexOf(1) + 1;
  if (n < 2 || n >= items.length || values.slice(0, n).some((v, i) => v !== n - i)) return 0;
  const size = items[0].height, near = (h) => Math.abs(h - size) < size * 0.06;
  return items.slice(0, n).every((x) => near(x.height)) && Math.abs(items[n].height - size) > size * 0.12 ? n : 0;
}
// Turn what was seen into the numbers of one round. items: { at, shown, value,
// blank (an empty screen came before it), height }; value null is unreadable.
function tidy(items) {
  let list = [];
  for (const item of items) {
    const before = list.at(-1);
    // The screen did not empty in between, so a change of blur, not a number.
    if (before && !item.blank && before.value !== null && before.value === item.value) before.shown = item.at + item.shown - before.at;
    else list.push({ ...item });
  }
  const beat = () => (list.length > 3 ? median(list.slice(1).map((x, i) => x.at - list[i].at)) : 0);
  // One number changing into the next can look like a third for a frame or two.
  const pace = beat(), usual = median(list.map((x) => x.shown));
  // The page sliding away before the first number.
  if (list.length > 2 && list[0].value === null && list[0].shown < usual * 0.5) list.shift();
  if (pace >= 90) list = list.filter((x, i) => {
    const next = list[i + 1], before = list[i - 1];
    const joined = !x.blank || (next && !next.blank);
    const brief = x.shown < (x.value === null ? 0.7 : 0.3) * usual;
    // After a stall several real numbers arrive at once, all of them brief.
    const alone = (!before || before.shown > usual * 0.5) && (!next || next.shown > usual * 0.5);
    return !(joined && brief && alone && (!next || !before || next.at - before.at < pace * 1.5));
  });
  const skip = countdownLength(list, list.map((x) => x.value));
  list = list.slice(skip);
  // Where the screen empties between numbers a repeat is plain to see, and a
  // repeat of a long number is far less likely than a stutter.
  const gaps = list.slice(1).filter((x) => x.blank).length;
  const guess = gaps < (list.length - 1) * 0.5 && list.every((x) => Math.abs(x.value) < 100);
  const times = guess ? repeats(list.map((x) => x.shown)) : list.map(() => 1);
  const step = beat();
  const late = step ? list.findIndex((x, i) => i && times[i - 1] === 1 && x.at - list[i - 1].at > step * 1.75) : -1;
  return { list, times, late };
}

function flashReader({ digits, onStart = () => {}, onEnd = () => {}, onTotal }) {
  let items = [], current = null, ready = false, lastAt = 0, blank = true, ended = null;
  const read = async (seen) => {
    try {
      const d = (await digits.read(seen)) ?? (seen.split ? await digits.read({ ...seen, glyphs: seen.split }) : null);
      return d === null ? null : seen.sign * Number(d);
    } catch { return null; }
  };
  function close(ms) {
    if (current) current.shown = ms - current.at;
    current = null;
  }
  async function finish(ms) {
    close(ms);
    const list = items, round = (ended = { at: ms, items });
    items = [];
    if (list.length < 2) return;
    onEnd();
    await Promise.all(list.map((n) => n.early));
    // Every shape of this font is known by now, so read the cleanest frames.
    // A frame or two between numbers is no digit; do not hold the total for it.
    const values = [], usual = median(list.map((n) => n.shown));
    for (const n of list) values.push(!n.seen ? null : n.shown < usual * 0.3 ? await n.early : await read(n.seen));
    if (ended !== round) return; // the numbers went on after all
    const { list: numbers, times, late } = tidy(list.map((n, i) => ({ at: n.at, shown: n.shown, blank: n.blank, height: n.height, value: values[i] })));
    if (numbers.length < 2) return;
    const count = times.reduce((sum, n) => sum + n, 0);
    onTotal({
      value: numbers.some((n) => n.value === null) ? null : numbers.reduce((sum, n, i) => sum + n.value * times[i], 0),
      count,
      assumed: count - numbers.length,
      late,
      numbers,
      ms,
    });
  }
  return {
    // Numbers are being shown right now, so nothing else needs reading.
    active: () => items.length > 0 && Date.now() - lastAt < 3000,
    push(frame, ms) {
      const seen = look(frame);
      if (seen.kind === "number" || seen.kind === "smear") {
        // Joined part-way through: the first numbers are lost, so give no total.
        if (!ready) return seen.kind;
        const number = seen.kind === "number";
        if (current && (number ? current.seen && same(current.seen, seen) : !current.seen)) {
          if (number && seen.clean > current.seen.clean) current.seen = seen;
          return seen.kind;
        }
        // Something covered the numbers for a moment. An answer screen stays
        // for longer than one number does.
        if (!items.length && ended?.items.length > 2) {
          const pace = median(ended.items.slice(1).map((x, i) => x.at - ended.items[i].at));
          if (ms - ended.at < Math.min(700, pace)) items = ended.items;
        }
        ended = null;
        close(ms);
        // Reading starts at once so that new shapes are known by the end.
        current = { at: ms, shown: 0, blank, height: seen.height, seen: number ? seen : null, early: number ? read(seen) : null };
        items.push(current);
        blank = false;
        lastAt = Date.now();
        if (items.length === 1) onStart();
      } else if (seen.kind === "blank") {
        close(ms);
        blank = true;
      } else {
        ready = blank = true;
        if (items.length) finish(ms);
      }
      return seen.kind;
    },
  };
}
module.exports = { look, repeats, countdownLength, tidy, flashReader };
