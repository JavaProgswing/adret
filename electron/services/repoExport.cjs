const { NAME } = require("../brand.cjs");
const db = require("./db.cjs");

const CHATGPT_PROMPT = `Use this GitHub repository catalog as an inspiration map.

1. Cluster the repositories by problem area, product type, and technical stack.
2. Identify the strongest projects I could realistically recreate or adapt as a complete portfolio project.
3. Rank the best ideas by learning value, originality, scope, and likely time to build.
4. For each recommendation, cite the source repository URLs and explain which ideas to borrow without copying code or branding.
5. Combine compatible ideas into a few stronger project concepts and propose a practical MVP-to-polished roadmap.
6. Call out stale, duplicate, or low-signal repositories so they do not distort the recommendations.

Ask me about my current skills, preferred stack, and available time before giving the final shortlist.`;

function asNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortedCounts(values, limit = 100) {
  const counts = new Map();
  for (const value of values) {
    const key = String(value || "").trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, repository_count]) => ({ name, repository_count }));
}

function latest(values) {
  return values.filter(Boolean).sort().at(-1) || null;
}

function buildSnapshot({ activityLimitPerPerson = 50 } = {}) {
  const peopleRows = db.listPeople();
  const summaryRows = db
    ._db()
    .prepare("SELECT repo_id, payload, model, created_at FROM repo_summaries")
    .all();
  const summaryByRepo = new Map(
    summaryRows.map((row) => {
      let payload = {};
      try {
        payload = JSON.parse(row.payload || "{}");
      } catch {
        payload = { raw: row.payload || "" };
      }
      return [row.repo_id, { payload, model: row.model, created_at: row.created_at }];
    }),
  );

  const activityByPerson = new Map();
  const activityRows = db
    ._db()
    .prepare(
      `SELECT person_id, kind, repo, message, url, at
         FROM activity_feed
        ORDER BY at DESC`,
    )
    .all();
  for (const row of activityRows) {
    const list = activityByPerson.get(row.person_id) || [];
    if (list.length < activityLimitPerPerson) {
      list.push({
        kind: row.kind,
        repository: row.repo,
        message: row.message,
        url: row.url,
        at: row.at,
      });
      activityByPerson.set(row.person_id, list);
    }
  }

  const people = [];
  const peopleWithoutCachedRepos = [];
  const allRepos = [];

  for (const person of peopleRows) {
    const repos = db.listRepos(person.id);
    if (repos.length === 0) {
      if (person.github_username) {
        peopleWithoutCachedRepos.push({
          name: person.name,
          github_username: person.github_username,
          last_synced_at: person.last_scraped_at || null,
        });
      }
      continue;
    }

    const repositories = repos.map((repo) => {
      const summary = summaryByRepo.get(repo.id);
      const exportedRepo = {
        local_id: repo.id,
        github_id: repo.github_id,
        name: repo.name,
        full_name: repo.full_name,
        url: repo.url,
        description: repo.description,
        primary_language: repo.language,
        languages: repo.languages || {},
        topics: Array.isArray(repo.topics) ? repo.topics : [],
        stars: asNumber(repo.stars),
        forks: asNumber(repo.forks),
        pushed_at: repo.pushed_at || null,
        cached_at: repo.fetched_at || null,
        ai_summary: summary
          ? {
              model: summary.model || null,
              generated_at: summary.created_at || null,
              content: summary.payload,
            }
          : null,
      };
      allRepos.push(exportedRepo);
      return exportedRepo;
    });

    people.push({
      person: {
        local_id: person.id,
        name: person.name,
        github_username: person.github_username || null,
        github_url: person.github_username
          ? `https://github.com/${person.github_username}`
          : null,
        avatar_url: person.avatar_url || null,
        bio: person.bio || null,
        tags: Array.isArray(person.tags) ? person.tags : [],
        source: person.source || null,
        last_synced_at: person.last_scraped_at || null,
      },
      repository_count: repositories.length,
      repositories,
      recent_activity: activityByPerson.get(person.id) || [],
    });
  }

  people.sort(
    (a, b) =>
      b.repository_count - a.repository_count ||
      (a.person.name || "").localeCompare(b.person.name || ""),
  );

  const topics = allRepos.flatMap((repo) => repo.topics || []);
  const summaryCount = allRepos.filter((repo) => repo.ai_summary).length;
  const activityCount = people.reduce(
    (total, person) => total + person.recent_activity.length,
    0,
  );

  return {
    schema_version: 1,
    export_kind: "adret-github-repository-catalog",
    exported_at: new Date().toISOString(),
    source: {
      application: NAME,
      data_origin: "Local cached GitHub data",
      live_refresh_performed: false,
      privacy:
        "Private notes, credentials, LinkedIn URLs, and competitive-programming handles are excluded.",
    },
    purpose:
      "A repository inspiration catalog grouped by person, suitable for analysis by ChatGPT or another LLM.",
    suggested_chatgpt_prompt: CHATGPT_PROMPT,
    export_scope: {
      repositories: "All repositories currently cached",
      activity: `Up to ${activityLimitPerPerson} most recent cached GitHub events per person`,
      ai_summaries: "All cached repo summaries",
    },
    stats: {
      people_in_directory: peopleRows.length,
      github_profiles: peopleRows.filter((person) => person.github_username).length,
      people_with_cached_repositories: people.length,
      repositories: allRepos.length,
      repositories_with_ai_summary: summaryCount,
      recent_activity_events_included: activityCount,
      total_stars: allRepos.reduce((sum, repo) => sum + repo.stars, 0),
      total_forks: allRepos.reduce((sum, repo) => sum + repo.forks, 0),
      most_recent_push: latest(allRepos.map((repo) => repo.pushed_at)),
      latest_cache_update: latest(allRepos.map((repo) => repo.cached_at)),
      primary_languages: sortedCounts(
        allRepos.map((repo) => repo.primary_language),
      ),
      topics: sortedCounts(topics),
    },
    people_without_cached_repositories: peopleWithoutCachedRepos,
    people,
  };
}

function markdownText(value) {
  if (value == null || value === "") return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map(markdownText)
      .filter(Boolean)
      .join(", ");
  }
  return JSON.stringify(value);
}

function summaryLines(summary) {
  if (!summary?.content || typeof summary.content !== "object") return [];
  return Object.entries(summary.content)
    .filter(([key, value]) => key !== "ok" && markdownText(value))
    .map(([key, value]) => {
      const label = key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
      return `- **${label}:** ${markdownText(value)}`;
    });
}

function toMarkdown(snapshot) {
  const lines = [
    "# GitHub inspiration catalog",
    "",
    `Exported ${snapshot.exported_at}. This is a local cached snapshot; no live GitHub refresh was performed during export.`,
    "",
    "## Suggested ChatGPT prompt",
    "",
    snapshot.suggested_chatgpt_prompt,
    "",
    "## Catalog overview",
    "",
    `- ${snapshot.stats.repositories} repositories from ${snapshot.stats.people_with_cached_repositories} people`,
    `- ${snapshot.stats.repositories_with_ai_summary} repositories include a cached AI summary`,
    `- ${snapshot.stats.total_stars} total stars and ${snapshot.stats.total_forks} total forks`,
    `- Most recent cached push: ${snapshot.stats.most_recent_push || "unknown"}`,
    `- Top primary languages: ${snapshot.stats.primary_languages
      .slice(0, 12)
      .map((item) => `${item.name} (${item.repository_count})`)
      .join(", ") || "none"}`,
    `- Top topics: ${snapshot.stats.topics
      .slice(0, 20)
      .map((item) => `${item.name} (${item.repository_count})`)
      .join(", ") || "none"}`,
    "",
    "## Repositories by person",
    "",
  ];

  for (const group of snapshot.people) {
    const person = group.person;
    const handle = person.github_username ? ` (@${person.github_username})` : "";
    lines.push(`### ${person.name || person.github_username || "Unknown"}${handle}`);
    lines.push("");
    if (person.bio) lines.push(person.bio, "");
    lines.push(
      `- GitHub: ${person.github_url || "unknown"}`,
      `- Repositories: ${group.repository_count}`,
      `- Last sync: ${person.last_synced_at || "unknown"}`,
    );
    if (person.tags.length) lines.push(`- Tags: ${person.tags.join(", ")}`);
    lines.push("");

    for (const repo of group.repositories) {
      lines.push(`#### ${repo.full_name || repo.name}`);
      lines.push("");
      if (repo.description) lines.push(repo.description, "");
      lines.push(
        `- URL: ${repo.url || "unknown"}`,
        `- Primary language: ${repo.primary_language || "unknown"}`,
        `- Languages: ${Object.keys(repo.languages || {}).join(", ") || "unknown"}`,
        `- Topics: ${(repo.topics || []).join(", ") || "none"}`,
        `- Signals: ${repo.stars} stars, ${repo.forks} forks`,
        `- Last push: ${repo.pushed_at || "unknown"}`,
      );
      const aiLines = summaryLines(repo.ai_summary);
      if (aiLines.length) {
        lines.push(
          `- Summary model: ${repo.ai_summary.model || "unknown"}`,
          ...aiLines,
        );
      }
      lines.push("");
    }

    if (group.recent_activity.length) {
      lines.push("**Recent cached activity**", "");
      for (const event of group.recent_activity) {
        const repo = event.repository ? ` in ${event.repository}` : "";
        const link = event.url ? ` (${event.url})` : "";
        lines.push(`- ${event.at || "unknown"}${repo}: ${event.message || event.kind}${link}`);
      }
      lines.push("");
    }
  }

  if (snapshot.people_without_cached_repositories.length) {
    lines.push("## GitHub profiles without cached repositories", "");
    for (const person of snapshot.people_without_cached_repositories) {
      lines.push(
        `- ${person.name || person.github_username} (@${person.github_username}), last sync: ${person.last_synced_at || "never"}`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

function serialize(snapshot, format = "json") {
  return format === "md"
    ? toMarkdown(snapshot)
    : `${JSON.stringify(snapshot, null, 2)}\n`;
}

module.exports = {
  buildSnapshot,
  serialize,
  toMarkdown,
};
