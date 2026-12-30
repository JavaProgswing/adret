// Recaps on the linked phone: the text and small pictures go to the user's own sync server,
// unless "Show recaps on the phone" is off. Sound and full pictures never leave this PC.
const db = require("./db.cjs");
const routine = require("./routine.cjs");
const pictures = require("./recall-pictures.cjs");

/** Where to send, or null when nothing is linked or sharing is off. */
function target() {
  if (db.getSetting("recall.sync") === "0") return null;
  const cfg = routine.getConfig();
  const base = String(cfg.apiBase || "").trim().replace(/\/+$/, ""), token = String(cfg.deviceToken || "").trim();
  return base && token ? { base, token } : null;
}
async function send(method, path, body) {
  const to = target();
  if (!to) return { ok: false, error: "cloud-not-paired" };
  const res = await fetch(to.base + path, {
    method,
    headers: { Authorization: `Bearer ${to.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { ok: true };
}

function shape(row) {
  let frames = [];
  try { frames = pictures.pick(JSON.parse(row.frames_json || "[]"), 4, pictures.SMALL); } catch { /* the text is enough */ }
  return {
    id: row.started_at, // stable and unique for each recap
    date: row.date, started_at: row.started_at, ended_at: row.ended_at,
    frame_count: row.frame_count || 0, audio_seconds: row.audio_seconds || 0,
    model: row.model || null, transcribe_model: row.transcribe_model || null,
    summary: require("./recall-history.cjs").words(row.summary), transcript: row.transcript || null, frames,
    source: row.source || "desktop", created_at: row.created_at || null,
  };
}
async function put(rows) {
  if (!rows.length) return { ok: true, saved: 0 };
  try {
    const r = await send("POST", "/recall", { items: rows.map(shape) });
    if (!r.ok) return r;
    db.setSetting("recall.cloud.lastSyncAt", new Date().toISOString());
    db.setSetting("recall.cloud.lastError", "");
    return { ok: true, saved: rows.length };
  } catch (e) {
    db.setSetting("recall.cloud.lastError", e.message);
    return { ok: false, error: e.message };
  }
}
/** One finished or rewritten recap. */
async function push(id) {
  if (!target()) return;
  const row = db._db().prepare("SELECT * FROM recall_summaries WHERE id = ?").get(id);
  if (row) await put([row]);
}
/** The newest recaps again. Sending one twice changes nothing. */
const pushAll = (limit = 50) => put(db._db().prepare("SELECT * FROM recall_summaries ORDER BY started_at DESC LIMIT ?").all(Math.max(1, Math.min(200, +limit || 50))));
/** One recap by when it began, or all of them. */
const remove = (startedAt) => send("DELETE", startedAt ? `/recall/${encodeURIComponent(startedAt)}` : "/recall").catch(() => {});

let sentAt = 0;
/** "Recording now", for the phone. `every` keeps repeats apart. */
async function live(state, every = 0) {
  if (every && Date.now() - sentAt < every) return;
  if (every) sentAt = Date.now();
  await send("PUT", "/recall/live", state).catch(() => {});
}
module.exports = { push, pushAll, remove, live };
