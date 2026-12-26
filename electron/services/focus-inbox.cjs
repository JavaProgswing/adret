// Focus sessions timed on the phone arrive through the cloud's /focus/sessions
// queue (or straight from the Wi-Fi hub) and are logged as focus-timer rows,
// so they count in Activity, the points system and its focus achievements.
const db = require("./db.cjs");
const routine = require("./routine.cjs");

const POLL_MS = 3 * 60_000;
let timer = null;

function localDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Upserts on (source, started_at), so a repeated delivery never doubles time.
function importSession(s) {
  const start = new Date(s.started_at);
  const end = new Date(s.ended_at);
  const minutes = Math.round(Number(s.minutes) || 0);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || minutes < 1) return false;
  db.upsertActivitySession({
    date: localDate(start),
    source: "timer",
    app: String(s.title || "Focus").slice(0, 200),
    window_title: "phone",
    category: "productive",
    started_at: start.toISOString(),
    ended_at: end.toISOString(),
    minutes,
    note: `Phone focus (${s.completed ? "completed" : "stopped"})`,
  });
  try { require("./points.cjs").invalidate(); } catch { /* points are optional */ }
  return true;
}

async function pull() {
  const cfg = routine.getConfig();
  const base = String(cfg.apiBase || "").trim().replace(/\/+$/, "");
  const token = String(cfg.deviceToken || "").trim();
  if (!base || !token) return { ok: false, imported: 0 };
  try {
    const headers = { Authorization: `Bearer ${token}` };
    const res = await fetch(base + "/focus/sessions", { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const items = await res.json();
    const done = [];
    for (const s of Array.isArray(items) ? items : []) {
      try { importSession(s); done.push(s.id); } catch (e) { console.warn("[focus-inbox] skipped:", e.message); }
    }
    if (done.length) {
      await fetch(base + "/focus/sessions/ack", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ ids: done }),
      });
    }
    return { ok: true, imported: done.length };
  } catch (e) {
    return { ok: false, error: e.message, imported: 0 };
  }
}

function start(onImported) {
  clearInterval(timer);
  const tick = () => pull().then((r) => { if (r.imported && onImported) onImported(r.imported); });
  tick();
  timer = setInterval(tick, POLL_MS);
}

module.exports = { pull, start, importSession };
