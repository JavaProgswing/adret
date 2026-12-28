// Adret — roadmap import.
//
// Parses a self-contained roadmap-tracker HTML (the kind the user generates,
// containing a `const DAYS = [ ... ]` array) into Adret tasks. Deterministic —
// no AI. Each roadmap day becomes one kind:'task' "goal", tagged 'roadmap' and
// 'roadmap-day:<id>' so the rows are countable (for the folder lock) and
// dedupable (re-importing the same file won't duplicate days).

const fs = require("node:fs");
const db = require("./db.cjs");

// type → Adret category (free-text, but stay within the canonical UI set).
const TYPE_CATEGORY = { ml: "Deep work", web3: "Project", sec: "Deep work", proj: "Project" };
const TYPE_LABEL = { ml: "ML / Python", web3: "Web3", sec: "Security", proj: "Project" };
const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

// Pull a `const <name> = [ ... ]` array literal out of source by balancing
// brackets (string-aware). A regex can't do this safely because each day
// object embeds nested `tasks:[...]` / `resources:[...]` arrays.
function extractArrayLiteral(src, varName) {
  const start = src.indexOf("const " + varName);
  if (start < 0) return null;
  const open = src.indexOf("[", start);
  if (open < 0) return null;
  let depth = 0, inStr = false, q = "", esc = false;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === q) inStr = false;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { inStr = true; q = c; continue; }
    if (c === "[") depth++;
    else if (c === "]") { depth--; if (depth === 0) return src.slice(open, i + 1); }
  }
  return null;
}

// Evaluate the extracted literal in an isolated function scope. The literal is
// pure data (object/array/string literals) generated locally by the user, so
// Function-eval is acceptable and far more robust than hand-parsing 28 nested
// objects with regex.
function parseDays(html) {
  const lit = extractArrayLiteral(html, "DAYS");
  if (!lit) return [];
  let arr;
  try {
    // eslint-disable-next-line no-new-func
    arr = Function('"use strict";return (' + lit + ");")();
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  return arr.filter((d) => d && d.id != null && d.title);
}

// "Jun 21" → ISO datetime anchored to 17:00 local (mirrors the brain-dump
// deadline convention so date()-based queries behave consistently).
function dayToDeadline(dateStr, year) {
  if (!dateStr) return null;
  const m = String(dateStr).trim().match(/^([A-Za-z]{3,})\.?\s+(\d{1,2})$/);
  if (!m) return null;
  const mon = MONTHS[m[1].slice(0, 3).toLowerCase()];
  if (mon == null) return null;
  const day = parseInt(m[2], 10);
  return new Date(year, mon, day, 17, 0, 0, 0).toISOString();
}

function dayToTask(day, year) {
  const steps = Array.isArray(day.tasks) ? day.tasks : [];
  const res = Array.isArray(day.resources) ? day.resources : [];
  const checklist = steps.map((s) => `- [ ] ${s}`).join("\n");
  const resLines = res.length
    ? "\n\nResources:\n" + res.map((r) => `- ${r.t}: ${r.u}`).join("\n")
    : "";
  const label = TYPE_LABEL[day.type] || day.type || "Goal";
  const description = `Week ${day.week} · ${label}\n\n${checklist}${resLines}`.trim();
  return {
    title: `Day ${day.id}: ${day.title}`,
    description,
    kind: "task",
    category: TYPE_CATEGORY[day.type] || "Deep work",
    priority: 3,
    deadline: dayToDeadline(day.date, year),
    estimated_minutes: 90,
    tags: ["roadmap", `roadmap-day:${day.id}`, `roadmap-week:${day.week}`, `roadmap-type:${day.type}`],
    links: res.map((r) => r.u).filter(Boolean),
    source: "roadmap-import",
  };
}

// Day ids already imported (so re-importing is idempotent).
function existingDayIds() {
  const ids = new Set();
  for (const t of db.listTasks({ kind: "all" })) {
    const tags = Array.isArray(t.tags) ? t.tags : [];
    for (const tag of tags) {
      const mm = /^roadmap-day:(\d+)$/.exec(tag);
      if (mm) ids.add(parseInt(mm[1], 10));
    }
  }
  return ids;
}

function importFromFile(filePath, opts = {}) {
  if (!filePath) return { ok: false, error: "No file chosen." };
  let html;
  try {
    html = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    return { ok: false, error: "Cannot read file: " + e.message };
  }
  const days = parseDays(html);
  if (!days.length) {
    return { ok: false, error: "No roadmap goals found in that file (expected a 'DAYS' list)." };
  }
  const year = opts.year || new Date().getFullYear();
  const have = existingDayIds();
  let added = 0, skipped = 0;
  for (const day of days) {
    if (have.has(day.id)) { skipped++; continue; }
    try { db.createTask(dayToTask(day, year)); added++; }
    catch { skipped++; }
  }
  return { ok: true, added, skipped, total: days.length, ...stats() };
}

// Roadmap progress = imported tasks tagged 'roadmap'. Used by the folder lock.
function stats() {
  const rt = db.listTasks({ kind: "all" }).filter(
    (t) => Array.isArray(t.tags) && t.tags.includes("roadmap"),
  );
  return { roadmapTotal: rt.length, roadmapDone: rt.filter((t) => t.completed).length };
}

module.exports = { parseDays, importFromFile, stats, extractArrayLiteral };
