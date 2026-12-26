const test = require("node:test");
const assert = require("node:assert/strict");
const { summarize, levelFor, streakOf, pointsFor, RULES } = require("../electron/services/points/score.cjs");

const TODAY = "2026-10-19";

test("task points: base, urgent and on-time bonuses", () => {
  assert.equal(pointsFor({ kind: "task", priority: 3 }, RULES), 10);
  assert.equal(pointsFor({ kind: "task", priority: 1 }, RULES), 15);
  assert.equal(pointsFor({ kind: "task", priority: 2, onTime: true }, RULES), 20);
  assert.equal(pointsFor({ kind: "followup" }, RULES), 15);
});

test("journal needs a few words; long entries earn more", () => {
  assert.equal(pointsFor({ kind: "journal", words: 5 }, RULES), 0);
  assert.equal(pointsFor({ kind: "journal", words: 40 }, RULES), 10);
  assert.equal(pointsFor({ kind: "journal", words: 200 }, RULES), 15);
});

test("focus is capped per day, notes too, peer notes are not", () => {
  const events = [
    { date: TODAY, kind: "focus", minutes: 200, completed: true },
    { date: TODAY, kind: "focus", minutes: 120 },
    ...Array.from({ length: 8 }, (_, i) => ({ date: TODAY, kind: "note", label: "n" + i })),
    { date: TODAY, kind: "note", peer: true, label: "Topic - RAG" },
  ];
  const s = summarize(events, { today: TODAY, days: 7 });
  const part = (k) => s.today.parts.find((p) => p.key === k)?.points || 0;
  assert.equal(part("focus"), RULES.focusDailyCap);
  assert.equal(part("notes"), RULES.noteDailyCap);
  assert.equal(part("peers"), RULES.peerNote);
});

test("streaks: current ends today or yesterday, best is remembered", () => {
  const dates = ["2026-10-10", "2026-10-11", "2026-10-12", "2026-10-17", "2026-10-18"];
  assert.deepEqual(streakOf(dates, TODAY), { current: 2, best: 3, doneToday: false });
  assert.equal(streakOf([...dates, TODAY], TODAY).current, 3);
  assert.equal(streakOf(["2026-10-01"], TODAY).current, 0);
});

test("journal streak pays an increasing, capped bonus", () => {
  const days = ["2026-10-13", "2026-10-14", "2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18", TODAY, ];
  const events = days.map((d) => ({ date: d, kind: "journal", words: 50 }));
  const s = summarize(events, { today: TODAY, days: 7 });
  const byDate = Object.fromEntries(s.days.map((d) => [d.date, d.parts.streaks || 0]));
  assert.equal(byDate["2026-10-13"], 0);
  assert.equal(byDate["2026-10-14"], 2);
  assert.equal(byDate["2026-10-16"], 6);
  assert.equal(byDate[TODAY], RULES.streakCap);
  assert.equal(s.streaks.journal.current, 7);
  assert.ok(s.achievements.find((a) => a.id === "journal-7").earned);
});

test("levels grow: 0, 100, 300, 600…", () => {
  assert.equal(levelFor(0).level, 1);
  assert.equal(levelFor(99).level, 1);
  assert.equal(levelFor(100).level, 2);
  assert.equal(levelFor(299).level, 2);
  assert.equal(levelFor(300).level, 3);
  const l = levelFor(450);
  assert.equal(l.level, 3);
  assert.equal(l.into, 150);
  assert.equal(l.span, 300);
});

test("summary shape: days window, today breakdown, recent feed newest first", () => {
  const events = [
    { date: "2026-10-18", at: "2026-10-18T10:00:00Z", kind: "solve", label: "LeetCode: two-sum", rating: null },
    { date: TODAY, at: "2026-10-19T09:00:00Z", kind: "task", label: "OS assignment", priority: 1 },
    { date: TODAY, at: "2026-10-19T11:00:00Z", kind: "solve", label: "Codeforces: 1900A", rating: 1700 },
  ];
  const s = summarize(events, { today: TODAY, days: 14 });
  assert.equal(s.days.length, 14);
  assert.equal(s.days.at(-1).date, TODAY);
  assert.equal(s.today.total, 15 + 15 + 2); // task P1 + hard solve + practice streak day 2
  assert.equal(s.recent[0].label, "Codeforces: 1900A");
  assert.equal(s.streaks.practice.current, 2);
  assert.equal(s.counts.solves, 2);
});
