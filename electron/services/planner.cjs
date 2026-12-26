// ───────────────────────────────────────────────────────────────────────────
// planner.cjs — the Apex planner agent (the "think + act" organ).
//
// Two jobs:
//   (a) proposeDay()  — a morning time-blocked plan from tasks + timetable +
//       the activity energy-curve. On-device (ollama.planDay), then offline rules;
//       Gemini only when the user picks Cloud in Settings.
//       TEXT-ONLY to cloud (task/schedule), never screenshots.
//   (b) decide()      — the always-on live loop's brain: given a compact live
//       snapshot, ask the LLM whether to intervene, then apply hard guardrails
//       (confidence threshold, throttle, reversible actions only) before the
//       orchestrator in main.cjs emits/auto-arms anything.
//
// This module holds NO Electron window refs and arms nothing itself — it only
// decides. main.cjs owns the loop cadence and the act/undo side-effects, so the
// agent stays testable and the "act" surface stays auditable in one place.
// ───────────────────────────────────────────────────────────────────────────
const { safeStorage } = require("electron");
const db = require("./db.cjs");
const ollama = require("./ollama.cjs");
const gemini = require("./gemini.cjs");
const timetable = require("./timetable.cjs");
const routine = require("./routine.cjs");
const activityTracker = require("./activityTracker.cjs");
const { quickPlan } = require("./quickPlan.cjs");

function setting(k, dflt = null) {
  try { const v = db.getSetting(k); return v == null ? dflt : v; } catch { return dflt; }
}
function numSetting(k, dflt) { const v = +setting(k, dflt); return Number.isFinite(v) ? v : dflt; }

// Reuse the SAME encrypted Gemini key Recall stores (one key, both features).
function geminiKey() {
  const enc = setting("recall.geminiKeyEnc");
  if (!enc) return null;
  try { return safeStorage.decryptString(Buffer.from(enc, "base64")); } catch { return null; }
}
function hasGeminiKey() { return !!setting("recall.geminiKeyEnc"); }
function geminiModel() { return setting("recall.geminiModel") || "gemini-2.5-flash-lite"; }

function isoDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function hhmm(d = new Date()) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// ── (a) morning plan ─────────────────────────────────────────────────────────

// Gather the full day context the planner reasons over. All reads are existing
// db/service helpers (see the plan): no new queries beyond focusByHour.
function buildDayContext() {
  const date = isoDate();
  let tasks = [];
  try { tasks = db.tasksForToday() || []; } catch {}
  let upcoming = [];
  try { upcoming = db.tasksUpcoming(7) || []; } catch {}
  // Merge today + near-future (deadline within 7d) so CT/exam prep surfaces.
  const seen = new Set(tasks.map((t) => t.id));
  for (const t of upcoming) if (!seen.has(t.id)) { tasks.push(t); seen.add(t.id); }

  let tt = { dayOrder: null, classes: [] };
  try { tt = timetable.today() || tt; } catch {}

  let checkin = null;
  try { checkin = (db.lastCheckins(1) || [])[0] || null; } catch {}

  let activeTimer = null;
  try { activeTimer = db.getActiveTimer?.() || null; } catch {}

  let recentTimerSessions = [];
  try { recentTimerSessions = db.focusBlocksOn?.(date, 8) || []; } catch {}

  let cfg = {};
  try { cfg = routine.getConfig?.() || {}; } catch {}

  let energyCurve = [];
  try { energyCurve = db.focusByHour(date, { days: 7 }) || []; } catch {}

  // What the user is doing right NOW (so the plan continues from reality).
  let currentActivity = null;
  try {
    const st = activityTracker.status?.() || {};
    if (st.idle) currentActivity = "idle / away from keyboard";
    else if (st.current?.app) currentActivity = `${st.current.app} (${st.current.category || "neutral"}), ${st.current.minutes || 0}m so far`;
  } catch {}

  // Derive an energy cap (deep-work minutes) from self-reported energy, else
  // from the real focus curve's best hour. Keeps the planner honest to data.
  let energyCap = 90;
  if (checkin && Number.isFinite(+checkin.energy)) {
    energyCap = +checkin.energy <= 4 ? 60 : +checkin.energy >= 8 ? 110 : 90;
  }

  return {
    date, tasks, classes: tt.classes || [], dayOrder: tt.dayOrder,
    checkin, activeTimer, recentTimerSessions, routineConfig: cfg,
    energyCurve, energyCap, currentActivity,
  };
}

// Guarantee the plan starts from NOW regardless of model quality: drop blocks
// that already finished, and if the first remaining block starts in the past,
// shift the whole chain forward so it begins at the next 5-min mark. This is
// the belt-and-braces that makes the plan time-aware even when a weak local
// model ignores the "start at NOW" instruction.
function reanchorPlan(plan) {
  if (!Array.isArray(plan) || !plan.length) return plan || [];
  const now = new Date();
  const nowM = now.getHours() * 60 + now.getMinutes();
  const toMin = (s) => { const [h, m] = String(s || "").split(":").map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
  const fmt = (m) => `${String(Math.floor((m % 1440) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  const all = plan
    .map((b) => ({ ...b, _start: toMin(b.start), _dur: Math.max(5, +b.duration || 25) }))
    .filter((b) => b._start != null)
    .sort((a, b) => a._start - b._start);
  if (!all.length) return [];

  const survivors = all.filter((b) => b._start + b._dur > nowM);
  let blocks;
  if (survivors.length) {
    // Normal case: keep blocks that haven't finished; if the first still
    // starts in the past, nudge the survivors forward to begin at now.
    blocks = survivors;
    if (blocks[0]._start < nowM) {
      const shift = Math.ceil(nowM / 5) * 5 - blocks[0]._start;
      blocks = blocks.map((b) => ({ ...b, _start: b._start + shift }));
    }
  } else {
    // The model planned an entirely past day (e.g. morning-only). Don't throw
    // it away — slide the whole chain forward to start now, preserving gaps.
    const shift = Math.ceil(nowM / 5) * 5 - all[0]._start;
    blocks = all.map((b) => ({ ...b, _start: b._start + shift }));
  }
  return blocks.map((b) => {
    const { _start, _dur, ...rest } = b;
    return { ...rest, start: fmt(_start), duration: _dur };
  });
}

// Compact TEXT prompt for the Gemini fallback — mirrors ollama.planDay's JSON
// contract. Only task/schedule text is sent (no activity screenshots).
function cloudPlanPrompt(ctx) {
  const classLines = (ctx.classes || [])
    .map((c) => `${c.start_time}-${c.end_time} ${c.subject}${c.room ? " (" + c.room + ")" : ""}`)
    .join("; ");
  const taskLines = (ctx.tasks || []).slice(0, 25).map((t) =>
    `#${t.id} ${t.title} [p${t.priority || 3}${t.deadline ? ", due " + t.deadline : ""}${t.estimated_minutes ? ", ~" + t.estimated_minutes + "m" : ""}]`).join("\n");
  const peak = (ctx.energyCurve || []).filter((h) => h.hour >= 6 && h.hour <= 23)
    .sort((a, b) => b.focus - a.focus).slice(0, 3).map((h) => `${h.hour}:00`).join(", ");
  return `You are Apex, a calm, precise day planner. It is ${hhmm()} on ${ctx.date}.
The plan MUST start at ${hhmm()} — never schedule anything earlier.
Right now the user is: ${ctx.currentActivity || "idle / unknown"}.
Classes today (keep deep work out of these): ${classLines || "(none)"}
Your historical focus peaks: ${peak || "unknown"}.
Energy cap per deep block: ${ctx.energyCap}m. ${ctx.checkin ? "Check-in: " + JSON.stringify(ctx.checkin) : ""}
Tasks:\n${taskLines || "(none)"}

Make a realistic time-blocked plan for the REST of today (skip past hours).
Never schedule deep work during a class. Include one 20-30m leisure slot and a
10m break after every 90m. Leave 20% slack. CT/exam syllabus outranks other
work until its date.
Return ONLY JSON: {"summary":"one sentence","plan":[{"taskId":<id|null>,"title":"...","start":"HH:MM","duration":<min>,"reason":"..."}],"skip":[{"taskId":<id>,"reason":"..."}]}`;
}

function safeParse(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch {}
  const m = String(text).match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  return null;
}

// The user's "how to plan my day" preferences (Today → Your day → ⚙).
function dayPrefs() {
  return {
    source: setting("planner.daySource", "auto"), // auto (AI when reachable) | offline
    dayEnd: /^\d{1,2}:\d{2}$/.test(setting("planner.dayEnd", "")) ? setting("planner.dayEnd") : "23:00",
    maxWorkMin: numSetting("planner.maxWorkMin", 360),
    blockMin: numSetting("planner.blockMin", 0),
    breaks: setting("planner.breaks", "1") !== "0",
  };
}

// AI plans get the same limits the offline planner honours: nothing after the
// day's end, no more than the focus budget.
function trimToPrefs(plan, prefs) {
  if (!Array.isArray(plan)) return plan;
  const toMin = (s) => { const [h, m] = String(s || "").split(":").map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
  const end = toMin(prefs.dayEnd) ?? 1380;
  let used = 0;
  return plan.filter((b) => {
    const s = toMin(b.start);
    if (s != null && s >= end) return false;
    if (!prefs.breaks && /(break|walk)/i.test(b.title || "") && b.taskId == null) return false;
    used += +b.duration || 0;
    return used <= prefs.maxWorkMin + 30;
  });
}

// On-device model, then offline rules. Gemini only when 'cloud' is chosen, so a
// local failure never spends its quota. model: 'auto'|'local'|'cloud'.
async function proposeDay({ model } = {}) {
  const route = model || setting("planner.model", "auto");
  const ctx = buildDayContext();
  const prefs = dayPrefs();
  if (prefs.source === "offline") return offline(null);
  const base = {
    tasks: ctx.tasks, checkin: ctx.checkin, energyCap: ctx.energyCap,
    dayOrder: ctx.dayOrder, classes: ctx.classes, activeTimer: ctx.activeTimer,
    recentTimerSessions: ctx.recentTimerSessions, energyCurve: ctx.energyCurve,
    currentActivity: ctx.currentActivity, nowIso: new Date().toISOString(),
  };
  // Every return path runs the plan through reanchorPlan so it always starts
  // at "now" and never shows past slots.
  const finish = (r) => (r && r.plan ? { ...r, plan: trimToPrefs(reanchorPlan(r.plan), prefs) } : r);

  async function cloud() {
    const key = geminiKey();
    if (!key) return { ok: false, error: "no Gemini key" };
    const r = await gemini.generate({
      apiKey: key, model: geminiModel(), prompt: cloudPlanPrompt(ctx), temperature: 0.4,
    });
    if (!r.ok) return r;
    const parsed = safeParse(r.content);
    return parsed ? { ok: true, ...parsed, model: r.model, via: "cloud" }
      : { ok: false, error: "cloud plan parse failed" };
  }
  async function local() {
    const r = await ollama.planDay({ ...base, onDevice: true, signal: AbortSignal.timeout(180_000) });
    if (r && r.ok === false) return r;
    return r && r.plan ? { ok: true, ...r, via: "local" }
      : { ok: false, error: "local plan unavailable" };
  }

  if (route === "cloud" && hasGeminiKey()) {
    const c = await cloud();
    if (c.ok) return finish({ ...c, energyCurve: ctx.energyCurve });
    const l = await local();
    if (l.ok) return finish({ ...l, energyCurve: ctx.energyCurve });
    return offline(l.error);
  }
  const l = await local();
  if (l.ok) return finish({ ...l, energyCurve: ctx.energyCurve });
  return offline(l.error);

  // No model reachable: a rule-based plan beats a dead button.
  function offline(why) {
    const r = quickPlan(ctx, prefs);
    return { ...r, aiError: why || null, energyCurve: ctx.energyCurve };
  }
}

// ── (b) live interventions ───────────────────────────────────────────────────

let _state = {
  lastProposalAt: 0,      // ms — throttle window
  lastProposalId: null,
};

// Minutes until the nearest incomplete deadline, + that task.
function nearestDeadline(tasks) {
  const now = Date.now();
  let best = null;
  for (const t of tasks || []) {
    if (t.completed || !t.deadline) continue;
    const dl = new Date(t.deadline).getTime();
    if (!Number.isFinite(dl) || dl < now) continue;
    const mins = Math.round((dl - now) / 60000);
    if (!best || mins < best.minutes) best = { minutes: mins, title: t.title, id: t.id };
  }
  return best;
}

// The accepted plan block that covers "now" (from the persisted morning plan).
function currentPlanBlock() {
  try {
    const raw = setting("apex.plan.today");
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (saved.date !== isoDate() || !Array.isArray(saved.plan)) return null;
    const nowM = new Date().getHours() * 60 + new Date().getMinutes();
    for (const b of saved.plan) {
      const [h, m] = String(b.start || "").split(":").map(Number);
      if (!Number.isFinite(h)) continue;
      const s = h * 60 + (m || 0), e = s + (+b.duration || 0);
      if (nowM >= s && nowM < e) return { title: b.title, reason: b.reason };
    }
  } catch {}
  return null;
}

// Build the compact live snapshot the guardian reasons over.
function buildLiveSnapshot() {
  let status = {};
  try { status = activityTracker.status() || {}; } catch {}
  const cur = status.current || null;
  let tasks = [];
  try { tasks = db.tasksForToday() || []; } catch {}
  let activeZen = null, activeTimer = null;
  try { activeZen = db.activeZenSession?.() || null; } catch {}
  try { activeTimer = db.getActiveTimer?.() || null; } catch {}
  return {
    now: hhmm(),
    foreground: cur ? { app: cur.app, category: cur.category, minutes: cur.minutes } : null,
    idle: !!status.idle,
    idleSeconds: status.idleSeconds || 0,
    focusActive: !!(activeZen || activeTimer),
    activeFocusTitle: activeZen?.title || activeTimer?.title || null,
    nearestDeadline: nearestDeadline(tasks),
    planBlockNow: currentPlanBlock(),
    openTaskCount: tasks.filter((t) => !t.completed).length,
  };
}

// The guarded decision. Returns a normalized proposal or null (stay silent).
// Applies: enabled gate, throttle, confidence threshold, reversible-only.
async function decide() {
  if(require('./workspace-schedule.cjs').breaksOn(isoDate()).some(b=>b.scope==='all'))return null;
  if (setting("planner.enabled", "1") === "0") return null;

  const snap = buildLiveSnapshot();
  // Cheap pre-filters — never bother the LLM when there's obviously nothing:
  // already focused, idle, or not on a distraction with any open work.
  if (snap.focusActive) return null;
  if (snap.idle) return null;
  if (!snap.foreground || snap.foreground.category !== "distraction") return null;
  if (snap.openTaskCount === 0) return null;

  const gapMin = numSetting("planner.minGapMin", 25);
  if (Date.now() - _state.lastProposalAt < gapMin * 60000) return null;

  let r;
  try { r = await ollama.decideIntervention({ snapshot: snap }); } catch (e) { return null; }
  if (!r || !r.ok || !r.decision) return null;
  const d = r.decision;
  if (!d.intervene) return null;

  const confidence = Math.max(0, Math.min(1, +d.confidence || 0));
  const action = d.action || { type: "none" };
  // Only reversible actions may ever auto-fire.
  const reversible = action.type === "zen" || action.type === "timer";
  const autoThreshold = numSetting("planner.autoThreshold", 0.8);
  const autoAct = setting("planner.autoAct", "0") === "1";
  const canAuto = autoAct && d.severity === "act" && reversible &&
    confidence >= autoThreshold;

  _state.lastProposalAt = Date.now();
  const id = `plan-${Date.now()}`;
  _state.lastProposalId = id;
  return {
    id,
    message: String(d.message || "Want to refocus?").slice(0, 240),
    severity: d.severity === "act" ? "act" : "nudge",
    confidence,
    action: reversible
      ? { type: action.type, minutes: Math.max(5, Math.min(120, +action.minutes || 25)),
          title: String(action.title || snap.nearestDeadline?.title || "Focus").slice(0, 120) }
      : { type: "none" },
    autoEligible: canAuto,
    snapshot: snap,
    via: r.model,
  };
}

function status() {
  return {
    enabled: setting("planner.enabled", "1") !== "0",
    model: setting("planner.model", "auto"),
    autoAct: setting("planner.autoAct", "0") === "1",
    autoThreshold: numSetting("planner.autoThreshold", 0.8),
    minGapMin: numSetting("planner.minGapMin", 25),
    hasCloud: hasGeminiKey(),
    lastProposalAt: _state.lastProposalAt || null,
  };
}

// Called on accept/decline so the throttle reflects real user response (a
// decline should still hold the gap so we don't nag).
function noteResponse() { _state.lastProposalAt = Date.now(); }

module.exports = {
  buildDayContext, proposeDay, dayPrefs, buildLiveSnapshot, decide, status, noteResponse,
  hasGeminiKey, geminiKey, geminiModel,
};
