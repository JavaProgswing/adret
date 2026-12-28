// Courses read from the user's own syllabus files, and a quiz on them. The
// questions come from the model on this PC and stay in the local database.
const parse = require('./course-parse.cjs');
const LETTERS = ['A', 'B', 'C', 'D'];

function ensure(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS course_outlines(code TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', units TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS course_dates(id INTEGER PRIMARY KEY, code TEXT NOT NULL REFERENCES course_outlines(code) ON DELETE CASCADE, title TEXT NOT NULL, date TEXT NOT NULL, units TEXT NOT NULL DEFAULT '[]', task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL, UNIQUE(code,title,date));
CREATE TABLE IF NOT EXISTS course_questions(id INTEGER PRIMARY KEY, code TEXT NOT NULL REFERENCES course_outlines(code) ON DELETE CASCADE, unit INTEGER NOT NULL, topic TEXT NOT NULL DEFAULT '', question TEXT NOT NULL, options TEXT NOT NULL, answer INTEGER NOT NULL, why TEXT NOT NULL DEFAULT '', asked INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0, last_at TEXT, UNIQUE(code,question));`);
}
const json = (v, or) => { try { return JSON.parse(v); } catch { return or; } };
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function list(d, today) {
  ensure(d);
  const dates = d.prepare('SELECT id,code,title,date,units,task_id FROM course_dates ORDER BY date').all().map((r) => ({ ...r, units: json(r.units, []) }));
  const stats = d.prepare('SELECT code,unit,count(*) total,sum(asked>0) seen,sum(streak>0) known FROM course_questions GROUP BY code,unit').all();
  return d.prepare('SELECT code,name,units FROM course_outlines ORDER BY created_at,rowid').all().map((c) => {
    const mine = dates.filter((x) => x.code === c.code);
    return { ...c, units: json(c.units, []).map((u) => ({ ...u, ...(stats.find((s) => s.code === c.code && s.unit === u.n) || { total: 0, seen: 0, known: 0 }) })), dates: mine, next: mine.find((x) => x.date >= today) || null };
  });
}

// What one file holds, before anything is saved.
function preview(body, name, known = []) {
  const { courses, codes } = parse.parse(body, name), found = parse.dates(body).map((x) => ({ title: x.title, date: x.date, line: x.line, units: parse.portion(x.line) }));
  const only = courses.length === 1 ? courses[0] : null;
  if (!courses.length && codes[0]) {
    const have = known.find((c) => c.code === codes[0].code);
    return { name, courses: [], code: codes[0].code, title: have?.name || codes[0].name, dates: found };
  }
  return { name, courses, code: only?.code || '', title: only?.name || '', dates: only ? found : [] };
}

const words = (u) => u.topics.join('').length;
function save(d, { courses = [], dates = [] }, addTask) {
  ensure(d);
  return d.transaction(() => {
    let units = 0, tasks = 0;
    for (const c of courses) {
      const code = parse.code(c.code) || text(c.name, 24).toUpperCase(); if (!code) throw Error('Give this course a code or a name');
      const old = d.prepare('SELECT name,units FROM course_outlines WHERE code=?').get(code), byN = new Map(json(old?.units, []).map((u) => [u.n, u]));
      for (const u of c.units || []) {
        const next = { n: Math.max(1, Math.min(12, +u.n || 1)), title: text(u.title, 160), topics: (u.topics || []).map((t) => text(t, 160)).filter(Boolean).slice(0, 60) }, was = byN.get(next.n);
        // A plan repeats the syllabus with noise around it, so the first good list stays.
        byN.set(next.n, was && words(was) * 2 >= words(next) ? was : next); units++;
      }
      d.prepare("INSERT INTO course_outlines(code,name,units) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET units=excluded.units, name=CASE WHEN name='' THEN excluded.name ELSE name END")
        .run(code, text(c.name, 120), JSON.stringify([...byN.values()].sort((a, b) => a.n - b.n)));
    }
    for (const x of dates) {
      const code = parse.code(x.code), course = d.prepare('SELECT name FROM course_outlines WHERE code=?').get(code);
      if (!course || !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) continue;
      if (d.prepare('SELECT 1 FROM course_dates WHERE code=? AND title=? AND date=?').get(code, text(x.title, 80), x.date)) continue;
      const taskId = addTask ? addTask({ title: `${text(x.title, 80)}: ${course.name || code}`, date: x.date, units: x.units || [], code }) : null;
      if (taskId) tasks++;
      d.prepare('INSERT INTO course_dates(code,title,date,units,task_id) VALUES(?,?,?,?,?)').run(code, text(x.title, 80), x.date, JSON.stringify(x.units || []), taskId || null);
    }
    return { units, tasks };
  })();
}
function remove(d, code) { ensure(d); d.prepare('DELETE FROM course_questions WHERE code=?').run(code); d.prepare('DELETE FROM course_dates WHERE code=?').run(code); return d.prepare('DELETE FROM course_outlines WHERE code=?').run(code).changes > 0; }

// A short block for the Assistant: courses, units and coming dates.
function context(d, today, maxChars = 3000) {
  const all = list(d, today); if (!all.length) return '';
  return all.map((c) => `${c.code} ${c.name}\n` + c.units.map((u) => `  Unit ${u.n} ${u.title}: ${u.topics.slice(0, 8).join(', ')}`).join('\n') + c.dates.filter((x) => x.date >= today).map((x) => `\n  ${x.date} ${x.title}${x.units.length ? ' (units ' + x.units.join(', ') + ')' : ''}`).join('')).join('\n').slice(0, maxChars);
}

/* Questions */
function next(d, { code, units = [], count = 8 }, random = Math.random) {
  ensure(d);
  const pick = units.length ? ` AND unit IN (${units.map(() => '?').join(',')})` : '';
  // Never asked first, then ones last answered wrong, then the oldest.
  return d.prepare(`SELECT id,unit,topic,question,options,answer,why FROM course_questions WHERE code=?${pick} ORDER BY asked>0, streak>0, last_at, id LIMIT ?`).all(code, ...units, count).map((q) => {
    const options = json(q.options, []), order = options.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return { ...q, options: order.map((i) => options[i]), answer: order.indexOf(q.answer) };
  });
}
function answered(d, id, right, now = new Date().toISOString()) { ensure(d); return d.prepare('UPDATE course_questions SET asked=asked+1,correct=correct+?,streak=CASE WHEN ? THEN streak+1 ELSE 0 END,last_at=? WHERE id=?').run(right ? 1 : 0, right ? 1 : 0, now, +id).changes > 0; }
function drop(d, id) { ensure(d); return d.prepare('DELETE FROM course_questions WHERE id=?').run(+id).changes > 0; }

const WRITE = { type: 'object', required: ['question', 'working', 'correct_option', 'wrong_options'], properties: { question: { type: 'string' }, working: { type: 'string' }, correct_option: { type: 'string', minLength: 1 }, wrong_options: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'string', minLength: 1 } } } };
// Each question takes one of these shapes, so a set is not ten definitions.
const SHAPES = ['Give a small concrete case (numbers, a string, a table or a short scenario) and ask for the result.', 'Describe a situation and ask which concept or method fits it.', 'Ask what is true of this topic but false of the closest similar one.', 'Ask what happens, or what goes wrong, when one condition changes.'];
const CHECK = { type: 'object', required: ['reason', 'answer'], properties: { reason: { type: 'string' }, answer: { type: 'string', enum: [...LETTERS, 'none', 'several'] } } };

// Sentences from the user's notes that mention these topics.
function excerpt(notes, topics, max = 2400) {
  const keys = [...new Set(topics.join(' ').toLowerCase().match(/[a-z]{4,}/g) || [])];
  return String(notes || '').split(/\n+/).map((l, i) => ({ l: l.trim(), i, n: keys.filter((k) => l.toLowerCase().includes(k)).length })).filter((x) => x.n && x.l.length > 30)
    .sort((a, b) => b.n - a.n).slice(0, 24).sort((a, b) => a.i - b.i).map((x) => x.l.slice(0, 300)).join('\n').slice(0, max);
}
const same = (a, b) => text(a, 300).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === text(b, 300).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function usable(q, topic) {
  const options = [q.correct_option, ...(q.wrong_options || [])].map((o) => text(o, 160).replace(/^[A-D][).:]\s+/, ''));
  if (options.length !== 4 || options.some((o) => !o) || text(q.question, 500).length < 12) return null;
  if (options.some((o, i) => options.some((p, j) => j > i && same(o, p)))) return null;
  // A right answer much longer than the rest gives itself away.
  if (options[0].length > 24 && options[0].length > 1.7 * Math.max(...options.slice(1).map((o) => o.length))) return null;
  if (/\b(all|none|both) of (the )?(above|these)|syllabus|this unit|course outcome/i.test([q.question, ...options].join(' ')) || /^[A-D]$/.test(options[0]) && !/^[A-D]$/.test(options[1])) return null;
  return { topic, question: text(q.question, 500), why: text(q.working, 400), options };
}

// One question on the least covered topic of a unit. `chat` takes
// {system,user,schema}. The model then answers it without the key, and a
// question is kept only when both answers agree.
async function write(d, { code, unit, chat, notes = '', signal, random = Math.random }) {
  ensure(d);
  const c = d.prepare('SELECT name,units FROM course_outlines WHERE code=?').get(code), u = json(c?.units, []).find((x) => x.n === unit);
  if (!u) throw Error('This unit has no topics yet');
  const used = d.prepare('SELECT topic,question FROM course_questions WHERE code=? AND unit=?').all(code, unit);
  const topic = (u.topics.length ? u.topics : [u.title]).map((t) => ({ t, k: used.filter((q) => q.topic === t).length + random() * 0.9 })).sort((a, b) => a.k - b.k)[0].t;
  const from = excerpt(notes, [topic]), before = used.filter((q) => q.topic === topic).slice(-4);
  const made = await chat({
    schema: WRITE, temperature: 0.7, numPredict: 600, signal,
    system: 'You write one multiple-choice question for an engineering exam. It has exactly one correct option. Solve it step by step in "working" first (at most 60 words), then give "correct_option" as the full text of the answer, never a letter. The three wrong options are common mistakes, the same kind and length as the correct one. Every option is a short name, value or phrase under 10 words, with no explanation in it, and must not repeat the key word of the question. Numbers stay small enough to check by hand. The question must make sense on its own.',
    user: `Course: ${c.name}\nUnit: ${u.title}\nTopic: ${topic}\n${SHAPES[Math.floor(random() * SHAPES.length)]}${from ? `\n\nThe student's own notes, as facts only:\n${from}` : ''}${before.length ? `\n\nAlready asked, so ask something else:\n${before.map((q) => '- ' + q.question.slice(0, 140)).join('\n')}` : ''}`,
  });
  if (!made?.ok) throw Error(made?.error || 'The local model did not answer');
  const q = usable(json(made.content, {}), topic);
  if (!q) return { kept: 0, reason: 'shape' };
  const order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const check = await chat({ schema: CHECK, temperature: 0, numPredict: 400, signal,
    system: `You answer an exam question in ${c.name}. Work it out in "reason" in at most 80 words, then give the letter of the one correct option. Say "none" if no option is right and "several" if more than one is.`,
    user: `${q.question}\n${order.map((o, i) => `${LETTERS[i]}. ${q.options[o]}`).join('\n')}` });
  if (!check?.ok || signal?.aborted || order[LETTERS.indexOf(json(check.content, {}).answer)] !== 0) return { kept: 0, reason: 'disagree', question: q };
  const row = d.prepare('INSERT OR IGNORE INTO course_questions(code,unit,topic,question,options,answer,why) VALUES(?,?,?,?,?,0,?)').run(code, unit, q.topic, q.question, JSON.stringify(q.options), q.why);
  return { kept: row.changes, id: +row.lastInsertRowid };
}
module.exports = { ensure, list, preview, save, remove, context, next, answered, drop, write, excerpt };
