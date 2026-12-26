// ───────────────────────────────────────────────────────────────────────────
// topics.cjs — Network → Topics: what the people you follow build, grouped by
// topic (topics/aggregate.cjs), topics you follow, ideas matched to peer
// repos, and "save to notes" (Peers/Topics/<topic>, Obsidian when linked).
// Reads the repos already synced from people's GitHub; fetches nothing.
// ───────────────────────────────────────────────────────────────────────────
const db = require("./db.cjs");
const agg = require("./topics/aggregate.cjs");

const FOLDER = "Peers/Topics";

function followed() {
  try { return JSON.parse(db.getSetting("topics.followed") || "[]"); } catch { return []; }
}
function setFollowed(list) {
  db.setSetting("topics.followed", JSON.stringify([...new Set(list)].slice(0, 100)));
}

function allRepos() {
  return db._db().prepare(
    `SELECT r.id, r.name, r.full_name, r.description, r.url, r.language, r.topics, r.stars, r.pushed_at, r.person_id,
            p.name AS person_name, p.github_username AS person_handle, p.avatar_url AS person_avatar
       FROM repos r LEFT JOIN people p ON p.id = r.person_id`,
  ).all();
}

function overview({ markSeen = false } = {}) {
  const repos = allRepos();
  const seenAt = db.getSetting("topics.seenAt") || null;
  const topics = agg.aggregate(repos, { followed: followed(), seenAt });
  let ideas = [];
  try {
    const rows = db._db().prepare(
      `SELECT id, title, description FROM tasks WHERE kind = 'interest' AND completed = 0 ORDER BY updated_at DESC LIMIT 30`,
    ).all();
    ideas = agg.matchIdeas(rows, repos);
  } catch { ideas = []; }
  // People active lately (any repo pushed in 14 days), newest first.
  const recentPeers = new Map();
  for (const r of repos) {
    if (!r.person_id || !r.pushed_at) continue;
    if (Date.now() - new Date(r.pushed_at).getTime() > 14 * 86_400_000) continue;
    const cur = recentPeers.get(r.person_id);
    if (!cur || cur.pushed_at < r.pushed_at) recentPeers.set(r.person_id, { person_id: r.person_id, name: r.person_name, handle: r.person_handle, avatar: r.person_avatar, repo: r.full_name || r.name, url: r.url, pushed_at: r.pushed_at });
  }
  const out = {
    topics: topics.slice(0, 300).map((t) => ({ ...t, repos: t.repos.slice(0, 40) })),
    totalRepos: repos.length,
    people: new Set(repos.map((r) => r.person_id).filter(Boolean)).size,
    followed: followed(),
    seenAt,
    ideas,
    recentPeers: [...recentPeers.values()].sort((a, b) => (a.pushed_at < b.pushed_at ? 1 : -1)).slice(0, 12),
  };
  if (markSeen) db.setSetting("topics.seenAt", new Date().toISOString());
  return out;
}

function follow(key, on = true) {
  const k = agg.norm(key);
  if (!k) return { ok: false, error: "empty topic" };
  const list = followed().filter((x) => x !== k);
  if (on) list.unshift(k);
  setFollowed(list);
  return { ok: true, followed: list };
}

/** Create or refresh the topic's note; the user's own text in it is kept. */
function saveNote(key) {
  const k = agg.norm(key);
  const topic = agg.aggregate(allRepos(), { followed: [k] }).find((t) => t.key === k);
  if (!topic) return { ok: false, error: "No repos for that topic yet." };
  const notes = require("./notes.cjs");
  const title = `Topic - ${k}`;
  const existing = (notes.list({ limit: 5000 }) || []).find((n) => (n.title || "").toLowerCase() === title.toLowerCase());
  const block = agg.topicMarkdown(topic) + `\n\n#peers #topic/${k.replace(/[^a-z0-9]+/g, "-")}`;
  if (existing) {
    const full = notes.get(existing.id);
    const n = notes.update(existing.id, { body: agg.mergeTopicBody(full?.body || "", block) });
    return { ok: true, id: n?.id, title, updated: true };
  }
  const n = notes.create({ title, body: agg.mergeTopicBody("", block), folder: FOLDER });
  return { ok: true, id: n?.id, title, created: true };
}

module.exports = { overview, follow, saveNote };
