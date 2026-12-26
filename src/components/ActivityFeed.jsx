import {SegmentedTabs} from './ui/ProductUI.jsx';
import {Options,usePage,Chevron} from './ui/Options.jsx';
import React, { useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api.js";

const RANGES = [
  { key: 1, label: "24h" },
  { key: 7, label: "7d" },
  { key: 30, label: "30d" },
  { key: 90, label: "90d" },
];

export default function ActivityFeed({ onOpenPerson, onOpenRepo, onFollowUp, onProject }) {
  const [days, setDays] = useState(30);
  const [tag, setTag] = useState("");
  const [personId, setPersonId] = useState("");
  const [grouped, setGrouped] = useState(true);
  const [pushes, setPushes] = useState([]);
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(false);
  const [q,setQ]=useState("");
  const [expanded, setExpanded] = useState(new Set()); // repo ids
  const [commitsByPerson, setCommitsByPerson] = useState({}); // { personId: rows } (cached gh events)
  const [loadingCommits, setLoadingCommits] = useState(new Set());
  const generation=useRef(0);
  const [liveCommitsByRepo, setLiveCommitsByRepo] = useState({});
  const [loadingLiveByRepo, setLoadingLiveByRepo] = useState(new Set());
  const [summaryByRepo, setSummaryByRepo] = useState({});
  const [summaryLoadingByRepo, setSummaryLoadingByRepo] = useState(new Set());

  useEffect(() => {
    (async () => {
      try {
        setPeople((await api.people.list({})) || []);
      } catch {
        setPeople([]);
      }
    })();
  }, []);

  useEffect(() => {
    let cancelled = false;
    generation.current++;
    setExpanded(new Set());setSummaryByRepo({});setLiveCommitsByRepo({});setCommitsByPerson({});
    setLoadingCommits(new Set());setLoadingLiveByRepo(new Set());setSummaryLoadingByRepo(new Set());
    (async () => {
      setLoading(true);
      try {
        const raw =
          (await api.activity.recentPushes({
            days,
            tag: tag || null,
          })) || [];
        if (!cancelled) {
          setPushes(raw);


        }
      } catch {
        if (!cancelled) setPushes([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [days, tag]);

  const tagOptions = useMemo(() => {
    const s = new Set();
    people.forEach((p) => (p.tags || []).forEach((t) => s.add(t)));
    return [...s].sort();
  }, [people]);

  const filtered = useMemo(() => {
    let rows = pushes;
    if (personId) rows = rows.filter((r) => r.person_id === +personId);
    return rows.filter(r=>[r.full_name,r.name,r.person_name,r.description,r.language,...(r.topics||[])].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  }, [pushes, personId,q]);

  const [visible,pager]=usePage(filtered,8,JSON.stringify([q,days,tag,personId,grouped]));
  const groups = useMemo(() => {
    if (!grouped) return null;
    const buckets = new Map();
    for (const r of visible) {
      const k = dayKey(r.pushed_at);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(r);
    }
    return [...buckets.entries()];
  }, [visible, grouped]);

  async function toggleExpand(repo) {
    const id = repo.id;
    const nextExpanded = new Set(expanded);
    if (nextExpanded.has(id)) {
      nextExpanded.delete(id);
      setExpanded(nextExpanded);
      return;
    }
    nextExpanded.add(id);
    setExpanded(nextExpanded);

    // Fetch in parallel:
    //   • cached gh events (per-person feed, used as fallback)
    //   • live commits from the GitHub REST API for this repo
    const tasks = [];
    if (!commitsByPerson[repo.person_id] && api.activity.feed) {
      tasks.push(loadCachedFeed(repo));
    }
    if (!liveCommitsByRepo[id] && api.repo?.recentCommits && repo.full_name) {
      tasks.push(loadLiveCommits(repo));
    }
    await Promise.allSettled(tasks);
  }

  async function loadCachedFeed(repo) {
    const version=generation.current;
    setLoadingCommits(prev=>new Set(prev).add(repo.person_id));
    try {
      const rows =
        (await api.activity.feed({
          personId: repo.person_id,
          days: Math.max(days, 30),
          limit: 80,
        })) || [];
      if(version===generation.current)setCommitsByPerson((prev) => ({ ...prev, [repo.person_id]: rows }));
    } catch {
      if(version===generation.current)setCommitsByPerson((prev) => ({ ...prev, [repo.person_id]: [] }));
    } finally {
      if(version===generation.current)setLoadingCommits((prev) => {
        const s = new Set(prev);
        s.delete(repo.person_id);
        return s;
      });
    }
  }

  async function loadLiveCommits(repo) {
    const version=generation.current;
    setLoadingLiveByRepo((prev) => new Set(prev).add(repo.id));
    try {
      const sinceDays=days;
      const res = await api.repo.recentCommits({
        fullName: repo.full_name,
        days: sinceDays,
        limit: 20,
      });
      const commits = res?.ok ? res.commits : [];
      if(version===generation.current)setLiveCommitsByRepo((prev) => ({ ...prev, [repo.id]: commits }));
    } catch {
      if(version===generation.current)setLiveCommitsByRepo((prev) => ({ ...prev, [repo.id]: [] }));
    } finally {
      if(version===generation.current)setLoadingLiveByRepo((prev) => {
        const s = new Set(prev);
        s.delete(repo.id);
        return s;
      });
    }
  }

  async function summariseRepo(repo,commits) {
    const version=generation.current;
    setSummaryLoadingByRepo((prev) => new Set(prev).add(repo.id));
    try {
      const res = await api.repo.summarizeRecentChanges({
        repoId: repo.id,
        fullName: repo.full_name,
        days,commits:commits.slice(0,30).map(c=>({message:c.message?.slice(0,500)})),
      });
      if(version===generation.current)setSummaryByRepo((prev) => ({ ...prev, [repo.id]: res || { ok: false } }));
    } catch (err) {
      if(version===generation.current)setSummaryByRepo((prev) => ({
        ...prev,
        [repo.id]: { ok: false, error: err?.message || "Failed" },
      }));
    } finally {
      if(version===generation.current)setSummaryLoadingByRepo((prev) => {
        const s = new Set(prev);
        s.delete(repo.id);
        return s;
      });
    }
  }

  function openPush(r) {
    onOpenPerson?.({
      id: r.person_id,
      name: r.person_name,
      github_username: r.github_username,
      avatar_url: r.avatar_url,
      tags: r.person_tags,
    });
  }

  return (
    <div className="feed-card">
      <div className="desk-row feed-query">
          <input type="search" className="fill" aria-label="Search activity" placeholder="Find a repo or person…" value={q} onChange={e=>setQ(e.target.value)}/>
          <SegmentedTabs label="Time range" items={RANGES.map(r=>({...r,key:String(r.key)}))} value={String(days)} onChange={v=>setDays(RANGES.find(r=>String(r.key)===v).key)}/>
          <Options label="Filters" active={!!tag||!!personId||!grouped}>
          <label>Tag<select
            value={tag}
            onChange={(e) => setTag(e.target.value)}
          >
            <option value="">All tags</option>
            {tagOptions.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select></label>
          <label>Person<select
            value={personId}
            onChange={(e) => setPersonId(e.target.value)}
          >
            <option value="">All people</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select></label>
          <label className="choice-row"><span>Group by day</span><input type="checkbox" checked={grouped} onChange={e=>setGrouped(e.target.checked)}/></label>
          <button type="button" className="ghost small" onClick={()=>{setTag('');setPersonId('');setGrouped(true);setQ('');}}>Reset filters</button>
          </Options>
          
      </div>

      {loading && (
        <div className="muted" style={{ marginTop: 10 }}>
          Loading…
        </div>
      )}

      {!loading && filtered.length === 0 && (
        <div className="muted" style={{ marginTop: 10 }}>
          Nothing pushed in this time. Try a longer range.
        </div>
      )}

      {!loading && grouped && groups && (
        <div className="feed-groups">
          {groups.map(([label, rows]) => (
            <div key={label} className="feed-group">
              <div className="feed-day-label">{label}</div>
              {rows.map((r) => (
                <PushRow
                  key={r.id}
                  r={r}
                  expanded={expanded.has(r.id)}
                  liveCommits={liveCommitsByRepo[r.id] ?? null}
                  liveLoading={loadingLiveByRepo.has(r.id)}
                  cachedCommits={
                    commitsByPerson[r.person_id]
                      ? commitsByPerson[r.person_id].filter(
                          (c) =>
                            c.repo === r.full_name ||
                            c.repo === r.name ||
                            (c.url || "").includes("/" + r.full_name + "/"),
                        )
                      : null
                  }
                  cachedLoading={loadingCommits.has(r.person_id)}
                  summary={summaryByRepo[r.id] ?? null}
                  summaryLoading={summaryLoadingByRepo.has(r.id)}
                  days={days} onProject={()=>onProject(r)} onFollowUp={()=>onFollowUp({id:r.person_id,name:r.person_name,github_username:r.github_username,topic:r.full_name})}
                  onSummarise={commits=>summariseRepo(r,commits)}
                  onToggle={() => toggleExpand(r)}
                  onOpenPerson={() => openPush(r)}
                  onOpenRepo={() => onOpenRepo?.(r)}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {!loading && !grouped && (
        <div className="feed-flat">
          {visible.map((r) => (
            <PushRow
              key={r.id}
              r={r}
              expanded={expanded.has(r.id)}
              liveCommits={liveCommitsByRepo[r.id] ?? null}
              liveLoading={loadingLiveByRepo.has(r.id)}
              cachedCommits={
                commitsByPerson[r.person_id]
                  ? commitsByPerson[r.person_id].filter(
                      (c) =>
                        c.repo === r.full_name ||
                        c.repo === r.name ||
                        (c.url || "").includes("/" + r.full_name + "/"),
                    )
                  : null
              }
              cachedLoading={loadingCommits.has(r.person_id)}
              summary={summaryByRepo[r.id] ?? null}
              summaryLoading={summaryLoadingByRepo.has(r.id)}
              days={days} onProject={()=>onProject(r)} onFollowUp={()=>onFollowUp({id:r.person_id,name:r.person_name,github_username:r.github_username,topic:r.full_name})}
                  onSummarise={commits=>summariseRepo(r,commits)}
              onToggle={() => toggleExpand(r)}
              onOpenPerson={() => openPush(r)}
              onOpenRepo={() => onOpenRepo?.(r)}
            />
          ))}
        </div>
      )}

      {pager}
    </div>
  );
}

function PushRow({r,days,expanded,liveCommits,liveLoading,cachedCommits,cachedLoading,summary,summaryLoading,onSummarise,onToggle,onOpenPerson,onOpenRepo,onProject,onFollowUp}){
  const [all,showAll]=useState(false);
  const when=r.pushed_at?relativeTime(new Date(r.pushed_at)):'';
  const cached=(cachedCommits||[]).filter(c=>c.message&&(!c.at||Date.parse(c.at)>=Date.now()-days*86400000));
  const commits=liveCommits?.length?liveCommits:cached.slice(0,30);
  const loading=liveLoading||(!liveCommits?.length&&cachedLoading);
  const url='https://github.com/'+r.full_name;
  return <article className="repo-feed-row">
    <div className="repo-feed-head">
      {r.avatar_url?<img src={r.avatar_url} alt=""/>:<i>{r.person_name?.[0]}</i>}
      <div>
        <button type="button" className="repo-name" onClick={onOpenRepo}>{r.full_name}</button>
        <div className="repo-by"><button type="button" onClick={onOpenPerson}>{r.person_name}</button>
          {[r.language,when,r.stars>0?r.stars+' stars':''].filter(Boolean).map((part,i)=><span key={i}>{part}</span>)}</div>
        {r.description&&<p>{r.description}</p>}
      </div>
      <button type="button" aria-label={expanded?'Hide commits':'Show commits'} aria-expanded={expanded} className="ghost small opt-trigger" onClick={onToggle}>Changes<Chevron open={expanded}/></button>
    </div>
    {expanded&&<div className="repo-changes">
      <div className="desk-row">
        <strong className="fill">{loading?'Loading changes…':commits.length+' recent commit'+(commits.length===1?'':'s')}</strong>
        <button className="ghost small" disabled={loading||!commits.length||summaryLoading} onClick={()=>onSummarise(commits)}>{summaryLoading?'Summarizing…':summary?'Refresh summary':'Summarize'}</button>
        <button className="ghost small" onClick={onProject}>Start a project</button>
        <Options label="More" width={210}>{close=><>
          <button className="ghost" onClick={()=>{close();onFollowUp();}}>Schedule follow-up</button>
          <button className="ghost" onClick={()=>{close();api.ext.open(url);}}>Open GitHub</button>
        </>}</Options>
      </div>
      {summary&&<div className="repo-digest" role="status">
        {summary.ok?<><small>{summary.source==='local'?'Local summary':'Grouped commit messages'}</small><p>{summary.summary}</p></>:'Summary unavailable. Refresh the commit list and try again.'}
      </div>}
      {!loading&&!commits.length&&<p>No commits available in this range. <button className="ghost small" onClick={onOpenRepo}>View repository</button></p>}
      {commits.slice(0,all?commits.length:4).map((c,i)=><div className="commit-link" key={c.sha||c.id||i}>
        <button type="button" title={c.message} onClick={()=>api.ext.open(/^https:\/\/github\.com\//.test(c.url)?c.url:url)}>{(c.message||'View commit').split('\n')[0]}</button>
        <small>{(c.date||c.at)?relativeTime(new Date(c.date||c.at)):''}</small></div>)}
      {commits.length>4&&<button type="button" className="ghost small" onClick={()=>showAll(!all)}>{all?'Show fewer':'View all '+commits.length}</button>}
    </div>}
  </article>;
}
function dayKey(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "-";
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (sameDay(d, today)) return "Today";
  if (sameDay(d, y)) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function sameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function relativeTime(d) {
  const diffMs = Date.now() - d.getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return mins + "m ago";
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return hrs + "h ago";
  const days = Math.round(hrs / 24);
  if (days < 7) return days + "d ago";
  return d.toLocaleDateString();
}

function truncate(s, n) {
  if (!s) return "";
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
