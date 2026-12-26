// Pure helpers for the Network (people) page: compare you against the people
// you follow, and surface who is actually active. No API calls here - fed by
// api.cp.leaderboard(platform) rows and api.cp.selfCached(). Unit tested in
// tests/network.test.mjs.

const ACCEPTED = new Set(["Accepted", "AC", "OK"]);
const DAY = 24 * 3600 * 1000;

/** { [personId]: { leetcode?: row, codeforces?: row, codechef?: row } } from leaderboard lists. */
export function buildCpIndex(lists) {
  const out = {};
  for (const [platform, rows] of Object.entries(lists || {})) {
    for (const r of rows || []) {
      if (!r || r.error || !r.person_id) continue;
      (out[r.person_id] ||= {})[platform] = r;
    }
  }
  return out;
}

/** Distinct problems accepted in the last `days` days, from a stats object's recent submissions. */
export function recentSolves(stats, now = Date.now(), days = 7) {
  const seen = new Set();
  for (const s of stats?.submissions || []) {
    if (!ACCEPTED.has(s.verdict)) continue;
    const t = new Date(s.submitted_at).getTime();
    if (Number.isFinite(t) && now - t <= days * DAY && t <= now + DAY) seen.add(s.problem_id || s.title);
  }
  return seen.size;
}

/** Solves this week across platforms for one person's cp index entry (or your self cache). */
export function weekSolves(entry, now = Date.now()) {
  if (!entry) return 0;
  return ["leetcode", "codeforces", "codechef"].reduce((n, p) => n + recentSolves(entry[p]?.stats || entry[p], now), 0);
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

/**
 * Where `mine` sits among `others` ([{ name, value }], higher is better).
 * rank is 1-based including you; `next` is the closest person above you.
 */
export function standing(mine, others) {
  const vals = (others || []).filter((o) => Number.isFinite(o.value) && o.value > 0);
  if (!Number.isFinite(mine) || mine <= 0) {
    return { rank: null, of: vals.length + 1, median: median(vals.map((o) => o.value)), next: null, top: vals.sort((a, b) => b.value - a.value)[0] || null };
  }
  const above = vals.filter((o) => o.value > mine).sort((a, b) => a.value - b.value);
  const top = [...vals].sort((a, b) => b.value - a.value)[0] || null;
  return {
    rank: above.length + 1,
    of: vals.length + 1,
    median: median(vals.map((o) => o.value)),
    next: above[0] ? { name: above[0].name, gap: above[0].value - mine + 1 } : null,
    top,
  };
}

// A synced account can appear in multiple imported contacts or be the user's own.
export function uniquePeers(self,index) {
  const seen = new Set();
  const key = (platform, row) => {
    const handle = String(row?.handle || row?.stats?.handle || '').trim().toLowerCase();
    return handle && platform+'/'+handle;
  };
  for (const platform of ['leetcode','codeforces','codechef']) {
    const mine = key(platform,self?.[platform]);
    if (mine) seen.add(mine);
  }
  const peers = {};
  for (const [id,entry] of Object.entries(index||{})) {
    for (const [platform,row] of Object.entries(entry)) {
      if (!row || row.error) continue;
      const account = key(platform,row);
      if (account && seen.has(account)) continue;
      if (account) seen.add(account);
      (peers[id] ||= {})[platform] = row;
    }
  }
  return peers;
}

/** Leaderboard-style comparisons for the "You vs your network" card. */
export function networkComparison(self, index, peopleById) {
  const name = (id) => peopleById?.[id]?.name || Object.values(index?.[id] || {}).find(row=>row?.person_name)?.person_name || "Someone";
  const entries = Object.entries(uniquePeers(self,index));
  const lcOthers = entries.map(([id, e]) => ({ name: name(id), value: +(e.leetcode?.totalSolved ?? e.leetcode?.stats?.totalSolved) || 0 }));
  const cfOthers = entries.map(([id, e]) => ({ name: name(id), value: +(e.codeforces?.rating ?? e.codeforces?.stats?.rating) || 0 }));
  const weekOthers = entries.map(([id, e]) => ({ id: +id, name: name(id), value: weekSolves(e) }));

  const lcMine = +self?.leetcode?.totalSolved || 0;
  const cfMine = +self?.codeforces?.rating || 0;
  const weekMine = weekSolves(self || {});

  return {
    hasSelf: !!(self?.leetcode?.ok || self?.codeforces?.ok || self?.leetcode?.totalSolved || self?.codeforces?.rating),
    leetcode: { mine: lcMine, ...standing(lcMine, lcOthers) },
    codeforces: { mine: cfMine, ...standing(cfMine, cfOthers) },
    week: {
      mine: weekMine,
      ...standing(weekMine, weekOthers),
      leaders: weekOthers.filter((o) => o.value > 0).sort((a, b) => b.value - a.value).slice(0, 3),
    },
  };
}

/** Codeforces rank → CSS tone used by the card badge. */
export function cfTone(rank) {
  const r = String(rank || "").toLowerCase();
  if (r.includes("grandmaster")) return "red";
  if (r.includes("candidate")) return "violet"; // before "master": "candidate master"
  if (r.includes("master")) return "amber";
  if (r.includes("expert")) return "blue";
  if (r.includes("specialist")) return "teal";
  if (r.includes("pupil")) return "green";
  return "gray";
}

/** Tags worth showing on a card (drop bookkeeping ones). */
export function displayTags(tags) {
  return (Array.isArray(tags) ? tags : []).filter((t) => t && t !== "following" && !String(t).startsWith("src:")).slice(0, 3);
}
