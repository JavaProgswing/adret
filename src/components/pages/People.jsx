import {Face,ownerPicture} from '../ui/Art.jsx';
import RepoCompare from './RepoCompare.jsx';
import RepoStudy from "../RepoStudy.jsx";
import SimilarRepos, { RepoCards } from "../SimilarRepos.jsx";
import {Options,Chevron,usePage} from '../ui/Options.jsx';
import FollowUps from '../workspace/FollowUps.jsx';
import Fold from '../ui/Fold.jsx';
import React, { useEffect, useMemo, useState } from "react";
import api from "../../lib/api.js";
import ActivityFeed from "../ActivityFeed.jsx";
import TopicsPanel from "../TopicsPanel.jsx";
import { SegmentedTabs,PageHeader,MetricCard } from "../ui/ProductUI.jsx";
import { MarkdownBlock } from "../../lib/markdown.jsx";
import { uniquePeers, buildCpIndex, networkComparison, weekSolves, cfTone, displayTags } from "../../lib/network.js";

// Curated preset links shown in the "Import from links" modal. Treated as
// regular `{label, url}` pairs - no special-casing for NextTechLab. Users
// can extend this list at runtime via `ui.linkPresets` in localStorage.
const BUILTIN_LINK_PRESETS = [
  {
    label: "NextTechLab · Satoshi",
    url: "https://nexttechlab.in/labs/satoshi",
  },
  { label: "NextTechLab · Norman", url: "https://nexttechlab.in/labs/norman" },
  { label: "NextTechLab · Pausch", url: "https://nexttechlab.in/labs/pausch" },
  {
    label: "NextTechLab · McCarthy",
    url: "https://nexttechlab.in/labs/mccarthy",
  },
  { label: "NextTechLab · Tesla", url: "https://nexttechlab.in/labs/tesla" },
];
function loadUserLinkPresets() {
  try {
    return JSON.parse(localStorage.getItem("ui.linkPresets") || "[]");
  } catch {
    return [];
  }
}
function saveUserLinkPresets(arr) {
  try {
    localStorage.setItem("ui.linkPresets", JSON.stringify(arr));
  } catch {}
}

const PAGE_SIZE = 18;

const NETWORK_TABS = [
  { key: "people", label: "People" },
  { key: "followups", label: "Follow-ups" },
  { key: "repos", label: "Explore" },
  { key: "activity", label: "Activity" },
];

export default function People({go}) {
  const [contactDates,setContactDates]=useState(new Map());
  const [followProfile,setFollowProfile]=useState(null);
  const [netTab, setNetTabState] = useState(() => {
    try { return localStorage.getItem("apex.network.tab") || "people"; } catch { return "people"; }
  });
  useEffect(()=>{
    let active=true;
    if(netTab==='people')api.workspace.list().then(d=>{if(active)setContactDates(new Map(d.people.filter(p=>p.profile_id&&!p.archived&&p.follow_up).map(p=>[p.profile_id,p.follow_up])));}).catch(()=>{});
    return()=>{active=false;};
  },[netTab]);
  function setNetTab(t) {
    if(t!=="followups")setFollowProfile(null);
    setNetTabState(t);
    try { localStorage.setItem("apex.network.tab", t); } catch { /* private window */ }
  }
  const [contactId,selectContact]=useState(null);
  useEffect(()=>{
    const show=id=>{selectContact(Number(id));setNetTab('followups');};
    const reveal=e=>show(e.detail);
    const id=sessionStorage.getItem('apex.followup');
    if(id){show(id);sessionStorage.removeItem('apex.followup');}
    const find=name=>{setNetTab('people');setFilter(f=>({...f,q:name,tag:'',source:'',only:''}));};
    const person=e=>find(e.detail),named=sessionStorage.getItem('apex.person');
    if(named){find(named);sessionStorage.removeItem('apex.person');}
    window.addEventListener('apex:followup',reveal);window.addEventListener('apex:person',person);
    return()=>{window.removeEventListener('apex:followup',reveal);window.removeEventListener('apex:person',person);};
  },[]);
  const [repoQuery, setRepoQuery] = useState("");
  const [people, setPeople] = useState([]);
  const [filter, setFilter] = useState({
    q: "",
    tag: "",
    source: "",
    only: "",
  });
  const [groupBy, setGroupBy] = useState("none");
  const [sortBy, setSortBy] = useState("activity"); // activity | name | stars | cp
  const [page, setPage] = useState(1);
  // Per-person 14-day push counts → tiny heat-strip on each card.
  const [heatStrips, setHeatStrips] = useState({});
  // CP stats for everyone (by person id) + your own cached stats, for the
  // "My rankings" card, card stats and the LeetCode/CF/week sorts.
  const [cpIndex, setCpIndex] = useState({});
  const [selfCp, setSelfCp] = useState(null);

  const [selected, setSelected] = useState(null);
  const [repos, setRepos] = useState([]);
  const [cpStats, setCpStats] = useState([]);
  const [personActivity, setPersonActivity] = useState([]);

  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showMergeDuplicates, setShowMergeDuplicates] = useState(false);
  const [showBulkDelete, setShowBulkDelete] = useState(false);
  const [openRepo, setOpenRepo] = useState(null); // repo row to open in detail

  const [ghSync, setGhSync] = useState({
    active: false,
    total: 0,
    done: 0,
    current: null,
    rateLimited: false,
    resetAt: null,
  });
  const [cpSync, setCpSync] = useState({
    active: false,
    total: 0,
    done: 0,
    ok: 0,
    err: 0,
    current: null,
  });
  const [status, setStatus] = useState(null);
  const [repoExporting, setRepoExporting] = useState("");

  useEffect(() => {
    reload(); /* eslint-disable-next-line */
  }, [filter.q, filter.tag, filter.source, filter.only]);
  useEffect(() => {
    setPage(1);
  }, [filter.q, filter.tag, filter.source, filter.only, groupBy]);

  useEffect(() => {
    // Hydrate sync state from the main process on mount - survives tab
    // switches. Earlier the UI lost track of an in-flight sync the moment
    // you navigated away because state lived only in component memory.
    // Now main owns the truth; we just paint whatever it's holding.
    api.sync
      ?.status?.()
      .then((s) => {
        if (s?.gh) setGhSync((cur) => ({ ...cur, ...s.gh }));
        if (s?.cp) setCpSync((cur) => ({ ...cur, ...s.cp }));
      })
      .catch(() => {});
    const off1 = api.people.onSyncProgress((p) =>
      setGhSync((s) => ({ ...s, ...p })),
    );
    const off2 = api.cp.onProgress((p) => setCpSync((s) => ({ ...s, ...p })));
    return () => {
      off1?.();
      off2?.();
    };
  }, []);

  // Auto-sync on mount if data is stale. We kick off GH and CP syncs in
  // parallel; each one runs its own concurrent worker pool internally so
  // people are processed simultaneously rather than one-by-one.
  // "Stale" = last sync more than 6 hours ago (or never). Stored in
  // localStorage so it survives navigation but resets on quit.
  useEffect(() => {
    const STALE_MS = 6 * 60 * 60 * 1000; // 6h
    let cancelled = false;
    (async () => {
      const lastGh = +localStorage.getItem("apex.people.lastAutoGh") || 0;
      const lastCp = +localStorage.getItem("apex.people.lastAutoCp") || 0;
      const now = Date.now();
      const tasks = [];
      if (now - lastGh > STALE_MS) {
        localStorage.setItem("apex.people.lastAutoGh", String(now));
        tasks.push(
          (async () => {
            setGhSync({
              active: true,
              total: 0,
              done: 0,
              current: null,
              rateLimited: false,
              resetAt: null,
            });
            try {
              const res = await api.people.syncAll();
              if (cancelled) return;
              setGhSync((s) => ({ ...s, active: false }));
              if(res.length)setStatus({
                msg: `GitHub auto-sync: ${res.filter((r) => r.ok).length} / ${res.length} ok`,
              });
            } catch (e) {
              if (!cancelled) setGhSync((s) => ({ ...s, active: false }));
            }
          })(),
        );
      }
      if (now - lastCp > STALE_MS) {
        localStorage.setItem("apex.people.lastAutoCp", String(now));
        tasks.push(
          (async () => {
            setCpSync({
              active: true,
              total: 0,
              done: 0,
              ok: 0,
              err: 0,
              current: null,
            });
            try {
              const res = await api.cp.fetchAll();
              if (cancelled) return;
              setCpSync((s) => ({ ...s, active: false }));
              if(res.total)setStatus(
                (cur) =>
                  cur ?? {
                    msg: `CP auto-sync: ${res.okCount} / ${res.total} ok`,
                  },
              );
            } catch {
              if (!cancelled) setCpSync((s) => ({ ...s, active: false }));
            }
          })(),
        );
      }
      if (tasks.length) {
        await Promise.all(tasks);
        if (!cancelled) reload();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function reload() {
    // Server only knows about q/tag; source/only are client-side pills.
    const list = await api.people.list({ q: filter.q, tag: filter.tag });
    setPeople(list || []);
    reloadCp();
    // Fetch heat strips in batch - used by PersonCard to render a 14-day
    // commit pulse. Cheap query, but keep payload bounded.
    if (api.people?.heatStrips && list?.length) {
      try {
        const ids = list.map((p) => p.id).slice(0, 200);
        const map = await api.people.heatStrips(ids, 14);
        setHeatStrips(map || {});
      } catch {
        setHeatStrips({});
      }
    }
  }

  async function reloadCp() {
    try {
      const [leetcode, codeforces, codechef, self] = await Promise.all([
        api.cp?.leaderboard?.("leetcode", { sortBy: "solved" }),
        api.cp?.leaderboard?.("codeforces", { sortBy: "rating" }),
        api.cp?.leaderboard?.("codechef", { sortBy: "rating" }),
        api.cp?.selfCached?.(),
      ]);
      const asRows = (r) => (Array.isArray(r) ? r : Array.isArray(r?.rows) ? r.rows : []);
      setCpIndex(buildCpIndex({ leetcode: asRows(leetcode), codeforces: asRows(codeforces), codechef: asRows(codechef) }));
      setSelfCp(self || null);
    } catch {
      /* stats are optional */
    }
  }

  function draftProject(r,idea){
    sessionStorage.setItem('apex.newProject',JSON.stringify({title:r.name||r.full_name,outcome:'https://github.com/'+r.full_name,next_step:typeof idea==='string'&&idea.trim()?idea.trim().slice(0,180):'Review '+r.full_name}));
    sessionStorage.setItem('apex.workspaceTab','Projects');go('today');
  }
  function addFollowUp(p){
    setFollowProfile(p);setNetTab('followups');
    document.querySelector('.main')?.scrollTo({top:0});
  }

  async function toggleFollow(p) {
    const tags = Array.isArray(p.tags) ? [...p.tags] : [];
    const i = tags.indexOf("following");
    if (i >= 0) tags.splice(i, 1);
    else tags.push("following");
    await api.people.upsert({ ...p, tags });
    await reload();
  }

  const profileRequest = React.useRef(0);
  const [profileStatus,setProfileStatus] = useState('');
  async function openPerson(p) {
    const request=++profileRequest.current;
    setSelected(p);
    setRepos([]);setCpStats([]);setPersonActivity([]);
    setProfileStatus('Loading profile…');
    const [r,cp,act]=await Promise.allSettled([
      api.people.repos(p.id),api.cp.stats(p.id),api.activity.feed?.({personId:p.id,limit:40}),
    ]);
    if(request!==profileRequest.current)return;
    setRepos(r.value||[]);
    setCpStats(cp.value||[]);
    setPersonActivity(act.value||[]);
    setProfileStatus(r.status==='rejected'?'Could not load repositories.':'');
  }

  async function syncOneGh(id) {
    setStatus(null);
    try {
      const res = await api.people.sync(id);
      setStatus(
        res.ok
          ? { msg: `Synced ${res.count} repos` }
          : { err: res.error || res.code },
      );
      reload();
      if (selected?.id === id) setRepos(await api.people.repos(id));
    } catch (e) {
      setStatus({ err: e.message });
    }
  }
  async function syncOneCp(id) {
    setStatus(null);
    const res = await api.cp.fetchPerson(id);
    setStatus(
      res.ok
        ? { msg: "CP refreshed" }
        : { err: res.error || "CP refresh failed" },
    );
    if (selected?.id === id) setCpStats(await api.cp.stats(id));
    reload();
  }
  async function syncAllGh() {
    if (ghSync.active) {
      setStatus({
        msg: "GitHub sync already running - wait for it to finish.",
      });
      return;
    }
    setGhSync({
      active: true,
      total: 0,
      done: 0,
      current: null,
      rateLimited: false,
      resetAt: null,
    });
    const res = await api.people.syncAll();
    // Main guards against double-runs and returns this error if you slip
    // through; surface it instead of crashing on res.filter().
    if (res && res.ok === false && res.error === "already-running") {
      setStatus({ msg: "GitHub sync is already running in the background." });
      return;
    }
    setGhSync((s) => ({ ...s, active: false }));
    if (Array.isArray(res)) {
      setStatus({
        msg: `GitHub sync: ${res.filter((r) => r.ok).length} / ${res.length} ok`,
      });
    } else if (res?.ok === false) {
      setStatus({ err: "GitHub sync failed: " + (res?.error || "unknown") });
    }
    reload();
  }
  function handleClearData() {
    setShowBulkDelete(true);
  }
  async function syncAllCp() {
    if (cpSync.active) {
      setStatus({ msg: "CP sync already running - wait for it to finish." });
      return;
    }
    setCpSync({
      active: true,
      total: 0,
      done: 0,
      ok: 0,
      err: 0,
      current: null,
    });
    try {
      const res = await api.cp.fetchAll();
      if (res?.ok === false && res?.error === "already-running") {
        setStatus({ msg: "CP sync is already running in the background." });
        return;
      }
      if (!res || res.ok === false) {
        setStatus({ err: "CP sync: " + (res?.error || "unknown error") });
      } else if ((res.total || 0) === 0) {
        setStatus({
          msg: "CP sync: nobody has a LeetCode/CF/CC handle yet - set one in Settings or import classmates first.",
        });
      } else {
        setStatus({ msg: `CP sync: ${res.okCount} / ${res.total} ok` });
      }
    } catch (err) {
      setStatus({ err: "CP sync failed: " + err.message });
    } finally {
      setCpSync((s) => ({ ...s, active: false }));
      reload();
    }
  }

  async function exportRepos(format) {
    if (repoExporting) return;
    setRepoExporting(format);
    setStatus(null);
    try {
      const result = await api.repo.exportAll({ format });
      if (result?.ok) {
        setStatus({
          msg: `Exported ${result.repoCount} repos from ${result.peopleCount} people to ${result.fileName}`,
        });
      } else if (!result?.canceled) {
        setStatus({ err: result?.error || "Repository export failed." });
      }
    } catch (error) {
      setStatus({ err: error?.message || "Repository export failed." });
    } finally {
      setRepoExporting("");
    }
  }

  // Tags available + source options derived from loaded people.
  const tagOptions = useMemo(() => {
    const s = new Set();
    people.forEach((p) => (p.tags || []).forEach((t) => s.add(t)));
    return [...s].sort();
  }, [people]);
  const sourceOptions = useMemo(() => {
    const s = new Set();
    people.forEach((p) => p.source && s.add(p.source));
    return [...s].sort();
  }, [people]);

  // Client-side filtering (only + source pill)
  const filtered = useMemo(() => {
    let out = people;
    if (filter.source) out = out.filter((p) => p.source === filter.source);
    if (filter.only === "gh") out = out.filter((p) => p.github_username);
    else if (filter.only === "cp")
      out = out.filter(
        (p) =>
          p.leetcode_username || p.codeforces_username || p.codechef_username,
      );
    else if (filter.only === "unsynced")
      out = out.filter((p) => !p.last_scraped_at);
    else if (filter.only === "following")
      out = out.filter(
        (p) => Array.isArray(p.tags) && p.tags.includes("following"),
      );

    // Sort. "activity" uses heat-strip totals (recent commits across the
    // 14d window); falls back to last_scraped_at then name.
    const sorted = [...out];
    if (sortBy === "name") {
      sorted.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    } else if (sortBy === "activity") {
      const score = (p) => {
        const h = heatStrips[p.id] || [];
        return h.reduce((s, r) => s + (r.n || 0), 0);
      };
      sorted.sort((a, b) => {
        const d = score(b) - score(a);
        if (d) return d;
        return (b.last_scraped_at || "").localeCompare(a.last_scraped_at || "");
      });
    } else if (sortBy === "lc" || sortBy === "cf" || sortBy === "week") {
      const value = (p) => {
        const e = cpIndex[p.id];
        if (sortBy === "lc") return +e?.leetcode?.totalSolved || 0;
        if (sortBy === "cf") return +e?.codeforces?.rating || 0;
        return weekSolves(e);
      };
      sorted.sort((a, b) => value(b) - value(a) || (a.name || "").localeCompare(b.name || ""));
    }
    return sorted;
  }, [people, filter.source, filter.only, sortBy, heatStrips, cpIndex]);

  // Group-by builder
  const groups = useMemo(() => {
    if (groupBy === "none") return [{ key: "All", rows: filtered }];
    const map = new Map();
    const push = (k, p) => {
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(p);
    };
    for (const p of filtered) {
      if (groupBy === "source") push(p.source || "-", p);
      else if (groupBy === "tag") {
        if (!p.tags?.length) push("-", p);
        else p.tags.forEach((t) => push(t, p));
      } else if (groupBy === "syncstate")
        push(p.last_scraped_at ? "synced" : "never", p);
    }
    return [...map.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([key, rows]) => ({ key, rows }));
  }, [filtered, groupBy]);

  // Pagination - flat across groups (simple approach: limit to page * PAGE_SIZE)
  const paged = useMemo(() => {
    const limit = page * PAGE_SIZE;
    let n = 0;
    return groups
      .map((g) => {
        if (n >= limit) return { ...g, rows: [] };
        const take = Math.min(g.rows.length, limit - n);
        n += take;
        return { ...g, rows: g.rows.slice(0, take) };
      })
      .filter((g) => g.rows.length > 0);
  }, [groups, page]);
  const totalRows = filtered.length;
  const shownRows = paged.reduce((s, g) => s + g.rows.length, 0);
  const hasFilters = !!(filter.q || filter.tag || filter.source || filter.only);
  return (
    <div className="product-page network-page">
      <PageHeader eyebrow="Network">
        <SegmentedTabs items={NETWORK_TABS} value={netTab==='topics'||netTab==='ideas'?'repos':netTab} onChange={setNetTab} label="Network view" />
      </PageHeader>
      {netTab==='followups'&&<FollowUps contactId={contactId} clearContact={()=>selectContact(null)} profile={followProfile} go={go} onConsumed={()=>setFollowProfile(null)}/>}
      {['topics','repos','ideas'].includes(netTab)&&<div className="network-explore"><SegmentedTabs label="Explore" value={netTab} onChange={setNetTab} items={[{key:'repos',label:'Repositories'},{key:'topics',label:'Topics'},{key:'ideas',label:'My ideas'}]}/></div>}
      {netTab==='people'&&ghSync.active && <SyncBar label="GitHub" {...ghSync} />}
      {netTab==='people'&&ghSync.rateLimited && (
        <div className="card rose" style={{ margin: "6px 0" }}>
          GitHub rate-limited. Resets{" "}
          {ghSync.resetAt
            ? "at " + new Date(ghSync.resetAt).toLocaleTimeString()
            : "soon"}
          . Add a token in Settings → GitHub.
        </div>
      )}
      {netTab==='people'&&cpSync.active && <SyncBar label="Contest profiles" {...cpSync} />}

      {netTab === "people" && (
      <>
      <PeopleControlsRow
        filter={filter}
        setFilter={setFilter}
        people={people}
        sortBy={sortBy}
        setSortBy={setSortBy}
        groupBy={groupBy}
        setGroupBy={setGroupBy}
        tagOptions={tagOptions}
        sourceOptions={sourceOptions}
        status={status}
        syncing={ghSync.active||cpSync.active} exporting={repoExporting}
        onAdd={() => setShowAdd(true)}
        actions={[
          ["Leaderboard", () => setShowLeaderboard(true)],
          ["Update GitHub profiles", syncAllGh],
          ["Update contest profiles", syncAllCp],
          ["Import from links", () => setShowImport(true)],
          ["Merge duplicates", () => setShowMergeDuplicates(true)],
          ["Export as JSON", () => exportRepos("json")],
          ["Export as Markdown", () => exportRepos("md")],
          ["Delete people", handleClearData],
        ]}
      />

      </>
      )}

      {/* Browse repos and Recent activity are collapsible so the default
          view is the people grid (the actual content). Click to expand. */}
      {(netTab === "topics" || netTab === "ideas") && (
        <TopicsPanel view={netTab}
          onOpenPerson={(id) => { const p = people.find((x) => x.id === id); if (p) openPerson(p); }}
          onOpenRepo={(repo, person) => setOpenRepo({ repo, person })}
          onSearchRepos={(k) => { setRepoQuery(k || ""); setNetTab("repos"); }}
        />
      )}

      {netTab === "repos" && (
        <div className="network-tab-body">
          <RepoTopicSearch
            key={repoQuery}
            initialQuery={repoQuery}
            onOpenRepo={(r, person, tab) => setOpenRepo({ repo: r, person, tab })}
          />
        </div>
      )}

      {netTab === "activity" && (
        <div className="network-tab-body">
          <ActivityFeed onFollowUp={addFollowUp} onProject={draftProject}
            onOpenPerson={openPerson}
            onOpenRepo={(r) =>
              setOpenRepo({
                repo: {
                  id: r.id,
                  name: r.name,
                  full_name: r.full_name,
                  description: r.description,
                  url: r.url,
                  language: r.language,
                  languages: r.languages,
                  topics: r.topics,
                  stars: r.stars,
                  forks: r.forks,
                  pushed_at: r.pushed_at,
                  person_id: r.person_id,
                },
                person: {
                  id: r.person_id,
                  name: r.person_name,
                  github_username: r.github_username,
                  avatar_url: r.avatar_url,
                  tags: r.person_tags,
                },
              })
            }
          />
        </div>
      )}

      {netTab === "people" && (
      <>
      {/* Everyone - grouped grid. This is the primary view and stays open. */}
      <section className="people-section">
        {paged.map((g) => (
          <section key={g.key} style={{ marginBottom: 16 }}>
            {groupBy !== "none" && (
              <div className="section-label row between">
                <span>{g.key}</span>
                <small className="muted">{g.rows.length}</small>
              </div>
            )}
            <div className="people-grid">
              {g.rows.map((p) => (
                <PersonCard
                  key={p.id}
                  p={p}
                  cp={cpIndex[p.id]}
                  followDate={contactDates.get(p.id)} onFollowUp={() => addFollowUp(p)}
                  heat={heatStrips[p.id] || []}
                  following={
                    Array.isArray(p.tags) && p.tags.includes("following")
                  }
                  onOpen={() => openPerson(p)}
                  onToggleFollow={() => toggleFollow(p)}
                  onRetryGh={() => syncOneGh(p.id)}
                  onRetryCp={() => syncOneCp(p.id)}
                />
              ))}
            </div>
          </section>
        ))}
        {filtered.length === 0 && (
          <PeopleEmptyState
            hasFilters={hasFilters}
            onClearFilters={() =>
              setFilter({ q: "", tag: "", source: "", only: "" })
            }
            onImport={() => setShowImport(true)}
            onAdd={() => setShowAdd(true)}
          />
        )}

        {/* Pager */}
        {shownRows < totalRows && (
          <div
            className="pager row"
            style={{ justifyContent: "center", marginTop: 8 }}
          >
            <small className="muted">
              {shownRows} / {totalRows}
            </small>
            <button className="primary" onClick={() => setPage((p) => p + 1)}>
              Show more
            </button>
          </div>
        )}
      </section>
      </>
      )}

      {showMergeDuplicates && (
        <MergeDuplicatesModal
          onClose={() => setShowMergeDuplicates(false)}
          onMerged={() => {
            setShowMergeDuplicates(false);
            reload();
          }}
        />
      )}

      {showBulkDelete && (
        <BulkDeleteModal
          people={people}
          onClose={() => setShowBulkDelete(false)}
          onDeleted={() => {
            setShowBulkDelete(false);
            reload();
            setStatus({ msg: "Selected people deleted" });
          }}
        />
      )}

      {selected && (
        <PersonModal key={selected.id} profileStatus={profileStatus} retryProfile={()=>openPerson(selected)}
          person={selected}
          repos={repos}
          cpStats={cpStats}
          activity={personActivity}
          onClose={() => {
            setSelected(null);
            setRepos([]);
            setCpStats([]);
            setPersonActivity([]);
          }}
          onSyncGh={() => syncOneGh(selected.id)}
          onSyncCp={() => syncOneCp(selected.id)}
          onDelete={async () => {
            await api.people.delete(selected.id);
            setSelected(null);
            reload();
          }}
          onChanged={reload}
          onOpenRepo={(r) => setOpenRepo({ repo: r, person: selected })}
        />
      )}
      {openRepo && (
        <RepoDetailModal
          key={openRepo.repo.full_name} onProject={draftProject} repo={openRepo.repo}
          person={openRepo.person} startTab={openRepo.tab} onOpenRepo={(repo) => setOpenRepo({ repo })}
          onClose={() => setOpenRepo(null)}
        />
      )}
      {showAdd && (
        <AddPersonModal
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            reload();
          }}
        />
      )}
      {showImport && (
        <ImportByLinkModal
          onClose={() => setShowImport(false)}
          onImported={() => {
            setShowImport(false);
            reload();
          }}
        />
      )}
      {showLeaderboard && (
        <LeaderboardModal self={selfCp} people={people} onRefreshed={reloadCp}
          onOpen={async id=>{
            const p=people.find(x=>x.id===id)||(await api.people.list({}).catch(()=>[]))?.find(x=>x.id===id);
            setShowLeaderboard(false);
            if(p)openPerson(p);else setStatus({err:'Profile unavailable. Refresh People and try again.'});
          }}
          onClose={() => setShowLeaderboard(false)} />
      )}
    </div>
  );
}

function PeopleOverviewCard({ label, value, detail, tone = "info" }) {
  return (
    <div className={"people-overview-card " + tone}>
      <small>{label}</small>
      <strong>{value}</strong>
      <span>{detail}</span>
    </div>
  );
}

function PeopleEmptyState({ hasFilters, onClearFilters, onImport, onAdd }) {
  return (
    <div className="people-empty-state">
      <div className="people-empty-mark" aria-hidden>
        <span />
      </div>
      <div>
        <strong>
          {hasFilters ? "No one matches this view" : "Add a person"}
        </strong>
        <p className="muted">
          {hasFilters
            ? "Try a different name or clear the filters."
            : "Import a lab page, GitHub profile, LinkedIn profile, or add one person manually to start tracking projects and CP activity."}
        </p>
      </div>
      <div className="people-empty-actions">
        {hasFilters && (
          <button className="ghost small" onClick={onClearFilters}>
            Clear filters
          </button>
        )}
        <button className="primary small" onClick={onImport}>
          Import links
        </button>
        <button className="ghost small" onClick={onAdd}>
          Add manually
        </button>
      </div>
    </div>
  );
}

function SyncBar({ label, total, done, ok, err, current, rateLimited }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="network-sync" role="status" title={current||label}>
      <span>{label} sync</span><progress value={pct} max={100}/>
      <small>{done} / {total}{err>0?' · '+err+' failed':''}{rateLimited?' · Paused':''}</small>
    </div>
  );
}

// Compact "+ Add" split-button - one primary CTA with a chevron menu for
// the secondary add path. Keeps the People header from sprouting buttons.
// Compact, tidy controls bar for the People page. Top row: search +
// "scope" chips + leaderboard. Below that, a collapsible Advanced panel
// holding the (rarely-used) tag/source/sort/group selects. Reduces the
// default visual surface from ~9 controls in one row to 5.
function PeopleControlsRow({ filter, setFilter, sortBy, setSortBy, groupBy, setGroupBy, tagOptions, sourceOptions, status, syncing, exporting, onAdd, actions }) {
  const scoped = filter.only && filter.only !== "following";
  const changed = !!(filter.tag || filter.source || scoped || sortBy !== "activity" || groupBy !== "none");
  const pick = (label, value, change, options) => <label>{label}<select value={value} onChange={(e) => change(e.target.value)}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>;
  return <>
    <div className="people-bar">
      <input type="search" aria-label="Search people" placeholder="Search a name or username" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
      <SegmentedTabs label="People shown" items={[{ key: "", label: "Everyone" }, { key: "following", label: "Following" }]} value={filter.only === "following" ? "following" : ""} onChange={(only) => setFilter({ ...filter, only })} />
      <Options label="Filters" active={changed} width={280}><div className="ask-scope">
        {pick("Accounts", scoped ? filter.only : "", (only) => setFilter({ ...filter, only }), [["", "Any"], ["gh", "Has GitHub"], ["cp", "Has contest profiles"], ["unsynced", "Never updated"]])}
        {pick("Tag", filter.tag, (tag) => setFilter({ ...filter, tag }), [["", "Any"], ...tagOptions.map((t) => [t, t])])}
        {pick("Source", filter.source, (source) => setFilter({ ...filter, source }), [["", "Any"], ...sourceOptions.map((t) => [t, t])])}
        {pick("Sort by", sortBy, setSortBy, [["activity", "Recent GitHub activity"], ["week", "Solved this week"], ["lc", "LeetCode solved"], ["cf", "Codeforces rating"], ["name", "Name"]])}
        {pick("Group by", groupBy, setGroupBy, [["none", "Nothing"], ["source", "Source"], ["tag", "Tag"], ["syncstate", "Last update"]])}
        {changed && <button type="button" className="ghost small" onClick={() => { setFilter({ ...filter, only: "", tag: "", source: "" }); setSortBy("activity"); setGroupBy("none"); }}>Reset</button>}
      </div></Options>
      <button type="button" className="primary" onClick={onAdd}>Add person</button>
      <Options dots label="People options" width={220}>{(close) => <div className="menu-list">{actions.map(([label, run]) => <button key={label} type="button" className={"ghost small" + (label === "Delete people" ? " danger" : "")} disabled={(syncing && label.startsWith("Update")) || (!!exporting && label.startsWith("Export"))} onClick={() => { close(); run(); }}>{label}</button>)}</div>}</Options>
    </div>
    {(status?.msg || status?.err) && <p className="subtle" role={status.err ? "alert" : "status"}>{status.err || status.msg}</p>}
  </>;
}

// Imported class lists keep their data in the note as JSON; only the rank means anything on a card.
function readableNote(note){
  if(!String(note||'').trim().startsWith('{'))return note||'';
  try{const rank=JSON.parse(note).srmLeaderboard?.rank;return rank?'SRM LeetCode rank '+rank:'';}catch{return note;}
}
function PersonCard({
  p,
  cp,
  onFollowUp,followDate,
  heat,
  following,
  onOpen,
  onToggleFollow,
  onRetryGh,
  onRetryCp,
}) {
  const liHandle = !p.github_username ? linkedinHandle(p.linkedin_url) : null;
  const hasCp = !!(
    p.leetcode_username ||
    p.codeforces_username ||
    p.codechef_username
  );
  const handle=p.github_username?'@'+p.github_username:liHandle||p.leetcode_username||p.codeforces_username;
  const about=readableNote(p.notes)||p.bio||'';
  return <article className="person-card directory-entry">
    <button type="button" className="person-open" onClick={onOpen}>
      <Face src={p.avatar_url} name={p.name}/>
      <span><strong>{p.name}</strong><small>{[handle,displayTags(p.tags).slice(0,2).join(' · ')].filter(Boolean).join(' · ')}</small></span>
    </button>
    <div className="person-info"><PersonStats cp={cp} p={p}/>
      {about&&<small title={about}>{about.split('\n')[0]}</small>}</div>
    <div className="desk-row">
      {followDate&&<button className="ghost small" type="button" onClick={onFollowUp}>{'Follow-up · '+new Date(followDate+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric'})}</button>}
      <Options dots label={'Options for '+p.name} width={190}>{close=><>
        {!followDate&&<button type="button" className="ghost" onClick={()=>{close();onFollowUp();}}>Follow up</button>}
        <button type="button" className="ghost" onClick={()=>{close();onToggleFollow?.();}}>{following?'Unfollow':'Follow activity'}</button>
        {(p.github_username||hasCp)&&<button type="button" className="ghost" onClick={()=>{close();if(p.github_username)onRetryGh();if(hasCp)onRetryCp();}}>Sync profile</button>}
        {p.linkedin_url&&<button type="button" className="ghost" onClick={()=>{close();api.ext.open(p.linkedin_url);}}>Open LinkedIn ↗</button>}
      </>}</Options>
    </div>
  </article>;
}

// Compact, scannable stats on each card: LeetCode solved with an E/M/H bar,
// Codeforces rating + rank, and solves in the last 7 days.
function PersonStats({ cp, p }) {
  const lc = cp?.leetcode;
  const cf = cp?.codeforces;
  const cc = cp?.codechef;
  const week = weekSolves(cp);
  if (!lc && !cf && !cc) {
    const handles = [p.leetcode_username && `LC ${p.leetcode_username}`, p.codeforces_username && `CF ${p.codeforces_username}`, p.codechef_username && `CC ${p.codechef_username}`].filter(Boolean);
    return handles.length ? <div className="person-stats muted">{handles.join(" · ")}</div> : null;
  }
  const s = lc?.stats || {};
  const total = (+s.easy || 0) + (+s.medium || 0) + (+s.hard || 0);
  return (
    <div className="person-stats">
      {lc && (
        <div className="person-stat" title={`LeetCode · easy ${s.easy || 0} · medium ${s.medium || 0} · hard ${s.hard || 0}`}>
          <span className="person-stat-label">LC</span>
          <strong className="mono">{lc.totalSolved}</strong>
          {total > 0 && (
            <span className="person-diff" aria-hidden>
              <span className="e" style={{ flex: s.easy || 0 }} />
              <span className="m" style={{ flex: s.medium || 0 }} />
              <span className="h" style={{ flex: s.hard || 0 }} />
            </span>
          )}
          {lc.rating ? <span className="muted mono">{lc.rating}</span> : null}
        </div>
      )}
      {cf && (
        <div className="person-stat" title={`Codeforces · max ${cf.maxRating ?? "-"}`}>
          <span className="person-stat-label">CF</span>
          <strong className="mono">{cf.rating || "unrated"}</strong>
          {cf.stats?.rank && <span className={"pill " + cfTone(cf.stats.rank)}>{cf.stats.rank}</span>}
        </div>
      )}
      {cc && !cf && (
        <div className="person-stat">
          <span className="person-stat-label">CC</span>
          <strong className="mono">{cc.rating || cc.totalSolved || "-"}</strong>
        </div>
      )}
      {week > 0 && <span className="pill green" title="Distinct problems solved in the last 7 days">+{week} this week</span>}
    </div>
  );
}



// "You vs your network": where you stand on LeetCode / Codeforces and who is
// active this week. Lets you set your handles inline when they're missing.
function NetworkStanding({ self, cpIndex, people, onOpen, onRefreshed }) {
  const byId = useMemo(() => Object.fromEntries((people || []).map((p) => [p.id, p])), [people]);
  const c = useMemo(() => networkComparison(self, cpIndex, byId), [self, cpIndex, byId]);
  const [handles, setHandles] = useState({ leetcode: "", codeforces: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [editing,edit] = useState(false);
  const [saved,setSaved]=useState(null);
  const [ready,setReady] = useState(false);
  useEffect(()=>{
    Promise.all([api.settings.get('cp.leetcode'),api.settings.get('cp.codeforces')])
      .then(([lc,cf])=>{const value={leetcode:lc||'',codeforces:cf||''};setSaved(value);setHandles(value);setReady(true);})
      .catch(()=>setErr('Could not load your profile settings.'));
  },[]);
  async function refreshMine(){
    setBusy(true);setErr('');
    try{
      if(editing){
        await api.settings.set('cp.leetcode',handles.leetcode.trim());
        await api.settings.set('cp.codeforces',handles.codeforces.trim());
        setSaved(handles);
      }
      const r=await api.cp.self();
      const failed=Object.values(r?.results||{}).some(x=>x?.ok===false);
      if(failed||r?.ok===false)setErr('Some stats could not refresh. Check your handles.');
      else edit(false);
      await onRefreshed();
    }catch{setErr('Could not refresh your stats.');}
    finally{setBusy(false);}
  }
  return <section className="my-ranks">
    <header>
      <strong>My standings</strong>
      <button className="ghost small" disabled={!ready||busy} onClick={()=>{if(editing)setHandles(saved);edit(!editing);}}>{editing?'Cancel':'Accounts'}</button>
      <button className="ghost small" disabled={!ready||busy||(!handles.leetcode.trim()&&!handles.codeforces.trim())} onClick={refreshMine}>
        {busy?'Refreshing…':editing?'Save & refresh':'Refresh'}
      </button>
    </header>
    {editing&&<div className="rank-accounts">{['leetcode','codeforces'].map(k=><label key={k}>{k==='leetcode'?'LeetCode':'Codeforces'}
      <input disabled={busy} value={handles[k]} onChange={e=>setHandles({...handles,[k]:e.target.value})}/>
    </label>)}</div>}
    {err&&<small role="alert">{err}</small>}
    <div className="my-rank-grid">
      {[[c.leetcode,'LeetCode','solved'],[c.codeforces,'Codeforces','rating']].map(([data,title,unit])=>
        <section key={title}>
          <div>{title}{data.rank&&<small>#{data.rank} of {data.of}</small>}</div>
          <strong>{data.mine||'—'}</strong> {unit}
          <small>{data.next?data.next.gap+(unit==='solved'?' solves':' points')+' to pass '+data.next.name:
            data.rank===1&&data.of>1?'Top of your network':data.mine?'No other scores yet':'Check your account'}</small>
        </section>)}
      <section>
        <div>Last 7 days</div>
        <strong>{c.hasSelf?c.week.mine:'—'}</strong> solved
        {c.week.leaders.length?<button className="week-leader" onClick={()=>onOpen(c.week.leaders[0].id)}>
          {c.week.leaders[0].name} · {c.week.leaders[0].value} ↗
        </button>:<small>From recent submissions</small>}
      </section>
    </div>
  </section>;
}

// Extract a LinkedIn vanity handle from a linkedin_url. Handles the common
// shapes: https://linkedin.com/in/<handle>/, https://www.linkedin.com/in/<h>,
// linkedin.com/in/<h>, with or without trailing slashes or query strings.
function linkedinHandle(url) {
  if (!url) return null;
  const m = String(url).match(/linkedin\.com\/in\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]).replace(/\/+$/, "") : null;
}

function PersonModal({
  profileStatus, retryProfile, person,
  repos,
  cpStats,
  activity,
  onClose,
  onSyncGh,
  onSyncCp,
  onDelete,
  onChanged,
  onOpenRepo,
}) {
  const [editMode, setEditMode] = useState(false);
  const [repoQ, setRepoQ] = useState("");
  const [repoLang, setRepoLang] = useState("");
  const [repoSort, setRepoSort] = useState("pushed");

  const hasGh = !!person.github_username;
  const hasCpHandles = !!(
    person.leetcode_username ||
    person.codeforces_username ||
    person.codechef_username
  );

  const languages = useMemo(() => {
    const s = new Set();
    repos.forEach((r) => r.language && s.add(r.language));
    return [...s].sort();
  }, [repos]);

  const filteredRepos = useMemo(() => {
    let out = repos;
    if (repoQ.trim()) {
      const n = repoQ.trim().toLowerCase();
      out = out.filter(
        (r) =>
          r.name?.toLowerCase().includes(n) ||
          r.description?.toLowerCase().includes(n) ||
          (r.topics||[]).some(t=>t.toLowerCase().includes(n)),
      );
    }
    if (repoLang) out = out.filter((r) => r.language === repoLang);
    if (repoSort === "pushed")
      out = [...out].sort((a, b) =>
        (b.pushed_at || "").localeCompare(a.pushed_at || ""),
      );
    else if (repoSort === "stars")
      out = [...out].sort((a, b) => (b.stars || 0) - (a.stars || 0));
    else if (repoSort === "name")
      out = [...out].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    return out;
  }, [repos, repoQ, repoLang, repoSort]);

  const [repoPage,repoPager]=usePage(filteredRepos,7,JSON.stringify([person.id,repoQ,repoLang,repoSort]));
  const recent = useMemo(() => {
    return (activity || []).slice(0, 8);
  }, [activity]);

  return (
    <div
      className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal wide person-modal" role="dialog" aria-modal="true" aria-label={"Person details for " + person.name} style={{ width: 900 }}>
        {/* Header: identity + actions in one row */}
        <div className="person-modal-head">
          <div className="person-modal-ident">
            <h3 style={{ margin: 0 }}>{person.name}</h3>
            <div className="person-modal-links">
              {hasGh && (
                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    api.ext.open(
                      `https://github.com/${person.github_username}`,
                    );
                  }}
                >
                  @{person.github_username}
                </a>
              )}
              {person.linkedin_url && (
                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    api.ext.open(person.linkedin_url);
                  }}
                >
                  LinkedIn ↗
                </a>
              )}
            </div>
            {(person.tags || []).length > 0 && (
              <div className="tags" style={{ marginTop: 8 }}>
                {(person.tags || []).map((t) => (
                  <span key={t} className="pill">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="person-modal-actions">
            {hasGh && (
              <button
                className="small primary"
                onClick={onSyncGh}
                title="Fetch repos from GitHub"
              >
                Sync GitHub
              </button>
            )}
            {hasCpHandles && (
              <button
                className="small"
                onClick={onSyncCp}
                title="Refresh CP stats"
              >
                Update results
              </button>
            )}
            <button
              className="small ghost"
              onClick={() => setEditMode((v) => !v)}
            >
              {editMode ? "Cancel" : "Edit profile"}
            </button>
            {editMode&&<button className="small ghost danger" onClick={()=>{
              if(window.confirm('Remove '+person.name+' from your network?'))onDelete();
            }}>Remove person</button>}
            <button
              onClick={onClose}
              className="ghost icon-btn"
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        </div>

        {editMode && (
          <HandleEdit
            person={person}
            onSaved={() => {
              setEditMode(false);
              onChanged();
            }}
          />
        )}

        {/* Recent activity for this person */}
        {recent.length > 0 && (
          <>
            <div className="section-label">Recently worked on</div>
            <div className="card" style={{ padding: 10 }}>
              {recent.map((e, i) => (
                <div
                  key={i}
                  className="row between"
                  style={{ margin: "4px 0", fontSize: 13 }}
                >
                  <span>
                    <span className="pill gray">{e.kind || "push"}</span>{" "}
                    <a
                      href="#"
                      onClick={(evt) => {
                        evt.preventDefault();
                        api.ext.open(e.url);
                      }}
                    >
                      {e.repo_name || e.summary}
                    </a>
                    {e.summary && e.summary !== e.repo_name && (
                      <span className="muted"> · {e.summary}</span>
                    )}
                  </span>
                  <small className="muted">
                    {e.at ? new Date(e.at).toLocaleString() : ""}
                  </small>
                </div>
              ))}
            </div>
          </>
        )}

        {/* CP stats - only show when handles are set OR we already have stats */}
        {(hasCpHandles || cpStats.length > 0) && (
          <>
            <div className="section-label" style={{ marginTop: 12 }}>
              Contest profiles
            </div>
            {cpStats.length === 0 ? (
              <div className="muted small" style={{ padding: "4px 0" }}>
                No results yet.
              </div>
            ) : (
              cpStats.map((cp) => <CpStatCard key={cp.id} cp={cp} />)
            )}
          </>
        )}

        {(hasGh || repos.length > 0) && <section className="profile-repos">
          <header>
            <h3>Repositories <small>{filteredRepos.length===repos.length?repos.length:filteredRepos.length+' of '+repos.length}</small></h3>
            {repoPager}
          </header>
          {profileStatus ? <p role="status">{profileStatus} {profileStatus.startsWith('Could')&&<button className="ghost small" onClick={retryProfile}>Retry</button>}</p> :
            !repos.length ? <p>Sync GitHub to load repositories.</p> : <>
            <div className="repo-filters">
              <input type="search" value={repoQ} aria-label="Search repositories" placeholder="Search names, descriptions or topics" onChange={e=>setRepoQ(e.target.value)}/>
              <select aria-label="Repository language" value={repoLang} onChange={e=>setRepoLang(e.target.value)}>
                <option value="">All languages</option>
                {languages.map(l=><option key={l}>{l}</option>)}
              </select>
              <select aria-label="Sort repositories" value={repoSort} onChange={e=>setRepoSort(e.target.value)}>
                <option value="pushed">Last updated</option>
                <option value="stars">Most stars</option>
                <option value="name">Name A–Z</option>
              </select>
            </div>
            {repoPage.map(r=><button type="button" key={r.id} className="profile-repo" onClick={()=>onOpenRepo(r)}>
              <span><strong>{r.name}</strong>
                {r.description&&<small>{r.description}</small>}
              </span>
              <span>{r.language}</span>
              <span>{r.stars>0?'★ '+r.stars:''}</span>
              <time>{r.pushed_at?new Date(r.pushed_at).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):''}</time>
              <Chevron side/>
            </button>)}
            {!filteredRepos.length&&<p>No matches. <button className="ghost small" onClick={()=>{setRepoQ('');setRepoLang('');}}>Clear filters</button></p>}
          </>}
        </section>}

        {/* When neither GH nor CP is set, offer a hint instead of an empty modal */}
        {!hasGh &&
          !hasCpHandles &&
          cpStats.length === 0 &&
          repos.length === 0 && (
            <div
              className="card"
              style={{ marginTop: 12, textAlign: "center", padding: 16 }}
            >
              <div className="muted" style={{ marginBottom: 6 }}>
                No GitHub or CP handles linked yet for this profile.
              </div>
              <button
                className="small primary"
                onClick={() => setEditMode(true)}
              >
                Add handles
              </button>
            </div>
          )}
      </div>
    </div>
  );
}

function CpStatCard({ cp }) {
  const s = typeof cp.stats === "string" ? safeJson(cp.stats) : cp.stats || {};
  const hasError = !!cp.error;
  return (
    <div className="card" style={{ marginTop: 6 }}>
      <div className="row between">
        <strong>{cp.platform}</strong>
        <small className="muted">
          {cp.handle ? `@${cp.handle}` : "no handle"}
          {cp.fetched_at && (
            <> · {new Date(cp.fetched_at + "Z").toLocaleString()}</>
          )}
        </small>
      </div>
      {hasError ? (
        <div className="error" style={{ marginTop: 4 }}>
          error: {cp.error}
        </div>
      ) : (
        <div className="cp-stat-chips">
          {s.rating != null && (
            <span className="cp-stat-chip">
              <small>rating</small>
              <strong>{s.rating}</strong>
              {s.maxRating ? (
                <small className="muted">max {s.maxRating}</small>
              ) : null}
            </span>
          )}
          {s.totalSolved != null && (
            <span className="cp-stat-chip">
              <small>solved</small>
              <strong>{s.totalSolved}</strong>
              {s.easy != null ? (
                <small className="muted">
                  {s.easy}E·{s.medium}M·{s.hard}H
                </small>
              ) : null}
            </span>
          )}
          {s.stars != null && (
            <span className="cp-stat-chip">
              <small>stars</small>
              <strong>{s.stars}★</strong>
            </span>
          )}
          {s.contests != null && (
            <span className="cp-stat-chip">
              <small>contests</small>
              <strong>{s.contests}</strong>
            </span>
          )}
          {s.rank && (
            <span className="cp-stat-chip">
              <small>rank</small>
              <strong>{s.rank}</strong>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
function safeJson(v) {
  try {
    return JSON.parse(v);
  } catch {
    return {};
  }
}

function HandleEdit({ person, onSaved }) {
  const [form, setForm] = useState({
    name: person.name || "",
    leetcode_username: person.leetcode_username || "",
    codeforces_username: person.codeforces_username || "",
    codechef_username: person.codechef_username || "",
  });
  async function save() {
    if (!form.name.trim()) return alert("Name is required");
    await api.people.upsert({ ...person, ...form });
    onSaved();
  }
  return (
    <div
      className="card"
      style={{ background: "var(--bg-elev-2)", marginBottom: 8 }}
    >
      <div className="form-row">
        <label>Display name</label>
        <input
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="Priya Nair"
        />
      </div>
      <div className="grid-2">
        <div className="form-row">
          <label>LeetCode username</label>
          <input
            value={form.leetcode_username}
            onChange={(e) =>
              setForm({ ...form, leetcode_username: e.target.value })
            }
          />
        </div>
        <div className="form-row">
          <label>Codeforces handle</label>
          <input
            value={form.codeforces_username}
            onChange={(e) =>
              setForm({ ...form, codeforces_username: e.target.value })
            }
          />
        </div>
      </div>
      <div className="form-row">
        <label>CodeChef handle</label>
        <input
          value={form.codechef_username}
          onChange={(e) =>
            setForm({ ...form, codechef_username: e.target.value })
          }
        />
      </div>
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button className="primary" onClick={save}>
          Save changes
        </button>
      </div>
    </div>
  );
}

// Find-and-merge UI for duplicate people. Lists groups of likely-same
// people, shows the matching signal (registration / handle / name), and
// lets you confirm each merge with a single click. The "primary" (most-
// complete row) becomes the keeper; the rest are merged into it. Repos +
// CP stats + submissions are reassigned to the keeper inside one DB tx.
// Topic-driven repo browser. Two parallel result rails:
//   1. From your people - repos cached locally for anyone you've added.
//   2. From the wider community - top stars on github.com for the same query.
// Quick chips below the search seed common topics. Click any card → opens
// the existing RepoDetailModal (Overview & Chat / Walkthrough / Compare).
/** Before a search: carry on reading, see what people you know are building, or start from your own project. */
function RepoHome({ onOpenRepo, onOpenSaved, search }) {
  const [studies, setStudies] = useState([]), [mine, setMine] = useState([]), [target, setTarget] = useState(""), [found, setFound] = useState({ recent: [], topics: [] });
  useEffect(() => {
    let live = true;
    const load = (name, set) => api.repo.study(name).then((r) => live && r?.ok && set(r)).catch(() => {});
    load("list", (r) => setStudies(r.items.filter((x) => x.started)));
    load("mine", (r) => setMine(r.items));
    load("explore", setFound);
    return () => { live = false; };
  }, []);
  return <div className="explore-home">
    <div>
      {studies.length > 0 && <section className="work-list"><header><h2>Continue studying</h2></header>
        {studies.map((r) => <article className="work-row" key={r.full_name}><Face src={ownerPicture(r.full_name)} name={r.name} size={32} />
          <button type="button" className="row-open" onClick={() => onOpenRepo({ ...r, id: undefined }, null, "study")}>
            <strong>{r.name}</strong><small>{r.at ? "Next: " + r.at.split("/").pop() : r.full_name.split("/")[0]}</small></button>
          <span className="work-side"><span className="work-progress"><progress max={r.total} value={r.files} aria-label={"Progress in " + r.name} /><small>{r.files}/{r.total} files</small></span></span>
        </article>)}</section>}
      {found.recent.length > 0 && <section className="work-list"><header><h2>New from people you know</h2></header>
        {found.recent.map((r) => <article className="work-row" key={r.id}><Face src={ownerPicture(r.full_name)} name={r.person_name || r.name} size={32} />
          <button type="button" className="row-open" onClick={() => onOpenSaved(r)}>
            <strong>{r.name}</strong><small className="clamp">{r.description}</small></button>
          <span className="work-side"><small>{r.person_name}{r.language ? " · " + r.language : ""}</small></span>
        </article>)}</section>}
    </div>
    <aside>
      {found.topics.length > 0 && <section className="work-list"><header><h2>Topics they use</h2></header>
        <div className="topic-links">{found.topics.map((t) => <button key={t} type="button" className="ghost small" onClick={() => search(t)}>{t.replace(/-/g, " ")}</button>)}</div></section>}
      {mine.length > 0 && <section className="work-list"><header><h2>Like one of mine</h2></header>
        <select aria-label="Your project" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Choose a project</option>{mine.map((r) => <option key={r.full_name} value={r.full_name}>{r.name}</option>)}</select>
        {target && <SimilarRepos target={target} onOpen={(r) => onOpenRepo({ ...r, id: undefined })} />}</section>}
    </aside>
  </div>;
}
function RepoTopicSearch({ onOpenRepo, initialQuery = "" }) {
  const [q, setQ] = useState(initialQuery);
  const [debounced, setDebounced] = useState("");
  const [localRows, setLocalRows] = useState([]);
  const [publicRows, setPublicRows] = useState([]);
  const [loadingPublic, setLoadingPublic] = useState(false);
  const [err, setErr] = useState(null);
  // Debounce typing → search.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!debounced) {
      setLocalRows([]);
      setPublicRows([]);
      return;
    }
    let cancelled = false;
    setLoadingPublic(true);
    setErr(null);
    api.repo
      .searchLocal(debounced, 60)
      .then((r) => {
        if (!cancelled) setLocalRows(Array.isArray(r) ? r : []);
      });
    api.repo
      .searchPublic(debounced, { mode: "free", limit: 12 })
      .then((r) => {
        if (cancelled) return;
        if (r?.ok) setPublicRows(r.items || []);
        else setErr(r?.error || "GitHub search failed");
      })
      .finally(() => !cancelled && setLoadingPublic(false));
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  function openLocal(r) {
    onOpenRepo?.(
      {
        id: r.id,
        name: r.name,
        full_name: r.full_name,
        description: r.description,
        url: r.url,
        language: r.language,
        languages: r.languages,
        topics: r.topics,
        stars: r.stars,
        forks: r.forks,
        pushed_at: r.pushed_at,
        person_id: r.person_id,
      },
      {
        id: r.person_id,
        name: r.person_name,
        github_username: r.person_handle,
        avatar_url: r.person_avatar,
      },
    );
  }

  return (
    <div className="repo-topic-search">
      <div className="repo-topic-search-bar">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search a topic, library or idea" aria-label="Search repositories"
          className="repo-topic-search-input"
        />
        {q && (
          <button
            className="ghost xsmall"
            onClick={() => setQ("")}
            title="Clear"
          >
            ✕
          </button>
        )}
      </div>

      {!debounced && <RepoHome onOpenRepo={onOpenRepo} onOpenSaved={openLocal} search={setQ} />}

      {debounced && (
        <div className={"repo-topic-results" + (localRows.length ? "" : " alone")}>
          {localRows.length > 0 && <div className="repo-topic-col">
            <div className="repo-topic-col-head"><strong>From your people</strong><small className="muted">{localRows.length} {localRows.length === 1 ? "match" : "matches"}</small></div>
            <RepoCards items={localRows.slice(0, 12)} onOpen={openLocal} />
          </div>}

          {/* From the wider community */}
          <div className="repo-topic-col">
            <div className="repo-topic-col-head">
              <strong>On GitHub</strong>
            </div>
            {loadingPublic && (
              <p className="subtle" role="status">Searching…</p>
            )}
            {err && (
              <div className="error" style={{ fontSize: 12 }}>
                {err}
              </div>
            )}
            {!loadingPublic && publicRows.length === 0 && !err && (
              <div className="muted" style={{ padding: 12, fontSize: 12 }}>
                No public results.
              </div>
            )}
            <RepoCards items={publicRows} onOpen={(r) => onOpenRepo?.({ ...r, id: undefined })} />
          </div>
        </div>
      )}
    </div>
  );
}

function MergeDuplicatesModal({ onClose, onMerged }) {
  const [data, setData] = useState({ groups: [], placeholders: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("duplicates"); // duplicates | placeholders
  const [keeperByGroup, setKeeperByGroup] = useState({});
  const [doneIds, setDoneIds] = useState(new Set());
  // Per-person rename buffer keyed by person id.
  const [renames, setRenames] = useState({});

  async function load() {
    setLoading(true);
    setErr(null);
    setDoneIds(new Set());
    try {
      const res = await api.people.findDuplicates();
      // Backwards-compat: old API returned an array, new returns
      // { groups, placeholders }.
      const shaped = Array.isArray(res)
        ? { groups: res, placeholders: [] }
        : res && typeof res === "object"
          ? res
          : { groups: [], placeholders: [] };
      setData(shaped);
      const init = {};
      for (let i = 0; i < shaped.groups.length; i++) {
        init[i] = shaped.groups[i].members[0]?.id;
      }
      setKeeperByGroup(init);
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function saveRename(member) {
    const next = (renames[member.id] || "").trim();
    if (!next || next === member.name) {
      setRenames((r) => {
        const c = { ...r };
        delete c[member.id];
        return c;
      });
      return;
    }
    try {
      // Pass the full row + new name so other columns (notes, tags, handles)
      // aren't wiped by the COALESCE-less UPDATE branch in upsertPerson.
      let tags = member.tags;
      if (typeof tags === "string") {
        try {
          tags = JSON.parse(tags);
        } catch {
          tags = [];
        }
      }
      await api.people.upsert({
        ...member,
        name: next,
        tags: Array.isArray(tags) ? tags : [],
      });
      // Reflect locally so the row repaints with the new name.
      setData((d) => ({
        ...d,
        groups: d.groups.map((g) => ({
          ...g,
          members: g.members.map((m) =>
            m.id === member.id ? { ...m, name: next } : m,
          ),
        })),
        placeholders: d.placeholders.map((g) => ({
          ...g,
          members: g.members.map((m) =>
            m.id === member.id ? { ...m, name: next } : m,
          ),
        })),
      }));
      setRenames((r) => {
        const c = { ...r };
        delete c[member.id];
        return c;
      });
    } catch (e) {
      setErr(e.message);
    }
  }

  async function deleteMember(member) {
    if (!window.confirm(`Delete ${member.name}? This cannot be undone.`))
      return;
    try {
      await api.people.delete(member.id);
      load();
    } catch (e) {
      setErr(e.message);
    }
  }

  async function mergeGroup(idx, list = data.groups) {
    const g = list[idx];
    if (!g) return;
    const keepId = keeperByGroup[idx] || g.members[0].id;
    const mergeIds = g.members.map((m) => m.id).filter((id) => id !== keepId);
    if (!mergeIds.length) return;
    setBusy(true);
    try {
      const r = await api.people.merge({ keepId, mergeIds });
      if (r?.ok) setDoneIds((s) => new Set(s).add(idx));
      else setErr(r?.error || "merge failed");
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function mergeAll() {
    setBusy(true);
    for (let i = 0; i < data.groups.length; i++) {
      if (doneIds.has(i)) continue;
      const g = data.groups[i];
      const keepId = keeperByGroup[i] || g.members[0].id;
      const mergeIds = g.members.map((m) => m.id).filter((id) => id !== keepId);
      if (!mergeIds.length) continue;
      try {
        const r = await api.people.merge({ keepId, mergeIds });
        if (r?.ok) setDoneIds((s) => new Set(s).add(i));
      } catch {}
    }
    setBusy(false);
    onMerged?.();
  }

  const list = tab === "duplicates" ? data.groups : data.placeholders;
  const showCount = (data.placeholders || []).length;

  return (
    <div
      className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal wide merge-modal" role="dialog" aria-modal="true" aria-label="Merge and clean people">
        <div className="row between" style={{ marginBottom: 8 }}>
          <div>
            <h3 style={{ margin: 0 }}>Merge & clean people</h3>
            <small className="muted">
              Likely duplicates from LinkedIn, GitHub, and leaderboard imports.
            </small>
          </div>
          <button className="ghost" onClick={onClose}>
            ✕
          </button>
        </div>

        {/* Tabs - duplicates vs placeholder names. */}
        <div className="chip-row" style={{ marginBottom: 10 }}>
          <button
            className={"chip" + (tab === "duplicates" ? " active" : "")}
            onClick={() => setTab("duplicates")}
          >
            Duplicates · {data.groups.length}
          </button>
          <button
            className={"chip" + (tab === "placeholders" ? " active" : "")}
            onClick={() => setTab("placeholders")}
            disabled={showCount === 0}
            title={
              showCount === 0
                ? "No placeholder-name groups"
                : 'People imported with the same junk name (e.g. "syndicate") - fix their names so they stop being grouped together.'
            }
          >
            Fix names · {showCount}
          </button>
        </div>

        {loading && (
          <div className="spinner-block" style={{ padding: 28 }}>
            <span className="spinner lg" aria-hidden />
            <span>Scanning for duplicates…</span>
          </div>
        )}
        {err && <div className="error">{err}</div>}

        {!loading && list.length === 0 && tab === "duplicates" && (
          <div className="muted" style={{ padding: 24, textAlign: "center" }}>
            No likely duplicates found. Looking clean ✓
          </div>
        )}
        {!loading && list.length === 0 && tab === "placeholders" && (
          <div className="muted" style={{ padding: 24, textAlign: "center" }}>
            No placeholder-name groups.
          </div>
        )}

        {!loading && list.length > 0 && (
          <>
            {tab === "duplicates" && (
              <div className="row between" style={{ marginBottom: 10 }}>
                <small className="muted">
                  {list.length} group{list.length === 1 ? "" : "s"}
                  {" · "}
                  {doneIds.size} merged
                </small>
                <button
                  className="primary small"
                  onClick={mergeAll}
                  disabled={busy}
                >
                  {busy ? "Merging…" : "Merge all"}
                </button>
              </div>
            )}
            {tab === "placeholders" && (
              <div
                className="card"
                style={{
                  marginBottom: 10,
                  padding: "10px 12px",
                  background: "var(--bg-elev-2)",
                }}
              >
                <strong style={{ fontSize: 13 }}>What is this?</strong>
                <small
                  className="muted"
                  style={{ display: "block", marginTop: 4 }}
                >
                  Some imports saved every person under the same name (e.g.
                  "syndicate"). Click ✎ next to each row to give them their real
                  name - they'll stop being grouped after that.
                </small>
              </div>
            )}

            <div className="merge-modal-list">
              {list.map((g, i) => {
                const isDone = doneIds.has(i);
                return (
                  <div
                    key={i}
                    className="merge-group"
                    style={{
                      opacity: isDone ? 0.55 : 1,
                      borderColor: isDone ? "var(--ok)" : undefined,
                    }}
                  >
                    <div className="merge-group-head">
                      <strong>{g.members[0].name || "(no name)"}</strong>
                      <small className="muted">
                        {g.members.length} rows · matched on{" "}
                        {g.reasons.join(", ")}
                      </small>
                    </div>
                    {g.members.map((m) => {
                      let notes = {};
                      try {
                        notes = JSON.parse(m.notes || "{}");
                      } catch {}
                      const isKeeper = keeperByGroup[i] === m.id;
                      const isRenaming = m.id in renames;
                      const handles = [
                        m.github_username && `gh:${m.github_username}`,
                        m.leetcode_username && `lc:${m.leetcode_username}`,
                        m.linkedin_url && "linkedin",
                        notes.registration && `reg:${notes.registration}`,
                        notes.section && `§ ${notes.section}`,
                      ].filter(Boolean);
                      return (
                        <div
                          key={m.id}
                          className={"merge-row" + (isKeeper ? " keeper" : "")}
                        >
                          {tab === "duplicates" && (
                            <input
                              type="radio"
                              name={`keeper-${i}`}
                              checked={isKeeper}
                              disabled={isDone}
                              onChange={() =>
                                setKeeperByGroup({
                                  ...keeperByGroup,
                                  [i]: m.id,
                                })
                              }
                              title="Make this the kept row"
                              className="merge-row-radio"
                            />
                          )}
                          <div className="merge-row-body">
                            <div className="merge-row-name">
                              {isRenaming ? (
                                <>
                                  <input
                                    type="text"
                                    autoFocus
                                    value={renames[m.id]}
                                    onChange={(e) =>
                                      setRenames((r) => ({
                                        ...r,
                                        [m.id]: e.target.value,
                                      }))
                                    }
                                    onBlur={() => saveRename(m)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") saveRename(m);
                                      else if (e.key === "Escape")
                                        setRenames((r) => {
                                          const c = { ...r };
                                          delete c[m.id];
                                          return c;
                                        });
                                    }}
                                    className="merge-row-name-input"
                                  />
                                </>
                              ) : (
                                <>
                                  <strong className="merge-row-name-text">
                                    {m.name}
                                  </strong>
                                  <div className="row" style={{ gap: 4 }}>
                                    <button
                                      type="button"
                                      className="ghost xsmall"
                                      onClick={() =>
                                        setRenames((r) => ({
                                          ...r,
                                          [m.id]: m.name,
                                        }))
                                      }
                                      title="Rename this person"
                                    >
                                      ✎
                                    </button>
                                    <button
                                      type="button"
                                      className="ghost xsmall"
                                      style={{
                                        color: "#ef6b5a",
                                        padding: "0 6px",
                                      }}
                                      onClick={() => deleteMember(m)}
                                      title="Delete this person"
                                    >
                                      🗑
                                    </button>
                                  </div>
                                </>
                              )}
                              {isKeeper && tab === "duplicates" && (
                                <span className="pill teal merge-row-pill">
                                  keep
                                </span>
                              )}
                              {m.source && (
                                <span className="pill gray merge-row-pill">
                                  {m.source}
                                </span>
                              )}
                            </div>
                            <div className="merge-row-handles">
                              {handles.length
                                ? handles.join("  ·  ")
                                : "(no handles)"}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {tab === "duplicates" && (
                      <div className="merge-group-actions">
                        <button
                          className="ghost xsmall"
                          onClick={() => mergeGroup(i)}
                          disabled={isDone || busy}
                          title={`Merge ${g.members.length - 1} into the kept row`}
                        >
                          {isDone ? "✓ Merged" : "Merge this group"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="row between" style={{ marginTop: 10 }}>
              <small className="muted">
                {tab === "duplicates"
                  ? "Merging combines handles, tags, links, repos, CP stats - keeper wins on conflicts."
                  : "Renaming will re-cluster this group on next scan."}
              </small>
              <div className="row" style={{ gap: 6 }}>
                <button className="ghost" onClick={load} disabled={busy}>
                  ↻ Rescan
                </button>
                <button
                  className="ghost"
                  onClick={() => {
                    onMerged?.();
                    onClose();
                  }}
                >
                  Done
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function AddPersonModal({ onClose, onSaved }) {
  const [form, setForm] = useState({
    name: "",
    github_username: "",
    linkedin_url: "",
    tags: "",
    leetcode_username: "",
    codeforces_username: "",
    codechef_username: "",
  });
  async function save() {
    await api.people.upsert({
      name: form.name.trim(),
      github_username: form.github_username.trim() || null,
      linkedin_url: form.linkedin_url.trim() || null,
      leetcode_username: form.leetcode_username.trim() || null,
      codeforces_username: form.codeforces_username.trim() || null,
      codechef_username: form.codechef_username.trim() || null,
      source: "manual",
      tags: form.tags
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });
    onSaved();
  }
  return (
    <div
      className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="Add person">
        <h3>Add person</h3>
        <div className="form-row">
          <label>Name</label>
          <input
            autoFocus
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </div>
        <div className="form-row">
          <label>GitHub username</label>
          <input
            value={form.github_username}
            onChange={(e) =>
              setForm({ ...form, github_username: e.target.value })
            }
          />
        </div>
        <div className="form-row">
          <label>LinkedIn URL</label>
          <input
            value={form.linkedin_url}
            onChange={(e) => setForm({ ...form, linkedin_url: e.target.value })}
          />
        </div>
        <div className="grid-2">
          <div className="form-row">
            <label>LeetCode</label>
            <input
              value={form.leetcode_username}
              onChange={(e) =>
                setForm({ ...form, leetcode_username: e.target.value })
              }
            />
          </div>
          <div className="form-row">
            <label>Codeforces</label>
            <input
              value={form.codeforces_username}
              onChange={(e) =>
                setForm({ ...form, codeforces_username: e.target.value })
              }
            />
          </div>
        </div>
        <div className="form-row">
          <label>CodeChef</label>
          <input
            value={form.codechef_username}
            onChange={(e) =>
              setForm({ ...form, codechef_username: e.target.value })
            }
          />
        </div>
        <div className="form-row">
          <label>Tags (comma-separated)</label>
          <input
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
            placeholder="e.g. classmate, lab:tesla, AI/ML"
          />
        </div>
        <div
          className="row"
          style={{ justifyContent: "flex-end", marginTop: 12 }}
        >
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={!form.name.trim()}
            onClick={save}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

// Single-flow link import. NextTechLab is no longer a separate tab - its
// labs sit alongside any other preset as `{label, url}` pairs. Users can
// add their own presets via the "+ Add preset" row (persisted to
// localStorage). Multi-URL bulk scrape (e.g. all 5 NTL labs at once) is a
// single chip that ships with the built-in presets.
function ImportByLinkModal({ onClose, onImported }) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  // Combined results - both single-URL previews and multi-URL bulk runs end
  // up here as one flat candidate list, keyed `${source}:${i}`.
  const [results, setResults] = useState([]); // [{source, candidates}]
  const [picked, setPicked] = useState(new Set());
  const [err, setErr] = useState(null);

  // Custom presets from localStorage merged with the built-ins.
  const [userPresets, setUserPresets] = useState(loadUserLinkPresets());
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const allPresets = useMemo(
    () => [...BUILTIN_LINK_PRESETS, ...userPresets],
    [userPresets],
  );

  function addPreset() {
    const lbl = newLabel.trim();
    const u = newUrl.trim();
    if (!lbl || !u) return;
    const next = [...userPresets, { label: lbl, url: u }];
    setUserPresets(next);
    saveUserLinkPresets(next);
    setNewLabel("");
    setNewUrl("");
    setAdding(false);
  }
  function deletePreset(p) {
    if (!userPresets.find((x) => x.url === p.url && x.label === p.label))
      return;
    const next = userPresets.filter(
      (x) => !(x.url === p.url && x.label === p.label),
    );
    setUserPresets(next);
    saveUserLinkPresets(next);
  }

  async function runPreview(targetUrl = url) {
    const u = (targetUrl || "").trim();
    if (!u) return;
    setErr(null);
    setLoading(true);
    try {
      const res = await api.import.preview(u);
      if (!res.ok) setErr(res.error || "Preview failed");
      else {
        setResults((prev) => [
          ...prev,
          { source: res.source || u, candidates: res.candidates || [] },
        ]);
        const start = results.reduce((s, r) => s + r.candidates.length, 0);
        const next = new Set(picked);
        (res.candidates || []).forEach((_, i) => next.add(`${start + i}`));
        setPicked(next);
      }
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }
  async function runNtl4Bulk() {
    setErr(null);
    setLoading(true);
    try {
      const res = await api.import.previewNtl4();
      const newResults = [];
      Object.entries(res || {}).forEach(([k, r]) => {
        if (r?.ok)
          newResults.push({ source: k, candidates: r.candidates || [] });
      });
      setResults((prev) => {
        const merged = [...prev, ...newResults];
        // Auto-select all newly added candidates.
        let cursor = prev.reduce((s, r) => s + r.candidates.length, 0);
        const next = new Set(picked);
        for (const r of newResults) {
          for (let i = 0; i < r.candidates.length; i++) next.add(`${cursor++}`);
        }
        setPicked(next);
        return merged;
      });
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  // Flat list of candidates with stable keys.
  const allRows = useMemo(() => {
    const rows = [];
    let i = 0;
    for (const r of results) {
      for (const c of r.candidates) {
        rows.push({ key: String(i), c, source: r.source });
        i++;
      }
    }
    return rows;
  }, [results]);

  async function commit() {
    const toImport = allRows
      .filter((r) => picked.has(r.key))
      .map((r) => ({ ...r.c, source: r.source }));
    if (toImport.length === 0) return;
    const res = await api.import.commit(toImport);
    if (res?.ok) onImported();
    else setErr(res?.error || "Import failed");
  }

  return (
    <div
      className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal wide" role="dialog" aria-modal="true" aria-label="Import people from links" style={{ width: 820 }}>
        <div className="row between">
          <h3 style={{ margin: 0 }}>Import people from links</h3>
          <button className="ghost" onClick={onClose}>
            ✕
          </button>
        </div>
        <p className="muted">
          Paste any URL (GitHub profile/org, LinkedIn, or any page that links to
          people). Apex extracts GitHub handles + LinkedIn URLs. Add your own
          preset URLs below for one-click runs later.
        </p>

        <div className="row" style={{ gap: 6 }}>
          <input
            autoFocus
            placeholder="https://github.com/octocat or any URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            style={{ flex: 1 }}
            onKeyDown={(e) => {
              if (e.key === "Enter") runPreview();
            }}
          />
          <button
            className="primary"
            onClick={() => runPreview()}
            disabled={loading || !url.trim()}
          >
            {loading ? "…" : "Preview"}
          </button>
        </div>

        {/* Preset chips - built-ins + user presets, with the bulk-scrape
            shortcut and an "+ Add preset" row that mirrors normal link
            convention (title + URL). */}
        <div style={{ marginTop: 12 }}>
          <div className="section-label" style={{ marginBottom: 6 }}>
            Presets
          </div>
          <div className="chip-row">
            {allPresets.map((p) => {
              const isUser = userPresets.some(
                (x) => x.url === p.url && x.label === p.label,
              );
              return (
                <span
                  key={p.url + ":" + p.label}
                  style={{ position: "relative", display: "inline-flex" }}
                >
                  <button
                    className="chip"
                    onClick={() => {
                      setUrl(p.url);
                      runPreview(p.url);
                    }}
                    title={p.url}
                  >
                    {p.label}
                  </button>
                  {isUser && (
                    <button
                      type="button"
                      className="ghost xsmall"
                      onClick={() => deletePreset(p)}
                      title="Remove preset"
                      style={{ marginLeft: 2 }}
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            })}
            <button
              className="chip"
              onClick={runNtl4Bulk}
              disabled={loading}
              title="Scrape all 5 NextTechLab labs in one shot"
            >
              All NTL labs
            </button>
            <button
              className="chip"
              onClick={() => setAdding((v) => !v)}
              title="Add your own preset"
            >
              {adding ? "Cancel" : "+ Add preset"}
            </button>
          </div>
          {adding && (
            <div
              className="row"
              style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }}
            >
              <input
                placeholder="Title (e.g. My class GitHub list)"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                style={{ flex: 1, minWidth: 200 }}
              />
              <input
                placeholder="https://…"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                style={{ flex: 1, minWidth: 240 }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addPreset();
                }}
              />
              <button
                className="primary small"
                onClick={addPreset}
                disabled={!newLabel.trim() || !newUrl.trim()}
              >
                Save preset
              </button>
            </div>
          )}
        </div>

        {err && (
          <div className="error" style={{ marginTop: 10 }}>
            {err}
          </div>
        )}

        {/* Candidate checklist */}
        {allRows.length > 0 && (
          <>
            <hr className="soft" />
            <div
              className="row between"
              style={{ alignItems: "center", margin: "10px 0" }}
            >
              <small className="muted">
                {allRows.length} candidates · {picked.size} selected
              </small>
              <div className="row" style={{ gap: 6 }}>
                <button
                  className="ghost small"
                  onClick={() => setPicked(new Set(allRows.map((r) => r.key)))}
                >
                  Select all
                </button>
                <button
                  className="ghost small"
                  onClick={() => setPicked(new Set())}
                >
                  Clear
                </button>
              </div>
            </div>
            <div
              style={{
                maxHeight: 380,
                overflowY: "auto",
                marginTop: 10,
                paddingRight: 4,
              }}
            >
              {allRows.map(({ key, c, source }) => (
                <label
                  key={key}
                  className="todo-row"
                  style={{
                    cursor: "pointer",
                    alignItems: "center",
                    padding: "12px 8px",
                    borderRadius: "var(--r-md)",
                    transition: "background 100ms",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={picked.has(key)}
                    onChange={(e) => {
                      const n = new Set(picked);
                      if (e.target.checked) n.add(key);
                      else n.delete(key);
                      setPicked(n);
                    }}
                    style={{ marginTop: 0 }}
                  />
                  <div style={{ flex: 1 }}>
                    <div
                      className="title"
                      style={{ display: "flex", alignItems: "center", gap: 8 }}
                    >
                      {c.name || c.github_username || c.linkedin_url}
                      {c.role && (
                        <span
                          className="pill amber"
                          style={{ fontSize: "9px", padding: "1px 6px" }}
                        >
                          {c.role}
                        </span>
                      )}
                    </div>
                    <div
                      className="sub"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      {source && (
                        <span className="pill gray" style={{ fontSize: "9px" }}>
                          {source}
                        </span>
                      )}
                      {c.github_username && <span>@{c.github_username}</span>}
                      {c.linkedin_url && <span>· linkedin</span>}
                      {c.reg_number && (
                        <span className="mono" style={{ opacity: 0.8 }}>
                          · {c.reg_number}
                        </span>
                      )}
                      {c.lab && (
                        <span className="pill teal" style={{ fontSize: "9px" }}>
                          {c.lab}
                        </span>
                      )}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </>
        )}

        <div
          className="row"
          style={{ justifyContent: "flex-end", marginTop: 14, gap: 6 }}
        >
          <button onClick={onClose}>Close</button>
          <button
            className="primary"
            onClick={commit}
            disabled={picked.size === 0}
          >
            Import {picked.size}
          </button>
        </div>
      </div>
    </div>
  );
}

// Combined leaderboard: single card listing all three platforms side-by-side,
// with weekly deltas and streaks where available. Replaces the three separate
// modals.
function LeaderboardModal({ onClose, self, people, onRefreshed, onOpen }) {
  const [data, setData] = useState({
    leetcode: null,
    codeforces: null,
    codechef: null,
  });
  const [query,search]=useState(''),[limit,show]=useState(15),[error,fail]=useState('');
  const [sort, setSort] = useState("leetcode-solved"); // platform-mode key
  const [loading, setLoading] = useState(true);
  // CP summaries - keyed per person_id. Each entry is the result of
  // api.cp.summarize for that person, plus a loading flag.
  const [summaries, setSummaries] = useState({});
  const [summariseLoading, setSummariseLoading] = useState(new Set());

  async function summarisePerson(personId, name) {
    setSummariseLoading((prev) => new Set(prev).add(personId));
    try {
      const res = await api.cp.summarize({ personId });
      setSummaries((prev) => ({ ...prev, [personId]: res || { ok: false } }));
    } catch (e) {
      setSummaries((prev) => ({
        ...prev,
        [personId]: { ok: false, error: e?.message || "Failed" },
      }));
    } finally {
      setSummariseLoading((prev) => {
        const s = new Set(prev);
        s.delete(personId);
        return s;
      });
    }
  }

  useEffect(() => {
    (async () => {
      const [lc,cf,cc]=await Promise.allSettled([
        api.cp.leaderboard("leetcode"),
        api.cp.leaderboard("codeforces"),
        api.cp.leaderboard("codechef"),
      ]);
      if([lc,cf,cc].some(r=>r.status==='rejected'))fail('Some rankings could not load. Sync profiles and try again.');
      const list=r=>Array.isArray(r.value)?r.value:r.value?.rows||[];
      setData({leetcode:list(lc),codeforces:list(cf),codechef:list(cc)});
      setLoading(false);
    })();
  }, []);

  const peers=useMemo(()=>uniquePeers(self,buildCpIndex(data)),[self,data]);
  const rows = useMemo(() => {
    const all=Object.values(peers).map(entry=>{
      const r=Object.values(entry)[0];
      return {...entry,person_id:r.person_id,person_name:r.person_name,avatar_url:r.avatar_url};
    });
    const mine={person_name:'You',person_id:'self'};
    for(const platform of ['leetcode','codeforces','codechef']){
      const stats=self?.[platform];
      if(stats&&stats.ok!==false)mine[platform]={...stats,stats,combinedScore:(stats.totalSolved||0)+Math.round((stats.rating||0)/10)};
    }
    all.push(mine);
    // Sort key like "leetcode-combined" / "codeforces" - split into platform
    // + mode, then read whichever pre-computed field the row exposes.
    const [platform, mode = "rating"] = sort.split("-");
    all.sort((a, b) => {
      const av = leaderboardMetric(a[platform], mode) ?? -1;
      const bv = leaderboardMetric(b[platform], mode) ?? -1;
      return bv - av;
    });
    let rank=0,previous;
    return all.filter(r=>leaderboardMetric(r[platform],mode)>0).map((r,i)=>{
      const score=leaderboardMetric(r[platform],mode);
      if(score!==previous)rank=i+1;
      previous=score;
      return {...r,rank,score};
    });
  }, [peers, self, sort]);
  const visibleRanks=rows.filter(r=>r.person_name?.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div
      className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal wide rank-board" role="dialog" aria-modal="true" aria-label="Competitive programming leaderboard" style={{ width: 820 }}>
        <div className="row between">
          <h3 style={{margin:0}}>Leaderboard</h3>
          <button className="ghost small" onClick={onClose} aria-label="Close leaderboard">×</button>
        </div>
        {!loading&&<NetworkStanding self={self} people={people} cpIndex={peers} onOpen={onOpen} onRefreshed={onRefreshed}/>}
        <div className="chip-row" style={{ marginTop: 8 }}>
          <small className="muted">Rank by</small>
          {[
            {
              key: "leetcode-combined",
              label: "LC score",
              platform: "leetcode",
              mode: "combined",
            },
            {
              key: "leetcode-solved",
              label: "LC solved",
              platform: "leetcode",
              mode: "solved",
            },
            {
              key: "leetcode-rating",
              label: "LC contest",
              platform: "leetcode",
              mode: "rating",
            },
            {
              key: "codeforces",
              label: "CF rating",
              platform: "codeforces",
              mode: "rating",
            },
            {
              key: "codechef",
              label: "CC rating",
              platform: "codechef",
              mode: "rating",
            },
          ].map((p) => (
            <button
              key={p.key}
              className={"chip" + (sort === p.key ? " active" : "")}
              onClick={() => {setSort(p.key);show(15);}}
              title={
                p.platform === "leetcode" && p.mode === "combined"
                  ? "totalSolved + contestRating × 0.1 (mixes grind + contest skill)"
                  : undefined
              }
            >
              {p.label}
            </button>
          ))}
        </div>

        {loading && (
          <div className="muted" style={{ padding: 12 }}>
            Loading…
          </div>
        )}
        {!loading && rows.length === 0 && (
          <div className="muted" style={{ padding: 12 }}>
            No scores for this ranking yet.
          </div>
        )}

        {error&&<p role="alert">{error}</p>}
        {!!rows.length&&<div className="rank-search"><input type="search" placeholder="Find someone" aria-label="Search standings" value={query} onChange={e=>{search(e.target.value);show(15);}}/><small>{visibleRanks.length} ranked</small></div>}
        {!!rows.length&&!visibleRanks.length&&<p>No matching names.</p>}
        {visibleRanks.slice(0,limit).map(r => {
          const sumLoading = summariseLoading.has(r.person_id);
          const summary = summaries[r.person_id];
          return (
            <div key={r.person_id} className="cp-leaderboard-row" data-mine={r.person_id==="self"}>
              <div className="cp-leaderboard-head">
                <strong className="rank-num" data-rank={r.rank}>#{r.rank}</strong>
                <Face src={r.avatar_url} name={r.person_name} size={32}/>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="rank-title">{r.person_id==='self'?<strong>You</strong>:<button className="rank-person" onClick={()=>onOpen(r.person_id)}>{r.person_name}</button>}<b>{Number(r.score).toLocaleString()}</b></div>
                  <div
                    className="sub muted row"
                    style={{ gap: 10, flexWrap: "wrap" }}
                  >
                    <span>LC: {statCell(r.leetcode, "leetcode")}</span>
                    <span>CF: {statCell(r.codeforces, "codeforces")}</span>
                    <span>CC: {statCell(r.codechef, "codechef")}</span>
                  </div>
                </div>
                {r.person_id!=='self'&&<button
                  type="button"
                  className="ghost small"
                  onClick={() => summarisePerson(r.person_id, r.person_name)}
                  disabled={sumLoading}
                  title="Ollama summary of recent topics + strengths"
                >
                  {sumLoading
                    ? "…"
                    : summary?.ok
                      ? "Refresh summary"
                      : "Summarise"}
                </button>}
              </div>
              {summary && summary.ok && (
                <div className="cp-summary-block">
                  {summary.summary && (
                    <p className="cp-summary-text">{summary.summary}</p>
                  )}
                  {Array.isArray(summary.topics) &&
                    summary.topics.length > 0 && (
                      <div className="cp-summary-row">
                        <small className="muted cp-summary-label">Topics</small>
                        <div className="chip-row">
                          {summary.topics.slice(0, 6).map((t, k) => (
                            <span key={k} className="pill">
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  {Array.isArray(summary.strengths) &&
                    summary.strengths.length > 0 && (
                      <div className="cp-summary-row">
                        <small className="muted cp-summary-label">
                          Strong in
                        </small>
                        <div className="chip-row">
                          {summary.strengths.slice(0, 4).map((s, k) => (
                            <span key={k} className="pill teal">
                              {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              )}
              {summary && !summary.ok && summary.error && (
                <div className="error" style={{ fontSize: 12, marginTop: 6 }}>
                  Couldn't summarise: {summary.error}
                </div>
              )}
            </div>
          );
        })}
        {visibleRanks.length>limit&&<button className="ghost" onClick={()=>show(n=>n+15)}>Show more</button>}
      </div>
    </div>
  );
}

function leaderboardMetric(r, mode) {
  if (!r) return null;
  // The DB layer pre-computes combinedScore + promotes rating/totalSolved
  // to the top level so we don't have to dig into stats on every sort.
  if (mode === "combined") return r.combinedScore ?? r.totalSolved ?? null;
  if (mode === "rating") return r.rating ?? null;
  if (mode === "solved") return r.totalSolved ?? r.stats?.totalSolved ?? null;
  return r.combinedScore ?? r.totalSolved ?? null;
}
function statCell(r, plat) {
  if (!r) return "-";
  if (r.error) return <span className="error">{r.error}</span>;
  const s = r.stats || {};
  if (plat === "leetcode") {
    const solved =
      s.totalSolved != null
        ? `${s.totalSolved} (${s.easy || 0}/${s.medium || 0}/${s.hard || 0})`
        : "-";
    const rating = s.rating ? ` · ${s.rating}` : "";
    const contests = s.contests ? ` · ${s.contests} contests` : "";
    return solved + rating + contests;
  }
  if (plat === "codeforces")
    return s.rating != null
      ? `${s.rating}${s.maxRating ? ` (max ${s.maxRating})` : ""}${s.totalSolved ? ` · ${s.totalSolved} solved` : ""}`
      : "-";
  if (plat === "codechef")
    return s.rating != null
      ? `${s.rating}${s.stars ? ` · ${s.stars}★` : ""}`
      : "-";
  return "-";
}

// Full-fat repo detail modal with tech stack, README preview, Ollama summary,
// and cross-links to the owner's other similar repos.
function RepoDetailModal({ repo, person, onClose, onProject, onOpenRepo, startTab = "overview" }) {
  // Saved repositories have an id; any other public one goes by its full name.
  const ref = repo.id ?? repo.full_name;
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [aiSummary, setAiSummary] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiErr, setAiErr] = useState(null);
  const [model, setModel] = useState("");
  const [ollamaOk, setOllamaOk] = useState(false);
  const [models, setModels] = useState([]);
  const [tab, setTab] = useState(startTab);
  const [route, setRoute] = useState(null), [startAt, setStartAt] = useState(null);
  // Chat: history is { role: "user" | "assistant", content }, plus per-send
  // loading + an error slot. Lives only as long as the modal is open.
  const [chatHistory, setChatHistory] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatErr, setChatErr] = useState(null);

  const chatRequest = React.useRef(null);
  useEffect(() => {
    const off = api.repo.onChatText?.((e) => { if (e.request === chatRequest.current) setChatHistory((h) => [...h.slice(0, -1), { ...h.at(-1), content: h.at(-1).content + e.text }]); });
    return () => { off?.(); chatRequest.current = null; api.repo.chatStop?.(); };
  }, []);
  async function sendChatQuestion(q) {
    const question = (q || "").trim();
    if (!question || !model || chatLoading) return;
    const before = chatHistory, request = (chatRequest.current = crypto.randomUUID());
    setChatErr(null); setChatInput(""); setChatLoading(true);
    setChatHistory([...before, { role: "user", content: question }, { role: "assistant", content: "" }]);
    const res = await api.repo.chat({ repoId: ref, fullName: repo.full_name, question, history: before, model, request }).catch((e) => ({ ok: false, error: e.message }));
    if (chatRequest.current !== request) return;
    chatRequest.current = null; setChatLoading(false);
    if (!res?.ok) { setChatErr(res?.error || "No reply. Try again."); setChatHistory(before); setChatInput(question); }
    else setChatHistory([...before, { role: "user", content: question }, { role: "assistant", content: res.reply || "No reply came back. Try again." }]);
  }
  function stopChat() {
    chatRequest.current = null; api.repo.chatStop(); setChatLoading(false);
    setChatHistory((h) => (h.at(-1)?.content ? h : h.slice(0, -2)));
  }

  const [detailError,setDetailError]=useState('');
  const [modelMessage,setModelMessage]=useState('Checking local models…');
  useEffect(()=>{
    let live=true;
    api.repo.detail(ref).then(d=>{
      if(!live)return;
      if(d?.ok===false){setDetailError(d.error||'Could not load this repository.');return;}
      setDetail(d);if(d?.cached)setAiSummary(d.cached);
    }).catch(e=>{if(live)setDetailError(e.message);}).finally(()=>{if(live)setLoading(false);});
    Promise.all([api.assistant.models(),api.assistant.preferences()]).then(([list,prefs])=>{
      if(!live)return;
      const names=list.names||[];
      setModels(names);
      setModel(names.includes(prefs.model)?prefs.model:list.recommended||names[0]||'');
      setOllamaOk(!!names.length);
      setModelMessage(names.length?'':'Install a local chat model in Ollama to ask about this repository.');
    }).catch(()=>{if(live)setModelMessage('Start Ollama and reopen this repository to use chat.');});
    return ()=>{live=false;};
  },[ref]);
  // Get the model into memory now, so the first explanation does not wait for it.
  useEffect(()=>{if(model)api.repo.study('warm',{model});},[model]);
  useEffect(()=>{
    let live=true;
    api.repo.study('open',{ref}).then(r=>{if(live)setRoute(r?.ok?r:{route:[],done:{}});}).catch(()=>{});
    return ()=>{live=false;};
  },[ref,tab==='overview']);
  const study=path=>{setStartAt(path||null);setTab('study');};

  async function runSummary(){
    if(!model||aiLoading)return;
    setAiLoading(true);setAiErr(null);
    try{
      const res=await api.repo.summarize({repoId:ref,model});
      if(!res?.ok)setAiErr(res?.error||'Summary unavailable.');
      else setAiSummary(res);
    }catch(e){setAiErr(e.message);}finally{setAiLoading(false);}
  }

  const tech = useMemo(() => {
    if (!detail) return [];
    const langs = detail.languages || {};
    const total = Object.values(langs).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(langs)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ name: k, pct: Math.round((v / total) * 100) }));
  }, [detail]);

  return (
    <div
      className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className={"modal wide project-detail"+(tab==="study"?" studying":"")} role="dialog" aria-modal="true" aria-label={"Repository details for " + repo.name}>
        <header className="repo-heading">
          <div>
            <small>{person?.name || repo.full_name?.split('/')[0]}</small>
            <h2 title={repo.name}>{repo.name}</h2>
          </div>
          <SegmentedTabs label="Repository view" value={tab} onChange={key=>{setStartAt(null);setTab(key);}} items={[
            {key:'overview',label:'Overview'},{key:'study',label:'Study'},
            {key:'chat',label:'Ask'},{key:'similar',label:'Similar'}
          ]}/>
          <div className="repo-heading-actions">
          {repo.url&&<button className="ghost small" onClick={()=>api.ext.open(repo.url)}>GitHub ↗</button>}
          <Options dots label="Repository options" width={260}>{close=><>
            {repo.full_name&&<button type="button" className="ghost small" onClick={()=>{close();onProject(repo);}}>Add to my projects</button>}
            {aiSummary&&<button type="button" className="ghost small" disabled={!ollamaOk||!model||aiLoading} onClick={()=>{close();setTab('overview');runSummary();}}>Write the summary again</button>}
            {models.length>1&&<label className="opt-field">Model<select disabled={aiLoading||chatLoading} value={model} onChange={e=>setModel(e.target.value)}>
              {models.map(name=><option key={name} value={name}>{name}</option>)}</select></label>}
          </>}</Options>
          <button className="ghost small" aria-label="Close repository" onClick={onClose}>×</button>
          </div>
        </header>
        {modelMessage&&tab!=='similar'&&<p className="subtle" role="status">{modelMessage}</p>}
        {detailError&&<p role="alert">{detailError}</p>}
        {tab === "study" ? (
          <RepoStudy start={startAt} repo={repo} model={model} modelMessage={modelMessage} onProject={onProject} />
        ) : tab === "similar" ? (
          <div className="repo-similar">
            <SimilarRepos target={ref} quiet onOpen={(r) => onOpenRepo({ ...r, id: undefined })} />
            <section className="work-list"><header><h2>Compare with one of mine</h2></header><RepoCompare repo={{ ...repo, id: ref }} model={model} /></section>
          </div>
        ) : tab === "overview" ? (
          <div className="repo-overview">
            <p className="repo-about">{aiSummary?.oneliner||repo.description||detail?.about||(loading?'Loading…':'No description on GitHub.')}</p>
            <p className="repo-facts">{[
              tech.length?tech.slice(0,3).map(t=>t.name).join(', '):repo.language,
              repo.stars>0&&repo.stars.toLocaleString()+(repo.stars===1?' star':' stars'),
              repo.pushed_at&&'updated '+new Date(repo.pushed_at).toLocaleDateString([],{day:'numeric',month:'short',year:'numeric'}),
            ].filter(Boolean).join(' · ')}</p>
            {route?.route.length>0&&<section className="work-list">
              <header><h2>Main files</h2><button type="button" className="primary small" onClick={()=>study()}>{Object.values(route.done).some(d=>d.done)?'Continue studying':'Study step by step'}</button></header>
              {route.route.slice(0,6).map((file,i)=>{const d=route.done[file.path];return <article className="work-row" key={file.path}>
                <span className="work-rank">{d?.total&&d.done>=d.total?'✓':i+1}</span>
                <button type="button" className="row-open" onClick={()=>study(file.path)}><strong>{file.path}</strong><small>{file.why}</small></button>
              </article>;})}
            </section>}
            <Fold name="repo.how" title="How it works" summary={aiSummary?.tech_stack?.length?aiSummary.tech_stack.slice(0,4).join(', '):''}>
              {aiSummary?<div className="repo-digest">
                {aiSummary.architecture&&<MarkdownBlock text={aiSummary.architecture}/>}
                {aiSummary.things_to_learn?.length>0&&<><h3>Worth learning</h3><p>{aiSummary.things_to_learn.join(' · ')}</p></>}
                {aiSummary.starter_project&&<><h3>Build something like it</h3><p>{aiSummary.starter_project}</p>
                  {repo.full_name&&<button className="ghost small" onClick={()=>onProject(repo,aiSummary.starter_project)}>Use as first step</button>}</>}
              </div>:<button className="ghost small" onClick={runSummary} disabled={!detail||!ollamaOk||!model||aiLoading}>{aiLoading?'Summarising…':'Summarise with AI'}</button>}
              {aiErr&&<p role="alert">{aiErr}</p>}
            </Fold>
            {!!detail?.recentCommits?.length&&<Fold name="repo.commits" title="Recent commits" summary={detail.recentCommits[0].at?new Date(detail.recentCommits[0].at).toLocaleDateString([],{day:'numeric',month:'short'}):''}>
              {detail.recentCommits.slice(0,8).map((c,i)=><article className="work-row" key={i}><span className="row-text">{c.message?.split("\n")[0]}</span>
                <span className="work-side"><small>{c.at&&new Date(c.at).toLocaleDateString([],{day:'numeric',month:'short'})}</small></span></article>)}
            </Fold>}
          </div>
        ) : (
            <RepoAsk repo={repo} files={route?.route||[]} history={chatHistory} input={chatInput} setInput={setChatInput} onSend={sendChatQuestion}
              onStop={stopChat} loading={chatLoading} err={chatErr} ready={ollamaOk&&!!model} onClear={()=>{setChatHistory([]);setChatErr(null);}}/>
        )}
      </div>
    </div>
  );
}

/** Questions about this repository, named after its own files. */
function repoPrompts(files) {
  const code = files.filter((f) => /\.(py|js|jsx|ts|tsx|java|kt|go|rs|rb|php|c|cc|cpp|cs|swift|dart|scala|ipynb)$/.test(f.path)), name = (f) => f.path.split("/").pop();
  const first = code.find((f) => /start/i.test(f.why)) || code[0], other = code.find((f) => f !== first);
  return [
    ["Run it", "How do I run this on my computer, step by step?"],
    first ? ["Follow the flow", `What happens, in order, when ${name(first)} runs?`] : ["Get the idea", "What problem does this solve, and how?"],
    first && other ? ["Connect the parts", `How do ${name(first)} and ${name(other)} work together?`] : ["See the structure", "How is this project organised?"],
    ["Question the design", "What are the weak points here, and how would you improve them?"],
  ];
}
function RepoAsk({ repo, files, history, input, setInput, onSend, onStop, loading, err, ready, onClear }) {
  const list = React.useRef(null);
  React.useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [history]);
  return <div className="repo-ask">
    {history.length ? <div className="repo-ask-thread" ref={list} aria-live="polite">
      {history.map((m, i) => m.role === "user" ? <p key={i} className="journal-asked">{m.content}</p>
        : <div key={i}>{m.content ? <MarkdownBlock text={m.content} /> : <div className="rs-wait" role="status" aria-label="Writing a reply"><i /><i /><i /></div>}</div>)}
    </div> : <div className="repo-ask-start">
      <h3>Ask about {repo.name}</h3>
      <div>{repoPrompts(files).map(([title, q]) => <button key={q} type="button" className="ghost" disabled={!ready} onClick={() => onSend(q)}><strong>{title}</strong><small>{q}</small></button>)}</div>
    </div>}
    {err && <p role="alert">{err}</p>}
    <form onSubmit={(e) => { e.preventDefault(); onSend(input); }}>
      <input autoFocus aria-label="Your question" value={input} placeholder={ready ? "Ask anything about the code" : "Start Ollama to ask"} disabled={!ready} onChange={(e) => setInput(e.target.value)} />
      {loading ? <button type="button" className="ghost" onClick={onStop}>Stop</button> : <button className="primary" disabled={!ready || !input.trim()}>Ask</button>}
      {history.length > 0 && !loading && <button type="button" className="ghost" onClick={onClear}>New chat</button>}
    </form>
  </div>;
}

function BulkDeleteModal({ people, onClose, onDeleted }) {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [source, setSource] = useState("");
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);

  // Derived options with cleanup
  const tagOptions = useMemo(() => {
    const s = new Set();
    people.forEach((p) => {
      if (Array.isArray(p.tags)) {
        p.tags.forEach((t) => {
          if (t) s.add(t);
        });
      }
    });
    return [...s].sort();
  }, [people]);

  const sourceOptions = useMemo(() => {
    const s = new Set();
    people.forEach((p) => {
      if (p.source) s.add(p.source);
    });
    return [...s].sort();
  }, [people]);

  const filtered = useMemo(() => {
    const lowQ = q.toLowerCase();
    return people.filter((p) => {
      if (tag) {
        const pTags = Array.isArray(p.tags) ? p.tags : [];
        if (!pTags.includes(tag)) return false;
      }
      if (source && p.source !== source) return false;
      if (q) {
        const name = (p.name || "").toLowerCase();
        const gh = (p.github_username || "").toLowerCase();
        if (!name.includes(lowQ) && !gh.includes(lowQ)) return false;
      }
      return true;
    });
  }, [people, q, tag, source]);

  const toggleAll = () => {
    if (picked.size === filtered.length && filtered.length > 0) {
      setPicked(new Set());
    } else {
      setPicked(new Set(filtered.map((p) => p.id)));
    }
  };

  const toggleOne = (id) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };

  const doDelete = async () => {
    const ids = Array.from(picked);
    if (ids.length === 0) return;
    if (
      !window.confirm(
        `Are you sure you want to delete ${ids.length} people? This cannot be undone.`,
      )
    )
      return;
    setBusy(true);
    try {
      await api.people.deleteBulk(ids);
      onDeleted();
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal wide"
        role="dialog"
        aria-modal="true"
        aria-label="Bulk delete people"
        style={{
          width: 640,
          display: "flex",
          flexDirection: "column",
          maxHeight: "90vh",
        }}
      >
        <div className="row between" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>Bulk delete people</h3>
          <button className="ghost" onClick={onClose} style={{ fontSize: 20 }}>
            ✕
          </button>
        </div>

        <div
          className="row"
          style={{ gap: 8, marginBottom: 16, alignItems: "stretch" }}
        >
          <input
            placeholder="Search name or handle…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{
              flex: 1,
              padding: "8px 12px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--bg-elev-2)",
              color: "var(--text)",
            }}
          />
          {tagOptions.length > 0 && (
            <select
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              style={{
                padding: "0 8px",
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--bg-elev-2)",
                color: "var(--text)",
                minWidth: 120,
              }}
            >
              <option value="">All tags</option>
              {tagOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
          {sourceOptions.length > 0 && (
            <select
              value={source}
              onChange={(e) => setSource(e.target.value)}
              style={{
                padding: "0 8px",
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--bg-elev-2)",
                color: "var(--text)",
                minWidth: 120,
              }}
            >
              <option value="">All sources</option>
              {sourceOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
        </div>

        <div
          className="bulk-delete-list"
          style={{
            flex: 1,
            overflowY: "auto",
            border: "1px solid var(--border)",
            borderRadius: 8,
            background: "var(--bg-elev)",
          }}
        >
          {filtered.map((p) => (
            <label
              key={p.id}
              className="row"
              style={{
                padding: "10px 14px",
                borderBottom: "1px solid var(--border)",
                gap: 12,
                cursor: "pointer",
                transition: "background 0.2s",
              }}
            >
              <input
                type="checkbox"
                checked={picked.has(p.id)}
                onChange={() => toggleOne(p.id)}
                style={{ width: 16, height: 16, cursor: "pointer" }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                {p.github_username && (
                  <div className="muted" style={{ fontSize: 12 }}>
                    @{p.github_username}
                  </div>
                )}
              </div>
              {p.source && (
                <span className="pill gray xsmall" style={{ opacity: 0.7 }}>
                  {p.source}
                </span>
              )}
            </label>
          ))}
          {filtered.length === 0 && (
            <div className="muted" style={{ padding: 40, textAlign: "center" }}>
              No people match your filters
            </div>
          )}
        </div>

        <div className="row between" style={{ marginTop: 20 }}>
          <div className="row" style={{ gap: 12 }}>
            <button
              className="ghost xsmall"
              onClick={toggleAll}
              disabled={filtered.length === 0}
              style={{ padding: "4px 8px" }}
            >
              {picked.size === filtered.length && filtered.length > 0
                ? "Deselect All"
                : `Select All ${filtered.length > 0 ? filtered.length : ""}`}
            </button>
            <span className="muted" style={{ fontSize: 13 }}>
              {picked.size} of {people.length} selected
            </span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="primary danger"
              disabled={picked.size === 0 || busy}
              onClick={doDelete}
              style={{ padding: "8px 16px" }}
            >
              {busy ? "Deleting…" : `Delete ${picked.size} selected`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
