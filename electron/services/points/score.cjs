// ───────────────────────────────────────────────────────────────────────────
// points/score.cjs — the pure half of the points system (no db, no Electron).
//
// Points are derived from what already happened (tasks done, focus timers,
// journal entries, notes, LeetCode/Codeforces solves, peer research), never
// stored, so they can't drift or be double counted and old history counts.
//
// Events in:  { date: "YYYY-MM-DD", kind, label, ...details }
//   task      { priority, onTime }          focus { minutes, completed }
//   journal   { words }                     note  { peer }
//   solve     { platform, rating }          followup {}
// Out: per-day totals with a breakdown, streaks, level and achievements.
// ───────────────────────────────────────────────────────────────────────────

const RULES = {
  task: 10,          // any finished task
  taskUrgent: 5,     // + for P1/P2
  taskOnTime: 5,     // + for finishing before its deadline
  habit: 6,          // a habit tick
  focusPer10: 2,     // per 10 productive timer minutes
  focusDailyCap: 60, // focus points per day at most
  timerDone: 3,      // + for a timer that ran to the end
  journal: 10,       // a journal entry with at least journalMinWords
  journalMinWords: 20,
  journalLong: 5,    // + when it reaches journalLongWords
  journalLongWords: 150,
  note: 3,           // each note created/edited that day
  noteDailyCap: 15,
  peerNote: 5,       // a note in Peers/… (topic research) - instead of `note`
  solve: 10,         // a LeetCode / Codeforces problem solved
  solveHard: 5,      // + Codeforces rating >= 1600 or LeetCode hard
  followup: 5,       // + on top of `task` for a peer follow-up
  streakStep: 2,     // streak bonus per extra day of a journal/solve streak…
  streakCap: 10,     // …up to this much per streak per day
  activeDay: 40,     // a day with this many points counts toward the active streak
};

const PART_LABELS = {
  tasks: "Tasks", focus: "Focus", journal: "Journal", notes: "Notes",
  solves: "Practice", peers: "Peers", streaks: "Streaks",
};

function shiftIso(iso, days) {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function pointsFor(e, r) {
  switch (e.kind) {
    case "task": return r.task + ((+e.priority || 3) <= 2 ? r.taskUrgent : 0) + (e.onTime ? r.taskOnTime : 0);
    case "habit": return r.habit;
    case "followup": return r.task + r.followup;
    case "focus": return Math.floor((+e.minutes || 0) / 10) * r.focusPer10 + (e.completed ? r.timerDone : 0);
    case "journal": {
      const w = +e.words || 0;
      if (w < r.journalMinWords) return 0;
      return r.journal + (w >= r.journalLongWords ? r.journalLong : 0);
    }
    case "note": return e.peer ? r.peerNote : r.note;
    case "solve": return r.solve + ((e.rating || 0) >= 1600 || e.hard ? r.solveHard : 0);
    default: return 0;
  }
}
const PART_OF = { task: "tasks", habit: "tasks", followup: "peers", focus: "focus", journal: "journal", note: "notes", solve: "solves" };

/** Consecutive-day runs: for each date in `dates`, how long the run is up to and including it. */
function runLengths(dates) {
  const set = new Set(dates);
  const out = new Map();
  for (const d of [...set].sort()) out.set(d, (out.get(shiftIso(d, -1)) || 0) + 1);
  return out;
}

/** Current streak (ending today, or yesterday if today isn't done yet) and best streak. */
function streakOf(dates, today) {
  const runs = runLengths(dates);
  const best = Math.max(0, ...runs.values());
  const current = runs.get(today) || runs.get(shiftIso(today, -1)) || 0;
  return { current, best, doneToday: runs.has(today) };
}

function levelFor(total) {
  // Level n starts at 50·n·(n−1) points: 0, 100, 300, 600, 1000, 1500…
  let n = 1;
  while (50 * (n + 1) * n <= total) n++;
  const floor = 50 * n * (n - 1);
  const next = 50 * (n + 1) * n;
  return { level: n, floor, next, into: total - floor, span: next - floor, progress: (total - floor) / (next - floor) };
}

/**
 * @param {Array} events normalised events (see header)
 * @param {object} opts { today, rules, days }  days = how many recent days to return
 */
function summarize(events, opts = {}) {
  const r = { ...RULES, ...(opts.rules || {}) };
  const today = opts.today;
  const byDay = new Map();
  const day = (d) => {
    if (!byDay.has(d)) byDay.set(d, { date: d, total: 0, parts: {}, events: [] });
    return byDay.get(d);
  };
  const focusUsed = new Map(), notesUsed = new Map();

  const scored = [];
  for (const e of events) {
    if (!e || !e.date) continue;
    let pts = pointsFor(e, r);
    if (e.kind === "focus") {
      const used = focusUsed.get(e.date) || 0;
      pts = Math.max(0, Math.min(pts, r.focusDailyCap - used));
      focusUsed.set(e.date, used + pts);
    }
    if (e.kind === "note" && !e.peer) {
      const used = notesUsed.get(e.date) || 0;
      pts = Math.max(0, Math.min(pts, r.noteDailyCap - used));
      notesUsed.set(e.date, used + pts);
    }
    const part = e.kind === "note" && e.peer ? "peers" : PART_OF[e.kind];
    if (!part) continue;
    const d = day(e.date);
    d.parts[part] = (d.parts[part] || 0) + pts;
    d.total += pts;
    const item = { date: e.date, at: e.at || null, kind: e.kind, part, label: e.label || "", points: pts };
    d.events.push(item);
    scored.push(item);
  }

  // Streak bonuses: journal and practice streaks pay a little more each day.
  const journalDates = events.filter((e) => e.kind === "journal" && (+e.words || 0) >= r.journalMinWords).map((e) => e.date);
  const solveDates = events.filter((e) => e.kind === "solve").map((e) => e.date);
  const focusDates = (() => {
    const mins = new Map();
    for (const e of events) if (e.kind === "focus") mins.set(e.date, (mins.get(e.date) || 0) + (+e.minutes || 0));
    return [...mins].filter(([, m]) => m >= 25).map(([d]) => d);
  })();
  for (const [label, dates] of [["Journal streak", journalDates], ["Practice streak", solveDates]]) {
    for (const [d, n] of runLengths(dates)) {
      if (n < 2) continue;
      const bonus = Math.min(r.streakCap, (n - 1) * r.streakStep);
      const dd = day(d);
      dd.parts.streaks = (dd.parts.streaks || 0) + bonus;
      dd.total += bonus;
      const item = { date: d, at: null, kind: "streak", part: "streaks", label: `${label} · day ${n}`, points: bonus };
      dd.events.push(item);
      scored.push(item);
    }
  }

  const all = [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const total = all.reduce((s, d) => s + d.total, 0);
  const activeDates = all.filter((d) => d.total >= r.activeDay).map((d) => d.date);

  const n = Math.max(1, opts.days || 84);
  const days = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = shiftIso(today, -i);
    const found = byDay.get(d);
    days.push({ date: d, total: found?.total || 0, parts: found?.parts || {} });
  }
  const todayRow = byDay.get(today) || { date: today, total: 0, parts: {}, events: [] };
  const week = days.slice(-7).reduce((s, d) => s + d.total, 0);
  const lastWeek = days.slice(-14, -7).reduce((s, d) => s + d.total, 0);

  const counts = {
    tasks: events.filter((e) => e.kind === "task" || e.kind === "followup").length,
    solves: events.filter((e) => e.kind === "solve").length,
    journal: journalDates.length,
    focusMinutes: events.filter((e) => e.kind === "focus").reduce((s, e) => s + (+e.minutes || 0), 0),
    peerNotes: events.filter((e) => e.kind === "note" && e.peer).length,
    followups: events.filter((e) => e.kind === "followup").length,
  };
  const streaks = {
    active: streakOf(activeDates, today),
    journal: streakOf(journalDates, today),
    practice: streakOf(solveDates, today),
    focus: streakOf(focusDates, today),
  };

  return {
    total,
    level: levelFor(total),
    today: {
      date: today,
      total: todayRow.total,
      parts: Object.entries(todayRow.parts).map(([k, v]) => ({ key: k, label: PART_LABELS[k] || k, points: v })).sort((a, b) => b.points - a.points),
    },
    week, lastWeek,
    days,
    streaks,
    counts,
    achievements: achievements({ total, counts, streaks, days }),
    recent: scored
      .filter((e) => e.points > 0)
      .sort((a, b) => (a.date === b.date ? String(b.at || "").localeCompare(String(a.at || "")) : a.date < b.date ? 1 : -1))
      .slice(0, 40),
    rules: r,
  };
}

const ACHIEVEMENTS = [
  { id: "first-steps", label: "First steps", detail: "Earn your first 100 points", test: (s) => s.total >= 100 },
  { id: "journal-7", label: "Week of words", detail: "7-day journal streak", test: (s) => s.streaks.journal.best >= 7 },
  { id: "journal-30", label: "Diarist", detail: "30-day journal streak", test: (s) => s.streaks.journal.best >= 30 },
  { id: "practice-7", label: "Daily grind", detail: "Solve a problem 7 days running", test: (s) => s.streaks.practice.best >= 7 },
  { id: "solves-50", label: "Half century", detail: "50 problems solved", test: (s) => s.counts.solves >= 50 },
  { id: "tasks-100", label: "Closer", detail: "Finish 100 tasks", test: (s) => s.counts.tasks >= 100 },
  { id: "focus-10h", label: "Deep worker", detail: "10 hours of focus timers", test: (s) => s.counts.focusMinutes >= 600 },
  { id: "focus-50h", label: "Flow state", detail: "50 hours of focus timers", test: (s) => s.counts.focusMinutes >= 3000 },
  { id: "active-14", label: "Unbroken", detail: "14 active days in a row", test: (s) => s.streaks.active.best >= 14 },
  { id: "peers-5", label: "Scout", detail: "5 peer topic notes", test: (s) => s.counts.peerNotes >= 5 },
  { id: "followups-10", label: "Connector", detail: "10 peer follow-ups done", test: (s) => s.counts.followups >= 10 },
  { id: "big-day", label: "Big day", detail: "200 points in one day", test: (s) => s.days.some((d) => d.total >= 200) },
];

function achievements(s) {
  return ACHIEVEMENTS.map((a) => ({ id: a.id, label: a.label, detail: a.detail, earned: !!a.test(s) }));
}

module.exports = { RULES, summarize, levelFor, streakOf, runLengths, pointsFor, shiftIso };
