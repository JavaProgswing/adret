// Integration tests for electron/services/obsidian-daily.cjs against a real temp vault.
// db.cjs (Electron + native SQLite) is replaced by an in-memory fake via require.cache.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const settings = new Map();
let summaries = {};
const fakeDb = {
  getSetting: (k) => (settings.has(k) ? settings.get(k) : null),
  setSetting: (k, v) => settings.set(k, String(v)),
  daySummaryOn: (iso) => summaries[iso] || { totals: {}, focusBlocks: [], distractions: [], completedTasks: [], topApps: [], weeklyGoals: [] },
};
const dbPath = require.resolve("../electron/services/db.cjs");
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeDb };
const od = require("../electron/services/obsidian-daily.cjs");
// Never reach a real Ollama from tests; individual tests override this.
od.setLlm(async () => ({ ok: false, error: "no model in tests" }));

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function freshVault() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-vault-"));
  fs.mkdirSync(path.join(dir, ".obsidian"));
  settings.clear();
  summaries = {};
  settings.set("obsidian.vaultPath", dir);
  settings.set("obsidian.daily.enabled", "1");
  return dir;
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), "utf8");

test("nothing is written while disabled", async () => {
  const dir = freshVault();
  settings.set("obsidian.daily.enabled", "0");
  await assert.rejects(() => od.capture("x"), /off/);
  assert.equal(await od.logFocus({ title: "x", category: "productive", startedAt: new Date().toISOString(), minutes: 30, reason: "completed" }), null);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f !== ".obsidian"), []);
});

test("does not touch the Notes backend setting", async () => {
  const dir = freshVault();
  od.setVault(dir);
  assert.equal(fakeDb.getSetting("notes.vaultPath"), null);
});

test("capture goes into today's daily note and keeps existing text (CRLF preserved)", async () => {
  const dir = freshVault();
  const now = new Date(2026, 9, 18, 10, 30);
  const rel = `${iso(now)}.md`;
  fs.writeFileSync(path.join(dir, rel), "# Sunday\r\n\r\nPlan the week.\r\n");
  const r = await od.capture("ship the parser #apex", { now });
  await od.capture("[] revise OS unit 3", { now });
  assert.equal(r.note, rel);
  assert.equal(read(dir, rel), "# Sunday\r\n\r\nPlan the week.\r\n\r\n## Captured\r\n- 10:30 ship the parser #apex\r\n- [ ] revise OS unit 3\r\n");
  assert.ok(!fs.existsSync(path.join(dir, rel + ".apex-tmp")));
});

test("uses Obsidian's daily-notes folder, format and template", async () => {
  const dir = freshVault();
  fs.writeFileSync(path.join(dir, ".obsidian", "daily-notes.json"), JSON.stringify({ folder: "Daily", format: "DD-MM-YYYY", template: "Templates/Day" }));
  fs.mkdirSync(path.join(dir, "Templates"));
  fs.writeFileSync(path.join(dir, "Templates", "Day.md"), "# {{date:dddd D MMMM}}\n\n## Plan\n- \n");
  const now = new Date(2026, 9, 18, 9, 0);
  const r = await od.capture("first thought", { now });
  assert.equal(r.note, "Daily/18-10-2026.md");
  assert.equal(read(dir, "Daily/18-10-2026.md"), "# Sunday 18 October\n\n## Plan\n- \n\n## Captured\n- 09:00 first thought\n");
});

test("focus blocks: productive only by default, under ## Focus", async () => {
  const dir = freshVault();
  const start = new Date(2026, 9, 18, 9, 0);
  await od.logFocus({ title: "DSA", kind: "dsa", category: "productive", startedAt: start.toISOString(), endedAt: new Date(2026, 9, 18, 9, 50).toISOString(), minutes: 50, reason: "completed" });
  assert.equal(await od.logFocus({ title: "Nap", category: "rest", startedAt: start.toISOString(), minutes: 20, reason: "completed" }), null);
  assert.equal(await od.logFocus({ title: "tiny", category: "productive", startedAt: start.toISOString(), minutes: 0, reason: "stopped" }), null);
  assert.equal(read(dir, `${iso(start)}.md`), "## Focus\n- 09:00–09:50 DSA (50m, done) · dsa\n");
});

test("day summary sits inside Focus, is replaced not duplicated, and never includes the journal", async () => {
  const dir = freshVault();
  const day = new Date(2026, 9, 18, 9, 0);
  await od.logFocus({ title: "DSA", category: "productive", startedAt: day.toISOString(), minutes: 50, reason: "completed" });
  summaries[iso(day)] = {
    totals: { productive: 50, distraction: 10 },
    focusBlocks: [{ title: "DSA", category: "productive", started_at: day.toISOString(), minutes: 50, note: "(completed)" }],
    distractions: [{ app: "YouTube", minutes: 10 }],
    completedTasks: [{ title: "Lab 3" }],
    topApps: [],
    weeklyGoals: [],
    dayNoteSummary: "SECRET JOURNAL",
  };
  await od.writeDaySummary(iso(day));
  await od.capture("later thought", { now: new Date(2026, 9, 18, 18, 0) });
  await od.logFocus({ title: "OS", category: "productive", startedAt: new Date(2026, 9, 18, 19, 0).toISOString(), minutes: 30, reason: "stopped" });
  await od.writeDaySummary(iso(day));
  const text = read(dir, `${iso(day)}.md`);
  assert.equal(text,
    "## Focus\n- 09:00–09:50 DSA (50m, done)\n- 19:00–19:30 OS (30m, stopped)\n\n### Apex summary\n- Focus: 50m across 1 block\n- Timer: 1 block · 50m · 1 done · avg 50m\n- Distraction: 10m (YouTube 10m)\n- Tracked on desktop: 1h\n- Done (1): Lab 3\n\n## Captured\n- 18:00 later thought\n");
  assert.ok(!text.includes("SECRET"));
  assert.equal(settings.get(`obsidian.summary.${iso(day)}`), "1");
});

test("weekly review: created once, refreshed in place, user reflections kept", async () => {
  const dir = freshVault();
  const tue = new Date(2026, 9, 13);
  summaries[iso(tue)] = {
    totals: { productive: 120 },
    focusBlocks: [{ title: "Project", category: "productive", started_at: new Date(2026, 9, 13, 21).toISOString(), minutes: 120, note: "(completed)" }],
    distractions: [], completedTasks: [{ title: "Ship v1" }], topApps: [], weeklyGoals: [],
  };
  const r = await od.writeWeeklyReview(new Date(2026, 9, 15));
  assert.equal(r.note, "Reviews/2026-W42.md");
  let note = read(dir, r.note);
  assert.ok(note.includes("| [[2026-10-13\\|Tue 13]] | 2h | 1 |"));
  fs.writeFileSync(path.join(dir, r.note), note.replace("## What went well\n- ", "## What went well\n- finally shipped"));

  summaries[iso(new Date(2026, 9, 14))] = { totals: { productive: 30 }, focusBlocks: [], distractions: [], completedTasks: [], topApps: [], weeklyGoals: [] };
  await od.writeWeeklyReview(new Date(2026, 9, 15));
  note = read(dir, r.note);
  assert.ok(note.includes("- finally shipped"));
  assert.ok(note.includes("| [[2026-10-14\\|Wed 14]] | 30m |"));
  assert.equal(note.split("## Numbers").length, 2);
  assert.ok(note.includes("- Ship v1"));
});

test("back-fill writes missed summaries once, skips empty days", async () => {
  freshVault();
  const y = new Date(); y.setDate(y.getDate() - 1);
  const twoAgo = new Date(); twoAgo.setDate(twoAgo.getDate() - 2);
  summaries[iso(y)] = { totals: { productive: 25 }, focusBlocks: [], distractions: [], completedTasks: [], topApps: [], weeklyGoals: [] };
  const first = await od.backfillSummaries(3);
  const second = await od.backfillSummaries(3);
  assert.deepEqual(first, [iso(y)]);
  assert.deepEqual(second, []);
  assert.ok(!first.includes(iso(twoAgo)));
});

test("status reports vault, source, today's note and reason", () => {
  const dir = freshVault();
  const st = od.status();
  assert.equal(st.vault, dir);
  assert.equal(st.vaultSource, "daily");
  assert.equal(st.ready, true);
  assert.equal(st.daily.today, `${iso(new Date())}.md`);
  settings.set("obsidian.daily.enabled", "0");
  assert.match(od.status().reason, /off/);
});

// ── timer usage + local-model parts ───────────────────────────────────────
test("weekly review: Timer section from the week's timer rows", async () => {
  const dir = freshVault();
  od.setLlm(async () => ({ ok: false }));
  const mk = (d, h, min, note, kind = "dsa") => ({ source: "timer", app: "Block", window_title: kind, category: "productive", started_at: new Date(2026, 9, d, h).toISOString(), minutes: min, note });
  fakeDb.activitySessionsRange = () => [mk(13, 21, 50, "(completed)"), mk(14, 21, 25, ""), mk(15, 9, 90, "(completed)", "project"), { source: "tracker", app: "Code", minutes: 300 }];
  summaries[iso(new Date(2026, 9, 13))] = { totals: { productive: 50 }, focusBlocks: [], distractions: [], completedTasks: [], topApps: [], weeklyGoals: [] };
  const r = await od.writeWeeklyReview(new Date(2026, 9, 15));
  const note = read(dir, r.note);
  assert.ok(note.includes("## Timer\n- 3 blocks, 2h 45m total · average 55m · longest 1h 30m (Block, Thu)"));
  assert.ok(note.includes("- How they ended: 2 done · 1 stopped early (67% ran to the end)"));
  assert.ok(note.includes("- By kind: project 1h 30m · dsa 1h 15m"));
  assert.ok(note.includes("- You usually start around 21:00."));
  assert.ok(!note.includes("## Reflection"));
  assert.match(r.aiNote, /Ollama/);
  delete fakeDb.activitySessionsRange;
});

test("weekly review: AI reflection from numbers only, cleaned into 4 bullets, refreshed in place", async () => {
  const dir = freshVault();
  let seen = null;
  od.setLlm(async ({ system, user }) => { seen = { system, user }; return { ok: true, content: "Here's your reflection:\n1. **Observation**: 2h focus, mostly Tuesday.\n2. Night blocks worked.\n- Cut YouTube after 22:00.\n* Goal: 5 blocks of 50m.\n5. extra line" }; });
  summaries[iso(new Date(2026, 9, 13))] = { totals: { productive: 120, distraction: 30 }, focusBlocks: [], distractions: [{ app: "YouTube", minutes: 30 }], completedTasks: [{ title: "Ship v1" }], topApps: [], weeklyGoals: [], dayNoteSummary: "SECRET JOURNAL" };
  const r = await od.writeWeeklyReview(new Date(2026, 9, 15));
  let note = read(dir, r.note);
  assert.ok(note.includes("## Reflection (Apex AI)\n- Observation: 2h focus, mostly Tuesday.\n- Night blocks worked.\n- Cut YouTube after 22:00.\n- Goal: 5 blocks of 50m.\n"));
  assert.ok(!note.includes("extra line"));
  assert.ok(seen.user.includes("Tue: focus 2h") && seen.user.includes("YouTube 30m") && seen.user.includes("Ship v1"));
  assert.ok(!seen.user.includes("SECRET"));

  od.setLlm(async () => ({ ok: true, content: "- New observation.\n- Keep.\n- Change.\n- Goal." }));
  await od.writeWeeklyReview(new Date(2026, 9, 15));
  note = read(dir, r.note);
  assert.equal(note.split("## Reflection (Apex AI)").length, 2);
  assert.ok(note.includes("- New observation.") && !note.includes("Night blocks worked."));
});

test("day summary: AI 'Tomorrow' line uses open tasks; skipped when the model fails or is off", async () => {
  const dir = freshVault();
  const day = new Date(2026, 9, 18);
  summaries[iso(day)] = { totals: { productive: 40 }, focusBlocks: [], distractions: [], completedTasks: [], topApps: [], weeklyGoals: [],
    openTasks: [{ title: "OS assignment", deadline: "2026-10-20T17:00:00Z", priority: 1 }], dayNoteSummary: "SECRET" };
  let user = "";
  od.setLlm(async (p) => { user = p.user; return { ok: true, content: "Start with the OS assignment before class.\nextra" }; });
  await od.writeDaySummary(iso(day));
  assert.ok(read(dir, `${iso(day)}.md`).includes("- Tomorrow: Start with the OS assignment before class."));
  assert.ok(user.includes("OS assignment (due 2026-10-20) p1") && !user.includes("SECRET"));

  od.setLlm(async () => { throw new Error("down"); });
  await od.writeDaySummary(iso(day));
  assert.ok(!read(dir, `${iso(day)}.md`).includes("Tomorrow:"));

  settings.set("obsidian.daily.aiNextStep", "0");
  od.setLlm(async () => { throw new Error("must not be called"); });
  await od.writeDaySummary(iso(day));
  assert.ok(read(dir, `${iso(day)}.md`).includes("### Apex summary"));
});
