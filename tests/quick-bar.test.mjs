import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { intent, isQuestion, rows } from "../src/lib/quick-bar.mjs";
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
