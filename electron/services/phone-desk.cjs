// What a linked phone can open and change on this PC, directly or through the relay: notes,
// checklists, past days, saved time, focus protection and the journal. None of it
// has a cloud route. The journal needs its passcode and travels encrypted.
const db = require("./db.cjs");
const journal = require("./phone-journal.cjs");

const fail = (status, detail) => Object.assign(new Error(detail), { status });
const text = (value, max) => String(value ?? "").slice(0, max);
const DAY = /^\d{4}-\d\d-\d\d$/;

// ── notes ────────────────────────────────────────────────────────────────────
const FRONT = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;
const plain = (body) => text(body, 4000).replace(FRONT, "").replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, "")
  .split(/\r?\n/).map((l) => l.replace(/^\s*(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/, "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]{1,3}/g, "").trim())
  .filter((l) => l && !/^[-=|:\s]+$/.test(l));
function row(n) {
  const boxes = require("./note-lists.cjs").items(n.body || "");
  return {
    id: String(n.id), title: n.title || "Untitled", folder: n.folder || "", updated_at: n.updated_at || null,
    preview: plain(n.body).filter((l) => l !== n.title).join(" ").slice(0, 140),
    boxes: boxes.length, done: boxes.filter((i) => i.done).length,
  };
}
// The ids of the local store are numbers, those of a vault are file paths.
const noteId = (id) => (require("./notes.cjs").vaultStatus().enabled ? String(id ?? "") : Number(id));
function open(id) {
  const note = require("./notes.cjs").get(noteId(id));
  if (!note) throw fail(404, "This note was moved or deleted.");
  return note;
}
const full = (n) => ({ ...row(n), body: String(n.body || "") });

const notes = {
  async list({ q, folder }) {
    const store = require("./notes.cjs");
    const all = store.list({ limit: 2000 }) || [];
    const folders = new Map();
    for (const n of all) folders.set(n.folder || "", (folders.get(n.folder || "") || 0) + 1);
    const asked = text(q, 200).trim();
    let rows = asked ? await store.search(asked, { limit: 60, quick: true }) : all;
    if (typeof folder === "string") rows = rows.filter((n) => (n.folder || "") === folder);
    return { vault: store.vaultStatus().enabled, total: all.length, folders: [...folders].filter(([name]) => name).sort((a, b) => a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count })), notes: rows.slice(0, 80).map(row) };
  },
  open: ({ id }) => full(open(id)),
  create({ title, body, folder }) {
    if (!text(title, 200).trim() && !text(body, 200).trim()) throw fail(422, "Write something first.");
    const made = require("./notes.cjs").create({ title: text(title, 120).trim(), body: text(body, 200000), folder: text(folder, 200) || null });
    if (!made?.id) throw fail(500, "Could not create the note.");
    return full(made);
  },
  // `base` is the text the phone started from, so work done in Obsidian meanwhile is never lost.
  save({ id, base, body }) {
    const now = open(id);
    if (String(now.body || "") !== String(base ?? "")) return { changed: true, note: full(now) };
    if (!require("./notes.cjs").update(noteId(id), { body: text(body, 400000) })) throw fail(500, "Could not save the note.");
    return { note: full(open(id)) };
  },
  append({ id, text: more }) {
    const now = open(id), add = text(more, 20000).trim();
    if (!add) throw fail(422, "Write something first.");
    if (require("./notes.cjs").vaultStatus().enabled) require("./notes-vault.cjs").append(noteId(id), add);
    else require("./notes.cjs").update(noteId(id), { body: `${String(now.body || "").trimEnd()}\n\n${add}\n`.trimStart() });
    return { note: full(open(id)) };
  },
  line({ id, action, line, raw, text: words }) {
    const r = require("./note-lists.cjs").edit({ id: noteId(id), action, line, raw, text: words });
    return { changed: !!r.changed, note: full(open(id)) };
  },
  async ask({ id, question, task }) {
    const store = require("./notes.cjs"), ask = require("./notes-ask.cjs"), ollama = require("./ollama.cjs");
    const note = id ? open(id) : null;
    const p = task ? ask.taskPrompt(String(task), note) : ask.askPrompt(text(question, 1000), store.list({ limit: 2000 }), note);
    const model = await ollama.onDeviceModel();
    if (!model) throw fail(409, "Start Ollama on your PC to ask your notes.");
    const r = await ollama.chatStream({ numCtx: 8192, think: false, keepAlive: "15m", localOnly: true, model, system: p.system, messages: [{ role: "user", content: p.user }], temperature: 0.2, onDelta: () => {} });
    if (!r.ok) throw fail(409, /fetch failed|ECONN/i.test(r.error || "") ? "Start Ollama on your PC to ask your notes." : r.error || "No answer.");
    return { text: r.content, heading: p.heading || "", sources: task || id ? [] : ask.cited(r.content, p.sources) };
  },
};

// ── days and time ────────────────────────────────────────────────────────────
function day({ date }) {
  const phone = require("./phone-tasks.cjs");
  const s = require("./day-recap.cjs").state(date || undefined);
  const rows = new Map(s.open.map((t) => [t.id, db.rawTask(t.id)]).filter(([, t]) => t));
  const shaped = new Map(phone.shapeAll([...rows.values()]).map((t, i) => [[...rows.keys()][i], t]));
  return { ...s, open: s.open.filter((t) => shaped.has(t.id)).map((t) => ({ task: shaped.get(t.id), due: t.due, to: phone.toPhone(t.patch.deadline) })) };
}
function time({ date }) {
  const s = require("./focus-assist.cjs").history({ days: 1, ...(date ? { date } : {}) });
  const week = require("./focus-assist.cjs").history({ days: 30, ...(date ? { date } : {}) });
  // Two weeks with their empty days, so the phone can say how this one compares.
  const now = new Date(), last = new Date(date ? `${date}T12:00:00Z` : now - now.getTimezoneOffset() * 60000);
  const days = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [new Date(last - i * 86400000).toISOString().slice(0, 10), 0]));
  for (const r of week.rows) if (r.category === "productive" && r.date in days) days[r.date] += (Number(r.seconds) || 0) / 60;
  return {
    rows: s.rows.map((r) => ({ id: r.id, title: r.title, kind: r.category, from: r.started_at, to: r.ended_at, minutes: Math.max(1, Math.round((Number(r.seconds) || 0) / 60)) })),
    done: s.completed.map((t) => ({ title: t.title, at: t.completed_at })),
    totals: Object.fromEntries(Object.entries(s.totals).map(([k, v]) => [k, Math.round(v / 60)])),
    days: Object.fromEntries(Object.entries(days).map(([k, v]) => [k, Math.round(v)])), first: s.first || null, before: s.before || null,
  };
}
/** Time that has passed already. A finished task can still have its time added. */
function log({ title, kind, minutes, end, task_id }, { task }) {
  const linked = task_id ? task(task_id) : null;
  const name = linked?.title || text(title, 180).trim();
  const mode = ["focus", "rest", "leisure"].includes(kind) ? kind : "focus";
  let r;
  try {
    r = require("./focus-assist.cjs").manual({ mode, title: name, outcome: name, planned_minutes: Math.round(Number(minutes)), end: end || new Date().toISOString(), ...(linked && !linked.completed ? { task_id: linked.id } : {}) });
  } catch (e) { throw fail(409, e.message); }
  if (linked?.completed && r.saved?.id)
    db._db().prepare("UPDATE timer_segments SET task_id=? WHERE block_start=(SELECT block_start FROM timer_segments WHERE activity_id=?)").run(linked.id, r.saved.id);
  return { ok: true, minutes: Math.round(r.saved?.minutes || 0) };
}

// ── protection ───────────────────────────────────────────────────────────────
function shieldState() {
  const s = require("./shield.cjs").state();
  return { mode: s.mode, only: s.only, groups: s.groups, blocked: s.blocked, allowed: s.allowed, fixed: s.fixed, focusing: s.focusing, now: s.session?.mode || null, pulls: s.pulls };
}

// ── the day's plan ───────────────────────────────────────────────────────────
// What was last proposed to each phone, so "Add" saves exactly the rows that were shown.
const plans = new Map();
function planDay({ date }, { device }) {
  const planner = require("./day-plan.cjs"), draft = planner.plan(new Date(), date ? { date } : {});
  plans.set(device.id, draft);
  return { date: draft.date, rows: draft.rows.map((r) => ({ title: r.title, detail: r.detail, kind: r.kind, start: r.from, end: r.to, fixed: !!r.fixed })), left: draft.left.map((l) => l.title) };
}
function planSave({ out }, { device, hooks }) {
  const draft = plans.get(device.id);
  if (!draft) throw fail(409, "Plan the day again first.");
  const skip = new Set(Array.isArray(out) ? out.map(String) : []);
  const ids = require("./day-plan.cjs").save({ date: draft.date, rows: draft.rows.filter((r) => !skip.has(r.from)) });
  plans.delete(device.id);
  hooks.onChange?.();
  return { ids, blocks: require("./routine.cjs").dayForSync().blocks };
}
function planUndo({ ids }, { hooks }) {
  require("./day-plan.cjs").undo((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger).slice(0, 20));
  hooks.onChange?.();
  return { blocks: require("./routine.cjs").dayForSync().blocks };
}

// Recaps, for the user's own phone: the words, how the time went and small pictures.
const shared = () => db.getSetting("recall.sync") !== "0";
const recaps = {
  list({ offset }) {
    if (!shared()) return { off: true, recaps: [] };
    const live = require("./recall.cjs").status();
    return { live: live.active ? live.focusTask || "your screen" : null,
      recaps: require("./recall-history.cjs").page({ limit: 15, offset: +offset || 0 }).map(({ id, started_at, ended_at, summary, focus_task, verdict }) =>
        ({ id, started_at, ended_at, title: focus_task || "", line: text(summary, 240), verdict })) };
  },
  open({ id }) {
    const r = shared() && require("./recall-history.cjs").one(id);
    if (!r) throw fail(404, "This recap was deleted.");
    const from = Date.parse(r.started_at), total = Date.parse(r.ended_at) - from;
    const pics = r.shots.map((s) => ({ ts: s.at, b64: s.src.split(",")[1] }));
    return {
      id: r.id, started_at: r.started_at, ended_at: r.ended_at, title: r.focus_task || "", summary: r.summary, verdict: r.verdict, next: r.next_step || "",
      // How the time went, as parts of the whole.
      strip: (r.focus_task && total > 0 && r.log?.strip || []).map((s) => ({ kind: s.kind, at: (s.from - from) / total, size: (s.to - s.from) / total, ms: s.to - s.from })),
      pages: (r.chapters || []).slice(0, 12).map((p) => ({ at: p.at, name: p.name, heads: p.heads.filter((h) => h !== p.name).slice(0, 3).join(", ") })),
      pictures: require("./recall-pictures.cjs").pick(pics, 5, require("./recall-pictures.cjs").SMALL).map(({ ts, b64 }) => ({ ts, b64 })),
    };
  },
  remove({ id }) { require("./recall.cjs").deleteSummary(Number(id)); return { ok: true }; },
  clear() { require("./recall.cjs").clearSummaries(); return { ok: true }; },
};

const calls = {
  "recaps/list": (b) => recaps.list(b), "recaps/open": (b) => recaps.open(b), "recaps/remove": (b) => recaps.remove(b), "recaps/clear": () => recaps.clear(),
  "plan/day": planDay, "plan/save": planSave, "plan/undo": planUndo,
  "notes/list": (b) => notes.list(b), "notes/open": (b) => notes.open(b), "notes/create": (b) => notes.create(b), "notes/save": (b) => notes.save(b),
  "notes/append": (b) => notes.append(b), "notes/line": (b) => notes.line(b), "notes/ask": (b) => notes.ask(b),
  day, time, log: (b, ctx) => { const r = log(b, ctx); ctx.hooks.onChange?.(); return r; },
  health: (b) => require("./fitness.cjs").fromPhone(b, { classes: require("./timetable.cjs").today()?.classes }),
  "health/watch": (b) => require("./fitness.cjs").handOver(b),
  limits: (b, ctx) => require("./limits.cjs").trade(b, { changed: ctx.hooks.limitsChanged }),
  "shield/state": () => shieldState(),
  "shield/save": (b, ctx) => {
    const { mode, only, skip, blocked, allowed, lockNow } = b;
    const r = ctx.hooks.shieldSave ? ctx.hooks.shieldSave({ mode, only, skip, blocked, allowed, lockNow }) : (require("./shield.cjs").save({ mode, only, skip, blocked, allowed }), { ok: true });
    if (r?.ok === false) throw fail(409, r.error);
    return shieldState();
  },
  "shield/apps": async (_b, ctx) => ({ apps: (await ctx.hooks.shieldApps?.()) || [] }),
  "journal/hello": (b, ctx) => journal.hello(ctx.device),
  "journal/open": (b, ctx) => journal.open(ctx.device, b),
  "journal/call": (b, ctx) => journal.call(ctx.device, b, ctx.hooks),
};

/** One call from the phone. `ctx`: device, hooks from main and task(id) for the phone's task ids. */
async function run(what, body, ctx) {
  const fn = Object.hasOwn(calls, what) ? calls[what] : null;
  if (!fn) throw fail(404, "Update the app on your PC to use this.");
  if (body?.date && !DAY.test(String(body.date))) throw fail(422, "Bad date");
  try { return await fn(body || {}, ctx); }
  catch (e) { if (!e.status) e.status = 409; throw e; }
}
module.exports = { run };
