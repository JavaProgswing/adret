// Turns what a recap collected into words: the pages that were read, the app log, sound as text.
const db = require("./db.cjs");
const attention = require("./attention.cjs");
const light = require("./recall-focus.cjs");
const read = require("./recall-read.cjs");
const recallModel = require("./recall-model.cjs");

/** The app log between two moments, or null when it can't be read. Private window titles stay out. */
function logOf(from, to) {
  try {
    const titles = db._db().prepare(
      `SELECT app, window_title AS title FROM activity_sessions WHERE source = 'desktop' AND window_title IS NOT NULL AND started_at < ? AND COALESCE(ended_at, started_at) > ?
       GROUP BY window_title ORDER BY SUM(minutes) DESC LIMIT 12`,
    ).all(to, from).filter((r) => !attention.titleHidden({ exe: r.app || "", title: r.title }));
    return light.known(attention.during(Date.parse(from), Date.parse(to)), titles.map((r) => r.title));
  } catch (e) { console.warn("[recall] app log:", e.message); return null; }
}

// A hung model call must not leave a recall stuck "active" forever — that blocks
// the NEXT focus session from arming a recall. Cap it; on timeout we store a
// failure row and move on (the orphaned fetch resolves harmlessly later).
const RECAP_TIMEOUT_MS = 180_000;
async function recapWithTimeout(ask) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      ask(controller.signal),
      new Promise((_, rej) => { timer = setTimeout(() => {
        controller.abort();
        rej(new Error("recap timed out"));
      }, RECAP_TIMEOUT_MS); }),
    ]);
  } catch (e) {
    return { ok: false, summary: `Summary failed: ${e.message}`, model: null };
  } finally {
    clearTimeout(timer);
  }
}

/** The words of a recap: from the text on screen, else from the pictures, else from the log alone. */
async function write({ frames = [], chapters = [], known, transcript = "", audio = null, span, task, deep, canRead, light: isLight }) {
  const plain = [read.outline(chapters), light.plain(known)].filter(Boolean).join(" ");
  const saving = isLight && require("./power-saver.cjs").active();
  const heard = !!transcript || !!audio;
  // Too little was read, or a model would cost more than the recap is worth right now.
  if (plain && !heard && (saving || (canRead && !read.says(chapters)))) return { text: plain, model: null };
  if (!frames.length && !chapters.length && !heard) return { text: plain || "The screen did not change.", model: null };
  if (canRead && !audio) {
    // Window titles stay out of the notes: the pages are named already, and a chat keeps an old title.
    const notes = [known ? light.notes({ ...known, titles: [] }) : "", read.evidence(chapters)].filter(Boolean).join("\n");
    const r = await recapWithTimeout((signal) => recallModel.write({ notes, transcript, task, deep, signal }));
    const text = r.ok ? read.grounded(r.summary, [notes, transcript, task].join("\n")) : "";
    if (text) return { text, model: r.model };
    if (plain) return { text: plain, model: null };
    return { text: r.ok ? "The screen did not say enough to write about." : r.summary, model: null };
  }
  const r = await recapWithTimeout((signal) => recallModel.recap({ frames: frames.map((f) => f.b64), transcript, audio, span, deep: !!deep, task, known: light.notes(known), signal }));
  return r.ok || !plain ? { text: r.summary, model: r.model } : { text: plain, model: null };
}
module.exports = { write, logOf };
