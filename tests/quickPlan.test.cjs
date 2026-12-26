const test = require("node:test");
const assert = require("node:assert/strict");
const { quickPlan, urgency, busyIntervals } = require("../electron/services/quickPlan.cjs");
const probe = require("../electron/services/foregroundProbe.cjs");

const at = (h, m = 0) => new Date(2026, 9, 19, h, m);
const toMin = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };

test("urgency: overdue < due soon < no deadline; priority breaks ties", () => {
  const now = at(9);
  const overdue = { deadline: new Date(2026, 9, 18, 12).toISOString(), priority: 3 };
  const soon = { deadline: new Date(2026, 9, 19, 18).toISOString(), priority: 3 };
  const none1 = { priority: 1 };
  const none3 = { priority: 3 };
  assert.ok(urgency(overdue, now) < urgency(soon, now));
  assert.ok(urgency(soon, now) < urgency(none1, now));
  assert.ok(urgency(none1, now) < urgency(none3, now));
});

test("plans most urgent first, starting at the next 5 minutes", () => {
  const r = quickPlan({
    tasks: [
      { id: 1, title: "Someday", priority: 3, estimated_minutes: 30 },
      { id: 2, title: "Due tonight", priority: 2, deadline: new Date(2026, 9, 19, 21).toISOString(), estimated_minutes: 30 },
    ],
  }, { now: at(9, 2) });
  assert.equal(r.ok, true);
  assert.equal(r.via, "offline");
  assert.equal(r.plan[0].taskId, 2);
  assert.equal(r.plan[0].start, "09:05");
  assert.equal(r.plan[0].reason, "Due today");
  assert.equal(r.plan[1].taskId, 1);
  assert.equal(r.plan[1].start, "09:35");
});

test("never overlaps classes; jumps past gaps that are too small", () => {
  const r = quickPlan({
    tasks: [{ id: 1, title: "Essay", estimated_minutes: 60 }],
    classes: [{ start_time: "09:10", end_time: "10:00", subject: "DBMS" }],
  }, { now: at(9) });
  const b = r.plan[0];
  assert.equal(b.start, "10:00");
  assert.equal(b.duration, 60);
  for (const blk of r.plan) {
    const s = toMin(blk.start), e = s + blk.duration;
    assert.ok(e <= toMin("09:10") || s >= toMin("10:00"), `${blk.start} overlaps class`);
  }
});

test("long tasks split at the energy cap, with a break after 90 min", () => {
  const r = quickPlan({ tasks: [{ id: 1, title: "Project", estimated_minutes: 180 }], energyCap: 60 }, { now: at(8) });
  const titles = r.plan.map((b) => b.title);
  assert.deepEqual(titles.slice(0, 2), ["Project (1/3)", "Project (2/3)"]);
  assert.ok(titles.some((t) => /^Break/.test(t)), "has a break");
  const work = r.plan.filter((b) => b.taskId === 1).reduce((a, b) => a + b.duration, 0);
  assert.equal(work, 180);
});

test("running timer is busy time", () => {
  const now = at(14);
  const busy = busyIntervals({ activeTimer: { started_at: new Date(2026, 9, 19, 13, 50).toISOString(), planned_minutes: 30, title: "Timer" }, now });
  assert.equal(busy.length, 1);
  assert.equal(busy[0].e - busy[0].s, 20);
  const r = quickPlan({ tasks: [{ id: 1, title: "A", estimated_minutes: 25 }], activeTimer: { started_at: new Date(2026, 9, 19, 13, 50).toISOString(), planned_minutes: 30 } }, { now });
  assert.equal(r.plan[0].start, "14:20");
});

test("late night: no room gives a skip, not a crash", () => {
  const r = quickPlan({ tasks: [{ id: 1, title: "A", estimated_minutes: 60 }] }, { now: at(22, 55) });
  assert.equal(r.plan.length, 0);
  assert.equal(r.skip.length, 1);
});

test("completed tasks are ignored", () => {
  const r = quickPlan({ tasks: [{ id: 1, title: "Done", completed: 1 }] }, { now: at(9) });
  assert.equal(r.plan.length, 0);
  assert.match(r.summary, /No open tasks/);
});

test("foreground probe script embeds the parent pid and the fullscreen checks", () => {
  const s = probe._script(4242);
  assert.match(s, /Get-Process -Id 4242/);
  assert.match(s, /IsZoomed/);
  assert.match(s, /MonitorFromWindow/);
});
