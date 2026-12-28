// Courses, units, topics and dates out of the text of a syllabus or course
// plan. Rules only: every value here is a piece of the file.
const CODE = /\b(\d{2}[A-Z]{2,4}\s?\d{3}[A-Z]{0,2}|[A-Z]{2,5}[ -]?\d{3,4}[A-Z]{0,2})\b/;
const UNIT = /^\W*(?:unit|module)\s*[-–—:.]?\s*(\d{1,2}|[IVX]{1,4})\b\s*[-–—:.)]*\s*(.*)$/i;
const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
const END = /^\W*(learning\s+(resources?|assessment|materials?|objectives?)|(text|reference)\s*books?|references?\b|resources\b|lab(oratory)?\s+(experiments?|sessions?|practice)|list of|assessment|course (designers?|outcomes?|learning)|b\.?\s?tech\b|bloom|practical|grading|prepared by|signature|approved|course\s+\d{2}[A-Z]|\d+\.0\b)/i;
const TABLE_WORD = /^(?:[\d\s.,*/&-]+|s?-?\d+|b\d(?:\s*,\s*b\d)*|(?:\d\s+)?(?:ppt|bb|bb\/ppt|ppt,?\s*bb|chalk).*|(?:ppt|bb|demo|quiz|simulation|activity|illustration|solving|review questions|group discussions?|presentation|lecture|class (?:notes|test)|example,?|using.{0,20}examples?,?.*)|(?:sl\.?\s*no|hours?|topics?.*covered|method|testing.*|teaching.*|description|reference|lecture hour|book)\.?)$/i;
const NOT_CODE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|odd|even|june|july|year|unit|page|volume|issn|isbn)/i;
const codeIn = (s) => { for (const m of String(s || '').matchAll(new RegExp(CODE, 'g'))) if (!NOT_CODE.test(m[1])) return m; return null; };
const clean = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^[\s\-–—:.,;*•·]+|[\s\-–—:,;]+$/g, '').trim();
const code = (s) => String(s || '').replace(/[\s-]/g, '').toUpperCase();

/* Split "A - B, C (x, y). D" into topics, leaving brackets whole. */
function topicsOf(text) {
  const out = [];
  let depth = 0, cur = '';
  // "Phases-Tools-Lexical Analysis" is a list; "Top-Down Parsing" is one name.
  if ((text.match(/[a-z)]-[A-Z]/g) || []).length > 5) text = text.replace(/(\S+)-(?=[A-Z])/g, (all, word) => (/^(?:.*[\s-])?(?:top|bottom|non|semi|pre|post|multi|cross|self|k|single|half|full|low|high)$/i.test(word) ? all : word + ' - '));
  const s = text.replace(/\s+/g, ' ').replace(/[–—]/g, '-').replace(/(\w)-\s(?=[A-Z(])/g, '$1 - ').replace(/\s-(?=[A-Z])/g, ' - ');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    const dash = c === '-' && s[i - 1] === ' ' && s[i + 1] === ' ', stop = c === '.' && (i === s.length - 1 || /\s/.test(s[i + 1])) && !/\b(vs|etc|e\.g|i\.e|no|dr)$/i.test(cur);
    if (!depth && (c === ',' || c === ';' || c === ':' || dash || stop)) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  const seen = new Set();
  return out.map(clean).filter((t) => t.length > 2 && t.length < 140 && /[a-z]{2}/i.test(t) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, 60);
}
function bodyTopics(lines) {
  const table = lines.filter((l) => /^\s*(?:s-?)?\d{1,3}\s{1,}\S/i.test(l)).length >= 3;
  if (!table) return topicsOf(lines.filter((l) => !/^\s*\d{1,3}\s*$/.test(l)).join(' ').replace(/ {3,}/g, ', '));
  const rows = [];
  for (const l of lines) {
    const cells = l.trim().replace(/^(?:s-?)?\d{1,3}\s+(?=\S)/i, '\u0001').replace(/\s+B\d$/, '').split(/\s{3,}/).map((c) => c.trim());
    const fresh = l.trim() !== cells.join('   ') && cells[0].startsWith('\u0001');
    const topic = cells.map((c) => c.replace('\u0001', '')).find((c) => c && !TABLE_WORD.test(c));
    if (!topic || /^practice\b/i.test(topic)) continue;
    if (!fresh && rows.length && /^[a-z(]/.test(topic)) rows[rows.length - 1] += ' ' + topic; else rows.push(topic);
  }
  return topicsOf(rows.join(', '));
}

function nameNear(lines, at, found) {
  for (const l of lines.slice(Math.max(0, at - 3), at + 6)) {
    const named = /(?:course|subject|paper)\s*(?:title|name)\s*[:\-–]?\s{0,}(\S.*)$/i.exec(l);
    if (named) { const v = clean(named[1].split(/\s{3,}/)[0]); if (v.length > 3 && !/^course|^category/i.test(v)) return v; }
  }
  const row = lines[at].split(/\s{3,}|\s[|]\s/).map(clean), i = row.findIndex((c) => code(c).includes(found));
  const next = row.slice(i + 1).find((c) => c.length > 4 && !/^(course|code|name|category|semester)$/i.test(c));
  if (next) return next;
  const same = clean(row[i]?.slice(row[i].search(CODE)).replace(CODE, ''));
  return same.length > 4 ? same : '';
}
const title = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(/-])(\d*[a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(And|Of|For|In|To|The|With)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase()) : s);

function parse(text, fileName = '') {
  const lines = String(text || '').replace(/[A-Z]{5,}\.(?:TECH|COM|IN)\b/g, '').split('\n');
  const courses = [];
  let header = null, course = null, unit = null;
  const fallback = () => ({ code: code(codeIn(fileName)?.[1]) || '', name: clean(fileName.replace(/\.\w+$/, '').replace(CODE, '').replace(/syllabus|course plan|lesson plan|approved|updated|final|[_()]/gi, ' ')) });
  lines.forEach((line, i) => {
    const m = UNIT.exec(line), n = m && (+m[1] || ROMAN[m[1].toUpperCase()]);
    // "Unit 1 and 2" in a test table is a portion, not a heading.
    if (n && n <= 12 && !/^(?:and\b|&|,|to\b|\d+\s*(?:$|[,&)]|and\b|marks\b|\s{2})|marks\b|\()/i.test(m[2].trim())) {
      const rest = clean(m[2].split(/\s{3,}/)[0].replace(/\(?\b\d+\s*(?:hours?|hrs?|periods?)\)?\.?$/i, ''));
      if (!course || header?.code && header.code !== course.code || n === 1 && course.units.length > 1) {
        if (!course || header?.code !== course.code) {
          const h = header || fallback();
          course = courses.find((c) => c.code && c.code === h.code);
          if (!course) courses.push(course = { code: h.code, name: title(h.name || ''), units: [] });
        }
      }
      unit = { n, title: title(rest), lines: [] };
      course.units.push(unit);
      return;
    }
    const c = codeIn(line);
    if (c && /\d/.test(c[1]) && (/course|subject|code|paper/i.test(line + (lines[i - 1] || '') + (lines[i + 1] || '')) || clean(line).length < 90 && /^\d{2}/.test(c[1]))) {
      const value = code(c[1]), name = nameNear(lines, i, value);
      if (!header || header.code !== value) { header = { code: value, name }; if (course && value !== course.code) unit = null; }
      else if (!header.name && name) { header.name = name; }
      if (course?.code === value && !course.name && name) course.name = title(name);
    }
    if (unit) { if (END.test(line)) unit = null; else if (line.trim()) unit.lines.push(line); }
  });
  for (const c of courses) {
    const units = new Map();
    for (const u of c.units) {
      const next = { n: u.n, title: u.title, topics: bodyTopics(u.lines) }, old = units.get(u.n);
      units.set(u.n, !old ? next : { n: u.n, title: old.title || next.title, topics: next.topics.length > old.topics.length ? next.topics : old.topics });
    }
    c.units = [...units.values()].filter((u) => u.title || u.topics.length).sort((a, b) => a.n - b.n);
    // A table heading with no title of its own takes its first topic.
    for (const u of c.units) if (!u.title || /^\d+(?![a-z])/i.test(u.title)) u.title = u.topics[0] || 'Unit ' + u.n;
  }
  return { courses: courses.filter((c) => c.units.length), codes: header ? [header] : fallback().code ? [fallback()] : [] };
}

/* Dates */
const MONTHS = 'january february march april may june july august september october november december'.split(' ');
const month = (s) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3))) + 1;
const iso = (y, m, d) => { y = +y < 100 ? 2000 + +y : +y; const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === +d && y > 2000 && y < 2100 ? t.toISOString().slice(0, 10) : null; };
const DATES = [
  [/\b(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})\b/g, (m) => iso(m[3], +m[2], +m[1])],
  [/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => iso(m[1], +m[2], +m[3])],
  [/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?[\s-]+(\d{4})\b/gi, (m) => iso(m[3], month(m[2]), +m[1])],
  [/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi, (m) => iso(m[3], month(m[1]), +m[2])]];
const KIND = /\b(?:(?:cycle|class|unit|lab|model|written|periodic|surprise)\s*tests?\s*[-–—]?\s*(?:\d|i{1,3}v?)?|(?:CT|CLA|FT|FJ|FP|LLJ|LLT|LJ|PBL|CAT|FAT)\s?[-–—]?\s?(?:\d|I{1,3})\b|mid[\s-]?(?:sem|term)\w*|end[\s-]?(?:sem|term)\w*|(?:project\s+)?review\s*[-–—]?\s*\d|assignment\s*[-–—]?\s*\d*|quiz(?:\s*\d)?|viva(?:\s+voce)?|exam(?:ination)?(?:\s+date)?|presentation|submission|deadline|due(?:\s+date)?|project\s+report|case\s+study|certification|poster|coding|infographic)/gi;
function tidyKind(s) {
  let t = clean(s).replace(/\s*[-–—]\s*/g, ' ').replace(/\s+/g, ' ').replace(/\b(I{1,3})$/, (r) => String(ROMAN[r])).replace(/([a-z])(\d)$/i, '$1 $2');
  return /^[A-Z]{2,4} ?\d?$/.test(t) ? t : t.toLowerCase().replace(/^./, (c) => c.toUpperCase());
}
// Each date with the nearest name of a test or hand-in, for the user to check.
function dates(text) {
  const lines = String(text || '').split('\n'), found = [];
  let skip = false, entry = false;
  lines.forEach((line, i) => {
    if (/revision history/i.test(line)) skip = true; else if (/^\s*(?:\d+\.0\b|table of contents|.*general details)/i.test(line)) skip = false;
    // A column for when marks are typed into the portal is not a test date.
    if (/^\s*\d+\.0\b/.test(line)) entry = false; else if (/portal mark/i.test(line)) entry = true;
    if (skip || entry) return;
    const here = [];
    for (const [pattern, make] of DATES) for (const m of line.matchAll(pattern)) {
      const date = make(m); if (!date) continue;
      let best = null;
      for (let d = 0; d <= 2 && !best; d++) for (const near of d ? [lines[i - d], lines[i + d]] : [line]) {
        if (!near || d && near.match(DATES[0][0])) continue;
        for (const k of near.matchAll(KIND)) {
          const far = d ? k.index / 1000 : Math.abs(k.index - m.index), numbered = /\d|\bI{1,3}$/.test(k[0]) ? 0 : 60;
          if (!best || far + numbered < best.score) best = { score: far + numbered, text: k[0] };
        }
      }
      if (best) here.push({ date, title: tidyKind(best.text), line: clean(line).slice(0, 160), at: i });
    }
    // Two dates against one test: the later one is when marks are due.
    for (const d of here) if (!here.some((o) => o.title === d.title && o.date < d.date)) found.push(d);
  });
  const seen = new Set(), numbered = new Set(found.filter((f) => /\d$/.test(f.title)).map((f) => f.date));
  return found.filter((f) => /\d$/.test(f.title) || !numbered.has(f.date)).filter((f) => { const k = f.date + f.title.toLowerCase(); return !seen.has(k) && seen.add(k); }).sort((a, b) => a.date.localeCompare(b.date));
}
// "Unit 3,4 and 5" -> [3, 4, 5]
function portion(line) {
  const m = /units?\s*[-–—:]*\s*((?:\d|[,&\s–—-]|and|to|units?)+)/i.exec(String(line || ''));
  if (!m) return [];
  const range = /(\d)\s*(?:to|[–—-])\s*(\d)/i.exec(m[1]);
  const list = range && +range[1] < +range[2] ? Array.from({ length: range[2] - range[1] + 1 }, (_, i) => +range[1] + i) : (m[1].match(/(?<!\d)\d(?!\d)/g) || []).map(Number);
  return [...new Set(list)].filter((n) => n > 0 && n < 10);
}
module.exports = { portion, parse, dates, topicsOf, code };
