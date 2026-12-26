import { Face, ownerPicture } from './ui/Art.jsx';
import React, { useEffect, useMemo, useState } from "react";
import api from "../lib/api.js";
import { Options } from "./ui/Options.jsx";

// Network → Topics. What the people you follow build, grouped by topic
// (electron/services/topics.cjs). Follow a topic to pin it and see what's new
// since your last visit; "Save to notes" keeps a Peers/Topics note (your
// Obsidian vault when linked) with the people and repos, refreshed in place.

function ago(iso) {
  const t = new Date(iso || 0).getTime();
  if (!t) return "";
  const d = (Date.now() - t) / 86_400_000;
  if (d < 1) return "today";
  if (d < 2) return "yesterday";
  if (d < 30) return `${Math.floor(d)}d ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

const ACRONYMS = { rag: "RAG", llm: "LLM", dsa: "DSA", nlp: "NLP", ai: "AI", cpp: "C++", iot: "IoT", cli: "CLI", ios: "iOS", graphql: "GraphQL", postgresql: "PostgreSQL", mongodb: "MongoDB", fastapi: "FastAPI", javascript: "JavaScript", typescript: "TypeScript", "node.js": "Node.js", "next.js": "Next.js", html: "HTML", css: "CSS" };
/** Display name for a topic key: known acronyms/brands, else Title Case. */
export function topicLabel(key) {
  if (ACRONYMS[key]) return ACRONYMS[key];
  return String(key).split(" ").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

export default function TopicsPanel({ view = "topics", onOpenPerson, onOpenRepo, onSearchRepos }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(null);
  const [saved, setSaved] = useState({}); // key → "saving" | "saved" | error text

  async function load({ markSeen = false } = {}) {
    try {
      const r = await api.topics?.overview?.({ markSeen });
      if (r?.error) setErr(r.error);
      else { setData(r); setErr(""); }
    } catch (e) { setErr(e?.message || "Could not load topics."); }
  }
  // Load, then mark this visit as seen so "new" means new since now.
  useEffect(() => { load().then(() => api.topics?.overview?.({ markSeen: true }).catch(() => {})); }, []);

  const topics = data?.topics || [];
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? topics.filter((t) => t.key.includes(s) || t.people.some((p) => (p.name || "").toLowerCase().includes(s))) : topics;
  }, [topics, q]);
  const followedList = filtered.filter((t) => t.followed);
  const rest = filtered.filter((t) => !t.followed);
  const current = topics.find((t) => t.key === sel) || followedList[0] || rest[0] || null;

  async function toggleFollow(t) {
    await api.topics.follow(t.key, !t.followed);
    load();
  }
  async function saveNote(t) {
    setSaved((m) => ({ ...m, [t.key]: "saving" }));
    const r = await api.topics.saveNote(t.key).catch((e) => ({ ok: false, error: e?.message }));
    setSaved((m) => ({ ...m, [t.key]: r?.ok ? (r.updated ? "updated" : "saved") : (r?.error || "Could not save") }));
  }

  if (err) return <div className="error">{err}</div>;
  if (!data) return <div className="rs-wait" role="status" aria-label="Reading repositories"><i /><i /><i /></div>;
  if (!data.totalRepos) return <p className="subtle">Add people with a GitHub username, then update their profiles. Their repositories are grouped here.</p>;

  const repoClick = (r) => onOpenRepo?.(
    { id: r.id, name: r.name, full_name: r.full_name, description: r.description, url: r.url, language: r.language, stars: r.stars, pushed_at: r.pushed_at, person_id: r.person_id },
    { id: r.person_id, name: r.person_name, github_username: r.person_handle, avatar_url: r.person_avatar },
  );

  if (view === "ideas") return <IdeasView ideas={data.ideas || []} onOpenRepo={repoClick} />;
  const note = current && saved[current.key], failed = note && !["saving", "saved", "updated"].includes(note);
  return <div className="topic-desk">
    <aside>
      <input type="search" aria-label="Find a topic" placeholder="Find a topic or person" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="rail-list">
        {followedList.length > 0 && <h4>Following</h4>}
        {followedList.map((t) => <TopicRow key={t.key} t={t} active={current?.key === t.key} onPick={() => setSel(t.key)} />)}
        {followedList.length > 0 && rest.length > 0 && <h4>All</h4>}
        {rest.map((t) => <TopicRow key={t.key} t={t} active={current?.key === t.key} onPick={() => setSel(t.key)} />)}
        {!filtered.length && <p className="subtle">No matches.</p>}
      </div>
    </aside>
    {current && <section>
      <header>
        <div>
          <h2>{topicLabel(current.key)}</h2>
          <p className="repo-facts">{current.count} {current.count === 1 ? "repository" : "repositories"} by {current.peopleCount} {current.peopleCount === 1 ? "person" : "people"}{current.recent ? `, ${current.recent} updated this month` : ""}</p>
        </div>
        <button type="button" className="ghost" aria-pressed={!!current.followed} onClick={() => toggleFollow(current)}>{current.followed ? "Following" : "Follow"}</button>
        <Options dots label="Topic options" width={200}>{(close) => <div className="menu-list">
          <button type="button" className="ghost small" onClick={() => { close(); onSearchRepos?.(current.key); }}>Search GitHub for this</button>
          <button type="button" className="ghost small" disabled={note === "saving"} onClick={() => { close(); saveNote(current); }}>{note === "saved" || note === "updated" ? "Saved to Notes" : "Save to Notes"}</button>
        </div>}</Options>
      </header>
      {failed && <p role="alert">{note}</p>}
      <p className="topic-people">{current.people.slice(0, 6).map((p) => <button key={p.id} type="button" className="link-button" onClick={() => onOpenPerson?.(p.id)}>{p.name || p.handle}</button>)}{current.people.length > 6 && <span className="subtle">+{current.peopleCount - 6}</span>}</p>
      <RepoRows repos={current.repos} onOpen={repoClick} />
    </section>}
  </div>;
}

function RepoRows({ repos, onOpen }) {
  return <div className="work-list">{repos.map((r) => <div className="work-row" key={r.full_name || r.id}><Face src={ownerPicture(r.full_name)} name={r.person_name || r.name} size={32} />
    <button type="button" className="row-open" onClick={() => onOpen(r)}><strong>{r.name}</strong>{r.description && <small>{r.description}</small>}</button>
    <div className="work-side"><small>{[r.person_name || r.person_handle, r.pushed_at && ago(r.pushed_at)].filter(Boolean).join(" · ")}</small></div>
  </div>)}</div>;
}

function TopicRow({ t, active, onPick }) {
  return <div className={"rail-item" + (active ? " active" : "")}>
    <button type="button" aria-current={active || undefined} onClick={onPick}>{topicLabel(t.key)}</button>
    <small>{t.newCount > 0 ? `${t.newCount} new` : t.count}</small>
  </div>;
}

function IdeasView({ ideas, onOpenRepo }) {
  if (!ideas.length) return <p className="subtle">Add an interest in Planner. People who built something like it show up here.</p>;
  return <div className="topic-ideas">{ideas.map((i) => <section key={i.id}>
    <h3>{i.title}</h3>
    {i.matches.length ? <RepoRows repos={i.matches} onOpen={onOpenRepo} /> : <p className="subtle">Nobody you know has built this yet.</p>}
  </section>)}</div>;
}
