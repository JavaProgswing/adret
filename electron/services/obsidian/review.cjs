// ───────────────────────────────────────────────────────────────────────────
// obsidian/review.cjs — pure Markdown builders for daily notes and weekly
// reviews, fed by db.daySummaryOn() objects. No I/O; unit tested.
//
// Privacy: the passcode journal (dayNoteSummary / day_notes) is never read
// here - it must not leave the machine through the vault.
// ───────────────────────────────────────────────────────────────────────────
const { isoWeek, formatMoment } = require("./markdown.cjs");

const pad = (n) => String(n).padStart(2, "0");
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function duration(minutes) {
  const m = Math.max(0, Math.round(+minutes || 0));
  if (m < 60) return `${m}m`;
  return m % 60 === 0 ? `${m / 60}h` : `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
}

const REASON = { completed: "done", stopped: "stopped", interrupted: "switched", cancelled: "cancelled", expired: "done" };

/** One line for a finished timer / focus block. */
function focusLine({ title, kind, startedAt, endedAt, minutes, reason }) {
  const start = new Date(startedAt);
  const end = endedAt ? new Date(endedAt) : new Date(start.getTime() + minutes * 60000);
  const what = String(title || kind || "Focus").replace(/\s+/g, " ").trim();
  const state = REASON[reason] || reason || "done";
  const extra = kind && kind !== what ? ` · ${kind}` : "";
  return `- ${hhmm(start)}–${hhmm(end)} ${what} (${duration(minutes)}, ${state})${extra}`;
}

function sum(obj, keys) {
  return keys.reduce((a, k) => a + (+obj?.[k] || 0), 0);
}

/** Group distraction sessions per app, biggest first. */
function topDistractions(distractions, limit = 3) {
  const byApp = new Map();
  for (const d of distractions || []) {
    const app = d.app || "Unknown";
    byApp.set(app, (byApp.get(app) || 0) + (+d.minutes || 0));
  }
  return [...byApp.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

/** How a logged timer block ended, from the "(reason)" note main.cjs writes (none = stopped). */
function blockReason(note) {
  const m = /\((completed|interrupted|cancelled|expired)\)/.exec(note || "");
  return m ? (m[1] === "expired" ? "completed" : m[1]) : "stopped";
}

/**
 * Usage of the live timer from activity_sessions rows with source = 'timer'
 * (title/app, kind/window_title, category, started_at, minutes, note).
 */
function timerStats(blocks) {
  const rows = (blocks || []).filter((b) => +b.minutes > 0).map((b) => ({
    title: b.title ?? b.app ?? "Focus",
    kind: b.kind ?? b.window_title ?? null,
    category: b.category || "neutral",
    start: new Date(b.started_at),
    minutes: +b.minutes,
    reason: blockReason(b.note),
  }));
  const total = rows.reduce((a, r) => a + r.minutes, 0);
  const ended = { completed: 0, stopped: 0, interrupted: 0, cancelled: 0 };
  for (const r of rows) ended[r.reason] = (ended[r.reason] || 0) + 1;
  const byKind = new Map();
  const byHour = new Map();
  for (const r of rows) {
    const k = r.kind || r.category;
    byKind.set(k, (byKind.get(k) || 0) + r.minutes);
    byHour.set(r.start.getHours(), (byHour.get(r.start.getHours()) || 0) + 1);
  }
  const longest = rows.reduce((a, r) => (!a || r.minutes > a.minutes ? r : a), null);
  const topHour = [...byHour.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  return {
    count: rows.length,
    total,
    average: rows.length ? total / rows.length : 0,
    longest,
    ended,
    completionRate: rows.length ? Math.round((100 * ended.completed) / rows.length) : 0,
    byKind: [...byKind.entries()].sort((a, b) => b[1] - a[1]),
    topHour: topHour === undefined ? null : topHour,
  };
}

function endedText(ended) {
  const parts = [];
  if (ended.completed) parts.push(`${ended.completed} done`);
  if (ended.stopped) parts.push(`${ended.stopped} stopped early`);
  if (ended.interrupted) parts.push(`${ended.interrupted} switched`);
  if (ended.cancelled) parts.push(`${ended.cancelled} cancelled`);
  return parts.join(" · ");
}

/** "## Timer" body for the weekly review. */
function timerLines(stats) {
  if (!stats.count) return ["- No timer blocks this week. Start one from the dashboard, the overlay or `f: 25m task` in quick capture."];
  const lines = [
    `- ${stats.count} block${stats.count === 1 ? "" : "s"}, ${duration(stats.total)} total · average ${duration(stats.average)}` +
      (stats.longest ? ` · longest ${duration(stats.longest.minutes)} (${stats.longest.title}, ${formatMoment(stats.longest.start, "ddd")})` : ""),
    `- How they ended: ${endedText(stats.ended)} (${stats.completionRate}% ran to the end)`,
  ];
  const kinds = stats.byKind.slice(0, 5).map(([k, m]) => `${k} ${duration(m)}`);
  if (kinds.length) lines.push(`- By kind: ${kinds.join(" · ")}`);
  if (stats.topHour !== null) lines.push(`- You usually start around ${pad(stats.topHour)}:00.`);
  return lines;
}

/** "### Apex summary" body for one day. `weekLink` is a wikilink target or null. */
function daySummaryLines(s, opts = {}) {
  const { weekLink = null } = opts;
  const t = s?.totals || {};
  const focusBlocks = (s?.focusBlocks || []).filter((b) => b.category === "productive");
  const lines = [];

  const focus = +t.productive || 0;
  lines.push(focus > 0
    ? `- Focus: ${duration(focus)} across ${focusBlocks.length} block${focusBlocks.length === 1 ? "" : "s"}`
    : "- Focus: none logged");

  const timer = timerStats(s?.focusBlocks);
  if (timer.count) {
    lines.push(`- Timer: ${timer.count} block${timer.count === 1 ? "" : "s"} · ${duration(timer.total)} · ${endedText(timer.ended)} · avg ${duration(timer.average)}`);
  }
  if (Array.isArray(opts.aiLines) && opts.aiLines.length) lines.push(...opts.aiLines);

  const distraction = +t.distraction || 0;
  if (distraction > 0) {
    const top = topDistractions(s.distractions).map(([app, m]) => `${app} ${duration(m)}`).join(", ");
    lines.push(`- Distraction: ${duration(distraction)}${top ? ` (${top})` : ""}`);
  }

  const tracked = sum(t, ["productive", "distraction", "neutral", "rest", "leisure"]);
  if (tracked > 0) lines.push(`- Tracked on desktop: ${duration(tracked)}${t.mobile ? ` · phone ${duration(t.mobile)}` : ""}`);

  const done = (s?.completedTasks || []).map((x) => x.title).filter(Boolean);
  if (done.length) lines.push(`- Done (${done.length}): ${done.slice(0, 8).join(", ")}${done.length > 8 ? ", …" : ""}`);

  const zen = s?.zenSessions || [];
  if (zen.length) lines.push(`- Zen: ${zen.length} session${zen.length === 1 ? "" : "s"}`);

  const apps = (s?.topApps || []).filter((a) => a.category !== "distraction").slice(0, 4).map((a) => `${a.app} ${duration(a.minutes)}`);
  if (apps.length) lines.push(`- Top apps: ${apps.join(" · ")}`);

  const goals = (s?.weeklyGoals || []).filter((g) => +g.target > 0).map((g) => `${g.title} ${+g.progress || 0}/${g.target}`);
  if (goals.length) lines.push(`- Weekly goals: ${goals.join(" · ")}`);

  if (weekLink) lines.push(`- Week: [[${weekLink}]]`);
  return lines;
}

/** Monday of the week containing `date` (local). */
function weekStart(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function weekName(date) {
  const { year, week } = isoWeek(date);
  return `${year}-W${pad(week)}`;
}

function weekNotePath(folder, date) {
  const f = String(folder || "").replace(/^[\\/]+|[\\/]+$/g, "");
  return f ? `${f}/${weekName(date)}.md` : `${weekName(date)}.md`;
}

const NUMBERS = "## Numbers";
const FOCUS_LOG = "## Focus log";
const DISTRACTIONS = "## Top distractions";
const DONE = "## Done this week";
const TIMER = "## Timer";
const REFLECTION = "## Reflection (Apex AI)";

/** Rows + highlights for the week. `days` = [{ date: Date, summary }] (7 entries, Mon..Sun, summary may be null). */
function weeklyNumbers(days, dailyLink) {
  const lines = [
    "| Day | Focus | Blocks | Distraction | Done | Phone |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
  ];
  let focus = 0, blocks = 0, distraction = 0, done = 0, phone = 0;
  const hours = new Map();

  for (const { date, summary: s } of days) {
    const day = `[[${dailyLink(date)}\\|${formatMoment(date, "ddd DD")}]]`;
    if (!s) { lines.push(`| ${day} | – | – | – | – | – |`); continue; }
    const t = s.totals || {};
    const fb = (s.focusBlocks || []).filter((b) => b.category === "productive");
    const d = (s.completedTasks || []).length;
    focus += +t.productive || 0; blocks += fb.length; distraction += +t.distraction || 0; done += d; phone += +t.mobile || 0;
    for (const b of fb) {
      const h = new Date(b.started_at).getHours();
      hours.set(h, (hours.get(h) || 0) + (+b.minutes || 0));
    }
    const cell = (m) => (m > 0 ? duration(m) : "–");
    lines.push(`| ${day} | ${cell(+t.productive)} | ${fb.length || "–"} | ${cell(+t.distraction)} | ${d || "–"} | ${cell(+t.mobile)} |`);
  }
  lines.push(`| **Total** | **${duration(focus)}** | **${blocks}** | **${duration(distraction)}** | **${done}** | **${duration(phone)}** |`);
  lines.push("");

  const withData = days.filter((x) => x.summary);
  if (focus > 0) {
    const best = withData.reduce((a, b) => ((+b.summary.totals?.productive || 0) > (+a.summary.totals?.productive || 0) ? b : a));
    lines.push(`- Best focus day: ${formatMoment(best.date, "dddd")} (${duration(best.summary.totals.productive)}).`);
    const [hour] = [...hours.entries()].sort((a, b) => b[1] - a[1])[0] || [];
    if (hour !== undefined) lines.push(`- Most focused hour: ${pad(hour)}:00–${pad((hour + 1) % 24)}:00.`);
    const ratio = focus + distraction > 0 ? Math.round((100 * focus) / (focus + distraction)) : 0;
    lines.push(`- Focus vs distraction: ${ratio}% focus.`);
  } else {
    lines.push("- No focus time logged this week.");
  }

  const goals = (withData[withData.length - 1]?.summary.weeklyGoals || []).filter((g) => +g.target > 0);
  if (goals.length) {
    lines.push("");
    lines.push("**Weekly goals**");
    for (const g of goals) {
      const p = +g.progress || 0;
      lines.push(`- [${p >= +g.target ? "x" : " "}] ${g.title} — ${p}/${g.target}`);
    }
  }
  return lines;
}

function weeklyFocusLog(days) {
  const lines = [];
  for (const { date, summary: s } of days) {
    const fb = (s?.focusBlocks || []).filter((b) => b.category === "productive")
      .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
    if (!fb.length) continue;
    lines.push(`**${formatMoment(date, "dddd DD MMM")}**`);
    for (const b of fb) {
      lines.push(focusLine({ title: b.title, kind: b.kind, startedAt: b.started_at, endedAt: b.ended_at, minutes: b.minutes, reason: /\((\w+)\)/.exec(b.note || "")?.[1] || "done" }));
    }
    lines.push("");
  }
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.length ? lines : ["- Nothing logged yet."];
}

function weeklyDistractions(days) {
  const all = days.flatMap((d) => d.summary?.distractions || []);
  const top = topDistractions(all, 5);
  return top.length ? top.map(([app, m]) => `- ${app} — ${duration(m)}`) : ["- None tracked."];
}

function weeklyWins(days) {
  const done = days.flatMap((d) => (d.summary?.completedTasks || []).map((t) => t.title).filter(Boolean));
  if (!done.length) return ["- Nothing completed yet."];
  return done.slice(0, 20).map((t) => `- ${t}`).concat(done.length > 20 ? [`- …and ${done.length - 20} more`] : []);
}

/** Timer blocks for the week: explicit rows if given, else the per-day focus blocks. */
function weekTimerBlocks(days, timerBlocks) {
  return timerBlocks || days.flatMap((d) => d.summary?.focusBlocks || []);
}

/**
 * A complete new weekly note. Regeneration replaces only the generated sections.
 * extras: { timerBlocks?: activity_sessions rows (source='timer'), reflection?: string[] (AI bullets) }
 */
function weeklyNote(days, dailyLink, extras = {}) {
  const start = days[0].date;
  const name = weekName(start);
  return [
    "---",
    "type: weekly-review",
    `week: ${name}`,
    `start: ${formatMoment(start, "YYYY-MM-DD")}`,
    "tags: [review, apex]",
    "---",
    `# Week ${name}`,
    "",
    NUMBERS, ...weeklyNumbers(days, dailyLink),
    "",
    TIMER, ...timerLines(timerStats(weekTimerBlocks(days, extras.timerBlocks))),
    "",
    FOCUS_LOG, ...weeklyFocusLog(days),
    "",
    DISTRACTIONS, ...weeklyDistractions(days),
    "",
    DONE, ...weeklyWins(days),
    "",
    ...(extras.reflection?.length ? [REFLECTION, ...extras.reflection, ""] : []),
    "## What went well", "- ",
    "",
    "## What got in the way", "- ",
    "",
    "## Next week", "- [ ] ",
  ].join("\n") + "\n";
}

/** Generated sections (heading → body) used when refreshing an existing weekly note. */
function weeklySections(days, dailyLink, extras = {}) {
  const out = [
    [NUMBERS, weeklyNumbers(days, dailyLink)],
    [TIMER, timerLines(timerStats(weekTimerBlocks(days, extras.timerBlocks)))],
    [FOCUS_LOG, weeklyFocusLog(days)],
    [DISTRACTIONS, weeklyDistractions(days)],
    [DONE, weeklyWins(days)],
  ];
  if (extras.reflection?.length) out.push([REFLECTION, extras.reflection]);
  return out;
}

/**
 * Plain-text facts for the local model (no journal, no window titles): the
 * numbers it may reason about for a weekly reflection.
 */
function weeklyFactsForAi(days, extras = {}) {
  const t = timerStats(weekTimerBlocks(days, extras.timerBlocks));
  const lines = [];
  for (const { date, summary: s } of days) {
    if (!s) { lines.push(`${formatMoment(date, "ddd")}: no data`); continue; }
    const x = s.totals || {};
    lines.push(`${formatMoment(date, "ddd")}: focus ${duration(x.productive)}, distraction ${duration(x.distraction)}, phone ${duration(x.mobile)}, tasks done ${(s.completedTasks || []).length}`);
  }
  lines.push(`Timer: ${t.count} blocks, ${duration(t.total)}, average ${duration(t.average)}, ${t.completionRate}% ran to the end, ended: ${endedText(t.ended) || "none"}.`);
  if (t.byKind.length) lines.push(`Timer by kind: ${t.byKind.slice(0, 5).map(([k, m]) => `${k} ${duration(m)}`).join(", ")}.`);
  const distractions = topDistractions(days.flatMap((d) => d.summary?.distractions || []), 3);
  if (distractions.length) lines.push(`Top distractions: ${distractions.map(([a, m]) => `${a} ${duration(m)}`).join(", ")}.`);
  const goals = (days.filter((d) => d.summary).pop()?.summary.weeklyGoals || []).filter((g) => +g.target > 0);
  if (goals.length) lines.push(`Weekly goals: ${goals.map((g) => `${g.title} ${+g.progress || 0}/${g.target}`).join(", ")}.`);
  const done = days.flatMap((d) => (d.summary?.completedTasks || []).map((x) => x.title)).filter(Boolean).slice(0, 15);
  if (done.length) lines.push(`Completed: ${done.join("; ")}.`);
  return lines.join("\n");
}

/** Clean model output into Markdown bullets (max N), dropping preamble and headings. */
function aiBullets(text, max = 6) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^#{1,6}\s/.test(l) && !/^(here'?s|sure|okay|certainly)\b/i.test(l))
    .map((l) => l.replace(/^(?:[-*•]|\d+[.)])\s*/, "").replace(/^\*\*(.+?)\*\*:?\s*/, "$1: "))
    .filter(Boolean)
    .slice(0, max)
    .map((l) => `- ${l}`);
}

module.exports = {
  duration,
  focusLine,
  daySummaryLines,
  weekStart,
  weekName,
  weekNotePath,
  weeklyNumbers,
  weeklyNote,
  weeklySections,
  blockReason,
  timerStats,
  timerLines,
  weeklyFactsForAi,
  aiBullets,
};
