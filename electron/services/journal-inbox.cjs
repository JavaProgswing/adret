// Phone journal entries arrive through the cloud's /journal/inbox: a transit
// queue the desktop drains into its local journal (a stamped moment, plus the
// voice note as an attachment), then acks so the cloud copy is deleted.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const db = require("./db.cjs");
const { stampLine } = require("./journal-stamps.cjs");
const routine = require("./routine.cjs");
const journalMedia = require("./journal-media.cjs");

const MOODS = { 1: "Rough", 2: "Low", 3: "Okay", 4: "Good", 5: "Great" };
const SEEN_KEY = "journal.inbox.seen"; // ids already imported, in case an ack was lost
const POLL_MS = 3 * 60_000;
let timer = null;
let running = false;

function creds() {
  const cfg = routine.getConfig();
  const base = String(cfg.apiBase || "").trim().replace(/\/+$/, "");
  const token = String(cfg.deviceToken || "").trim();
  return base && token ? { base, token } : null;
}

async function call(c, method, path, body) {
  const res = await fetch(c.base + path, {
    method,
    headers: { Authorization: `Bearer ${c.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
  return data;
}

function duration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function importEntry(item) {
  const at = new Date(item.created_at);
  const when = Number.isNaN(at.getTime()) ? new Date() : at;
  const label = ["Phone", MOODS[item.mood] && `mood: ${MOODS[item.mood]}`].filter(Boolean).join(" · ");
  const lines = [String(item.text || "").trim()];
  if (item.audio_b64) {
    const hh = String(when.getHours()).padStart(2, "0");
    const mm = String(when.getMinutes()).padStart(2, "0");
    const media = journalMedia.add(item.date, {
      name: `Phone voice note ${hh}-${mm}.m4a`,
      mime: item.audio_mime || "audio/mp4",
      kind: "audio",
      bytes: Buffer.from(item.audio_b64, "base64"),
      createdAt: when,
    });
    try { require("./journal-audio.cjs").enqueue(media.id); } catch { /* converted later by the backfill */ }
    lines.push(`🎙 Voice note (${duration(item.audio_seconds)}) attached`);
  }
  const text = lines.filter(Boolean).join("\n\n");
  db.appendDayNoteMoment(item.date, text, { label, now: when });
  if (item.audio_b64) transcribeLater(item, `${stampLine(when, label)}\n${text}`);
}

// Whisper can take minutes, so the transcript is filled in after the import:
// the entry's "Voice note … attached" line becomes the spoken text. Skipped
// quietly when no transcriber is installed.
function transcribeLater(item, block) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adret-phone-voice-"));
  const file = path.join(dir, "voice.m4a");
  fs.writeFileSync(file, Buffer.from(item.audio_b64, "base64"));
  require("./recall-audio.cjs").transcribe(file, "audio/mp4")
    .then((r) => {
      const spoken = r?.ok ? String(r.text || "").replace(/\s+/g, " ").trim() : "";
      const note = db.getDayNote(item.date);
      const body = String(note?.body || "");
      if (!spoken || !body.includes(block)) return;
      const filled = block.replace(/ attached$/, `\n> ${spoken}`);
      db.upsertDayNote({ date: item.date, body: body.replace(block, filled), isPrivate: note.private !== 0 });
    })
    .catch(() => {})
    .finally(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
}

// Import one entry unless it was imported before. Used by the cloud pull and by
// the Wi-Fi hub, which receives entries straight from the phone.
function importOnce(item) {
  const seen = new Set(JSON.parse(db.getSetting(SEEN_KEY) || "[]"));
  if (seen.has(item.id)) return false;
  importEntry(item);
  seen.add(item.id);
  db.setSetting(SEEN_KEY, JSON.stringify([...seen].slice(-500)));
  return true;
}

async function pull() {
  const c = creds();
  if (!c || running) return { ok: false, imported: 0 };
  running = true;
  try {
    const seen = new Set(JSON.parse(db.getSetting(SEEN_KEY) || "[]"));
    const items = await call(c, "GET", "/journal/inbox?limit=20");
    const done = [];
    for (const item of Array.isArray(items) ? items : []) {
      try {
        if (!seen.has(item.id)) importEntry(item);
        seen.add(item.id);
        done.push(item.id);
      } catch (e) {
        console.warn("[journal-inbox] skipped entry:", e.message);
      }
    }
    db.setSetting(SEEN_KEY, JSON.stringify([...seen].slice(-500)));
    if (done.length) await call(c, "POST", "/journal/inbox/ack", { ids: done });
    return { ok: true, imported: done.length };
  } catch (e) {
    return { ok: false, error: e.message, imported: 0 };
  } finally {
    running = false;
  }
}

function start(onImported) {
  clearInterval(timer);
  const tick = () => pull().then((r) => { if (r.imported && onImported) onImported(r.imported); });
  tick();
  timer = setInterval(tick, POLL_MS);
}

module.exports = { pull, start, importOnce };
