// Journal voice notes as seekable, widely playable audio. MediaRecorder WebM
// has no duration or cue index, so players can't seek it. Each recording is
// re-encoded to mono MP3 with a Xing seek table (optionally with a gentle
// clean-up chain), its duration stored, and the untouched original kept.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const db = require("./db.cjs");

// Conservative on purpose: strong denoising erases whispered speech.
const CLEANUP = [
  "highpass=f=115",
  "lowpass=f=4900",
  "afftdn=nr=10:nf=-30",
  "dynaudnorm=f=250:g=15:m=12",
  "acompressor=threshold=-21dB:ratio=2.5:attack=12:release=220",
  "alimiter=limit=0.93",
].join(",");

function ffmpegPath() {
  const custom = db.getSetting("journal.ffmpegPath");
  if (custom && fs.existsSync(custom)) return custom;
  try {
    // Packaged builds unpack the binary next to app.asar.
    const p = require("ffmpeg-static").replace("app.asar", "app.asar.unpacked");
    if (fs.existsSync(p)) return p;
  } catch { /* not bundled */ }
  return "ffmpeg";
}

function run(args, timeoutMs = 10 * 60_000) {
  return new Promise((resolve) => {
    execFile(ffmpegPath(), args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, _stdout, stderr) => resolve({ ok: !err, stderr: String(stderr || ""), error: err }));
  });
}

// "Duration: 00:14:59.87" from ffmpeg's report on the output file.
async function durationOf(file) {
  const r = await run(["-hide_banner", "-i", file], 30_000);
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.stderr);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null;
}

const enhanceOn = () => db.getSetting("journal.audio.enhance") !== "0";

/** Encode one recording. Returns { data, mime, duration, enhanced } or throws. */
async function encode(bytes, mime, { enhance = enhanceOn() } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adret-voice-"));
  const ext = { "audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/mpeg": ".mp3", "audio/wav": ".wav" }[mime] || ".bin";
  const input = path.join(dir, "in" + ext);
  const output = path.join(dir, "out.mp3");
  try {
    fs.writeFileSync(input, bytes);
    const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-vn", "-ac", "1", "-ar", "44100"];
    if (enhance) args.push("-af", CLEANUP);
    args.push("-c:a", "libmp3lame", "-b:a", "96k", "-write_xing", "1", output);
    const r = await run(args);
    if (!r.ok || !fs.existsSync(output)) throw new Error(r.stderr.trim().split(/\r?\n/).pop() || "ffmpeg failed");
    return { data: fs.readFileSync(output), mime: "audio/mpeg", duration: await durationOf(output), enhanced: enhance };
  } finally {
    fs.rm(dir, { recursive: true, force: true }, () => {});
  }
}

// Replace an attachment's audio with the encoded version, keeping the original.
async function processAttachment(id, opts = {}) {
  const h = db._db();
  const item = h.prepare(`SELECT * FROM day_note_attachments WHERE id = ?`).get(id);
  if (!item || item.kind !== "audio" || item.recording_state !== "complete" || !item.data?.length) return false;
  const original = h.prepare(`SELECT mime, data FROM day_note_attachment_originals WHERE attachment_id = ?`).get(id);
  const source = original || { mime: item.mime, data: item.data };
  const out = await encode(source.data, source.mime, opts);
  h.transaction(() => {
    if (!original) {
      h.prepare(`INSERT INTO day_note_attachment_originals (attachment_id, name, mime, data) VALUES (?, ?, ?, ?)`)
        .run(id, item.name, item.mime, item.data);
    }
    h.prepare(`UPDATE day_note_attachments SET data = ?, mime = ?, size_bytes = ?, name = ?, duration_seconds = ?, audio_processed = ?
      WHERE id = ?`).run(out.data, out.mime, out.data.length, item.name.replace(/\.(webm|ogg|m4a|wav|mp3)$/i, "") + ".mp3",
      out.duration, out.enhanced ? 2 : 1, id);
  })();
  return true;
}

// One at a time, so a backlog of long recordings never pegs every core.
const queue = [];
let busy = false;
let onDone = null;
function enqueue(id) {
  if (!queue.includes(id)) queue.push(id);
  pump();
}
async function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const id = queue.shift();
  try {
    if (await processAttachment(id)) onDone?.(id);
  } catch (e) {
    console.warn("[journal-audio]", id, e.message);
    // Don't retry forever: mark as attempted so the backfill skips it.
    try { db._db().prepare(`UPDATE day_note_attachments SET audio_processed = -1 WHERE id = ?`).run(id); } catch {}
  } finally {
    busy = false;
    pump();
  }
}

// Every finished recording not yet converted (older WebM, phone M4A).
function backfill() {
  const rows = db._db().prepare(`SELECT id FROM day_note_attachments
    WHERE kind = 'audio' AND recording_state = 'complete' AND COALESCE(audio_processed, 0) = 0
    ORDER BY created_at`).all();
  rows.forEach((r) => enqueue(r.id));
  return rows.length;
}

function start(done) {
  onDone = done;
  // Let startup settle before encoding a backlog.
  setTimeout(() => { try { backfill(); } catch (e) { console.warn("[journal-audio] backfill:", e.message); } }, 90_000);
}

function original(id) {
  return db._db().prepare(`SELECT name, mime, data FROM day_note_attachment_originals WHERE attachment_id = ?`).get(id) || null;
}

module.exports = { encode, processAttachment, enqueue, backfill, start, original, CLEANUP, enhanceOn };
