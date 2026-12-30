// Tasks as the phone sees them, and the edits it sends back. The phone stamps
// each edit with payload.edited_at, so a change made there is applied here once
// and an older copy never overwrites newer work.
const db = require("./db.cjs");

const APPLIED = "phone.tasks.applied";
const list = (v) => { if (Array.isArray(v)) return v; try { return JSON.parse(v || "[]") || []; } catch { return []; } };
const object = (v) => { if (v && typeof v === "object") return v; try { return JSON.parse(v || "null"); } catch { return null; } };

// Timed deadlines are stored in UTC here; the phone reads and writes wall-clock time.
const pad = (n) => String(n).padStart(2, "0");
function toPhone(v) {
  if (!v || !/[zZ]$|[+-]\d\d:\d\d$/.test(v)) return v || null;
  const d = new Date(v);
  return Number.isNaN(+d) ? v : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}
function fromPhone(v) {
  if (!v || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(v)) return v || null;
  const d = new Date(v);
  return Number.isNaN(+d) ? null : d.toISOString();
}

/** Local id → the id the phone made, for tasks that began there. One task keeps one id everywhere. */
function phoneIds() {
  const out = new Map();
  try {
    for (const { key, value } of db._db().prepare("SELECT key, value FROM settings WHERE key LIKE 'cloudtask.map.%'").all())
      if (!/^cloudtask\.map\.desktop-task-/.test(key)) out.set(Number(value), key.slice("cloudtask.map.".length));
  } catch { /* nothing was made on a phone yet */ }
  return out;
}

function shape(t, id) {
  return {
    id: id || `desktop-task-${t.id}`,
    title: t.title,
    status: t.completed ? "done" : "open",
    due_at: toPhone(t.deadline),
    source: id ? "mobile" : "desktop",
    payload: {
      priority: t.priority,
      category: t.category,
      course_code: t.course_code,
      recurrence: t.recurrence_rule || null,
      minutes: t.estimated_minutes || null,
      steps: list(t.steps),
      look: object(t.look),
      remind_minutes: t.remind_minutes ?? null,
      details: t.description || null,
      completed_at: t.completed ? t.completed_at || null : null,
    },
  };
}

const shapeAll = (rows) => { const ids = phoneIds(); return rows.map((t) => shape(t, ids.get(Number(t.id)))); };

// Only what the phone sent: an older app leaves out the newer fields.
function patchFrom(body) {
  const pl = body.payload || {}, patch = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(pl, key);
  if (String(body.title || "").trim()) patch.title = String(body.title).trim().slice(0, 300);
  if (body.due_at !== undefined) patch.deadline = fromPhone(body.due_at);
  if (has("priority") && pl.priority >= 1 && pl.priority <= 5) patch.priority = Math.round(pl.priority);
  if (has("category") && pl.category) patch.category = String(pl.category).slice(0, 40);
  if (has("recurrence")) patch.recurrence_rule = pl.recurrence || null;
  if (has("minutes")) patch.estimated_minutes = pl.minutes > 0 ? Math.min(1440, Math.round(pl.minutes)) : null;
  if (has("steps")) patch.steps = list(pl.steps);
  if (has("look")) patch.look = object(pl.look);
  if (has("details")) patch.description = pl.details ? String(pl.details).slice(0, 8000) : null;
  if (has("remind_minutes")) patch.remind_minutes = pl.remind_minutes;
  return patch;
}

function applied() { return object(db.getSetting(APPLIED)) || {}; }

function stamp(id, at) {
  const latest = Object.entries({ ...applied(), [id]: at }).sort((a, b) => Date.parse(b[1]) - Date.parse(a[1])).slice(0, 300);
  db.setSetting(APPLIED, JSON.stringify(Object.fromEntries(latest)));
}

/** A task finished on the phone before it was linked keeps the day it was finished. */
function finishedAt(id, t) {
  const at = Date.parse(t?.payload?.completed_at || "");
  if (t?.status === "done" && Number.isFinite(at) && at < Date.now()) db._db().prepare("UPDATE tasks SET completed_at = ? WHERE id = ? AND completed = 1").run(new Date(at).toISOString(), id);
}

/** Cloud rows the phone changed since the last look. Returns how many tasks changed. */
function adopt(rows) {
  const seen = applied();
  let changed = 0;
  for (const t of Array.isArray(rows) ? rows : []) {
    const at = t?.payload?.edited_at;
    if (!t?.id || !at || !Number.isFinite(Date.parse(at)) || Date.parse(at) <= Date.parse(seen[t.id] || 0)) continue;
    const m = /^desktop-task-(\d+)$/.exec(t.id);
    const id = m ? Number(m[1]) : Number(db.getSetting("cloudtask.map." + t.id) || 0);
    const local = id && db._db().prepare("SELECT id, completed FROM tasks WHERE id = ?").get(id);
    if (!local) continue;
    stamp(t.id, at);
    changed += 1;
    if (t.status === "deleted") { db.deleteTask(id); continue; }
    db.updateTask(id, patchFrom(t));
    if (t.status === "done" ? !local.completed : t.status === "open" && local.completed) db.toggleTask(id);
  }
  return changed;
}

/** Suggestions the phone can act on by itself: each change is a patch to a task it already has. */
function tips() {
  const KEYS = { deadline: "due_at", priority: "priority", estimated_minutes: "minutes", done: "done" };
  const ids = phoneIds(), idOf = (id) => ids.get(Number(id)) || `desktop-task-${id}`;
  return require("./suggest.cjs").list().map((s) => {
    const base = { id: s.id, title: s.title, detail: s.detail, tone: s.tone, tile: s.tile, action: s.action };
    if (s.edit) {
      const changes = s.edit.changes.map((c) => {
        const patch = {};
        for (const [from, to] of Object.entries(KEYS)) if (c.patch[from] !== undefined) patch[to] = to === "due_at" ? toPhone(c.patch[from]) : c.patch[from];
        return Object.keys(patch).length === Object.keys(c.patch).length ? { id: idOf(c.id), patch } : null;
      });
      return changes.every(Boolean) ? { ...base, label: s.edit.label, changes } : null;
    }
    if (s.start) return { ...base, start: { id: idOf(s.start.task_id), title: s.start.title, minutes: s.start.minutes } };
    if (s.guide) return { ...base, action: "Add steps", open: idOf(s.guide.task_id) };
    return null;
  }).filter(Boolean).slice(0, 3);
}

/** The id the phone knows a saved task by. */
const idFor = (id) => phoneIds().get(Number(id)) || `desktop-task-${id}`;

module.exports = { idFor, shape, shapeAll, patchFrom, adopt, stamp, tips, toPhone, finishedAt };
