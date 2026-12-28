// What the user's courses say about a question. Dates, units and course lists
// are answered from the saved rows; anything else gives the model the matching
// units and passages.
const quiz = require('./course-quiz.cjs');
const { initials, flat } = require('./course-folder.cjs');
const ACADEMIC = /\b(syllabus|units?|modules?|exams?|tests?|ct ?-?\d?|cts|quiz(?:zes)?|semester|courses?|subjects?|portions?|topics?)\b/i;
const COMMON = /^(?:computer|science|engineering|design|analysis|systems?|introduction|advanced|applied|principles|fundamentals|programming|project|management|technology|laboratory|theory|using|development|practice|software|application|applications)$/;
const nice = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const away = (d, today) => { const n = Math.round((new Date(d + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`; };

/** Courses the question names by code, name or initials. */
function named(courses, message) {
  const text = ' ' + flat(message) + ' ', academic = ACADEMIC.test(message);
  // "networks" is enough for Computer Networks when no other course has that word.
  const root = (w) => w.replace(/(?:ers?|ing|s)$/, ''), said = new Set(text.trim().split(' ').map(root));
  const own = (c) => flat(c.name).split(' ').filter((w) => w.length > 4 && !COMMON.test(w)).map(root);
  return courses.filter((c) => {
    if (own(c).some((w) => said.has(w) && courses.filter((o) => own(o).includes(w)).length === 1)) return true;
    if (c.code && message.toUpperCase().replace(/[\s-]/g, '').includes(c.code)) return true;
    if (c.name && text.includes(' ' + flat(c.name) + ' ')) return true;
    const short = initials(c.name);
    return short.length > 1 && (new RegExp(`\\b${short}\\b`).test(message) || academic && !/^(IS|IT|IN|ON|AT|AM|DO|ME|MY|WE|US|SO|TO|OR|AS|BE|BY|GO|HE|IF|NO|OF|UP)$/.test(short) && text.includes(' ' + short.toLowerCase() + ' '));
  });
}
const unitLine = (u) => `**Unit ${u.n}: ${u.title}**  \n${u.topics.join(', ')}`;
const title = (c) => c.name || c.code;

/** A reply made only of saved rows, or null when the question needs thinking. */
function answer(d, message, today) {
  const text = String(message).trim();
  if (text.length > 140) return null;
  const all = quiz.list(d, today); if (!all.length) return null;
  const about = named(all, text), n = /\b(?:unit|module)\s*-?\s*(\d{1,2})\b/i.exec(text)?.[1];
  // "What should I study for CT 1" is the portion of that test.
  const test = all.flatMap((c) => c.dates.filter((x) => x.date >= today && (!about.length || about.includes(c))).map((x) => ({ ...x, c }))).filter((x) => (' ' + flat(text) + ' ').includes(' ' + flat(x.title) + ' '));
  if (test.length === 1 && test[0].units.length && /\b(?:study|cover|covers|portions?|syllabus|topics?|units?|read|revise|prepare|coming|comes)\b/i.test(text) && !/\b(?:plan|schedule|explain|quiz|questions?|how)\b/i.test(text)) {
    const x = test[0];
    return `**${title(x.c)}: ${x.title}** ${nice(x.date)}, ${away(x.date, today)}\n\n${x.c.units.filter((u) => x.units.includes(u.n)).map(unitLine).join('\n\n')}`;
  }
  if (/^(?:when|what day|which day|which (?=\w* ?(?:tests?|exams?|quiz|ct))|what (?=(?:tests?|exams?|quizzes)\b)|what(?:'s| is) (?=(?:my |the )?next)|how (?:many days|long)|next|upcoming|any|show|list|do i have)\b/i.test(text) && /\b(tests?|exams?|quiz(?:zes)?|ct ?-?\d?|cts|cycle tests?)\b/i.test(text)) {
    const rows = (about.length ? about : all).flatMap((c) => c.dates.filter((x) => x.date >= today).map((x) => ({ ...x, course: title(c) }))).sort((a, b) => a.date.localeCompare(b.date));
    if (!rows.length) return `No coming test${about.length ? ' for ' + about.map(title).join(' or ') : ''} is saved. Add the course plan in **Settings → Schedule → Courses** and its dates are picked up.`;
    return rows.slice(0, /\bnext\b/i.test(text) ? 1 : 10).map((x) => `- **${x.course}: ${x.title}** ${nice(x.date)}, ${away(x.date, today)}${x.units.length ? `, unit${x.units.length > 1 ? 's' : ''} ${x.units.join(', ')}` : ''}`).join('\n');
  }
  // "Explain unit 2" or "quiz me on unit 2" is for the model; "what is in unit 2" is a lookup.
  const lookup = /^(?:what(?:'s| is| are| does)?|which|show|list|give me|syllabus|units?|topics?)\b/i.test(text) && /\b(syllabus|units?|modules?|topics?|portions?|covers?)\b/i.test(text) && !/\b(explain|important|likely|should|best|hard|easy|difference|between|mean|how|why|study|focus)\b/i.test(text);
  if (lookup && about.length) return about.map((c) => { const units = n ? c.units.filter((u) => u.n === +n) : c.units; return units.length ? `### ${title(c)}\n\n${units.map(unitLine).join('\n\n')}` : `${title(c)} has no unit ${n} saved.`; }).join('\n\n');
  if (/^(?:what|which|list|show)\b.{0,20}\b(?:courses|subjects)\b.{0,30}$/i.test(text)) return all.map((c) => `- **${title(c)}** ${c.code}${c.units.length ? `, ${c.units.length} units` : ''}`).join('\n');
  return null;
}

/** Lines for the model: the named courses, or the ones whose topics come up. */
function lines(d, message, today, materials = () => []) {
  const all = quiz.list(d, today); if (!all.length) return [];
  const text = ' ' + flat(message) + ' ', academic = ACADEMIC.test(message), about = named(all, message);
  const touched = all.map((c) => ({ c, units: c.units.filter((u) => [u.title, ...u.topics].some((t) => flat(t).length > 4 && text.includes(' ' + flat(t) + ' '))) })).filter((x) => x.units.length);
  const chosen = about.length ? about.map((c) => ({ c, units: touched.find((x) => x.c === c)?.units || [] })) : touched.slice(0, 2);
  if (!chosen.length) return academic ? ['The user’s courses: ' + all.map((c) => title(c) + (c.next ? ` (${c.next.title} on ${c.next.date})` : '')).join('; ')] : [];
  const n = +(/\b(?:unit|module)\s*-?\s*(\d{1,2})\b/i.exec(message)?.[1] || 0), out = [];
  for (const { c, units } of chosen.slice(0, 2)) {
    const show = n ? c.units.filter((u) => u.n === n) : units.length ? units : c.units;
    out.push(`Course ${title(c)} (${c.code})` + (c.next ? `, next ${c.next.title} on ${c.next.date}${c.next.units.length ? ' covering units ' + c.next.units.join(', ') : ''}` : ''));
    for (const u of show.slice(0, 6)) out.push(`- Unit ${u.n} ${u.title}: ${u.topics.slice(0, show.length > 2 ? 10 : 30).join(', ')}`);
    const notes = materials(c.code), words = (flat(message).match(/[a-z]{4,}/g) || []).filter((w) => !/^(what|when|which|explain|about|unit|with|from|does|have|this|that|give|tell|course|subject|exam|test)$/.test(w));
    const from = notes && quiz.excerpt(notes, words.length ? words : show.flatMap((u) => u.topics).slice(0, 12), 1500);
    if (from) out.push('From the user’s own notes:', from);
  }
  return out;
}
module.exports = { answer, lines, named };
