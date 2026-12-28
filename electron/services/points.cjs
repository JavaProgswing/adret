// ───────────────────────────────────────────────────────────────────────────
// points.cjs — gathers the events the points system scores (points/score.cjs)
// from the existing tables. Nothing new is tracked except `self_solves`, a
// ledger of your own LeetCode/Codeforces solves, because the CP cache only
// keeps the latest ~20 submissions and solves would otherwise drop out.
// ───────────────────────────────────────────────────────────────────────────
const db = require("./db.cjs");
const score = require("./points/score.cjs");
const { blockReason } = require("./obsidian/review.cjs");

const WINDOW_DAYS = 365;
let cache = { at: 0, key: "", value: null };

function localIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
// ISO or SQLite "YYYY-MM-DD HH:MM:SS" (UTC) → local calendar date.
function dayOf(ts) {
  if (!ts) return null;
  const s = String(ts);
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) || s.includes("T") ? s : s.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? null : localIso(d);
}
function words(text) {
  return (String(text || "").trim().match(/\S+/g) || []).length;
}
function parseTags(v) {
  try { return Array.isArray(v) ? v : JSON.parse(v || "[]"); } catch { return []; }
}

function ensureLedger() {
  db._db().exec(`CREATE TABLE IF NOT EXISTS self_solves (
    platform TEXT NOT NULL,
    problem_id TEXT NOT NULL,
    title TEXT,
    rating INTEGER,
    solved_at TEXT NOT NULL,
    PRIMARY KEY (platform, problem_id)
  )`);
}

const ACCEPTED = /^(ac|accepted|ok)$/i;
/** Record accepted submissions from a cp.self.cache-shaped object. Keeps the earliest solve time. */
function recordSelfSolves(cacheObj) {
  if (!cacheObj) return 0;
  ensureLedger();
  const stmt = db._db().prepare(`INSERT INTO self_solves (platform, problem_id, title, rating, solved_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(platform, problem_id) DO UPDATE SET
      solved_at = MIN(solved_at, excluded.solved_at),
      title = COALESCE(excluded.title, title),
      rating = COALESCE(excluded.rating, rating)`);
  let n = 0;
  for (const platform of ["leetcode", "codeforces", "codechef"]) {
    const subs = cacheObj[platform]?.submissions;
    if (!Array.isArray(subs)) continue;
    for (const s of subs) {
      if (!s?.problem_id || !s.submitted_at || !ACCEPTED.test(String(s.verdict || ""))) continue;
      stmt.run(platform, String(s.problem_id), s.title || null, s.rating ?? null, s.submitted_at);
      n++;
    }
  }
  cache.at = 0;
  return n;
}

function collectEvents(sinceIso) {
  const h = db._db();
  const events = [];

  // Tasks and habits finished.
  for (const t of h.prepare(
    `SELECT id, title, priority, deadline, completed_at, kind, tags FROM tasks
      WHERE completed = 1 AND completed_at IS NOT NULL AND completed_at >= ?`,
  ).all(sinceIso)) {
    const date = dayOf(t.completed_at);
    if (!date) continue;
    const tags = parseTags(t.tags);
    const isFollowup = tags.includes("people") || /^follow up with /i.test(t.title || "");
    const onTime = !!t.deadline && new Date(t.completed_at) <= new Date(t.deadline);
    events.push({
      date, at: t.completed_at,
      kind: t.kind === "habit" ? "habit" : isFollowup ? "followup" : "task",
      label: t.title, priority: t.priority, onTime,
    });
  }
  // Habit ticks live in their own table (one per day); the task row is reused.
  try {
    for (const c of h.prepare(
      `SELECT hc.date, t.title FROM habit_completions hc JOIN tasks t ON t.id = hc.task_id WHERE hc.date >= ?`,
    ).all(sinceIso.slice(0, 10))) {
      if (!events.some((e) => e.kind === "habit" && e.date === c.date && e.label === c.title)) {
        events.push({ date: c.date, kind: "habit", label: c.title });
      }
    }
  } catch { /* no habit table on very old DBs */ }

  // Focus timers (productive category only).
  for (const s of h.prepare(
    `SELECT date, app, minutes, note, started_at, category FROM activity_sessions
      WHERE source = 'timer' AND date >= ? AND minutes > 0`,
  ).all(sinceIso.slice(0, 10))) {
    if (s.category !== "productive") continue;
    events.push({
      date: s.date, at: s.started_at, kind: "focus", label: s.app || "Focus",
      minutes: +s.minutes, completed: blockReason(s.note) === "completed",
    });
  }

  // Journal.
  for (const n of h.prepare(`SELECT date, body, updated_at FROM day_notes WHERE date >= ?`).all(sinceIso.slice(0, 10))) {
    events.push({ date: n.date, at: n.updated_at, kind: "journal", label: "Journal entry", words: words(n.body) });
  }

  // Notes (local store or Obsidian vault): one event per note per day it was touched.
  let notes = [];
  try { notes = require("./notes.cjs").list({ limit: 5000 }) || []; } catch { notes = []; }
  for (const n of notes) {
    const peer = /^peers(\/|$)/i.test(String(n.folder || ""));
    const days = new Set([dayOf(n.created_at), dayOf(n.updated_at)].filter(Boolean));
    for (const date of days) {
      if (date < sinceIso.slice(0, 10)) continue;
      events.push({ date, at: n.updated_at, kind: "note", label: n.title || "Note", peer });
    }
  }

  // Your own solves.
  try {
    const raw = db.getSetting("cp.self.cache");
    if (raw) recordSelfSolves(JSON.parse(raw));
  } catch { /* bad cache json */ }
  ensureLedger();
  for (const s of h.prepare(`SELECT platform, problem_id, title, rating, solved_at FROM self_solves WHERE solved_at >= ?`).all(sinceIso)) {
    const date = dayOf(s.solved_at);
    if (!date) continue;
    events.push({
      date, at: s.solved_at, kind: "solve",
      label: `${s.platform === "leetcode" ? "LeetCode" : s.platform === "codeforces" ? "Codeforces" : "CodeChef"}: ${s.title || s.problem_id}`,
      platform: s.platform, rating: s.rating,
    });
  }
  return events;
}

function settingsRules() {
  const goal = +db.getSetting("points.dailyGoal") || 80;
  return { goal };
}

/** Full summary for the Progress page. Cached for 30 s; any write bumps it via invalidate(). */
function summary({ days = 84, force = false } = {}) {
  const today = localIso(new Date());
  const key = `${today}:${days}`;
  if (!force && cache.value && cache.key === key && Date.now() - cache.at < 30_000) return cache.value;
  const since = new Date();
  since.setDate(since.getDate() - WINDOW_DAYS);
  since.setHours(0, 0, 0, 0);
  const events = collectEvents(since.toISOString());
  const out = { ...score.summarize(events, { today, days }), goal: settingsRules().goal };
  cache = { at: Date.now(), key, value: out };
  return out;
}

function invalidate() { cache.at = 0; }

/** What today is like, for the phone's picture. It has the tasks itself. */
function sceneFacts() {
  try { const { due, ...facts } = require("./scene-day.cjs").sceneDay(); return facts; } catch { return null; }
}

/** The slice of summary() the phone shows: level, today, streaks, badges, last 14 days. */
function snapshot() {
  const s = summary({ days: 14 });
  return {
    total: s.total,
    level: s.level,
    goal: s.goal,
    today: s.today,
    week: s.week,
    streaks: s.streaks,
    achievements: s.achievements,
    days: s.days.map((d) => ({ date: d.date, total: d.total })),
    scene: sceneFacts(),
    at: new Date().toISOString(),
  };
}

module.exports = { summary, snapshot, recordSelfSolves, invalidate, collectEvents, _dayOf: dayOf };
