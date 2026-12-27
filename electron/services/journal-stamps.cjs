// Timestamped journal moments. An entry is free text; a moment starts with a
// "#### HH:MM" heading so the day reads as a timeline and stays plain Markdown.
const STAMP_RE = /^#{4}\s+(\d{1,2}):(\d{2})\b(.*)$/;

function hhmm(now = new Date()) {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}
function stampLine(now = new Date(), label = '') {
  return `#### ${hhmm(now)}${label ? ` · ${label}` : ''}`;
}
// Append a stamped moment to a body without touching what is already there.
function appendMoment(body, text, { now = new Date(), label = '' } = {}) {
  const prev = String(body || '').replace(/\s+$/, '');
  const block = `${stampLine(now, label)}\n${String(text || '').trim()}`.replace(/\s+$/, '');
  return prev ? `${prev}\n\n${block}\n` : `${block}\n`;
}
// Moments in order of appearance: { time, minutes, label, line, preview }.
function parseMoments(body) {
  const lines = String(body || '').split(/\r?\n/);
  const out = [];
  lines.forEach((line, index) => {
    const m = line.match(STAMP_RE);
    if (!m) return;
    const h = +m[1], min = +m[2];
    if (h > 23 || min > 59) return;
    const next = lines.slice(index + 1).find((l) => l.trim() && !STAMP_RE.test(l)) || '';
    out.push({
      time: `${String(h).padStart(2, '0')}:${m[2]}`,
      minutes: h * 60 + min,
      label: m[3].replace(/^\s*·\s*/, '').trim(),
      line: index,
      preview: next.trim().slice(0, 80),
    });
  });
  return out;
}
// The editor saves its whole body along with the body it started from (base).
// If the stored body is base plus appended text (a moment added while the
// editor was open), keep that text after the editor's version.
function mergeAppended(current, base, body) {
  if (typeof base !== 'string') return null;
  const cur = String(current || '');
  const head = base.trimEnd();
  if (cur === base || cur.length <= head.length || !cur.startsWith(head)) return null;
  return String(body || '').trimEnd() + cur.slice(head.length);
}
// The page was edited on the phone while the desktop had an unsaved edit: the
// desktop's text stays, and lines only the phone has follow it.
function keepBoth(current, base, body) {
  const appended = mergeAppended(current, base, body);
  const cur = String(current || '');
  if (appended != null || typeof base !== 'string' || cur.trimEnd() === base.trimEnd()) return appended;
  const mine = String(body || '');
  const known = new Set((base + '\n' + mine).split('\n').map((l) => l.trim()));
  const lost = cur.split('\n').filter((l) => l.trim() && !known.has(l.trim()));
  return lost.length ? mine.trimEnd() + '\n\n' + lost.join('\n') + '\n' : null;
}
module.exports = { STAMP_RE, hhmm, stampLine, appendMoment, parseMoments, mergeAppended, keepBoth };
