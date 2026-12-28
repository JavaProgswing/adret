// ───────────────────────────────────────────────────────────────────────────
// obsidian-daily.cjs — Adret → Obsidian daily notes + weekly reviews.
//
// Uses the same vault as Notes (setting notes.vaultPath) and Obsidian's own
// daily-notes settings (.obsidian/daily-notes.json: folder, date format,
// template), so captures/focus/summaries land in the note Obsidian's
// "Open today's daily note" opens. Plain Markdown, no plugin.
//
//  - capture(text)            → "## Captured" in today's note
//  - logFocus(block)          → one line under "## Focus" when a timer ends
//  - writeDaySummary(iso)     → "### Day summary" (replaced, never duplicated)
//  - writeWeeklyReview(date)  → Reviews/YYYY-Www.md (generated sections refresh,
//                               your own sections are kept)
//
// Off until obsidian.daily.enabled = "1". The passcode journal is never written.
// Writes are serialised and atomic (temp file + rename); CRLF files stay CRLF;
// paths outside the vault are refused.
// ───────────────────────────────────────────────────────────────────────────
const fs = require("node:fs");
const path = require("node:path");
const db = require("./db.cjs");
const md = require("./obsidian/markdown.cjs");
const rv = require("./obsidian/review.cjs");

const DEFAULTS = {
  "obsidian.daily.enabled": "0",
  "obsidian.daily.logFocus": "1",       // productive timer blocks → ## Focus
  "obsidian.daily.logAllTimers": "0",   // also rest/leisure blocks
  "obsidian.daily.autoSummary": "1",    // day summary on journal close + back-fill
  "obsidian.daily.captureHeading": "## Captured",
  "obsidian.daily.focusHeading": "## Focus",
  "obsidian.daily.summaryHeading": "### Day summary",
  "obsidian.reviews.folder": "Reviews",
  "obsidian.reviews.weeklyReminder": "1", // Sunday evening: generate + notify
  "obsidian.reviews.aiReflection": "1",   // local Ollama writes "## Reflection"
  "obsidian.daily.aiNextStep": "1",       // local Ollama adds "- Tomorrow: ..." to the day summary
};

// ── local model (Ollama) ──────────────────────────────────────────────────
// Only numbers and task titles are sent - never the journal or window titles.
// Everything is best-effort with a time limit: if Ollama is off or slow, the
// note is written without the AI part.
let llm = null;
function setLlm(fn) { llm = fn; } // tests inject a fake
async function askLlm(system, user, timeoutMs) {
  const call = llm || (async ({ system: sys, user: u }) => {
    const ollama = require("./ollama.cjs");
    if (!(await ollama.ping())) return { ok: false, error: "Ollama is not running." };
    return ollama.chat({ system: ollama.buildSystem(sys), user: u, temperature: 0.3 });
  });
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ ok: false, error: "Ollama took too long." }), timeoutMs); });
  try {
    const r = await Promise.race([call({ system, user }), timeout]);
    return r && r.ok && String(r.content || "").trim() ? String(r.content).trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const WEEKLY_SYSTEM = "You write the reflection section of a college student's weekly review in Obsidian. " +
  "Use only the facts given. Write exactly 4 bullet points, each under 25 words: (1) one honest observation with a number, " +
  "(2) what worked and should be kept, (3) one thing to change, (4) one concrete, measurable goal for next week. " +
  "No headings, no preamble, no emojis.";

const NEXT_STEP_SYSTEM = "You suggest the first thing a college student should do tomorrow morning. " +
  "Answer in ONE sentence under 20 words that names one of the open tasks (prefer near deadlines). No preamble, no emojis.";

function nextStepFacts(s) {
  const t = s?.totals || {};
  const open = (s?.openTasks || []).slice(0, 6).map((x) => `${x.title}${x.deadline ? ` (due ${String(x.deadline).slice(0, 10)})` : ""}${x.priority ? ` p${x.priority}` : ""}`);
  const done = (s?.completedTasks || []).map((x) => x.title).slice(0, 8);
  return [
    `Today: focus ${Math.round(+t.productive || 0)} min, distraction ${Math.round(+t.distraction || 0)} min.`,
    done.length ? `Done today: ${done.join("; ")}.` : "Nothing completed today.",
    open.length ? `Open tasks: ${open.join("; ")}.` : "No open tasks.",
  ].join("\n");
}

function get(key) {
  const v = db.getSetting?.(key);
  return v === undefined || v === null || v === "" ? DEFAULTS[key] : String(v);
}
const on = (key) => get(key) === "1";

// Daily notes have their OWN vault setting (obsidian.vaultPath). Setting
// notes.vaultPath would also switch the Notes page backend to vault files and
// hide SQLite notes, so we never write it from here. If the user already put
// Notes on a vault, daily notes follow it.
function isDir(p) {
  try { return !!p && fs.existsSync(p) && fs.statSync(p).isDirectory(); } catch { return false; }
}
function vaultPath() {
  const own = db.getSetting?.("obsidian.vaultPath");
  if (isDir(own)) return own;
  const notesVault = db.getSetting?.("notes.vaultPath");
  return isDir(notesVault) ? notesVault : null;
}
function vaultSource() {
  if (isDir(db.getSetting?.("obsidian.vaultPath"))) return "daily";
  return isDir(db.getSetting?.("notes.vaultPath")) ? "notes" : null;
}
function setVault(p) {
  if (p && !isDir(p)) throw new Error("That folder does not exist.");
  db.setSetting("obsidian.vaultPath", p || "");
  return status();
}

/** The vault Obsidian itself last had open (for a one-click "use this vault"). */
function detectVault() {
  try {
    const cfg = path.join(process.env.APPDATA || "", "obsidian", "obsidian.json");
    if (!fs.existsSync(cfg)) return null;
    const vaults = Object.values(JSON.parse(fs.readFileSync(cfg, "utf8")).vaults || {})
      .filter((v) => v?.path && fs.existsSync(v.path))
      .sort((a, b) => (b.open ? 1 : 0) - (a.open ? 1 : 0) || (b.ts || 0) - (a.ts || 0));
    return vaults[0]?.path || null;
  } catch {
    return null;
  }
}

/** Obsidian daily-notes core plugin settings; defaults match Obsidian (root, YYYY-MM-DD). */
function dailyConfig(vault = vaultPath()) {
  const out = { folder: "", format: "YYYY-MM-DD", template: "" };
  if (!vault) return out;
  try {
    const p = path.join(vault, ".obsidian", "daily-notes.json");
    if (fs.existsSync(p)) {
      const j = JSON.parse(fs.readFileSync(p, "utf8"));
      out.folder = String(j.folder || "").replace(/^[\\/]+|[\\/]+$/g, "");
      if (j.format) out.format = String(j.format);
      out.template = String(j.template || "");
    }
  } catch { /* defaults */ }
  return out;
}

function ready() {
  return on("obsidian.daily.enabled") && !!vaultPath();
}

function notReadyReason() {
  if (!vaultPath()) return "No Obsidian vault chosen. Pick one below (Settings → Integrations → Obsidian).";
  if (!on("obsidian.daily.enabled")) return "Daily notes are off. Turn them on in Settings → Integrations → Obsidian.";
  return "";
}

const localDate = (iso) => {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d);
};
const isoOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

function dailyPath(date) {
  const c = dailyConfig();
  return md.dailyNotePath(date, c.folder, c.format);
}

function status() {
  const vault = vaultPath();
  const c = dailyConfig(vault);
  const settings = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, get(k)]));
  return {
    vault,
    vaultName: vault ? path.basename(vault) : null,
    vaultSource: vaultSource(),
    detected: vault ? null : detectVault(),
    enabled: on("obsidian.daily.enabled"),
    ready: ready(),
    reason: notReadyReason(),
    daily: { ...c, today: vault ? dailyPath(new Date()) : null },
    settings,
  };
}

function setSettings(patch = {}) {
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULTS)) continue; // only our keys
    db.setSetting(k, typeof v === "boolean" ? (v ? "1" : "0") : String(v));
  }
  return status();
}

// ── file edits ────────────────────────────────────────────────────────────
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

function readNote(rel) {
  const full = md.resolveInVault(vaultPath(), rel);
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null;
}

function writeAtomic(full, text) {
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.adret-tmp`;
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, full);
}

/** Initial text for a daily note that doesn't exist yet: Obsidian's template if one is set. */
function newDailyText(date, rel) {
  const c = dailyConfig();
  if (!c.template) return "";
  try {
    const tpl = md.resolveInVault(vaultPath(), c.template);
    if (fs.existsSync(tpl)) return md.applyTemplate(fs.readFileSync(tpl, "utf8"), date, path.basename(rel, ".md"));
  } catch { /* no template */ }
  return "";
}

function edit(rel, fn, { date = null } = {}) {
  return serial(() => {
    if (!vaultPath()) throw new Error(notReadyReason());
    const full = md.resolveInVault(vaultPath(), rel);
    const exists = fs.existsSync(full);
    const original = exists ? fs.readFileSync(full, "utf8") : date ? newDailyText(date, rel) : "";
    let updated = fn(require("../moved.cjs").headings(original));
    if (/\r\n/.test(original)) updated = updated.replace(/\r?\n/g, "\r\n");
    if (exists && updated === original) return rel;
    writeAtomic(full, updated);
    return rel;
  });
}

// ── public operations ─────────────────────────────────────────────────────

async function capture(text, { now = new Date(), asTask = false } = {}) {
  if (!ready()) throw new Error(notReadyReason());
  const lines = md.captureLines(text, now, asTask);
  if (!lines.length) throw new Error("Nothing to capture.");
  const rel = dailyPath(now);
  await edit(rel, (doc) => md.appendUnderHeading(doc, get("obsidian.daily.captureHeading"), lines), { date: now });
  return { ok: true, note: rel };
}

/** Called when a timer block finishes (main.cjs finishTimerToActivity). Fire-and-forget safe. */
async function logFocus({ title, kind, category, startedAt, endedAt, minutes, reason }) {
  if (!ready() || !on("obsidian.daily.logFocus") || !(minutes >= 1)) return null;
  if (category !== "productive" && !on("obsidian.daily.logAllTimers")) return null;
  const start = new Date(startedAt);
  const rel = dailyPath(start);
  const line = rv.focusLine({ title, kind, startedAt, endedAt, minutes, reason });
  await edit(rel, (doc) => md.appendUnderHeading(doc, get("obsidian.daily.focusHeading"), [line]), { date: start });
  return { ok: true, note: rel };
}

function hasData(s) {
  const t = s?.totals || {};
  return Object.values(t).some((v) => +v > 0) || (s?.completedTasks || []).length > 0;
}

async function writeDaySummary(iso = isoOf(new Date())) {
  if (!ready()) throw new Error(notReadyReason());
  const date = localDate(iso);
  const summary = db.daySummaryOn(iso);
  const weekRel = rv.weekNotePath(get("obsidian.reviews.folder"), date);
  const weekExists = !!readNote(weekRel);
  let aiLines = [];
  if (on("obsidian.daily.aiNextStep") && (summary?.openTasks || []).length) {
    const next = await askLlm(NEXT_STEP_SYSTEM, nextStepFacts(summary), 25_000);
    if (next) aiLines = [`- Tomorrow: ${next.split(/\r?\n/)[0].replace(/^[-*•]\s*/, "").trim()}`];
  }
  const lines = rv.daySummaryLines(summary, { weekLink: weekExists ? md.linkTarget(weekRel) : null, aiLines });
  const rel = dailyPath(date);
  const focusHeading = get("obsidian.daily.focusHeading");
  const summaryHeading = get("obsidian.daily.summaryHeading");
  await edit(rel, (doc) => {
    // Keep the summary inside the Focus section so the note reads top-down.
    let next = md.findSection(doc.replace(/\r\n/g, "\n").split("\n"), focusHeading)[0] < 0
      ? md.appendUnderHeading(doc, focusHeading, [])
      : doc;
    next = md.replaceSection(next, summaryHeading, lines);
    return next;
  }, { date });
  db.setSetting(`obsidian.summary.${iso}`, "1");
  return { ok: true, note: rel };
}

async function writeWeeklyReview(anyDay = new Date()) {
  if (!ready()) throw new Error(notReadyReason());
  const start = rv.weekStart(anyDay instanceof Date ? anyDay : localDate(anyDay));
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    let summary = null;
    if (date <= new Date()) {
      try {
        const s = db.daySummaryOn(isoOf(date));
        summary = hasData(s) ? s : null;
      } catch { summary = null; }
    }
    return { date, summary };
  });
  const link = (d) => md.linkTarget(dailyPath(d));
  const rel = rv.weekNotePath(get("obsidian.reviews.folder"), start);

  // Exact timer rows for the week (focus blocks per day are capped for the UI).
  let timerBlocks = null;
  try {
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    timerBlocks = (db.activitySessionsRange?.(isoOf(start), isoOf(end)) || []).filter((r) => r.source === "timer");
  } catch { timerBlocks = null; }

  let reflection = [];
  let aiNote = null;
  if (on("obsidian.reviews.aiReflection") && days.some((d) => d.summary)) {
    const text = await askLlm(WEEKLY_SYSTEM, rv.weeklyFactsForAi(days, { timerBlocks }), 90_000);
    reflection = rv.aiBullets(text, 4);
    if (!reflection.length) aiNote = "AI reflection skipped (Ollama not reachable). Run Weekly review again once it is running.";
  }

  const extras = { timerBlocks, reflection };
  await edit(rel, (doc) => {
    if (!doc.trim()) return rv.weeklyNote(days, link, extras);
    let next = doc;
    for (const [heading, body] of rv.weeklySections(days, link, extras)) next = md.replaceSection(next, heading, body);
    return next;
  });
  return { ok: true, note: rel, aiNote };
}

/** Summaries for recent days that were never closed (app off at night). */
async function backfillSummaries(daysBack = 3) {
  if (!ready() || !on("obsidian.daily.autoSummary")) return [];
  const done = [];
  for (let i = 1; i <= daysBack; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = isoOf(d);
    if (db.getSetting?.(`obsidian.summary.${iso}`) === "1") continue;
    try {
      if (!hasData(db.daySummaryOn(iso))) continue;
      await writeDaySummary(iso);
      done.push(iso);
    } catch (e) {
      console.warn("[obsidian] backfill failed for", iso, e.message);
    }
  }
  return done;
}

function uriFor(rel) {
  return md.openUri(vaultPath(), rel);
}

async function openToday() {
  if (!vaultPath()) throw new Error(notReadyReason());
  const now = new Date();
  const rel = dailyPath(now);
  if (!readNote(rel) && ready()) await edit(rel, (doc) => doc || `# ${md.formatMoment(now, "dddd D MMMM")}\n`, { date: now });
  return uriFor(rel);
}

module.exports = {
  DEFAULTS,
  vaultPath,
  setVault,
  detectVault,
  dailyConfig,
  dailyPath,
  ready,
  status,
  setSettings,
  capture,
  logFocus,
  writeDaySummary,
  writeWeeklyReview,
  backfillSummaries,
  openToday,
  uriFor,
  setLlm,
};
