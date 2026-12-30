// Screen recaps: while one runs, a look at the screen every so often, and a short text at the end.
//
// Each look is read on this PC as text (Windows' own reader), so page names and headings are
// known, not guessed from a small picture. A few pictures are kept for looking back. The app
// log says how much of the time was on task; the model only puts what was read into words.
// Sound, when it was asked for, is turned into text and thrown away.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { desktopCapturer, screen } = require("electron");
const db = require("./db.cjs");
const recallModel = require("./recall-model.cjs");
const { write, logOf } = require("./recall-write.cjs");
const recallAudio = require("./recall-audio.cjs");
const cloud = require("./recall-cloud.cjs");
const pictures = require("./recall-pictures.cjs");
const read = require("./recall-read.cjs");
const ocr = require("./lens/ocr.cjs");
const activityTracker = require("./activityTracker.cjs");
const notifier = require("./notifier.cjs");
const light = require("./recall-focus.cjs");
const attention = require("./attention.cjs");
const { titleHidden } = attention;

// Tunables (overridable per-session via start()).
const MIN_INTERVAL_SEC = 5;
const SAVING_INTERVAL_MS = 60_000; // power saver: fewer looks at the screen
const MAX_FRAMES_TO_MODEL = 12;   // cap keyframes sent to the VLM per summary
const READ_WIDTH = 1920;          // wide enough to read small text
const MODEL_MAX_WIDTH = 768;      // what is kept as a picture
const AHASH_DISTANCE_KEEP = 6;    // hamming distance over a 64-bit aHash to count as "changed"

let session = null;
let emit = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const localClock = (iso) => { const d = new Date(iso); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
const localDay = (iso) => { const d = new Date(iso); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

function init(emitter) {
  if (typeof emitter === "function") emit = emitter;
  ensureTable();
  try { require("./recall-again.cjs").judgeOld(); } catch (e) { console.warn("[recall] older recaps:", e.message); }
}

function ensureTable() {
  db._db().exec(`
    CREATE TABLE IF NOT EXISTS recall_summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      frame_count INTEGER NOT NULL DEFAULT 0,
      model TEXT,
      summary TEXT,
      source TEXT NOT NULL DEFAULT 'desktop',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_recall_date ON recall_summaries(date);
  `);
  // Columns added after the table shipped.
  for (const col of [
    "transcript TEXT",
    "audio_seconds INTEGER NOT NULL DEFAULT 0",
    "transcribe_model TEXT",
    "frames_json TEXT",   // the pictures kept, [{ts,b64,mime}]
    "focus_task TEXT",    // what the focus timer was for
    "verdict TEXT",       // on-track | drifted, from the app log
    "next_step TEXT",     // the page to go on with
    "focus_block TEXT",   // when the focus timer it belongs to started
    "chapters_json TEXT", // the pages in front, in order: names, times and headings
  ]) {
    try { db._db().exec(`ALTER TABLE recall_summaries ADD COLUMN ${col}`); } catch { /* exists */ }
  }
}

function broadcast() {
  emit("recall:update", status());
}

// ── average-hash (64-bit) over a tiny grayscale of the frame, for dedup ──────
function aHash(nativeImage) {
  const small = nativeImage.resize({ width: 8, height: 8, quality: "good" });
  const bmp = small.getBitmap(); // BGRA, 8*8*4
  const gray = [];
  for (let i = 0; i < bmp.length; i += 4) {
    gray.push((bmp[i] + bmp[i + 1] + bmp[i + 2]) / 3);
  }
  const avg = gray.reduce((s, v) => s + v, 0) / gray.length;
  let bits = 0n;
  for (let i = 0; i < gray.length; i++) {
    if (gray[i] >= avg) bits |= (1n << BigInt(i));
  }
  return bits;
}

function hamming(a, b) {
  let x = a ^ b;
  let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

// Gemini accepts these audio containers inline; NOT webm. So the "send the
// file to the model" path only applies when the capture is in one of these.
function geminiAudioOk(mime) {
  return /ogg|wav|mp3|mpeg|aac|flac|aiff|m4a/i.test(String(mime || ""));
}

async function captureOnce() {
  if (!session) return;
  const s = session;
  s.lastLookAt = Date.now();
  try {
    // Never a look while something private is in front: the journal, passwords, private windows, mail.
    const front = await activityTracker.currentWindow().catch(() => null);
    if (session !== s || !front || titleHidden({ exe: front.app || "", title: front.title || "" })) return;
    const primary = screen.getPrimaryDisplay();
    const w = Math.min(READ_WIDTH, Math.round(primary.size.width * (primary.scaleFactor || 1)));
    const h = Math.round((primary.size.height / primary.size.width) * w);
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: w, height: h } });
    const img = sources[0]?.thumbnail;
    if (!img || img.isEmpty() || session !== s) return;
    const at = new Date().toISOString();
    await readScreen(s, img, front, at);
    if (session !== s) return;
    // A picture is kept only when the screen changed since the last one.
    const hash = aHash(img);
    if (s.lastHash !== null && hamming(hash, s.lastHash) < AHASH_DISTANCE_KEEP) return;
    s.lastHash = hash;
    s.frames.push({ ts: at, b64: img.resize({ width: Math.min(w, MODEL_MAX_WIDTH), quality: "good" }).toPNG().toString("base64") });
    if (s.light) s.frames = light.thin(s.frames);
    broadcast();
    cloud.live(liveState(), 25000);
    if (!s.light) maybeNudgeDistraction(); // protection already speaks up during a block
  } catch (e) {
    console.warn("[recall] look:", e.message);
  }
}

/** Notes what the screen says. Without a text reader the window title still names the page. */
async function readScreen(s, img, front, at) {
  let lines = [];
  if (process.platform === "win32" && s.misses < 3) {
    try { lines = await ocr.read(img.toJPEG(88)); s.misses = 0; s.canRead = true; }
    catch (e) { s.misses++; console.warn("[recall] reading:", e.message); }
  }
  s.looks.push(read.look({ lines, h: img.getSize().height, app: front.app, title: front.title, at, task: s.focusTask || "" }));
}

// Focus-guard nudge: while a focus session is being recalled, if the live
// foreground app reads as a distraction, call it out (throttled). Uses the
// activity tracker's already-computed category — no extra model call.
function maybeNudgeDistraction() {
  const s = session;
  if (!s || !s.focusTask) return;
  const now = Date.now();
  if (now - s.lastNudgeAt < 120_000) return; // at most one nudge / 2 min
  let cur = null;
  try { cur = activityTracker.status()?.current || null; } catch { cur = null; }
  if (!cur || cur.category !== "distraction") return;
  s.lastNudgeAt = now;
  const app = cur.app || "a distraction app";
  const msg = `${app} during “${s.focusTask}” — that's off-task.`;
  try { notifier.fire?.({ title: "Off task", body: msg, kind: "recall", payload: { app } }); } catch {}
  emit("activity:nudge", { app, category: "distraction", source: "recall", message: msg, task: s.focusTask });
}

// Extend the active session's window by N minutes — called when the user
// extends the linked focus timer (+10/+15) so recall keeps recording to the
// end of the task instead of stopping at the original planned time.
function extendSession(extraMinutes) {
  if (!session) return { ok: false, error: "no active recall session" };
  const add = Math.max(1, Math.round(+extraMinutes || 0));
  session.endsAt += add * 60_000;
  broadcast();
  cloud.live(liveState());
  return { ok: true, endsAt: new Date(session.endsAt).toISOString() };
}

async function tick() {
  if (!session) return;
  if (Date.now() >= session.endsAt) {
    stop("window-elapsed");
    return;
  }
  // A focus-linked session ends when its focus does — self-stop so the review
  // fires right when the task wraps, without hooking every completion path.
  if (session.focusTask) {
    let stillFocused = false;
    try { stillFocused = !!(db.getActiveTimer?.() || db.activeZenSession?.()); } catch { stillFocused = true; }
    if (!stillFocused) { stop("focus-done"); return; }
  }
  if (!require("./power-saver.cjs").active() || Date.now() - session.lastLookAt >= SAVING_INTERVAL_MS) await captureOnce();
}

function start({ windowMinutes = 60, intervalSeconds = 0, audio = false, deep = false, focusTask = null, light: isLight = false, block = null } = {}) {
  if (session) return { ok: false, error: "A recall session is already running." };
  const win = Math.max(1, Math.min(8 * 60, Math.round(+windowMinutes || 60)));
  // Interval: explicit arg → user's recall.captureIntervalSec setting → 20s.
  const cfgInterval = +(db.getSetting("recall.captureIntervalSec") || 0) || 0;
  const intervalMs = Math.max(MIN_INTERVAL_SEC, Math.round(+intervalSeconds || cfgInterval || 20)) * 1000;
  const now = Date.now();
  session = {
    id: `recall_${now}`,
    startedAt: new Date(now).toISOString(),
    endsAt: now + win * 60_000,
    intervalMs,
    frames: [],
    looks: [],
    misses: 0,          // text reads that failed in a row
    canRead: false,
    lastHash: null,
    lastLookAt: now,
    timer: null,
    summarizing: false,
    // The task of the focus timer it runs with. Such a recap ends when the timer does.
    focusTask: focusTask ? String(focusTask).slice(0, 200) : null,
    lastNudgeAt: 0,
    // Sound: the renderer recorder streams base64 chunks into audioChunks
    // while audio===true; we never persist them, only the derived transcript.
    audio: !!audio,
    deep: !!deep,
    light: !!isLight,
    block: block || null,
    audioChunks: [],
    audioBytes: 0,
    audioMime: "audio/webm",
    audioCapturing: false,
    audioError: null,
  };
  captureOnce(); // grab one immediately
  session.timer = setInterval(tick, intervalMs);
  broadcast();
  cloud.live(liveState());
  return { ok: true, ...status() };
}

// Renderer → main: a base64 chunk of the loopback audio recording. Buffered in
// memory for the life of the session, then transcribed and discarded on stop.
function pushAudio(b64) {
  if (!session || !session.audio || !b64) return;
  try {
    const buf = Buffer.from(b64, "base64");
    if (buf.length === 0) return;
    session.audioChunks.push(buf);
    session.audioBytes += buf.length;
  } catch { /* ignore a bad chunk */ }
}

// Renderer reports whether loopback capture actually started (and any error,
// e.g. permission denied), so the UI can show "audio: on / unavailable".
function setAudioState(st) {
  if (!session) return;
  if (st && typeof st === "object") {
    if (typeof st.capturing === "boolean") session.audioCapturing = st.capturing;
    if (st.mime) session.audioMime = String(st.mime);
    if (typeof st.seconds === "number") session.audioSeconds = Math.round(st.seconds);
    session.audioError = st.error ? String(st.error) : null;
  }
  broadcast();
}

async function stop(reason = "manual") {
  if (!session) return { ok: false, error: "No recall session running." };
  const s = session;
  // A timer and its distraction block both stop the recap; the second call has nothing to do.
  if (s.stopping) return { ok: true, summary: null };
  s.stopping = true;
  if (s.timer) clearInterval(s.timer);
  s.timer = null;
  // Signal the renderer recorder to stop and flush its last chunk BEFORE we
  // transcribe — status reports ending:true, the recorder reacts, its final
  // ondataavailable lands in audioChunks while the session still exists.
  if (s.audio && s.audioCapturing) {
    s.ending = true;
    broadcast();
    await sleep(1600);
  }
  if (s.light && !light.worth(s.startedAt)) {
    finish();
    return { ok: true, summary: null };
  }
  s.summarizing = true;
  broadcast();
  let summaryRow = null;
  try { summaryRow = await summarize(s, reason); }
  catch (e) { console.warn("[recall]", e.message); }
  finish();
  if (summaryRow) cloud.push(summaryRow.id); // fire-and-forget
  return { ok: true, summary: summaryRow };
}
function finish() {
  session = null;
  if (process.platform === "win32") ocr.stop();
  broadcast();
  cloud.live({ active: false, source: "desktop" });
}

// Concatenate buffered audio chunks → temp file → transcriber → text. The file
// is deleted immediately after; only the transcript is kept.
async function finalizeAudio(s) {
  let tmp = null;
  try {
    const buf = Buffer.concat(s.audioChunks);
    if (buf.length < 2000) return { transcript: "", error: "no audio captured" };
    const ext = String(s.audioMime || "").includes("ogg") ? "ogg" : "webm";
    tmp = path.join(os.tmpdir(), `${s.id}.${ext}`);
    fs.writeFileSync(tmp, buf);
    const r = await recallAudio.transcribe(tmp, s.audioMime);
    return {
      transcript: r.ok ? (r.text || "").trim() : "",
      model: r.ok ? r.model : null,
      seconds: r.seconds || s.audioSeconds || 0,
      error: r.ok ? null : r.error,
    };
  } catch (e) {
    return { transcript: "", error: e.message };
  } finally {
    if (tmp) { try { fs.unlinkSync(tmp); } catch {} }
  }
}

/** Pictures of older recaps are kept small, so they never add up to much. */
const BIG_DAYS = 30;
function shrinkOld(now = Date.now()) {
  const d = db._db();
  const rows = d.prepare("SELECT id, frames_json FROM recall_summaries WHERE started_at < ? AND length(frames_json) > 150000 LIMIT 5").all(new Date(now - BIG_DAYS * 86400e3).toISOString());
  for (const r of rows) {
    try { d.prepare("UPDATE recall_summaries SET frames_json = ? WHERE id = ?").run(JSON.stringify(pictures.pick(JSON.parse(r.frames_json), 4, pictures.SMALL)), r.id); }
    catch (e) { console.warn("[recall] pictures:", e.message); }
  }
}

async function summarize(s, reason) {
  const frames = s.light ? light.spread(s.frames) : s.frames.slice(-MAX_FRAMES_TO_MODEL);
  const endedAt = new Date().toISOString();
  const date = localDay(s.startedAt);
  const fmt = localClock;
  const known = logOf(s.startedAt, endedAt);
  const chapters = read.chapters(s.looks);
  // Nothing on screen and nothing in the log: no recap is better than an empty one.
  if (s.light && !frames.length && !chapters.length && !known?.apps.length) return null;
  const span = `${fmt(s.startedAt)}–${fmt(endedAt)}`;

  // Audio handling. Two paths, chosen by recall.audioToModel:
  //   transcript → always Whisper → text (works with any recap model)
  //   file       → hand the raw audio to the recap model when it hears natively
  //   auto       → send the file iff the recap will go to Gemini AND the format
  //                is one Gemini accepts; else transcribe locally.
  // Ollama vision/text models can't hear, so a local recap always needs text.
  let transcript = "";
  let transcribeModel = null;
  let audioSeconds = s.audioSeconds || 0;
  let audioNote = "";
  let audioForModel = null; // { b64, mime, seconds } sent inline to a native-audio model
  if (s.audio && s.audioChunks.length) {
    audioSeconds = s.audioSeconds || audioSeconds;
    const mode = (db.getSetting("recall.audioToModel") || "auto").toLowerCase();
    const modelMode = (db.getSetting("recall.model") || "auto").toLowerCase();
    const cloudPreferred = modelMode === "cloud" || ((modelMode === "auto") && !!s.deep);
    const wantFile =
      mode !== "transcript" &&
      recallModel.hasGeminiKey?.() &&
      (mode === "file" || cloudPreferred) &&
      geminiAudioOk(s.audioMime);
    if (wantFile) {
      try {
        const buf = Buffer.concat(s.audioChunks);
        if (buf.length >= 2000) {
          audioForModel = { b64: buf.toString("base64"), mime: s.audioMime, seconds: audioSeconds };
        }
      } catch { /* fall through to transcript */ }
    }
    if (!audioForModel) {
      const a = await finalizeAudio(s);
      transcript = a.transcript || "";
      transcribeModel = a.model || null;
      if (a.seconds) audioSeconds = a.seconds;
      if (!transcript) {
        audioNote = a.error
          ? `\n\n[Audio captured ~${audioSeconds}s but not transcribed: ${a.error}.]`
          : `\n\n[Audio captured ~${audioSeconds}s — no speech detected.]`;
      }
    }
  }

  const { text, model } = await write({ frames, chapters, known, transcript, audio: audioForModel, span, task: s.focusTask, deep: s.deep, canRead: s.canRead, light: s.light });
  const summaryText = text + audioNote;
  if (audioForModel) transcribeModel = `native:${model || "cloud"}`;
  // Whether the time went to the task is measured, never the model's opinion.
  const verdict = s.focusTask ? light.judge(known) : null;
  const onward = read.pickUp(chapters);
  const next = onward ? onward.name : null;
  const framesJson = JSON.stringify(pictures.pick(frames));
  ensureTable();
  const created = new Date().toISOString();
  const info = db._db().prepare(
    `INSERT INTO recall_summaries
       (date, started_at, ended_at, frame_count, model, summary, source, created_at,
        transcript, audio_seconds, transcribe_model, frames_json, focus_task, verdict, next_step, focus_block, chapters_json)
     VALUES (?, ?, ?, ?, ?, ?, 'desktop', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    date, s.startedAt, endedAt, frames.length, model, summaryText, created,
    transcript || null, audioSeconds, transcribeModel, framesJson, s.focusTask || null,
    verdict, next, s.block || null, JSON.stringify(light.kept(chapters)),
  );
  // The rest of the pictures and the sound are dropped here.
  try { shrinkOld(); } catch (e) { console.warn("[recall] pictures:", e.message); }
  const row = {
    id: info.lastInsertRowid,
    date, started_at: s.startedAt, ended_at: endedAt,
    frame_count: frames.length, model, summary: summaryText, reason,
    audio_seconds: audioSeconds, transcribe_model: transcribeModel,
    has_transcript: !!transcript,
    focus_task: s.focusTask || null,
    verdict, next_step: next,
  };
  if (s.focusTask) {
    emit("recall:review", row);
    try {
      notifier.fire?.({ title: `Recap: ${s.focusTask}`, body: summaryText.slice(0, 220), kind: "recall" });
    } catch {}
  }
  return row;
}

function status() {
  if (!session) return { active: false };
  return {
    active: true,
    id: session.id,
    startedAt: session.startedAt,
    endsAt: new Date(session.endsAt).toISOString(),
    intervalSeconds: session.intervalMs / 1000,
    framesKept: session.frames.length,
    summarizing: session.summarizing,
    ending: !!session.ending,
    remainingSeconds: Math.max(0, Math.round((session.endsAt - Date.now()) / 1000)),
    audio: !!session.audio,
    audioCapturing: !!session.audioCapturing,
    audioError: session.audioError || null,
    audioSeconds: session.audioSeconds || 0,
    audioBytes: session.audioBytes || 0,
    focusTask: session.focusTask || null,
    block: session.block || null,
  };
}

function recentSummaries(limit = 20) {
  ensureTable();
  return db._db().prepare(
    `SELECT * FROM recall_summaries ORDER BY started_at DESC LIMIT ?`,
  ).all(Math.max(1, Math.min(100, +limit || 20)));
}

// Delete one recap (local + cloud). The cloud key is the row's started_at
// (see toCloud), so delete there by that.
function deleteSummary(id) {
  ensureTable();
  const row = db._db().prepare("SELECT started_at FROM recall_summaries WHERE id = ?").get(id);
  const info = db._db().prepare("DELETE FROM recall_summaries WHERE id = ?").run(id);
  if (row?.started_at) cloud.remove(row.started_at);
  return { ok: true, deleted: info.changes };
}

function clearSummaries() {
  ensureTable();
  const info = db._db().prepare("DELETE FROM recall_summaries").run();
  cloud.remove(null); // clear all on cloud too
  return { ok: true, deleted: info.changes };
}

function liveState() {
  if (!session) return { active: false, source: "desktop" };
  return {
    active: true,
    started_at: session.startedAt,
    ends_at: new Date(session.endsAt).toISOString(),
    frames_kept: session.frames.length,
    audio: !!session.audio,
    task: session.focusTask || null, // shown in the phone's "recording" banner
    source: "desktop",
  };
}

module.exports = {
  init, start, stop, status, recentSummaries, pushAudio, setAudioState,
  extendSession, deleteSummary, clearSummaries,
};
