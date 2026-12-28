// SRM Academia: the class timetable and the planner that says which day order a date has.
// A plugin. The whole contract is in docs/PLUGINS.md.

const BASE = 'https://academia.srmist.edu.in';
const HEADERS = { Accept: '*/*', 'Accept-Language': 'en-US,en;q=0.9', Referer: `${BASE}/`, 'X-Requested-With': 'XMLHttpRequest' };

// ─── reading a page ─────────────────────────────────────────────────────
// Academia sends pages as a quoted script string, as an attribute, or as
// plain HTML, depending on the page and the year.
function decodeJsLiteral(s) {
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
function decodeHtmlEntities(s) {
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
    for (const m of raw.matchAll(re)) found.push(decodeJsLiteral(m[1]));
  }
  for (const m of raw.matchAll(/zmlvalue\s*=\s*"([^"]+)"/g)) found.push(m[1]);
  found.push(raw);
  for (const html of found) {
    const plain = /<\w/.test(html) ? html : decodeHtmlEntities(html);
    if (isContent(plain)) return plain;
  }
  return null;
}

const isSignIn = (page) =>
  /\/accounts\/[^?]*signin/i.test(page.url || '') || /signinFrame|signInIframe|signin-link|\/accounts\/p\/[\w-]+\/signin/i.test(page.text || '');

// First of the named pages that `use` can make sense of.
async function firstPage(adret, names, use) {
  let signIn = false;
  let answered = false;
  for (const name of names) {
    // The same page is served under an old and a new address.
    for (const root of ['srm_university', 'portal']) {
      let page;
      try { page = await adret.get(`${BASE}/${root}/academia-academic-services/page/${name}`, { headers: HEADERS }); } catch { continue; }
      answered = true;
      const html = page.status < 400 ? pageHtml(page.text || '') : null;
      const value = html && use(adret.page(html));
      if (value) return value;
      if (!html && isSignIn(page)) signIn = true;
    }
  }
  if (!answered) throw new Error('Academia could not be reached. Check your connection and try again.');
  if (signIn) adret.signedOut();
  return null;
}

// ─── timetable ──────────────────────────────────────────────────────────
const yearName = (start) => `${start}_${String(start + 1).slice(-2)}`;
// The academic year starts in July.
const academicYear = (today) => Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) >= 7 ? 0 : 1);

// Academia kept the 2023_24 name for later years and swaps the contents, so a
// page named after this year is tried first in case they start renaming it.
const timetablePages = (today) => [...new Set([`My_Time_Table_${yearName(academicYear(today))}`, 'My_Time_Table_2023_24', 'My_Time_Table'])];

function readStudent(page) {
  const course = page.first('table.course_tbl') || page.all('table').filter((t) => /Course\s*Code/i.test(t.text) && /Slot/i.test(t.text)).at(-1);
  if (!course) return null;

  // Rows are often left unclosed, so cells are read as one run and cut by
  // the number of headings.
  const cells = course.all('td, th').map((c) => c.text);
  const start = cells.findIndex((c) => /^s\.?\s*no/i.test(c));
  const from = start < 0 ? 0 : start;
  const next = cells.findIndex((c, i) => i > from && /^1\.?$/.test(c));
  const width = next > from ? next - from : 11;
  const heads = cells.slice(from, from + width).map((h) => h.toLowerCase());
  const at = (re, fallback) => { const i = heads.findIndex((h) => re.test(h)); return i < 0 ? fallback : i; };
  const col = {
    code: at(/course\s*code/, 1), title: at(/title/, 2), type: at(/course\s*type/, 6),
    teacher: at(/faculty/, 7), slot: at(/slot/, 8), room: at(/room/, 9), year: at(/academic\s*year/, 10),
  };
  const courses = [];
  for (let i = from + width; i + width <= cells.length; i += width) {
    const row = cells.slice(i, i + width);
    if (row[col.code] && row[col.slot]) courses.push(Object.fromEntries(Object.entries(col).map(([k, n]) => [k, row[n]])));
  }

  let batch = null;
  let semester = null;
  const all = page.all('td').map((c) => c.text);
  all.forEach((label, i) => {
    // "1/2", "CSEB/B1" and "Batch 1" all end with the batch number.
    if (/batch\s*:?$/i.test(label) && label.length < 25) batch ??= Number(/(\d+)\D*$/.exec(all[i + 1] || '')?.[1]) || null;
    if (/^semester\s*:?$/i.test(label)) semester ??= parseInt(all[i + 1], 10) || null;
  });
  return courses.length ? { batch: batch === 1 || batch === 2 ? batch : null, semester, courses } : null;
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

// Hours of the same course that follow each other are one class, so it shows
// once and reminds once.
function classesOf(courses, batch) {
  const bySlot = {};
  for (const c of courses) for (const s of (c.slot || '').split(/[-+,/\s]+/).filter(Boolean)) bySlot[s.toUpperCase()] = c;
  const rows = [];
  for (const day of (batch === 2 ? BATCH_2 : BATCH_1).Slots) {
    let last = null;
    // The two late hours have the same names in both batches: L11, L12 … L51, L52.
    [...day.Slots, `L${day.DayOrder}1`, `L${day.DayOrder}2`].forEach((slot, i) => {
      const c = bySlot[slot];
      if (!c) { last = null; return; }
      const [start, end] = SLOT_TIMES_24H[i];
      if (last?.course === c) { last.row.end = end; return; }
      const title = c.title || c.code;
      const row = { dayOrder: day.DayOrder, slot, start, end, subject: shortenSubject(title, c.code), code: c.code, room: c.room, teacher: c.teacher, kind: kindOf(c.type || ''), name: title };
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
const plannerPages = (today) => ['ODD', 'EVEN'].map((half) => `Academic_Planner_${yearName(academicYear(today))}_${half}`);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function readPlanner(page) {
  let best = null;
  for (const table of page.all('table')) {
    // Up to six months side by side: Dt, Day, <month>, DO, gap.
    const heads = table.all('th, td').slice(0, 40).map((c) => c.text);
    const months = [];
    for (let i = 0; i + 3 < heads.length; i++) {
      if (!/^dt$/i.test(heads[i]) || !/^day$/i.test(heads[i + 1]) || !/^do$/i.test(heads[i + 3])) continue;
      const m = /^([a-z]{3})[a-z]*\s*['’]?\s*(\d{2,4})$/i.exec(heads[i + 2]);
      const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
      if (month >= 0) months.push({ at: i, month, year: +m[2] < 100 ? 2000 + +m[2] : +m[2] });
    }
    if (months.length > (best?.months.length || 0)) best = { table, months };
  }
  if (!best) return null;
  const out = new Map();
  for (const tr of best.table.all('tr')) {
    const cells = tr.all('td').map((c) => c.text);
    for (const { at, month, year } of best.months) {
      const day = Number(cells[at]);
      if (!Number.isInteger(day) || day < 1 || new Date(year, month, day).getMonth() !== month) continue;
      const order = Number(cells[at + 3]);
      const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      out.set(date, { date, dayOrder: order >= 1 && order <= 5 ? order : null, event: cells[at + 2] || '' });
    }
  }
  return out.size ? [...out.values()].sort((a, b) => a.date.localeCompare(b.date)) : null;
}

// "AY2026-27-ODD" ends with December, "-EVEN" with June. After that the page can
// keep showing the old courses until enrollment, so they are not used any more.
function termEnd(courses) {
  const m = /(\d{4})\s*-\s*\d{2,4}\s*-?\s*(ODD|EVEN)/i.exec(courses.map((c) => c.year).join(' '));
  if (!m) return null;
  return /odd/i.test(m[2]) ? `${m[1]}-12-31` : `${Number(m[1]) + 1}-06-30`;
}

module.exports = {
  async read(adret) {
    const student = await firstPage(adret, timetablePages(adret.today), readStudent);
    if (!student) throw new Error('No timetable on Academia right now. It may not be published yet.');
    const days = [];
    for (const name of plannerPages(adret.today)) days.push(...(await firstPage(adret, [name], readPlanner).catch(() => null) || []));
    return {
      label: student.semester ? `Semester ${student.semester}` : '',
      classes: classesOf(student.courses, Number(adret.options.batch) || student.batch || 1),
      until: termEnd(student.courses),
      days,
    };
  },
  classesOf,
};
