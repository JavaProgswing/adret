// Older recaps, put right. Their verdict was the model's opinion, and their text came from pictures
// too small to read. The app log can judge them again, and "Write again" reads the kept pictures.
const { nativeImage } = require("electron");
const db = require("./db.cjs");
const light = require("./recall-focus.cjs");
const read = require("./recall-read.cjs");
const { titleHidden } = require("./attention.cjs");
const { write, logOf } = require("./recall-write.cjs");
const ocr = require("./lens/ocr.cjs");
const READ_WIDTH = 1920;

/** Once: verdicts from the log where it still covers the time, and no more advice from the model. */
function judgeOld() {
  if (db.getSetting("recall.judged") === "1") return;
  const d = db._db();
  const put = d.prepare("UPDATE recall_summaries SET verdict = ?, next_step = NULL WHERE id = ?");
  for (const r of d.prepare("SELECT id, started_at, ended_at, verdict FROM recall_summaries WHERE focus_task IS NOT NULL AND chapters_json IS NULL AND ended_at IS NOT NULL").all()) {
    const log = logOf(r.started_at, r.ended_at);
    put.run(log?.apps.length ? light.judge(log) : r.verdict, r.id);
  }
  db.setSetting("recall.judged", "1");
}

const frontAt = (at) => db._db().prepare("SELECT app, window_title AS title FROM activity_sessions WHERE source = 'desktop' AND started_at <= ? AND ended_at >= ? ORDER BY started_at DESC LIMIT 1").get(at, at) || { app: "", title: "" };
/** Writes one recap anew from its pictures and the log. Returns {ok} or {ok:false, error}. */
async function again(id) {
  const row = db._db().prepare("SELECT * FROM recall_summaries WHERE id = ?").get(+id);
  if (!row) return { ok: false, error: "This recap is gone." };
  let shots = [];
  try { shots = JSON.parse(row.frames_json || "[]").filter((f) => f?.b64); } catch { /* the log may be enough */ }
  const looks = [];
  for (const f of process.platform === "win32" ? shots : []) {
    const front = frontAt(f.ts);
    if (titleHidden({ exe: front.app, title: front.title })) continue;
    try {
      const img = nativeImage.createFromBuffer(Buffer.from(f.b64, "base64")).resize({ width: READ_WIDTH, quality: "best" });
      const l = read.look({ lines: await ocr.read(img.toJPEG(92)), h: img.getSize().height, app: front.app, title: front.title, at: f.ts, task: row.focus_task || "" });
      // The address is too small to read in a kept picture, so a clean heading names the page.
      const head = l.heads.find((t) => t.length <= 60 && !/[.,;:]\s|\s[.,;:]/.test(t));
      looks.push(l.feed || !head ? l : { ...l, name: head });
    } catch (e) { console.warn("[recall] reading:", e.message); }
  }
  ocr.stop();
  const chapters = read.chapters(looks), known = logOf(row.started_at, row.ended_at);
  if (!chapters.length && !known?.apps.length) return { ok: false, error: "Nothing is left to write from." };
  const { text, model } = await write({ chapters, known, transcript: row.transcript || "", task: row.focus_task, canRead: true });
  if (/^Summary failed/.test(text)) return { ok: false, error: text.replace(/^Summary failed:\s*/, "") };
  db._db().prepare("UPDATE recall_summaries SET summary = ?, model = ?, verdict = ?, next_step = ?, chapters_json = ? WHERE id = ?")
    .run(text, model, row.focus_task ? light.judge(known) : null, read.pickUp(chapters)?.name || null, JSON.stringify(light.kept(chapters)), row.id);
  return { ok: true };
}
module.exports = { judgeOld, again };
