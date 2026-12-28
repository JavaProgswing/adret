// The folder a student keeps course files in: what is in it, what is new since
// it was last read, and which course a loose file belongs to.
const fs = require('node:fs');
const path = require('node:path');
const { TYPES } = require('./course-files.cjs');
const parse = require('./course-parse.cjs');

const DEEP = 4, LIST = 1500, BATCH = 60;
const SKIP = /^(\.|~\$|\$|node_modules$|__macosx$|appdata$)/i;
// Names that say what a file is, so a folder with everything in it is read in a useful order.
const LIKELY = /syll?ab|course|plan|unit|module|lecture|lesson|notes?\b|ppt|slides?|question|\bct\b|\bqp\b|\d{2}[a-z]{2,4}\d{3}/i;

function scan(root) {
  const out = [];
  const walk = (dir, deep) => {
    let rows;
    try { rows = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const r of rows) {
      if (SKIP.test(r.name) || out.length >= LIST) continue;
      const full = path.join(dir, r.name);
      if (r.isDirectory()) { if (deep < DEEP) walk(full, deep + 1); continue; }
      if (!r.isFile() || !TYPES.includes(path.extname(r.name).slice(1).toLowerCase())) continue;
      try { const s = fs.statSync(full); out.push({ path: full, rel: path.relative(root, full), mark: Math.round(s.mtimeMs) + ':' + s.size, at: s.mtimeMs, likely: LIKELY.test(path.relative(root, full)) }); } catch { /* gone meanwhile */ }
    }
  };
  walk(root, 0);
  return out.sort((a, b) => Number(b.likely) - Number(a.likely) || b.at - a.at);
}
const fresh = (files, seen = {}) => files.filter((f) => seen[f.rel] !== f.mark);

// "Operating Systems" is OS, "Design and Analysis of Algorithms" is DAA.
const initials = (name) => (String(name).match(/[A-Za-z]+/g) || []).filter((w) => !/^(and|of|the|for|to|in|with|a|an)$/i.test(w)).map((w) => w[0]).join('').toUpperCase();
const flat = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The course a file is about: its code, a name in the path, or the topics in the text. */
function belongs(rel, text, courses) {
  const where = ' ' + flat(rel) + ' ', code = parse.code(rel) + ' ' + parse.code(String(text).slice(0, 4000));
  const by = courses.find((c) => c.code && code.includes(c.code)) || courses.find((c) => c.name && where.includes(' ' + flat(c.name) + ' '))
    || courses.find((c) => initials(c.name).length > 1 && where.includes(' ' + initials(c.name).toLowerCase() + ' '));
  if (by) return by.code;
  const body = ' ' + flat(String(text).slice(0, 120_000)) + ' ';
  const hits = courses.map((c) => ({ code: c.code, n: new Set(c.units.flatMap((u) => u.topics).map(flat).filter((t) => t.length > 6 && body.includes(' ' + t + ' '))).size })).sort((a, b) => b.n - a.n);
  return hits[0]?.n >= 3 && hits[0].n >= 1.5 * (hits[1]?.n || 0) ? hits[0].code : '';
}
// A code in a file is only a course when the course is known, or the file reads
// like a course plan. A ticket or an invoice has codes and dates too.
const PLAN = /\b(course (?:plan|code|name|title|handout|outcomes?)|lesson plan|session plan|syllabus|cycle test|internal assessment)\b/i;
function settle(f, text, courses) {
  if (f.code && courses.some((c) => c.code === f.code)) return f;
  if (f.code && f.dates.length && PLAN.test(text)) return f;
  f.code = belongs(f.rel, text, courses);
  if (!f.code || !PLAN.test(text)) f.dates = [];
  return f;
}
/** Marks the courses that look like the user's own: a department syllabus lists dozens. */
function mine(files, known, classes) {
  const taught = classes.map((c) => ({ code: parse.code(c.code), name: flat(c.name) }));
  const own = (c) => known.some((k) => k.code === c.code) || taught.some((t) => t.code && t.code === c.code || t.name.length > 3 && (t.name === flat(c.name) || t.name.toUpperCase() === initials(c.name)));
  for (const f of files) for (const c of f.courses) c.mine = f.courses.length <= 10 || own(c);
  return files;
}
module.exports = { settle, mine, scan, fresh, belongs, initials, flat, BATCH };
