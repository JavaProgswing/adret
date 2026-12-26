// ───────────────────────────────────────────────────────────────────────────
// topics/aggregate.cjs — what your network builds, grouped by topic (pure).
//
// A repo's topics come from its GitHub topics, its main language, and a small
// keyword list matched against its name + description (so an untagged
// "rag-chatbot" still lands under "rag"). Aliases fold spellings together
// (nextjs / next-js / next.js → next.js, ml → machine learning).
// ───────────────────────────────────────────────────────────────────────────

const ALIASES = {
  "nextjs": "next.js", "next js": "next.js", "next": "next.js",
  "reactjs": "react", "react js": "react", "react native": "react native",
  "vuejs": "vue", "nodejs": "node.js", "node": "node.js", "node js": "node.js",
  "ml": "machine learning", "machinelearning": "machine learning",
  "deep learning": "deep learning", "dl": "deep learning",
  "ai": "ai", "artificial intelligence": "ai",
  "llm": "llm", "llms": "llm", "large language models": "llm", "gpt": "llm", "openai": "llm", "langchain": "llm", "ollama": "llm",
  "retrieval augmented generation": "rag",
  "cv": "computer vision", "opencv": "computer vision", "image processing": "computer vision",
  "nlp": "nlp", "natural language processing": "nlp",
  "web3": "blockchain", "ethereum": "blockchain", "solidity": "blockchain", "smart contracts": "blockchain",
  "dsa": "dsa", "data structures": "dsa", "algorithms": "dsa", "leetcode": "dsa", "competitive programming": "dsa", "codeforces": "dsa",
  "jupyter notebook": "python", "py": "python",
  "ts": "typescript", "js": "javascript",
  "golang": "go", "c++": "cpp", "cplusplus": "cpp",
  "tailwindcss": "tailwind", "tailwind css": "tailwind",
  "postgres": "postgresql", "mongo": "mongodb",
  "k8s": "kubernetes", "docker compose": "docker",
  "fast api": "fastapi", "flask api": "flask",
  "discord bot": "discord bot", "telegram bot": "bots",
  "android app": "android", "kotlin android": "android",
};
// Words worth spotting in names/descriptions (after alias folding).
const KEYWORDS = [
  "rag", "llm", "machine learning", "deep learning", "computer vision", "nlp", "blockchain",
  "react", "next.js", "vue", "svelte", "node.js", "express", "fastapi", "flask", "django", "spring",
  "electron", "tauri", "flutter", "react native", "android", "ios",
  "docker", "kubernetes", "redis", "postgresql", "mongodb", "firebase", "supabase",
  "tailwind", "graphql", "websocket", "rust", "dsa", "compiler", "operating system",
  "linear regression", "transformer", "reinforcement learning", "recommendation", "chatbot",
  "portfolio", "game", "cli", "browser extension", "discord bot", "scraper", "dashboard", "iot", "arduino",
];
// Short or everyday words that are only a topic when GitHub says so, not in prose.
const PROSE_SKIP = new Set(["next", "node", "ai", "ml", "cv", "dl", "js", "ts", "py", "go", "gpt", "game", "cli"]);
const STOP = new Set(["hacktoberfest", "awesome", "project", "projects", "repo", "repository", "app", "application", "github", "readme", "website", "demo", "test", "learning", "beginner", "code", "html", "css"]);

function norm(raw) {
  let t = String(raw || "").toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (ALIASES[t]) t = ALIASES[t];
  if (STOP.has(t) || t.length < 2 || t.length > 40) return null;
  return t;
}

function parseList(v) {
  if (Array.isArray(v)) return v;
  try { const x = JSON.parse(v || "[]"); return Array.isArray(x) ? x : []; } catch { return []; }
}

/** Topics for one repo: GitHub topics + language + keywords found in name/description. */
function repoTopics(repo) {
  const out = new Set();
  for (const t of parseList(repo.topics)) { const n = norm(t); if (n) out.add(n); }
  const lang = norm(repo.language);
  if (lang) out.add(lang);
  const hay = " " + `${repo.name || ""} ${repo.description || ""}`.toLowerCase().replace(/[_-]+/g, " ").replace(/[^a-z0-9.+# ]+/g, " ") + " ";
  for (const [alias, canon] of Object.entries(ALIASES)) {
    if (alias.length >= 3 && !PROSE_SKIP.has(alias) && hay.includes(" " + alias + " ")) out.add(canon);
  }
  for (const k of KEYWORDS) if (!PROSE_SKIP.has(k) && hay.includes(" " + k + " ")) out.add(k);
  return [...out];
}

function daysAgo(iso, now) {
  const t = new Date(iso || 0).getTime();
  return Number.isFinite(t) && t > 0 ? (now - t) / 86_400_000 : Infinity;
}

/**
 * @param {Array} repos rows with person_id, person_name, person_handle, person_avatar
 * @param {object} opts { now: ms, followed: string[], seenAt: ISO, recentDays }
 */
function aggregate(repos, opts = {}) {
  const now = opts.now || Date.now();
  const recentDays = opts.recentDays || 30;
  const followed = new Set((opts.followed || []).map(norm).filter(Boolean));
  const seenAt = opts.seenAt ? new Date(opts.seenAt).getTime() : 0;
  const map = new Map();

  for (const r of repos || []) {
    const age = daysAgo(r.pushed_at, now);
    const slim = {
      id: r.id, name: r.name, full_name: r.full_name, description: r.description || "", url: r.url,
      language: r.language, stars: +r.stars || 0, pushed_at: r.pushed_at,
      person_id: r.person_id, person_name: r.person_name, person_handle: r.person_handle, person_avatar: r.person_avatar,
      recent: age <= recentDays,
      isNew: !!seenAt && new Date(r.pushed_at || 0).getTime() > seenAt,
    };
    for (const key of repoTopics(r)) {
      if (!map.has(key)) map.set(key, { key, repos: [], people: new Map(), languages: new Map() });
      const t = map.get(key);
      t.repos.push(slim);
      if (r.person_id != null) {
        const p = t.people.get(r.person_id) || { id: r.person_id, name: r.person_name, handle: r.person_handle, avatar: r.person_avatar, repos: 0 };
        p.repos++;
        t.people.set(r.person_id, p);
      }
      if (r.language) t.languages.set(r.language, (t.languages.get(r.language) || 0) + 1);
    }
  }

  const topics = [...map.values()].map((t) => {
    const repos = t.repos.sort((a, b) => new Date(b.pushed_at || 0) - new Date(a.pushed_at || 0));
    const recent = repos.filter((r) => r.recent).length;
    const people = [...t.people.values()].sort((a, b) => b.repos - a.repos);
    const stars = repos.reduce((s, r) => s + r.stars, 0);
    return {
      key: t.key,
      count: repos.length,
      people,
      peopleCount: people.length,
      recent,
      newCount: repos.filter((r) => r.isNew).length,
      stars,
      languages: [...t.languages.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l]) => l),
      followed: followed.has(t.key),
      // Trending: recent activity, spread across people, a little popularity.
      score: recent * 3 + people.length * 2 + Math.log10(1 + stars),
      repos,
    };
  });
  // A topic that only one person touches once is noise unless you follow it -
  // except in a small network, where it's most of what there is.
  const rank = (a, b) => (b.followed - a.followed) || (b.score - a.score) || a.key.localeCompare(b.key);
  const strong = topics.filter((t) => t.followed || t.count >= 2 || t.peopleCount >= 2).sort(rank);
  if (strong.length >= 25) return strong;
  const singles = topics.filter((t) => !strong.includes(t)).sort(rank);
  return [...strong, ...singles];
}

/** For each idea (free text), the peer repos that look like it, best first. */
function matchIdeas(ideas, repos, limit = 4) {
  const tok = (s) => new Set(String(s || "").toLowerCase().replace(/[_-]+/g, " ").split(/[^a-z0-9.+#]+/).filter((w) => w.length > 2 && !STOP.has(w)));
  return (ideas || []).map((idea) => {
    const text = `${idea.title || ""} ${idea.description || ""}`;
    const words = tok(text);
    const ideaTopics = new Set(repoTopics({ name: idea.title, description: idea.description }));
    const scored = (repos || []).map((r) => {
      const rt = repoTopics(r);
      const rw = tok(`${r.name} ${r.description}`);
      let s = 0;
      for (const t of rt) if (ideaTopics.has(t)) s += 3;
      for (const w of words) if (rw.has(w)) s += 1;
      return { r, s };
    }).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s || (+b.r.stars || 0) - (+a.r.stars || 0));
    return {
      id: idea.id, title: idea.title, topics: [...ideaTopics],
      matches: scored.slice(0, limit).map(({ r, s }) => ({
        full_name: r.full_name, name: r.name, url: r.url, description: r.description || "", stars: +r.stars || 0,
        person_id: r.person_id, person_name: r.person_name, score: s,
      })),
    };
  });
}

/** Markdown block for a topic note. */
function topicMarkdown(topic, { date = new Date() } = {}) {
  const day = date.toISOString().slice(0, 10);
  const lines = [
    `Updated ${day} from Apex · ${topic.count} repos by ${topic.peopleCount} ${topic.peopleCount === 1 ? "person" : "people"} in your network.`,
    "",
    "## People",
    ...topic.people.slice(0, 15).map((p) => `- ${p.name || p.handle}${p.handle ? ` ([@${p.handle}](https://github.com/${p.handle}))` : ""} · ${p.repos} repo${p.repos === 1 ? "" : "s"}`),
    "",
    "## Repos",
    ...topic.repos.slice(0, 25).map((r) => `- [${r.full_name || r.name}](${r.url}) · ★${r.stars}${r.language ? ` · ${r.language}` : ""}${r.description ? ` - ${r.description.replace(/\s+/g, " ").slice(0, 140)}` : ""}`),
  ];
  return lines.join("\n");
}

const BLOCK_START = "<!-- apex:topic -->";
const BLOCK_END = "<!-- /apex:topic -->";
/** Replace the generated block in an existing note body (or append it), keeping the user's own text. */
function mergeTopicBody(existing, block) {
  const wrapped = `${BLOCK_START}\n${block}\n${BLOCK_END}`;
  const body = String(existing || "");
  const a = body.indexOf(BLOCK_START), b = body.indexOf(BLOCK_END);
  if (a >= 0 && b > a) return body.slice(0, a) + wrapped + body.slice(b + BLOCK_END.length);
  const mine = body.trim() ? body.trimEnd() + "\n\n" : "## My notes\n\n\n";
  return mine + wrapped + "\n";
}

module.exports = { aggregate, repoTopics, matchIdeas, topicMarkdown, mergeTopicBody, norm };
