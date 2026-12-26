import test from "node:test";
import assert from "node:assert/strict";
import { uniquePeers, buildCpIndex, recentSolves, weekSolves, standing, networkComparison, cfTone, displayTags } from "../src/lib/network.js";

const NOW = new Date("2026-10-18T12:00:00Z").getTime();
const ago = (d) => new Date(NOW - d * 86400000).toISOString();

test("recentSolves counts distinct accepted problems in the window", () => {
  const stats = { submissions: [
    { problem_id: "two-sum", verdict: "Accepted", submitted_at: ago(1) },
    { problem_id: "two-sum", verdict: "Accepted", submitted_at: ago(2) },
    { problem_id: "lru", verdict: "Wrong Answer", submitted_at: ago(1) },
    { problem_id: "1900_A", verdict: "OK", submitted_at: ago(3) },
    { problem_id: "old", verdict: "AC", submitted_at: ago(9) },
  ] };
  assert.equal(recentSolves(stats, NOW), 2);
  assert.equal(recentSolves(stats, NOW, 30), 3);
  assert.equal(recentSolves(null, NOW), 0);
});

test("buildCpIndex keys by person and skips errored rows", () => {
  const idx = buildCpIndex({ leetcode: [{ person_id: 1, totalSolved: 10 }, { person_id: 2, error: "rate limited" }], codeforces: [{ person_id: 1, rating: 1500 }] });
  assert.deepEqual(Object.keys(idx), ["1"]);
  assert.equal(idx[1].codeforces.rating, 1500);
});

test("standing: rank, median, the next person to pass", () => {
  const s = standing(150, [{ name: "A", value: 400 }, { name: "B", value: 160 }, { name: "C", value: 90 }, { name: "D", value: 0 }]);
  assert.equal(s.rank, 3);
  assert.equal(s.of, 4);
  assert.equal(s.median, 160);
  assert.deepEqual(s.next, { name: "B", gap: 11 });
  assert.equal(s.top.name, "A");
  assert.equal(standing(500, [{ name: "A", value: 400 }]).next, null);
  assert.equal(standing(0, [{ name: "A", value: 400 }]).rank, null);
});

test("networkComparison combines LeetCode, Codeforces and this-week solves", () => {
  const people = { 1: { name: "Aarav" }, 2: { name: "Diya" } };
  const index = buildCpIndex({
    leetcode: [
      { person_id: 1, totalSolved: 412, stats: { submissions: [{ problem_id: "a", verdict: "Accepted", submitted_at: new Date(Date.now() - 86400000).toISOString() }] } },
      { person_id: 2, totalSolved: 238, stats: { submissions: [] } },
    ],
    codeforces: [{ person_id: 1, rating: 1520, stats: { submissions: [] } }],
  });
  const self = { leetcode: { ok: true, totalSolved: 300, submissions: [] }, codeforces: { ok: true, rating: 1600, submissions: [] } };
  const c = networkComparison(self, index, people);
  assert.equal(c.hasSelf, true);
  assert.equal(c.leetcode.rank, 2);
  assert.deepEqual(c.leetcode.next, { name: "Aarav", gap: 113 });
  assert.equal(c.codeforces.rank, 1);
  assert.deepEqual(c.week.leaders.map((l) => l.name), ["Aarav"]);
  assert.equal(networkComparison(null, index, people).hasSelf, false);
});

test("weekSolves accepts self-cache shape and index shape", () => {
  const sub = [{ problem_id: "x", verdict: "OK", submitted_at: new Date().toISOString() }];
  assert.equal(weekSolves({ codeforces: { submissions: sub } }), 1);
  assert.equal(weekSolves({ codeforces: { stats: { submissions: sub } } }), 1);
});

test("cfTone and displayTags", () => {
  assert.equal(cfTone("candidate master"), "violet");
  assert.equal(cfTone("specialist"), "teal");
  assert.equal(cfTone(undefined), "gray");
  assert.deepEqual(displayTags(["following", "classmate", "dsa", "ml", "web"]), ["classmate", "dsa", "ml"]);
});

test("standings drop duplicate and own handles per platform even under a People filter",()=>{
  const self={leetcode:{handle:'Me',totalSolved:20},codeforces:{handle:'cf-me',rating:800}};
  const peers={
    1:{leetcode:{handle:'me',totalSolved:77},codeforces:{handle:'friend',rating:810,person_name:'Kai'}},
    2:{leetcode:{handle:'other',totalSolved:24,person_name:'Lee'},codeforces:{handle:'FRIEND',rating:810}},
    3:{leetcode:{handle:'OTHER',totalSolved:24},codeforces:{handle:'cf-me',rating:920}},
  };
  assert.deepEqual(Object.keys(uniquePeers(self,peers)),['1','2']);
  const result=networkComparison(self,peers,{});
  assert.equal(result.leetcode.of,2);
  assert.equal(result.codeforces.rank,2);
  assert.deepEqual(result.leetcode.next,{name:'Lee',gap:5});
  assert.deepEqual(result.codeforces.next,{name:'Kai',gap:11});
});
