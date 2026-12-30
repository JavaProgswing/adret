import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { due, intent, isQuestion, mark, rows } from "../src/lib/quick-bar.mjs";
import { THEME_PRESETS, buttonFill, contrast, legible, luminance } from "../src/lib/themes.js";
const parse = createRequire(import.meta.url)("../electron/services/quick-parse.cjs");
const now = new Date(2026, 11, 26, 10, 0);

test("prefixes choose what is added, and plain text has none", () => {
  assert.deepEqual(intent("note: buy lamp"), { kind: "note", body: "buy lamp" });
  assert.deepEqual(intent("j: long day"), { kind: "journal", body: "long day" });
  assert.deepEqual(intent("? what is due"), { kind: "ask", body: "what is due" });
  assert.equal(intent("journal club notes").kind, "");
});
test("questions put the assistant first, anything else can become a task", () => {
  assert.ok(isQuestion("what is due this week"));
  assert.ok(!isQuestion("buy lamp"));
  assert.equal(rows({ text: "what is due this week" })[0].type, "ask");
  const plain = rows({ text: "buy lamp", found: { task: parse.task("buy lamp", now) } });
  assert.deepEqual(plain.map((r) => r.key), ["add-task", "add-note", "ask"]);
});
test("a page, a setting and a saved item are all found from one box", () => {
  const list = rows({ text: "overlay", found: { rows: [{ kind: "note", id: "a.md", title: "Overlay ideas" }] } });
  assert.equal(list[0].type, "note");
  assert.ok(list.some((r) => r.type === "setting" && r.title === "Focus overlay"));
  assert.equal(rows({ text: "journal" })[0].open.route, "journal");
  const passing = rows({ text: "overlay", found: { rows: [{ kind: "task", id: 3, title: "Data loader", score: 3 }] } });
  assert.ok(passing.findIndex((r) => r.title === "Focus overlay") < passing.findIndex((r) => r.title === "Data loader"));
});
test("pages are found by what is on them, not only by their name", () => {
  for (const [text, route] of [["recaps", "focus-sessions"], ["session history", "focus-sessions"], ["habits", "plan-habits"], ["sites", "focus-shield"], ["locked", "focus-shield"], ["tasks", "plan"]]) {
    const hit = rows({ text }).find((r) => r.type === "page");
    assert.equal(hit?.open.route, route, text);
  }
});
test("task text gives up its day, length and priority, and keeps names that look like days", () => {
  const t = parse.task("finish lab report tomorrow 1h p1", now);
  assert.equal(t.title, "finish lab report");
  assert.equal(t.minutes, 60);
  assert.equal(t.priority, 1);
  assert.match(t.due, /^2026-12-27/);
  assert.equal(parse.task("Sat scores", now).due, null);
  assert.deepEqual(parse.focus("50m Two Sum"), { minutes: 50, title: "Two Sum" });
});
test("theme colours are moved only as far as they need to be read", () => {
  assert.equal(legible("#8fb8ef", ["#14171b"]), "#8fb8ef");
  for (const p of THEME_PRESETS.filter((x) => x.vars?.["--bg"])) {
    const on = [p.vars["--bg"], p.vars["--bg-elev"], p.vars["--bg-elev-2"]];
    for (const key of ["--text-faint", "--accent", "--productive", "--distraction"]) if (p.vars[key])
      for (const bg of on) assert.ok(contrast(legible(p.vars[key], on), bg) >= 4.2, `${p.id} ${key}`);
  }
  assert.ok(contrast(legible("#fbbf24", ["#ffffff"]), "#ffffff") >= 4.2);
});

test('the main button is readable in every theme', () => {
  for (const p of THEME_PRESETS) {
    const fill = buttonFill(p.preview.accent);
    assert.ok(contrast(fill, luminance(fill) > 0.2 ? '#080b10' : '#ffffff') >= 4.5, `${p.id} ${fill}`);
  }
  assert.equal(buttonFill('#fbbf24'), '#fbbf24');
  assert.equal(buttonFill('red'), 'red');
});

test("a colour made legible keeps its hue", () => {
  const spread = (hex) => { const n = hex.slice(1).match(/../g).map((x) => parseInt(x, 16)); return Math.max(...n) - Math.min(...n); };
  for (const tint of ["#8ac4ff", "#62c48d", "#ff9a6c", "#eeb062"]) {
    const dark = legible(tint, ["#ffffff", "#f4f6f8"]);
    assert.ok(contrast(dark, "#f4f6f8") >= 4.2 && spread(dark) > 80, `${tint} became ${dark}`);
  }
});
test("a deadline reads as a day, and a missed one says so", () => {
  const at = (d, h = 18) => new Date(2026, 11, d, h).toISOString();
  assert.match(due(at(26), now), /^Due today/);
  assert.match(due(at(27), now), /^Due tomorrow/);
  assert.match(due(at(29), now), /^Due Tuesday/);
  assert.match(due(at(20), now), /^Was due/);
});
test("the letters that matched are marked, and nothing is lost", () => {
  assert.deepEqual(mark("Two graph problems", "graph"), [["Two ", false], ["graph", true], [" problems", false]]);
  assert.deepEqual(mark("Plain", "zzz"), [["Plain", false]]);
});
test("each group has one heading, and a suggested task is not listed twice", () => {
  const soon = new Date(Date.now() + 864e5).toISOString();
  const list = rows({ text: "", found: { rows: [{ kind: "task", id: 1, title: "Report", deadline: soon }, { kind: "task", id: 2, title: "Slides", deadline: soon }], tips: [{ title: "Report is due", start: { task_id: 1, minutes: 50 } }] } });
  const heads = list.map((r) => r.head).filter(Boolean);
  assert.equal(new Set(heads).size, heads.length);
  assert.ok(!list.some((r) => r.title === "Report"));
});
test("a question box takes its button from the question", async () => {
  const { split, verb } = await import("../src/lib/ask.js");
  assert.deepEqual(split("Delete this class? Tasks stay."), { title: "Delete this class?", detail: "Tasks stay." });
  assert.equal(verb("Delete this class?"), "Delete");
  assert.equal(verb("Start again?"), "Yes");
});
