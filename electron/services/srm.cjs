// SRM Academia: reads the class timetable and the day-order planner.
//
// The user signs in on Academia's own page (see srm-session.cjs); this file
// only gets a `get(address)` function that already carries that session, and
// never sees a password.

const cheerio = require('cheerio');
const db = require('./db.cjs');

const BASE_URL = 'https://academia.srmist.edu.in';
const SYNC_EVERY = 12 * 3600_000;

// ─── reading a page ─────────────────────────────────────────────────────
// Academia sends pages as a quoted script string, as an attribute, or as
// plain HTML, depending on the page and the year.
function _decodeJsLiteral(s) {
  if (!s) return s;
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c !== '\\') { out += c; i++; continue; }
    const next = s[i + 1];
    if (next === undefined) { out += c; i++; continue; }
    // \uXXXX or \u{XXXX}
    if (next === 'u') {
      if (s[i + 2] === '{') {
        const end = s.indexOf('}', i + 3);
        if (end > 0) {
          const cp = parseInt(s.slice(i + 3, end), 16);
          if (Number.isFinite(cp)) { out += String.fromCodePoint(cp); i = end + 1; continue; }
        }
      } else {
        const hex = s.slice(i + 2, i + 6);
        if (/^[0-9A-Fa-f]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6; continue;
        }
      }
    }
    // \xNN
    if (next === 'x') {
      const hex = s.slice(i + 2, i + 4);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        out += String.fromCharCode(parseInt(hex, 16));
        i += 4; continue;
      }
    }
    // single-character escapes
    const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\\': '\\', "'": "'", '"': '"', '`': '`', '/': '/' };
    if (map[next] !== undefined) { out += map[next]; i += 2; continue; }
    // Fallback: drop the backslash, keep the next char literal.
    out += next;
    i += 2;
  }
  return out;
}

// Decode HTML entities — needed because some Zoho pages double-wrap the
// payload (JS-quoted string containing HTML-entity-encoded HTML).
function _decodeHtmlEntities(s) {
  if (!s || !/&[#a-zA-Z0-9]+;/.test(s)) return s;
  return s
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&'); // leave amp last
}

const isContent = (html) => /course_tbl|Course\s*Code|>\s*DO\s*</i.test(html);

function pageHtml(raw) {
  const found = [];
  for (const re of [/pageSanitizer\.sanitize\('([\s\S]+?)'\)/g, /pageSanitizer\.sanitize\("([\s\S]+?)"\)/g]) {
    for (const m of raw.matchAll(re)) found.push(_decodeJsLiteral(m[1]));
  }
  for (const m of raw.matchAll(/zmlvalue\s*=\s*"([^"]+)"/g)) found.push(m[1]);
  found.push(raw);
  for (const html of found) {
    const plain = /<\w/.test(html) ? html : _decodeHtmlEntities(html);
    if (isContent(plain)) return plain;
  }
  return null;
}

const isSignIn = (page) =>
  /\/accounts\/[^?]*signin/i.test(page.url || '') || /signinFrame|signInIframe|signin-link|\/accounts\/p\/[\w-]+\/signin/i.test(page.text || '');

const fail = (message, extra) => Object.assign(new Error(message), extra);

// First of the named pages that `read` can make sense of.
async function firstPage(get, names, read) {
  let signIn = false;
  let answered = false;
  for (const name of names) {
    // The same page is served under an old and a new address.
    for (const root of ['srm_university', 'portal']) {
      let page;
      try { page = await get(`${BASE_URL}/${root}/academia-academic-services/page/${name}`); } catch { continue; }
      answered = true;
      const html = page.status < 400 ? pageHtml(page.text || '') : null;
      const value = html && read(html);
      if (value) return value;
      if (!html && isSignIn(page)) signIn = true;
    }
  }
  if (!answered) throw fail('Academia could not be reached. Check your connection and try again.');
  if (signIn) throw fail('Sign in to Academia again.', { needsLogin: true });
  return null;
}

// ─── timetable ──────────────────────────────────────────────────────────
const yearName = (start) => `${start}_${String(start + 1).slice(-2)}`;
// The academic year starts in July.
const academicYear = (now) => (now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1);

// Academia kept the 2023_24 name for later years and swaps the contents, so a
// page named after this year is tried first in case they start renaming it.
function timetablePages(now = new Date()) {
  return [...new Set([`My_Time_Table_${yearName(academicYear(now))}`, 'My_Time_Table_2023_24', 'My_Time_Table'])];
}

function parseStudentDetails(html) {
  const $ = cheerio.load(html);
  const text = (el) => $(el).text().replace(/\s+/g, ' ').trim();
  const table = $('table.course_tbl').first();
  const course = table.length ? table : $('table').filter((_, t) => /Course\s*Code/i.test($(t).text()) && /Slot/i.test($(t).text())).last();
  if (!course.length) return null;

  // Rows are often left unclosed, so cells are read as one run and cut by
  // the number of headings.
  const cells = course.find('td, th').map((_, c) => text(c)).get();
  const start = cells.findIndex((c) => /^s\.?\s*no/i.test(c));
  const from = start < 0 ? 0 : start;
  const next = cells.findIndex((c, i) => i > from && /^1\.?$/.test(c));
  const width = next > from ? next - from : 11;
  const heads = cells.slice(from, from + width).map((h) => h.toLowerCase());
  const at = (re, fallback) => { const i = heads.findIndex((h) => re.test(h)); return i < 0 ? fallback : i; };
  const col = {
    code: at(/course\s*code/, 1), title: at(/title/, 2), type: at(/course\s*type/, 6),
    faculty: at(/faculty/, 7), slot: at(/slot/, 8), room: at(/room/, 9), year: at(/academic\s*year/, 10),
  };
  const Courses = [];
  for (let i = from + width; i + width <= cells.length; i += width) {
    const row = cells.slice(i, i + width);
    if (!row[col.code] || !row[col.slot]) continue;
    Courses.push({
      'Course Code': row[col.code], 'Course Title': row[col.title], 'Course Type': row[col.type],
      'Faculty Name': row[col.faculty], Slot: row[col.slot], 'Room No.': row[col.room], 'Academic Year': row[col.year],
    });
  }

  let Batch = null;
  let Semester = null;
  const all = $('td').map((_, c) => text(c)).get();
  all.forEach((label, i) => {
    // "1/2", "CSEB/B1" and "Batch 1" all end with the batch number.
    if (/batch\s*:?$/i.test(label) && label.length < 25) Batch ??= Number(/(\d+)\D*$/.exec(all[i + 1] || '')?.[1]) || null;
    if (/^semester\s*:?$/i.test(label)) Semester ??= parseInt(all[i + 1], 10) || null;
  });
  return { Batch: Batch === 1 || Batch === 2 ? Batch : null, Semester, Courses };
}

const BATCH_1 = {
  Batch: 1,
  Slots: [
    { DayOrder: 1, Slots: ['A','A','F','F','G','P6','P7','P8','P9','P10'] },
    { DayOrder: 2, Slots: ['P11','P12','P13','P14','P15','B','B','G','G','A'] },
    { DayOrder: 3, Slots: ['C','C','A','D','B','P26','P27','P28','P29','P30'] },
    { DayOrder: 4, Slots: ['P31','P32','P33','P34','P35','D','D','B','E','C'] },
    { DayOrder: 5, Slots: ['E','E','C','F','D','P46','P47','P48','P49','P50'] },
  ],
};
const BATCH_2 = {
  Batch: 2,
  Slots: [
    { DayOrder: 1, Slots: ['P1','P2','P3','P4','P5','A','A','F','F','G'] },
    { DayOrder: 2, Slots: ['B','B','G','G','A','P16','P17','P18','P19','P20'] },
    { DayOrder: 3, Slots: ['P21','P22','P23','P24','P25','C','C','A','D','B'] },
    { DayOrder: 4, Slots: ['D','D','B','E','C','P36','P37','P38','P39','P40'] },
    { DayOrder: 5, Slots: ['P41','P42','P43','P44','P45','E','E','C','F','D'] },
  ],
};

const SLOT_TIMES_24H = [
  ['08:00', '08:50'], ['08:50', '09:40'], ['09:45', '10:35'],
  ['10:40', '11:30'], ['11:35', '12:25'], ['12:30', '13:20'],
  ['13:25', '14:15'], ['14:20', '15:10'], ['15:10', '16:00'],
  ['16:00', '16:50'], ['16:50', '17:30'], ['17:30', '18:10'],
];

const kindOf = (type) => (/lab|practical/i.test(type) ? 'lab' : /tutorial|project/i.test(type) ? 'tutorial' : 'lecture');

// One row per class. Hours of the same course that follow each other are one
// class, so it shows once and reminds once.
function buildClassesRows(student, batchNumber = student?.Batch || 1) {
  const bySlot = {};
  for (const c of student?.Courses || []) {
    for (const s of (c.Slot || '').split(/[-+,/\s]+/).filter(Boolean)) bySlot[s.toUpperCase()] = c;
  }
  const rows = [];
  for (const day of (batchNumber === 2 ? BATCH_2 : BATCH_1).Slots) {
    let last = null;
    let period = 1;
    // The two late hours have the same names in both batches: L11, L12 … L51, L52.
    [...day.Slots, `L${day.DayOrder}1`, `L${day.DayOrder}2`].forEach((slot, i) => {
      const c = bySlot[slot];
      if (!c) { last = null; return; }
      const [start_time, end_time] = SLOT_TIMES_24H[i];
      if (last?.course === c) { last.row.end_time = end_time; return; }
      const title = c['Course Title'] || c['Course Code'];
      const row = {
        day_order: day.DayOrder, period: period++, slot, subject: shortenSubject(title, c['Course Code']), code: c['Course Code'] || null,
        room: c['Room No.'] || null, faculty: c['Faculty Name'] || null, start_time, end_time, kind: kindOf(c['Course Type'] || ''), note: title,
      };
      rows.push(row);
      last = { course: c, row };
    });
  }
  return rows;
}

function shortenSubject(title = '', code) {
  const known = {
    'Object Oriented Programming using JAVA': 'OOPJ', 'Probability and Queueing Theory': 'PQT', 'Computer Networks': 'CN',
    'Theory of Computation': 'TOC', 'Database Management Systems': 'DBMS', 'Artificial Intelligence': 'AI', 'Machine Learning': 'ML',
  };
  if (known[title]) return known[title];
  const words = title.split(/\s+/).filter((w) => /^[A-Z]/.test(w));
  if (words.length < 2) return title.slice(0, 24) || code || 'Class';
  return words.map((w) => w[0]).join('').slice(0, 6);
}

// ─── planner: which day order each date has ─────────────────────────────
// ODD covers July to December, EVEN January to June.
function plannerPages(now = new Date()) {
  const year = yearName(academicYear(now));
  return [`Academic_Planner_${year}_ODD`, `Academic_Planner_${year}_EVEN`];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function parseCalendarEvents(html) {
  const $ = cheerio.load(html);
  const text = (c) => $(c).text().replace(/\s+/g, ' ').trim();
  let best = null;
  $('table').each((_, t) => {
    // Up to six months side by side: Dt, Day, <month>, DO, gap.
    const heads = $(t).find('th, td').slice(0, 40).map((__, c) => text(c)).get();
    const months = [];
    for (let i = 0; i + 3 < heads.length; i++) {
      if (!/^dt$/i.test(heads[i]) || !/^day$/i.test(heads[i + 1]) || !/^do$/i.test(heads[i + 3])) continue;
      const m = /^([a-z]{3})[a-z]*\s*['’]?\s*(\d{2,4})$/i.exec(heads[i + 2]);
      const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
      if (month >= 0) months.push({ at: i, month, year: +m[2] < 100 ? 2000 + +m[2] : +m[2] });
    }
    if (months.length > (best?.months.length || 0)) best = { table: $(t), months };
  });
  if (!best) return [];
  const out = new Map();
  best.table.find('tr').each((_, tr) => {
    const cells = $(tr).find('td').map((__, c) => text(c)).get();
    for (const { at, month, year } of best.months) {
      const day = Number(cells[at]);
      if (!Number.isInteger(day) || day < 1 || new Date(year, month, day).getMonth() !== month) continue;
      const order = Number(cells[at + 3]);
      const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      out.set(date, { date, day_order: order >= 1 && order <= 5 ? order : null, event: cells[at + 2] || null });
    }
  });
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// "AY2026-27-ODD" ends with December, "-EVEN" with June. After that the page can
// keep showing the old courses until enrollment, so they are not used any more.
function termEnd(student) {
  const m = /(\d{4})\s*-\s*\d{2,4}\s*-?\s*(ODD|EVEN)/i.exec((student?.Courses || []).map((c) => c['Academic Year']).join(' '));
  if (!m) return null;
  return /odd/i.test(m[2]) ? `${m[1]}-12-31` : `${Number(m[1]) + 1}-06-30`;
}
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const courseCodes = (student) => (student?.Courses || []).map((c) => c['Course Code']).sort().join();

// ─── saving ─────────────────────────────────────────────────────────────
const saved = () => { try { return JSON.parse(db.getSetting('srm.lastStudentJson') || 'null'); } catch { return null; } };
const batchOf = (student) => {
  const chosen = Number(db.getSetting('srm.batchChosen'));
  return chosen === 1 || chosen === 2 ? chosen : student?.Batch || 1;
};

// Writes only when Academia's own data changed, so edits made in Apex stay.
// Classes that follow weekdays instead of day orders are never touched.
function saveClasses(student) {
  const rows = buildClassesRows(student, batchOf(student));
  const mark = JSON.stringify(rows);
  if (!rows.length || mark === db.getSetting('srm.savedClasses')) return false;
  const d = db._db();
  const add = d.prepare(`INSERT INTO classes (day_order, period, slot, subject, code, room, faculty, start_time, end_time, kind, note)
    VALUES (@day_order, @period, @slot, @subject, @code, @room, @faculty, @start_time, @end_time, @kind, @note)`);
  d.transaction(() => {
    d.prepare('DELETE FROM classes WHERE day_order BETWEEN 1 AND 5').run();
    for (const r of rows) add.run(r);
  })();
  db.setSetting('srm.savedClasses', mark);
  return true;
}

function savePlanner(days) {
  if (!days.length) return false;
  const mark = JSON.stringify(days.map((x) => [x.date, x.day_order]));
  if (mark === db.getSetting('srm.savedPlanner')) return false;
  const d = db._db();
  // A date without a day order is a holiday, kept as an empty value.
  const put = d.prepare('INSERT INTO day_order_overrides (date, day_order) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET day_order = excluded.day_order');
  d.transaction(() => { for (const x of days) put.run(x.date, x.day_order); })();
  db.setSetting('srm.savedPlanner', mark);
  db.setSetting('srm.plannerUntil', days.at(-1).date);
  return true;
}

let running = null;
function sync(get, now = new Date()) {
  running ??= read(get, now).finally(() => { running = null; });
  return running;
}
async function read(get, now) {
  try {
    const student = await firstPage(get, timetablePages(now), (html) => { const s = parseStudentDetails(html); return s?.Courses.length ? s : null; });
    if (!student) throw fail('No timetable on Academia right now. It may not be published yet.', { signedIn: true });
    const days = [];
    for (const name of plannerPages(now)) {
      const found = await firstPage(get, [name], (html) => { const rows = parseCalendarEvents(html); return rows.length ? rows : null; }).catch(() => null);
      if (found) days.push(...found);
    }
    const before = db.getSetting('srm.syncedAt') ? courseCodes(saved()) : null;
    const newCourses = before !== null && before !== courseCodes(student);
    db.setSetting('srm.lastStudentJson', JSON.stringify(student));
    db.setSetting('srm.termUntil', termEnd(student) || '');
    const changed = [saveClasses(student), savePlanner(days)].some(Boolean);
    db.setSetting('srm.syncedAt', now.toISOString());
    db.setSetting('srm.problem', '');
    return { ok: true, changed, newCourses, ...state(now) };
  } catch (e) {
    if (db.getSetting('srm.syncedAt')) db.setSetting('srm.problem', e.needsLogin ? 'signin' : '');
    return { ok: false, needsLogin: !!e.needsLogin, signedIn: !!e.signedIn, error: e.message };
  }
}

function state(now = new Date()) {
  const student = saved();
  const syncedAt = db.getSetting('srm.syncedAt') || null;
  const until = db.getSetting('srm.termUntil') || null;
  return {
    connected: !!syncedAt, needsLogin: db.getSetting('srm.problem') === 'signin', syncedAt,
    courses: syncedAt ? student?.Courses?.length || 0 : 0, semester: student?.Semester || null, ended: !!until && isoDay(now) > until,
    batch: batchOf(student), plannerUntil: db.getSetting('srm.plannerUntil') || null,
  };
}

const due = (now = Date.now()) => {
  const s = state(new Date(now));
  return s.connected && !s.needsLogin && now - Date.parse(s.syncedAt) > SYNC_EVERY;
};

function setBatch(value) {
  if (value !== 1 && value !== 2) throw new Error('Choose batch 1 or 2.');
  db.setSetting('srm.batchChosen', String(value));
  const student = saved();
  if (student) saveClasses(student);
  return state();
}

// Forgets the account. Classes already in the timetable stay.
function forget() {
  for (const key of ['lastStudentJson', 'syncedAt', 'problem', 'batchChosen', 'savedClasses', 'savedPlanner', 'plannerUntil', 'termUntil']) db.setSetting('srm.' + key, '');
  return state();
}

module.exports = {
  BASE_URL, pageHtml, isSignIn, timetablePages, plannerPages, parseStudentDetails, parseCalendarEvents,
  buildClassesRows, sync, state, due, setBatch, forget,
};
