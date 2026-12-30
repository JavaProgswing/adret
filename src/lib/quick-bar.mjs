// What the quick bar offers for a line of text. No drawing and no writing here.
import { MODULES } from "./modules.mjs";
import { searchSettings } from "./settings-index.mjs";

const PREFIX = [["ask", /^\?\s*/], ["focus", /^(?:f|focus):\s*/i], ["daily", /^(?:d|log):\s*/i], ["journal", /^(?:j|journal):\s*/i], ["note", /^(?:n|note):\s*/i], ["task", /^(?:t|task):\s*/i]];
/** "note: buy lamp" → { kind: "note", body: "buy lamp" }; no prefix → { kind: "", body }. */
export function intent(raw) {
  const text = String(raw || "").trim();
  for (const [kind, pattern] of PREFIX) if (pattern.test(text)) return { kind, body: text.replace(pattern, "").trim() };
  return { kind: "", body: text };
}
export function isQuestion(text) {
  const t = String(text || "").trim();
  return /\?$/.test(t) && t.length > 4 ||
    /^(?:what|when|where|which|who|why|how|did|do|does|is|are|am|can|could|should|will|explain|summari[sz]e|compare|suggest|quiz me|help me|tell me|plan (?:the|my|out))\b.*\s\S/i.test(t);
}
const COMMANDS = [
  { id: "theme-dark", title: "Dark theme", words: "theme appearance colour color night", tile: "moon" },
  { id: "theme-light", title: "Light theme", words: "theme appearance colour color day", tile: "sun" },
  { id: "new-note", title: "New note", words: "note create write", tile: "pen" },
  { id: "setup", title: "Getting started", words: "getting started setup first steps tour help", tile: "spark" },
  { id: "reminders", title: "Reminders", words: "reminders alerts bell notifications", tile: "bell" },
  { id: "saver", title: "Power saver", words: "battery performance game slow heat ollama memory ai low power", tile: "spark" },
];
const ALSO = { plan: "tasks todo list", focus: "timer pomodoro", practice: "leetcode codeforces drills", fitness: "health steps heart sleep watch", network: "people projects" };
const PAGES = [...MODULES.map((m) => ({ route: m.id, title: m.label, words: ALSO[m.id] })),
  { route: "plan-habits", title: "Habits", words: "routine daily streak" },
  { route: "focus-sessions", title: "Session history", words: "recaps past sessions drifted on track summary" },
  { route: "plan-schedule", title: "Schedule", words: "classes timetable calendar week" },
  { route: "focus-activity", title: "App activity", words: "screen time apps phone" },
  { route: "focus-shield", title: "Protection", words: "limits block apps shield distractions locked emergency stop sites websites browsers youtube instagram" },
  { route: "music", title: "Music", words: "spotify playlist" }];
const TILES = { "plan-habits": "task", "focus-sessions": "timer", today: "sun", plan: "task", focus: "timer", notes: "pen", journal: "book", assistant: "spark", practice: "dsa", fitness: "heart", progress: "chart", network: "net", settings: "window", "plan-schedule": "calendar", "focus-activity": "phone", "focus-shield": "shield", music: "play" };
export const LABELS = { task: "Task", project: "Project", track: "Track", topic: "Topic", note: "Note", person: "Person", class: "Class", page: "Page", setting: "Setting", command: "Action", tip: "", ask: "Ask", add: "Add", do: "Do" };

/** Every typed word has to start a word in the title or the extra words. */
const matches = (text, ...where) => {
  const hay = " " + where.join(" ").toLowerCase();
  return text.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(" " + w));
};
function places(text) {
  if (text.length < 2) return [];
  return [
    ...PAGES.filter((p) => matches(text, p.title, p.words || "")).map((p) => ({ type: "page", key: "p" + p.route, title: p.title, tile: TILES[p.route], open: { route: p.route }, exact: p.title.toLowerCase().startsWith(text.toLowerCase()) })),
    ...COMMANDS.filter((c) => matches(text, c.title, c.words)).map((c) => ({ type: "command", key: "c" + c.id, title: c.title, tile: c.tile, command: c.id })),
    ...(text.length > 2 ? searchSettings(text, 3).map((s) => ({ type: "setting", key: "s" + s.label, title: s.label, tile: "window", open: { open: { kind: "setting", tab: s.tab, find: s.find, section: s.section } } })) : []),
  ];
}
const day = (value) => {
  if (!value) return "";
  const whole = value.length === 10, d = new Date(whole ? value + "T12:00:00" : value);
  if (!Number.isFinite(+d)) return "";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) + (whole ? "" : ", " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
};
/** A deadline the way people say it. */
export function due(value, now = new Date()) {
  const d = new Date(value?.length === 10 ? value + "T23:59:59" : value);
  if (!value || !Number.isFinite(+d)) return "";
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((start(d) - start(now)) / 864e5);
  if (days < 0) return days === -1 ? "Was due yesterday" : "Was due " + d.toLocaleDateString([], { day: "numeric", month: "short" });
  if (days < 2) return (days ? "Due tomorrow" : "Due today") + (value.length === 10 ? "" : ", " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  return "Due " + d.toLocaleDateString([], days < 7 ? { weekday: "long" } : { day: "numeric", month: "short" });
}
/** Deadlines worth showing before anything is typed: this fortnight's, and what was picked for today. */
const near = (r, now = new Date()) => r.detail === "Picked for today" || r.due && new Date(r.due) - now < 14 * 864e5;
/** The part of a title that was typed, so it can stand out. */
export function mark(title, text) {
  const words = intent(text).body.toLowerCase().split(/\s+/).filter((w) => w.length > 1), low = String(title).toLowerCase(), hits = [];
  for (const w of words) { const at = low.indexOf(w); if (at >= 0) hits.push([at, at + w.length]); }
  hits.sort((a, b) => a[0] - b[0]);
  const out = []; let end = 0;
  for (const [a, b] of hits) { if (a < end) continue; if (a > end) out.push([title.slice(end, a), false]); out.push([title.slice(a, b), true]); end = b; }
  if (end < title.length) out.push([title.slice(end), false]);
  return out;
}
const HEAD = { page: "Go to", setting: "Go to", command: "Go to", add: "Add or ask", ask: "Add or ask", do: "", tip: "Suggested" };
/** Puts a heading over each kind. Kinds keep the place of their best row. */
function grouped(list) {
  const groups = new Map();
  for (const r of list) { const g = r.group ?? HEAD[r.type] ?? "Found"; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  return [...groups].flatMap(([g, rows]) => rows.map((r, i) => ({ ...r, head: i === 0 && groups.size > 1 ? g : "" })));
}
/** The parts of a task that were read out of the text, for the preview line. */
export function taskDetail(t) {
  if (!t) return "";
  return [t.due && "Due " + day(t.due), t.minutes && t.minutes + " min", t.priority !== 3 && "P" + t.priority, t.category !== "Personal" && t.category, t.kind !== "task" && t.kind[0].toUpperCase() + t.kind.slice(1)].filter(Boolean).join(" · ");
}
function draftRow(draft) {
  const row = (title, detail, tile) => ({ type: "do", key: "draft", title, detail, tile, draft: true });
  if (!draft) return null;
  if (draft.kind === "reminder") return draft.title && row("Remind me: " + draft.title, draft.starts ? day(draft.starts) + (draft.cadence === "once" ? "" : " · " + draft.cadence) : "Add a time, for example at 6pm", "bell");
  if (draft.kind === "event") return row("Schedule: " + draft.title, day(draft.date) + ", " + draft.start_time + " to " + draft.end_time + (draft.clash ? " · overlaps " + draft.clash : ""), "calendar");
  if (draft.kind === "timer") return row("Start " + draft.minutes + " min " + ({ rest: "break", leisure: "leisure" }[draft.mode] || "focus") + (["Focus", "Break", "Leisure"].includes(draft.title) ? "" : ": " + draft.title), "", "timer");
  if (draft.kind === "project") return draft.title && row("Create project: " + draft.title, draft.due ? "Due " + day(draft.due) : "", "cube");
  if (draft.kind === "task") return draft.title && row("Add task: " + draft.title, draft.due ? "Due " + day(draft.due) : "", "task");
  if (draft.task) return row((draft.kind === "pin" ? "Pick for today: " : "Mark done: ") + draft.title, "", draft.kind === "pin" ? "sun" : "task");
  return null;
}
/** One order about saved tasks: a single certain change runs at once, everything else is shown first. */
function editRow(e, n) {
  if (e.kind === "undo") return { type: "do", key: "undo", title: e.label, tile: "task", undo: true };
  const one = e.changes.length === 1 && e.changes[0];
  const tile = { delete: "task", done: "task", move: "calendar", repeat: "calendar", length: "timer", steps: "task" }[e.op] || "pen";
  return { type: "do", key: "edit" + n, title: e.label, detail: one ? (one.from && e.op !== "done" ? "Now " + one.from : "") : e.changes.slice(0, 3).map((c) => c.title).join(", ") + (e.changes.length > 3 ? " and " + (e.changes.length - 3) + " more" : ""), tile, plan: e, now: !!one && e.sure && e.op !== "delete" };
}
const tipRow = (t) => ({ type: "tip", key: t.id, title: t.title, detail: t.detail, tile: t.tile, action: t.action, tip: t });
const item = (r) => ({ type: r.kind, key: r.kind + r.id, title: r.title, detail: r.due && r.detail !== "Picked for today" ? due(r.due) : r.detail, done: r.done, task: r.kind === "task" && !r.done ? r.id : undefined, picture: r.picture, look: r.look, open: { open: { kind: r.kind, id: r.id, title: r.title, track: r.track } } });

export const rows = (input) => grouped(list(input));
function list({ text = "", found = {}, timer = null, daily = false }) {
  const { kind, body } = intent(text), results = (found.rows || []).map(item);
  const add = (to, title, detail, tile) => ({ type: "add", key: "add-" + to, add: to, title, detail, tile });
  const ask = { type: "ask", key: "ask", ask: body, title: "Ask: " + body, tile: "spark" };
  if (!text.trim()) return [
    ...(timer ? [] : [{ type: "command", key: "focus", command: "focus", title: "Start focus", tile: "timer", group: "" }]),
    ...(found.undo ? [editRow({ kind: "undo", label: "Undo: " + found.undo })] : []),
    ...(found.tips || []).map(tipRow),
    ...(found.rows || []).filter((r) => near(r) && !(found.tips || []).some((t) => t.start?.task_id === r.id)).map((r) => ({ ...item(r), group: "Coming up" })),
    { type: "ask", key: "q0", title: "Plan the rest of my day", tile: "calendar", rearrange: "Plan the rest of my day", group: "Ask" },
    { type: "ask", key: "q1", title: "Where did my time go?", tile: "chart", ask: "Where did my time go?", group: "Ask" },
  ];
  if (!body) return [];
  if (kind === "ask") return [ask, ...results.slice(0, 4)];
  if (kind === "focus") { const f = found.focus; return [add("focus", "Start focus" + (f?.title ? ": " + f.title : ""), f ? f.minutes + " min" : "", "timer")]; }
  if (kind === "daily") return [add("daily", "Add to today's Obsidian note", daily ? body : "Obsidian is not set up", "pen")];
  if (kind === "journal") return [add("journal", "Add to today's journal", body, "book")];
  if (kind === "note") return [add("note", "Save as a note", body, "pen")];
  const task = add("task", "Add task: " + (found.task?.title || body), taskDetail(found.task), "task");
  if (kind === "task") return [task];
  const draft = draftRow(found.draft), where = places(body), best = where.filter((p) => p.exact), rest = where.filter((p) => !p.exact);
  const extras = [task, add("note", "Save as a note", "", "pen"), ask];
  const edits = (found.edits || []).map(editRow), guide = found.guide;
  if (draft && !(edits.length && found.draft.kind === "complete")) return [draft, ...results.slice(0, 3), ask];
  if (edits.length) return found.edits[0].changes?.length > 1 ? [...edits, ask] : [...edits, ...results.slice(0, 3), task, ask];
  if (guide) return [{ type: "ask", key: "guide", title: (guide.stuck ? "Find a first step for " : "Break down ") + guide.title, tile: "bulb", guide }, ...results.slice(0, 3), ask, task];
  if (found.plan) return [{ type: "ask", key: "plan", title: "Rearrange my tasks: " + body, tile: "calendar", rearrange: body }, ask, ...results.slice(0, 3), task];
  if (isQuestion(body)) return [ask, ...results.slice(0, 6), task];
  // Pages and settings named after the words come before items that only mention them.
  const mentions = new Set((found.rows || []).filter((r) => r.score < 4).map((r) => r.kind + r.id));
  const named = results.filter((r) => !mentions.has(r.key)), loose = results.filter((r) => mentions.has(r.key));
  return [...best, ...named, ...rest.slice(0, named.length ? 2 : 5), ...loose, ...extras];
}
