// ───────────────────────────────────────────────────────────────────────────
// quickPlan.cjs — the no-AI day planner (pure, no Electron/db imports).
//
// "Plan my day" used to be a dead button whenever Ollama was off and there was
// no Gemini key. This builds a sensible plan from the same context instead:
//   - most urgent first: overdue, due today, due soon, then by priority (1=high)
//   - blocks sized from estimated_minutes (default 45), capped at the energy cap
//     and split into parts when longer
//   - never overlaps today's classes or the running timer
//   - a 10-minute break after ~90 minutes of work, 20% slack left at the end
// Output matches ollama.planDay: { summary, plan: [{taskId,title,start,duration,reason}], skip }.
// ───────────────────────────────────────────────────────────────────────────

const DEFAULT_TASK_MIN = 45;
const BREAK_AFTER_MIN = 90;
const BREAK_MIN = 10;

function toMin(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ""));
  return m ? +m[1] * 60 + +m[2] : null;
}
function fmt(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Sort key: lower = sooner. Pure so it can be tested on its own. */
function urgency(task, now = new Date()) {
  const pri = Number.isFinite(+task.priority) ? +task.priority : 3;
  if (!task.deadline) return 10_000 + pri * 100;
  const dl = new Date(task.deadline);
  if (Number.isNaN(dl.getTime())) return 10_000 + pri * 100;
  const hours = (dl.getTime() - now.getTime()) / 3_600_000;
  // Overdue sorts first (negative hours), then by time left; priority breaks ties within a day.
  return Math.max(-500, hours) + pri * 6;
}

function reasonFor(task, now) {
  if (task.deadline) {
    const dl = new Date(task.deadline);
    if (!Number.isNaN(dl.getTime())) {
      const days = Math.floor((new Date(dl.toDateString()) - new Date(now.toDateString())) / 86_400_000);
      if (dl < now && days < 0) return "Overdue";
      if (days <= 0) return "Due today";
      if (days === 1) return "Due tomorrow";
      if (days < 7) return `Due in ${days} days`;
    }
  }
  if (+task.priority === 1) return "High priority";
  return "Next up";
}

/** Busy intervals [start,end) in minutes from classes and the running timer. */
function busyIntervals({ classes = [], activeTimer = null, now = new Date() }) {
  const out = [];
  for (const c of classes) {
    const s = toMin(c.start_time), e = toMin(c.end_time);
    if (s != null && e != null && e > s && c.override_status !== "cancelled") {
      out.push({ s, e, title: c.subject || c.code || "Class" });
    }
  }
  if (activeTimer?.started_at) {
    const started = new Date(activeTimer.started_at);
    const total = +activeTimer.planned_minutes || 25;
    const end = started.getTime() + total * 60_000;
    if (end > now.getTime()) {
      const nowM = now.getHours() * 60 + now.getMinutes();
      out.push({ s: nowM, e: nowM + Math.ceil((end - now.getTime()) / 60_000), title: activeTimer.title || "Timer" });
    }
  }
  return out.sort((a, b) => a.s - b.s);
}

/**
 * @param {object} ctx  buildDayContext() output: tasks, classes, energyCap, activeTimer
 * @param {object} [opts] { now: Date, dayEnd: "HH:MM", maxWorkMin, blockMin (0 = from energy), breaks }
 */
function quickPlan(ctx = {}, opts = {}) {
  const now = opts.now || new Date();
  const dayEnd = toMin(opts.dayEnd || "23:00");
  const cap = Math.max(15, Math.min(180, +opts.blockMin || +ctx.energyCap || 90));
  const maxWork = Math.max(30, Math.min(720, +opts.maxWorkMin || 360));
  const breaks = opts.breaks !== false;
  const nowM = now.getHours() * 60 + now.getMinutes();
  let cursor = Math.ceil(nowM / 5) * 5;

  const tasks = (ctx.tasks || [])
    .filter((t) => t && !t.completed && t.title)
    .sort((a, b) => urgency(a, now) - urgency(b, now));
  const busy = busyIntervals({ classes: ctx.classes, activeTimer: ctx.activeTimer, now });

  // Leave 20% of the remaining day free, and never more than maxWork of work.
  const budget = Math.max(0, Math.min(maxWork, Math.floor((dayEnd - cursor) * 0.8)));
  const plan = [];
  const skip = [];
  let used = 0;
  let sinceBreak = 0;

  // Push cursor past any busy interval it falls into; return the next busy start.
  function settle() {
    for (const b of busy) if (cursor >= b.s && cursor < b.e) cursor = Math.ceil(b.e / 5) * 5;
    const next = busy.find((b) => b.s >= cursor);
    return next ? next.s : dayEnd;
  }

  for (const t of tasks) {
    let remaining = Math.max(15, +t.estimated_minutes || DEFAULT_TASK_MIN);
    let part = 0;
    const parts = Math.ceil(remaining / cap);
    while (remaining > 0) {
      if (used >= budget || cursor >= dayEnd) break;
      if (breaks && sinceBreak >= BREAK_AFTER_MIN) {
        const limit = settle();
        if (limit - cursor >= BREAK_MIN) plan.push({ taskId: null, title: "Break - walk, water", start: fmt(cursor), duration: BREAK_MIN, reason: "After 90 min of work", isBreak: true });
        cursor += BREAK_MIN;
        sinceBreak = 0;
      }
      const limit = settle();
      const room = Math.min(limit, dayEnd) - cursor;
      if (room < 15) {
        // Gap too small: jump past the class/timer that bounds it.
        const blocker = busy.find((b) => b.s === limit);
        cursor = blocker ? Math.ceil(blocker.e / 5) * 5 : dayEnd;
        continue;
      }
      const dur = Math.min(remaining, cap, room, budget - used);
      if (dur < 15) break;
      part++;
      plan.push({
        taskId: t.id ?? null,
        title: parts > 1 ? `${t.title} (${part}/${parts})` : t.title,
        start: fmt(cursor),
        duration: dur,
        reason: reasonFor(t, now),
      });
      cursor += dur;
      used += dur;
      sinceBreak += dur;
      remaining -= dur;
    }
    if (remaining > 0 && part === 0) skip.push({ taskId: t.id ?? null, reason: `${t.title}: no room left today` });
  }

  const classCount = busy.filter((b) => b.s >= nowM).length;
  const work = plan.filter((b) => !b.isBreak).length;
  const summary = plan.length
    ? `${work} block${work === 1 ? "" : "s"} around ${classCount ? `${classCount} class${classCount === 1 ? "" : "es"}` : "a free day"}, most urgent first.`
    : tasks.length ? "No free slot big enough left today." : "No open tasks to plan.";
  return { ok: true, summary, plan, skip, via: "offline" };
}

module.exports = { quickPlan, urgency, busyIntervals, _fmt: fmt, _toMin: toMin };
