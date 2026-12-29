// Run: npm test   (node --test, no extra dependencies)
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const md = require("../electron/services/obsidian/markdown.cjs");
const rv = require("../electron/services/obsidian/review.cjs");

const D = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

test("formatMoment handles common Obsidian daily-note formats", () => {
  const d = D(2026, 10, 7);
  assert.equal(md.formatMoment(d, "YYYY-MM-DD"), "2026-10-07");
  assert.equal(md.formatMoment(d, "DD.MM.YYYY"), "07.10.2026");
  assert.equal(md.formatMoment(d, "YYYY/MM/YYYY-MM-DD"), "2026/10/2026-10-07");
  assert.equal(md.formatMoment(d, "dddd, MMMM Do YYYY"), "Wednesday, October 7th 2026");
  assert.equal(md.formatMoment(d, "[Journal] YYYY-[W]WW"), "Journal 2026-W41");
  assert.equal(md.formatMoment(d, "YY.M.D"), "26.10.7");
  assert.equal(md.formatMoment(D(2026, 10, 11), "Do"), "11th");
  assert.equal(md.formatMoment(D(2026, 10, 22), "Do"), "22nd");
});

test("isoWeek matches ISO-8601 at year boundaries", () => {
  assert.deepEqual(md.isoWeek(D(2026, 10, 18)), { year: 2026, week: 42 });
  assert.deepEqual(md.isoWeek(D(2021, 1, 3)), { year: 2020, week: 53 });
  assert.deepEqual(md.isoWeek(D(2024, 12, 30)), { year: 2025, week: 1 });
});

test("dailyNotePath uses folder and adds .md", () => {
  assert.equal(md.dailyNotePath(D(2026, 10, 18), "", "YYYY-MM-DD"), "2026-10-18.md");
  assert.equal(md.dailyNotePath(D(2026, 10, 18), "/Daily/", "YYYY-MM-DD"), "Daily/2026-10-18.md");
  assert.equal(md.dailyNotePath(D(2026, 10, 18), "Journal", "YYYY/MM/DD"), "Journal/2026/10/18.md");
});

test("resolveInVault refuses escaping paths", () => {
  const vault = path.join(require("node:os").tmpdir(), "vault-x");
  assert.ok(md.resolveInVault(vault, "NOTES/Inbox").endsWith(path.join("vault-x", "NOTES", "Inbox.md")));
  assert.throws(() => md.resolveInVault(vault, "../outside.md"));
  // Elsewhere a backslash is a letter like any other, so this stays inside the vault there.
  if (path.sep === "\\") assert.throws(() => md.resolveInVault(vault, "..\\..\\Windows\\x"));
});

test("openUri encodes vault and file", () => {
  assert.equal(md.openUri(path.join("some", "folder", "Obsidian Vault"), "NOTES/Inbox.md"),
    "obsidian://open?vault=Obsidian%20Vault&file=NOTES%2FInbox");
});

test("appendUnderHeading creates the section at the end", () => {
  assert.equal(md.appendUnderHeading("# Day\n\nsome text\n", "## Captured", ["- a"]), "# Day\n\nsome text\n\n## Captured\n- a\n");
  assert.equal(md.appendUnderHeading("", "## Captured", ["- a"]), "## Captured\n- a\n");
});

test("appendUnderHeading adds to the end of the section's own list", () => {
  const doc = "## Captured\n- one\n\n## Other\n- keep\n";
  assert.equal(md.appendUnderHeading(doc, "## Captured", ["- two"]), "## Captured\n- one\n- two\n\n## Other\n- keep\n");
  const withSub = "## Focus\n- 09:00 x\n\n### Adret summary\n- y\n## Next\n";
  assert.equal(md.appendUnderHeading(withSub, "## Focus", ["- z"]), "## Focus\n- 09:00 x\n- z\n\n### Adret summary\n- y\n## Next\n");
});

test("headings inside code fences are ignored", () => {
  const out = md.appendUnderHeading("```\n## Captured\n```\ntext\n", "## Captured", ["- a"]);
  assert.ok(out.startsWith("```\n## Captured\n```\n"));
  assert.ok(out.endsWith("\n## Captured\n- a\n"));
});

test("replaceSection replaces only the body and is idempotent", () => {
  const doc = "# D\n### Adret summary\n- old 1\n- old 2\n\n## Notes\nmine\n";
  const once = md.replaceSection(doc, "### Adret summary", ["- new"]);
  assert.equal(once, "# D\n### Adret summary\n- new\n\n## Notes\nmine\n");
  assert.equal(md.replaceSection(once, "### Adret summary", ["- new"]), once);
});

test("heading match is case-insensitive and level-exact; #tags are not headings", () => {
  assert.equal(md.findSection(["## captured", "x"], "## Captured")[0], 0);
  assert.equal(md.findSection(["### Captured"], "## Captured")[0], -1);
  assert.equal(md.headingLevel("#hashtag"), 0);
});

test("captureLines: bullets, task prefixes, multi-line", () => {
  const now = D(2026, 10, 18, 9, 5);
  assert.deepEqual(md.captureLines("call Sam #work", now), ["- 09:05 call Sam #work"]);
  for (const t of ["[] buy charger", "todo: buy charger", "- [ ] buy charger"]) {
    assert.deepEqual(md.captureLines(t, now), ["- [ ] buy charger"]);
  }
  assert.deepEqual(md.captureLines("x", now, true), ["- [ ] x"]);
  assert.deepEqual(md.captureLines("\nidea\n detail one\ndetail two\n\n", now), ["- 09:05 idea", "  detail one", "  detail two"]);
  assert.deepEqual(md.captureLines(" \n ", now), []);
});

test("applyTemplate fills Obsidian template variables", () => {
  const out = md.applyTemplate("# {{title}}\nCreated {{date:dddd}} {{time}}\n", D(2026, 10, 18, 8, 30), "2026-10-18");
  assert.equal(out, "# 2026-10-18\nCreated Sunday 08:30\n");
});

test("duration and focusLine", () => {
  assert.equal(rv.duration(5), "5m");
  assert.equal(rv.duration(60), "1h");
  assert.equal(rv.duration(95), "1h 35m");
  assert.equal(rv.focusLine({ title: "Two Sum set", kind: "DSA", startedAt: D(2026, 10, 18, 9, 0).toISOString(), minutes: 50, reason: "completed" }),
    "- 09:00–09:50 Two Sum set (50m, done) · DSA");
  assert.equal(rv.focusLine({ title: "Essay", startedAt: D(2026, 10, 18, 14, 0).toISOString(), minutes: 12, reason: "stopped" }),
    "- 14:00–14:12 Essay (12m, stopped)");
});

const summary = (over = {}) => ({
  totals: { productive: 110, distraction: 25, neutral: 15, rest: 0, leisure: 0, mobile: 40 },
  focusBlocks: [
    { title: "DSA", kind: "dsa", category: "productive", started_at: D(2026, 10, 13, 10).toISOString(), ended_at: D(2026, 10, 13, 10, 50).toISOString(), minutes: 50, note: "(completed)" },
    { title: "OS notes", kind: "academics", category: "productive", started_at: D(2026, 10, 13, 15).toISOString(), minutes: 60, note: "" },
    { title: "YouTube", category: "distraction", started_at: D(2026, 10, 13, 12).toISOString(), minutes: 25 },
  ],
  distractions: [{ app: "YouTube", minutes: 20 }, { app: "Reddit", minutes: 5 }, { app: "YouTube", minutes: 5 }],
  completedTasks: [{ title: "Lab 3" }, { title: "LC 121" }],
  zenSessions: [{}],
  topApps: [{ app: "Code", minutes: 80, category: "productive" }, { app: "YouTube", minutes: 25, category: "distraction" }],
  weeklyGoals: [{ title: "LeetCode", target: 10, progress: 4 }],
  dayNoteSummary: "PRIVATE JOURNAL TEXT",
  ...over,
});

test("daySummaryLines summarises and never leaks the journal", () => {
  const lines = rv.daySummaryLines(summary(), { weekLink: "Reviews/2026-W42" });
  assert.ok(lines.includes("- Focus: 1h 50m across 2 blocks"));
  assert.ok(lines.includes("- Distraction: 25m (YouTube 25m, Reddit 5m)"));
  assert.ok(lines.includes("- Done (2): Lab 3, LC 121"));
  assert.ok(lines.includes("- Top apps: Code 1h 20m"));
  assert.ok(lines.includes("- Weekly goals: LeetCode 4/10"));
  assert.ok(lines.includes("- Week: [[Reviews/2026-W42]]"));
  assert.ok(!lines.join("\n").includes("PRIVATE"));
});

test("weekStart, weekName, weekNotePath", () => {
  assert.equal(rv.weekStart(D(2026, 10, 18)).getDate(), 12);
  assert.equal(rv.weekName(D(2026, 10, 18)), "2026-W42");
  assert.equal(rv.weekNotePath("Reviews/", D(2026, 10, 18)), "Reviews/2026-W42.md");
});

test("weeklyNote: table links, totals, highlights, goals, user prompts, no journal", () => {
  const mon = D(2026, 10, 12);
  const days = Array.from({ length: 7 }, (_, i) => ({ date: new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i), summary: i === 1 ? summary() : null }));
  const note = rv.weeklyNote(days, (d) => md.formatMoment(d, "YYYY-MM-DD"));
  assert.ok(note.includes("week: 2026-W42"));
  assert.ok(note.includes("| [[2026-10-13\\|Tue 13]] | 1h 50m | 2 | 25m | 2 | 40m |"));
  assert.ok(note.includes("| **Total** | **1h 50m** | **2** | **25m** | **2** | **40m** |"));
  assert.ok(note.includes("- Best focus day: Tuesday (1h 50m)."));
  assert.ok(note.includes("- Most focused hour: 15:00–16:00."));
  assert.ok(note.includes("- [ ] LeetCode — 4/10"));
  assert.ok(note.includes("- 10:00–10:50 DSA (50m, done) · dsa"));
  assert.ok(note.includes("## What went well"));
  assert.ok(!note.includes("PRIVATE"));
  assert.equal(note.split("\n").filter((l) => l.startsWith("| ")).length, 10);
});

test("regenerating a weekly note keeps the user's reflections", () => {
  const mon = D(2026, 10, 12);
  const days = Array.from({ length: 7 }, (_, i) => ({ date: new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i), summary: null }));
  const link = (d) => md.formatMoment(d, "YYYY-MM-DD");
  let doc = rv.weeklyNote(days, link).replace("## What went well\n- ", "## What went well\n- shipped the parser");
  days[2].summary = summary();
  for (const [heading, body] of rv.weeklySections(days, link)) doc = md.replaceSection(doc, heading, body);
  assert.ok(doc.includes("- shipped the parser"));
  assert.ok(doc.includes("| [[2026-10-14\\|Wed 14]] | 1h 50m |"));
  assert.equal(doc.split("## Numbers").length, 2);
});

test("timerStats / timerLines", () => {
  const rows = [
    { app: "A", window_title: "dsa", started_at: D(2026, 10, 13, 21).toISOString(), minutes: 50, note: "focus (completed)" },
    { title: "B", kind: "dsa", started_at: D(2026, 10, 14, 21).toISOString(), minutes: 30, note: "" },
    { title: "C", category: "productive", started_at: D(2026, 10, 15, 9).toISOString(), minutes: 10, note: "(interrupted)" },
    { title: "zero", started_at: D(2026, 10, 15, 9).toISOString(), minutes: 0, note: "" },
  ];
  const st = rv.timerStats(rows);
  assert.equal(st.count, 3);
  assert.equal(st.total, 90);
  assert.equal(st.completionRate, 33);
  assert.deepEqual(st.ended, { completed: 1, stopped: 1, interrupted: 1, cancelled: 0 });
  assert.equal(st.topHour, 21);
  assert.deepEqual(rv.timerLines(st).slice(0, 2), [
    "- 3 blocks, 1h 30m total · average 30m · longest 50m (A, Tue)",
    "- How they ended: 1 done · 1 stopped early · 1 switched (33% ran to the end)",
  ]);
  assert.match(rv.timerLines(rv.timerStats([]))[0], /No timer blocks/);
});

test("aiBullets cleans model output", () => {
  assert.deepEqual(rv.aiBullets("Sure! Here you go\n## Week\n1) **One**: a\n- two\n\n3. three", 2), ["- One: a", "- two"]);
});
