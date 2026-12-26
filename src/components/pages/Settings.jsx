import {Glyph} from '../ui/Art.jsx';
import {Chevron,Options} from '../ui/Options.jsx';
import {ReviewControls} from "../workspace/AppBreakdown.jsx";
import AccountabilityPanel from '../AccountabilityPanel.jsx';
import AssistantPreferences from '../AssistantPreferences.jsx';
import {PageHeader} from '../ui/ProductUI.jsx';
import React, { useEffect, useMemo, useState } from "react";
import api from "../../lib/api.js";
import ScheduleEditor from "../ScheduleEditor.jsx";
import Academia from "../workspace/Academia.jsx";
import WeeklyGoalsEditor from "../WeeklyGoalsEditor.jsx";
import { prettyAppName } from "../../lib/appName.js";
import { THEME_PRESETS, presetFor } from "../../lib/themes.js";
import { applyTheme, chooseMode, chooseTheme } from "../../lib/theme.js";
import LensModule from "../LensModule.jsx";
import {searchSettings} from "../../lib/settings-index.mjs";
import OverlaySettings, { SegPick } from "../workspace/OverlaySettings.jsx";
import {Row,Switch,ToggleRow,NumberRow,TextRow} from "../ui/Rows.jsx";
import SentinelPanel from "../SentinelPanel.jsx"; // [sentinel]

const TABS = [
  {key:'general',icon:'sun',label:'Appearance'},
  {key:'focus',icon:'timer',label:'Focus'},
  {key:'accountability',icon:'bell',label:'Reminders'},
  {key:'schedule',icon:'calendar',label:'Schedule'},
  {key:'tracking',icon:'chart',label:'Activity'},
  {key:'assistant',icon:'spark',label:'AI & privacy'},
  {key:'mobile',icon:'phone',label:'Phone'},
  {key:'integrations',icon:'link',label:'Connections'},
  {key:'data',icon:'save',label:'Backups'},
];
// Older deep links and saved tabs.
const MOVED={goals:'focus',guide:'general',sentinel:'advanced'};

// After switching tab, scroll the matching heading into view and flash its card.
function revealSetting(find) {
  const root = document.querySelector(".settings-content");
  if (!root) return;
  const want = find.toLowerCase();
  const el = [...root.querySelectorAll(".card-title, .set-name, .settings-section-label, summary, h3, strong, .collapse-title, button")]
    .find((n) => n.textContent.trim().toLowerCase().startsWith(want));
  if (!el) { root.scrollTo?.({ top: 0, behavior: "smooth" }); return; }
  for(let a=el;a&&a!==root;a=a.parentElement)if(a.tagName==='DETAILS')a.open=true;
  const target = el.closest(".card, details, .collapse, section") || el;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  target.classList.add("settings-found");
  setTimeout(() => target.classList.remove("settings-found"), 1800);
}

// Tiny presentational helper for in-tab section headers. Used between
// merged sub-tabs (e.g. Activity contains "Activity tracking" +
// "Mobile wellbeing"). Inline styles dropped in favour of a class so
// the CSS layer can tune spacing globally.
function SectionHeader({ title, hint }) {
  return (
    <div className="settings-section-header">
      <div className="settings-section-label">{title}</div>{hint&&<p>{hint}</p>}
    </div>
  );
}

export default function Settings({ go }) {
  const [tab, setTab] = useState(() => {
    // [sentinel] the listening indicator deep-links here.
    try { const t = sessionStorage.getItem("apex.settings.tab"); sessionStorage.removeItem("apex.settings.tab"); if (t) return MOVED[t]||t; } catch { /* ignore */ }
    return "general";
  });
  const [query, setQuery] = useState("");
  const results = useMemo(() => searchSettings(query), [query]);
  const [reminderSection,setReminderSection]=useState(null);
  function pick(r) {
    if(r.tab==='accountability')setReminderSection({tab:r.section||'settings'});
    setQuery("");
    setTab(r.tab);
    setTimeout(() => revealSetting(r.find), 350);
  }
  const [all, setAll] = useState({});
  const [msg, setMsg] = useState(null);
  useEffect(()=>{
    if(!msg)return;
    const timeout=setTimeout(()=>setMsg(null),msg.length>70?12000:4000);
    return ()=>clearTimeout(timeout);
  },[msg]);
  useEffect(()=>{
    setMsg(null);
    const pane=document.querySelector('.settings-content');
    pane?.scrollTo(0,0);pane?.closest('.main')?.scrollTo(0,0);
  },[tab]);

  useEffect(() => { reload(); }, []);
  // A setting picked in the quick bar.
  useEffect(()=>{
    const find=sessionStorage.getItem('apex.settings.find');sessionStorage.removeItem('apex.settings.find');
    if(find)setTimeout(()=>revealSetting(find),450);
    const show=e=>pick(e.detail);
    window.addEventListener('apex:setting',show);
    return()=>window.removeEventListener('apex:setting',show);
  },[]);
  async function reload() {try{setAll(await api.settings.all()||{});}catch(e){setMsg(e.message||'Could not load settings.');}}

  async function save(key,value) {
    try {await api.settings.set(key,value);await reload();}
    catch(e){setMsg(e.message||'Could not save this setting.');}
  }

  const activeTab = TABS.find((t) => t.key === tab) || {label:'Microphone'};

  return (
    <div className="product-page settings-page"><PageHeader eyebrow="Settings"/><div className="settings-layout">
      {/* Left rail - vertical section nav. Title + each section as a row
          with active-state tint. Stays pinned while the right pane
          scrolls. Replaces the cramped horizontal pill bar. */}
      <aside className="settings-rail">
        <div className="settings-rail-head" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setQuery('');}}>
          <select className="settings-compact-select" aria-label="Settings category" value={tab} onChange={e=>{setQuery('');setTab(e.target.value);}}>{TABS.map(t=><option key={t.key} value={t.key}>{t.label}</option>)}</select>
          <input
            className="settings-search"
            type="search"
            placeholder="Search settings…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) pick(results[0]);
              if (e.key === "Escape") setQuery("");
            }}
            aria-label="Search settings"
          />
        {query.trim() && (
          <nav className="settings-rail-nav settings-search-results">
            {results.length ? results.map((r) => (
              <button key={r.label} type="button" className="settings-rail-item" onClick={() => pick(r)}>
                <span className="settings-rail-label">{r.label}</span>
                <small className="settings-rail-sub muted">{TABS.find((t) => t.key === r.tab)?.label}</small>
              </button>
            )) : <small className="muted settings-search-empty">No setting matches “{query}”.</small>}
          </nav>
        )}
        </div>
        <nav className="settings-rail-nav">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={"settings-rail-item" + (active ? " active" : "")}
                aria-current={active?"page":undefined}
              >
                <Glyph kind={t.icon} size={17}/><span className="settings-rail-label">{t.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Right pane - single-column content, capped at a comfortable
          reading width (740px ≈ Fibonacci-friendly). */}
      <section className="settings-content">
        <div className="settings-content-head">
          <div><h2 className="settings-content-title">{activeTab.label}</h2></div>
        </div>

      {tab === "accountability"&&<AccountabilityPanel go={go} onSettingsTab={setTab} section={reminderSection} showRoutine notifications={all["notifications.enabled"]}/>}
      {tab === "assistant"&&<AssistantPreferences go={go} onNotice={setMsg}><OllamaTab all={all} setAll={setAll} save={save}/></AssistantPreferences>}
      {tab === "schedule" && (
        <ScheduleTab all={all} setAll={setAll} save={save} setMsg={setMsg} />
      )}

      {tab === "tracking" && (
        <><ReviewControls/><ActivityTab all={all} setAll={setAll} save={save} setMsg={setMsg} /></>
      )}

      {tab === "focus" && (
        <>
          <OverlaySettings Switch={Switch}/>
          <Collapse title="Weekly goals"><WeeklyGoalsEditor /></Collapse>
          <Collapse title="Planning reminders"><PlannerAgentCard /></Collapse>
          <Collapse title="Folder lock"><FocusLockTab /></Collapse>
          <Collapse title="Screen recaps"><RecallTab setMsg={setMsg} /></Collapse>
        </>
      )}

      {tab === "mobile" && <>
        <CloudWellbeingPanel save={save} setMsg={setMsg} />
        <LanHubPanel setMsg={setMsg} />
      </>}

      {tab === "integrations" && <>
        <LensModule/>
        <Collapse title="Obsidian"><ObsidianCard setMsg={setMsg}/></Collapse>
        <Collapse title="Competitive programming"><CpTab all={all} setAll={setAll} save={save}/></Collapse>
        <Collapse title="Spotify"><SpotifyTab setMsg={setMsg}/></Collapse>
        <Collapse title="GitHub"><GithubTab all={all} setAll={setAll} save={save}/></Collapse>
      </>}

      {tab === "general" && (
        <>
          <AppearanceTab all={all} setAll={setAll} save={save} />
          
        </>
      )}

      {tab === "advanced" && (
        <>
          <SentinelPanel setMsg={setMsg}/>
        </>
      )}

      {tab === "data" && (
        <>
          <BackupTab setMsg={setMsg} />
          <Collapse
            title="Delete data"
          >
            <DangerZone setMsg={setMsg} />
          </Collapse>
        </>
      )}
      </section>

      {msg && <div className="settings-save-notice" role="status">{msg}<button type="button" className="ghost small" aria-label="Dismiss message" onClick={()=>setMsg(null)}>×</button></div>}
    </div></div>
  );
}



// Tiny collapsible - uses <details> so screen readers handle it natively.
// Wrap rarely-touched sections so the primary content (auth + editor) is
// the visual headline.
function Collapse({ title, hint, children, defaultOpen = false }) {
  return (
    <details className="settings-collapse" open={defaultOpen}>
      <summary>
        <span className="settings-collapse-title">{title}</span>
        {hint && <small className="muted">{hint}</small>}
        <span className="settings-collapse-chevron"><Chevron side/></span>
      </summary>
      <div className="settings-collapse-body">{children}</div>
    </details>
  );
}

// Focus lock — import roadmap goals as Apex tasks, then lock folders (e.g.
// D:\Games) until enough of those goals are done. Soft + reversible: apps
// launched from a locked folder are closed while the lock is on; nothing is
// deleted. Enforcement is Windows-only and resumes on app restart.
function FocusLockTab() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  async function refresh() {
    try { setStatus(await api.folderLock.status()); } catch { setStatus(null); }
  }
  useEffect(() => {
    refresh();
    const offs = [
      api.folderLock.onUpdate?.(refresh),
      api.folderLock.onBlocked?.(refresh),
      api.folderLock.onReleased?.((p) => {
        refresh();
        flash(p?.reason === "goals-complete" ? "Goals reached, folders unlocked." : "Folder lock off.");
      }),
    ].filter(Boolean);
    return () => offs.forEach((o) => { try { o(); } catch { /* ignore */ } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function flash(m) { setNote(m); setTimeout(() => setNote(null), 2800); }

  async function importRoadmap() {
    setBusy(true);
    try {
      const filePath = await api.settings.pickFile([{ name: "Roadmap (HTML)", extensions: ["html", "htm"] }]);
      if (!filePath) return;
      const r = await api.roadmap.import(filePath);
      if (!r?.ok) { flash(r?.error || "Import failed."); return; }
      flash(`Imported ${r.added} goal${r.added === 1 ? "" : "s"}${r.skipped ? ` · skipped ${r.skipped} already present` : ""}.`);
      refresh();
    } finally { setBusy(false); }
  }

  async function addFolder() {
    setBusy(true);
    try {
      const s = await api.folderLock.addFolder();
      setStatus(s);
      if (s?.error) flash(s.error);
    } finally { setBusy(false); }
  }
  async function removeFolder(p) { setStatus(await api.folderLock.removeFolder(p)); }
  async function setThreshold(v) {
    setStatus(await api.folderLock.setConfig({ goalThreshold: Math.max(0, parseInt(v, 10) || 0) }));
  }
  async function setHold(on) { setStatus(await api.folderLock.setConfig({ hold: on })); }

  async function arm() {
    if (!status?.folders?.length) { flash("Add at least one folder to lock first."); return; }
    if (!status?.threshold) { flash("Set how many goals must be done to unlock."); return; }
    if (status.hold && !confirm(`You cannot turn this off until ${status.threshold} goals are done. Lock now?`)) return;
    setBusy(true);
    try { setStatus(await api.folderLock.arm({})); }
    finally { setBusy(false); }
  }
  async function disarm() {
    setBusy(true);
    try {
      const r = await api.folderLock.stop();
      setStatus(r);
      if (r && r.ok === false) flash(r.message || "Can't unlock yet.");
    } finally { setBusy(false); }
  }

  const st = status || {};
  const done = st.done || 0, threshold = st.threshold || 0;
  const left = Math.max(0, threshold - done);
  const supported = st.supported !== false;
  const holdLocked = st.armed && st.hold && !st.satisfied;

  if (!supported) return <p className="muted">Folder lock works on Windows only.</p>;
  const state = !st.armed ? "Apps in these folders close until enough goals are done."
    : left ? `On. ${left} more goal${left === 1 ? "" : "s"} to unlock.` : "Goals reached, unlocking.";
  return (
    <div className="set-group">
      <ToggleRow label="Lock folders" sub={state} checked={!!st.armed} disabled={busy || holdLocked} onChange={(on) => on ? arm() : disarm()} />
      {(st.folders || []).map((f) => <Row key={f} label={f}><button type="button" className="ghost small" aria-label={"Remove " + f} onClick={() => removeFolder(f)} disabled={holdLocked}>Remove</button></Row>)}
      <Row label={st.folders?.length ? "Another folder" : "No folders yet"}><button type="button" className="ghost small" onClick={addFolder} disabled={busy || holdLocked}>Add folder</button></Row>
      <Row label="Goals" sub={st.total ? `${done} of ${st.total} done` : "Import a roadmap file to count them"}><button type="button" className="ghost small" onClick={importRoadmap} disabled={busy}>Import</button></Row>
      <NumberRow label="Goals to finish first" min={1} max={st.total || 28} value={threshold} disabled={holdLocked} onSave={setThreshold} />
      <ToggleRow label="Hold mode" sub="The lock stays on until the goals are done." checked={!!st.hold} onChange={setHold} disabled={holdLocked} />
      {note && <p className="set-note" role="status">{note}</p>}
    </div>
  );
}

function ScheduleTab({ all, setAll, save }) {
  const [edition,setEdition]=useState(0);
  return (<>
      <Academia onChanged={()=>setEdition(n=>n+1)}/>
      <div id="schedule-editor"><ScheduleEditor key={edition}/></div>
      <Collapse
        title="Day order"
        hint="Choose a known date for the five-day rotation"
      >
        <div className="set-group">
          <Row label="A date you know"><input type="date" aria-label="Known date" value={all["timetable.anchorDate"] || ""} onChange={(e) => setAll({ ...all, "timetable.anchorDate": e.target.value })} onBlur={(e) => save("timetable.anchorDate", e.target.value)} /></Row>
          <Row label="Day order on that date"><select aria-label="Day order on that date" value={all["timetable.anchorOrder"] || "1"} onChange={(e) => { setAll({ ...all, "timetable.anchorOrder": e.target.value }); save("timetable.anchorOrder", e.target.value); }}>
            {[1, 2, 3, 4, 5].map((i) => <option key={i} value={i}>{i}</option>)}</select></Row>
        </div>
      </Collapse>



      <Collapse
        title="Course materials"
        hint="Syllabus context fed into AI prompts"
      >
        <CourseMaterialsCard />
      </Collapse>
    </>
  );
}

// ─── CourseMaterialsCard ─────────────────────────────────────────────────
// Per-course syllabus / unit-plan / notes. Materials with "Include in AI"
// on get stitched into every Ollama prompt so academic suggestions are
// grounded in the actual coursework.
const KINDS = { syllabus: "Syllabus", unit_plan: "Unit plan", notes: "Notes", reference: "Reference" };
function CourseMaterialsCard() {
  const [items, setItems] = useState([]);
  const [courses, setCourses] = useState([]);
  const [editing, setEditing] = useState(null); // material being edited / null
  const [adding, setAdding] = useState(false);

  async function refresh() {
    const [list, knownCourses] = await Promise.all([
      api.courseMaterials.list({}),
      api.courseMaterials.knownCourses(),
    ]);
    setItems(list || []);
    setCourses(knownCourses || []);
  }

  useEffect(() => {
    refresh();
  }, []);

  async function toggleAi(it) {
    await api.courseMaterials.setAi(it.id, !it.include_in_ai);
    refresh();
  }
  async function remove(it) {
    if (!confirm(`Delete "${it.title || it.kind}" for ${it.course_code || "-"}?`))
      return;
    await api.courseMaterials.delete(it.id);
    refresh();
  }

  // Group materials by course code for display.
  const groups = useMemo(() => {
    const map = new Map();
    for (const it of items) {
      const k = it.course_code || "-";
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(it);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);

  return (
    <div className="set-group">
      <Row label={items.length ? `${items.length} file${items.length === 1 ? "" : "s"}` : "No materials yet"} sub="The assistant reads the ones you switch on. They stay on this PC.">
        <button type="button" className="ghost small" onClick={() => setAdding(true)}>Add</button></Row>
      {groups.flatMap(([, list]) => list).map((it) => <Row key={it.id} label={it.title || KINDS[it.kind] || it.kind} sub={[it.course_name || it.course_code || "General", KINDS[it.kind] || it.kind].join(" · ")}>
        <Switch label={"Use in answers: " + (it.title || it.kind)} checked={!!it.include_in_ai} onChange={() => toggleAi(it)} />
        <Options dots label="Material options" width={160}>{(close) => <div className="menu-list">
          <button type="button" onClick={() => { close(); setEditing(it); }}>Edit</button>
          <button type="button" className="danger" onClick={() => { close(); remove(it); }}>Delete</button></div>}</Options></Row>)}
      {(adding || editing) && <CourseMaterialEditor courses={courses} material={editing}
        onClose={() => { setAdding(false); setEditing(null); }}
        onSaved={() => { setAdding(false); setEditing(null); refresh(); }} />}
    </div>
  );
}

function CourseMaterialEditor({ courses, material, onClose, onSaved }) {
  const [form, setForm] = useState({
    id: material?.id ?? null,
    course_code: material?.course_code || (courses[0]?.code || ""),
    course_name: material?.course_name || (courses[0]?.subject || ""),
    kind: material?.kind || "syllabus",
    title: material?.title || "",
    body: material?.body || "",
    include_in_ai:
      material == null ? true : !!material.include_in_ai,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  function pickCourse(code) {
    const c = courses.find((x) => x.code === code);
    setForm({
      ...form,
      course_code: code,
      course_name: c?.subject || form.course_name,
    });
  }

  async function pickFile() {
    const f = await api.settings.pickFile([
      { name: "Text / Markdown", extensions: ["txt", "md", "markdown"] },
    ]);
    if (!f) return;
    const r = await api.courseMaterials.readFile(f);
    if (r?.ok) {
      setForm({ ...form, body: r.body, source: "file", source_path: f });
    } else {
      setErr(r?.error || "Couldn't read file");
    }
  }

  async function save() {
    setBusy(true); setErr(null);
    try {
      const r = await api.courseMaterials.upsert(form);
      if (r?.ok) onSaved();
      else setErr(r?.error || "Save failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={material ? "Edit course material" : "New course material"}
        style={{ maxWidth: 720 }}
      >
        <div className="row between" style={{ alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>
            {material ? "Edit material" : "New course material"}
          </h3>
          <button className="ghost" onClick={onClose} aria-label="Close course material editor">✕</button>
        </div>
        <div className="grid-2" style={{ marginTop: 10 }}>
          <div className="form-row">
            <label>Course</label>
            {courses.length > 0 ? (
              <select
                value={form.course_code || ""}
                onChange={(e) => pickCourse(e.target.value)}
              >
                <option value="">General</option>
                {courses.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.subject}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={form.course_code || ""}
                placeholder="e.g. 21CSC204J"
                onChange={(e) => setForm({ ...form, course_code: e.target.value })}
              />
            )}
          </div>
          <div className="form-row">
            <label>Kind</label>
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value })}
            >
              <option value="syllabus">Syllabus</option>
              <option value="unit_plan">Unit plan</option>
              <option value="notes">Notes</option>
              <option value="reference">Reference</option>
            </select>
          </div>
        </div>
        <div className="form-row">
          <label>Title (optional)</label>
          <input
            value={form.title}
            placeholder="e.g. DBMS - Unit 1: Relational Model"
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </div>
        <div className="form-row">
          <label className="row between" style={{ alignItems: "center" }}>
            <span>Text</span>
            <button
              type="button"
              className="ghost xsmall"
              onClick={pickFile}
              title="Read .txt or .md from disk"
            >
              Import a file
            </button>
          </label>
          <textarea
            rows={14}
            value={form.body}
            placeholder="Paste your syllabus, unit plan or notes"
            onChange={(e) => setForm({ ...form, body: e.target.value })}
          />
          {form.body.length > 6000 && <small className="muted">Long text is shortened to its first part.</small>}
        </div>
        <div className="form-row">
          <label className="row" style={{ gap: 8, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={form.include_in_ai}
              onChange={(e) => setForm({ ...form, include_in_ai: e.target.checked })}
            />
            <span>Use in answers</span>
          </label>
        </div>
        {err && <div className="error">{err}</div>}
        <div className="row" style={{ marginTop: 14, justifyContent: "flex-end", gap: 8 }}>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save} disabled={busy || !form.body.trim()}>
            {busy ? "Saving…" : material ? "Save" : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Obsidian daily notes + weekly reviews (electron/services/obsidian-daily.cjs).
// Separate vault setting from Notes so turning this on never changes the Notes
// page backend. Nothing is written until the switch is on.
function ObsidianCard({ setMsg }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState("");
  const [headings, setHeadings] = useState({});

  async function refresh() {
    try {
      const s = await api.obsidian?.status?.();
      if (s && !s.error) {
        setSt(s);
        setHeadings({
          "obsidian.daily.captureHeading": s.settings["obsidian.daily.captureHeading"],
          "obsidian.daily.focusHeading": s.settings["obsidian.daily.focusHeading"],
          "obsidian.daily.summaryHeading": s.settings["obsidian.daily.summaryHeading"],
          "obsidian.reviews.folder": s.settings["obsidian.reviews.folder"],
        });
      }
    } catch { /* ignore */ }
  }
  useEffect(() => { refresh(); }, []);
  if (!api.obsidian) return null;

  const s = st?.settings || {};
  const flag = (k) => s[k] === "1";
  async function set(patch) {
    const next = await api.obsidian.setSettings(patch);
    if (next && !next.error) setSt(next);
  }
  async function run(label, fn) {
    setBusy(label);
    try {
      const r = await fn();
      if (r?.ok === false || r?.error) setMsg?.(r.error || "Obsidian action failed.");
      else if (r?.note) setMsg?.(`Written to ${r.note}${r.aiNote ? ` — ${r.aiNote}` : ""}`);
      if (r?.vault !== undefined) setSt(r);
    } finally {
      setBusy("");
      refresh();
    }
  }
  function saveHeading(key) {
    const v = String(headings[key] || "").trim();
    if (!v || v === s[key]) return;
    const fixed = key.endsWith("Heading") && !v.startsWith("#") ? `## ${v}` : v;
    set({ [key]: fixed });
  }

  const vaultLabel = st?.vault
    ? `${st.vaultName}${st.vaultSource === "notes" ? " (same vault as Notes)" : ""}`
    : "No vault chosen";

  const pref = (key, label, sub, disabled) => <ToggleRow label={label} sub={sub} disabled={disabled} checked={flag(key)} onChange={(on) => set({ [key]: on })} />;
  const place = st?.vault ? `Today: ${st.daily.today}` : "";
  return (
    <div className="set-group">
      <Row label="Vault" sub={vaultLabel}>
        {st?.detected && <button type="button" className="primary small" disabled={!!busy} onClick={() => run("detect", () => api.obsidian.useDetectedVault())}>Use “{st.detected.split(/[\\/]/).pop()}”</button>}
        <button type="button" className="ghost small" disabled={!!busy} onClick={() => run("pick", () => api.obsidian.pickVault())}>{st?.vault ? "Change" : "Choose folder"}</button></Row>
      <ToggleRow label="Daily notes & reviews" sub={st?.ready ? place : st?.reason || "Loading…"} checked={!!st?.enabled} disabled={!st?.vault} onChange={(v) => set({ "obsidian.daily.enabled": v })} />
      {st?.enabled && <>
        {pref("obsidian.daily.logFocus", "Add each focus block")}
        {pref("obsidian.daily.logAllTimers", "Add breaks and leisure too", undefined, !flag("obsidian.daily.logFocus"))}
        {pref("obsidian.daily.autoSummary", "Add a summary at the end of the day")}
        {pref("obsidian.daily.aiNextStep", "Suggest a step for tomorrow", "Local AI picks from your open tasks.")}
        {pref("obsidian.reviews.weeklyReminder", "Write a weekly review on Sunday evening")}
        {pref("obsidian.reviews.aiReflection", "Add a reflection to the weekly review", "Local AI reads the numbers, never your journal.")}
        <Row label="Write now">
          <button type="button" className="ghost small" disabled={!st?.vault || !!busy} onClick={() => run("today", () => api.obsidian.openToday())}>Open today</button>
          <button type="button" className="ghost small" disabled={!st?.ready || !!busy} onClick={() => run("summary", () => api.obsidian.writeDaySummary())}>{busy === "summary" ? "Writing…" : "Day summary"}</button>
          <button type="button" className="ghost small" disabled={!st?.ready || !!busy} onClick={() => run("week", () => api.obsidian.writeWeeklyReview({ open: true }))}>{busy === "week" ? "Writing…" : "Weekly review"}</button></Row>
        <details className="set-fold"><summary><span className="set-name">Headings and folder</span></summary>
          {[["obsidian.daily.captureHeading", "Quick notes"], ["obsidian.daily.focusHeading", "Focus blocks"], ["obsidian.daily.summaryHeading", "Day summary"], ["obsidian.reviews.folder", "Weekly reviews folder"]].map(([key, label]) =>
            <TextRow key={key} label={label} value={headings[key] ?? ""} onChange={(v) => setHeadings((h) => ({ ...h, [key]: v }))} onSave={() => saveHeading(key)} />)}
        </details>
      </>}
    </div>
  );
}

// Planner agent: enable the always-on loop, pick the LLM route, and opt into
// auto-acting (arming a focus block for you on high-confidence drift).
function PlannerAgentCard() {
  const [on, setOn] = useState(true);
  const [autoAct, setAutoAct] = useState(false);
  const [model, setModel] = useState("auto");
  const [hasCloud, setHasCloud] = useState(false);
  useEffect(() => {
    api.planner?.status?.().then((s) => {
      if (!s || s.error) return;
      setOn(s.enabled !== false);
      setAutoAct(!!s.autoAct);
      setModel(s.model || "auto");
      setHasCloud(!!s.hasCloud);
    }).catch(() => {});
  }, []);
  function toggle(v) { setOn(v); api.planner?.setEnabled?.(v); }
  function setAuto(v) { setAutoAct(v); api.settings?.set?.("planner.autoAct", v ? "1" : "0"); }
  function pickModel(m) { setModel(m); api.settings?.set?.("planner.model", m); }
  return (
    <div className="set-group">
      <ToggleRow label="Suggest a next step when I drift" checked={on} onChange={toggle} />
      <ToggleRow label="Start a focus block for me when I drift far" checked={autoAct} disabled={!on} onChange={setAuto} />
      <Row label="Written by" disabled={!on}><select aria-label="Model for suggestions" value={model} onChange={(e) => pickModel(e.target.value)} disabled={!on}>
        <option value="auto">Automatic</option>
        <option value="local">This PC only</option>
        <option value="cloud" disabled={!hasCloud}>Gemini</option>
      </select></Row>
    </div>
  );
}

function ActivityTab({ all, setAll, save, setMsg }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => { refresh(); }, []);
  async function refresh() { setStatus(await api.tracker.status()); }

  async function start() {
    setLoading(true);
    await api.tracker.start();
    await api.settings.set("activity.tracking", "1");
    await refresh();
    setLoading(false);
    setMsg("Tracking on.");
  }
  async function stop() {
    setLoading(true);
    await api.tracker.stop();
    await api.settings.set("activity.tracking", "0");
    await refresh();
    setLoading(false);
    setMsg("Tracking off.");
  }

  const number = (key, fallback) => ({ value: Number(all[key] || fallback), onSave: (n) => { setAll({ ...all, [key]: String(n) }); save(key, String(n)); } });
  return (
    <>
      <div className="card set-group">
        <ToggleRow label="Track app use" checked={!!status?.running} disabled={loading||!status} onChange={(on) => on ? start() : stop()} />
        <NumberRow label="Remind me to take a break after" unit="min" min={10} max={240} step={5} {...number("activity.nudgeAfterMin", 45)} />
        <NumberRow label="Count me as away after" unit="min" min={1} max={60} {...number("activity.idleThresholdMin", 5)} />
        <NumberRow label="Warn about a distraction after" unit="min" min={2} max={120} {...number("activity.distractionNudgeMin", 10)} />
        <NumberRow label="Weekly work target" unit="hours" min={0} max={100} value={Number(all["activity.weeklyTargetHours"] ?? 35)} onSave={(n) => { setAll({ ...all, "activity.weeklyTargetHours": String(n) }); save("activity.weeklyTargetHours", String(n)); }} />
        <ToggleRow label="Bring Apex forward on distractions during focus" checked={all["timer.strictGuard"] === "1"} onChange={(on) => { const v = on ? "1" : "0"; setAll({ ...all, "timer.strictGuard": v }); save("timer.strictGuard", v); }} />
      </div>

      <div className="card">
        <div className="card-title">App categories</div>
        <CategorizationOverrides />
      </div>
    </>
  );
}

function fmtHM(mins) {
  if (!mins || mins <= 0) return "-";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

const CATEGORIES = [["productive", "Productive"], ["neutral", "Neutral"], ["distraction", "Distraction"], ["leisure", "Leisure"], ["rest", "Rest"], ["other", "Other"]];
function CategorizationOverrides() {
  const [list, setList] = useState([]);
  const [form, setForm] = useState({ app: "", category: "productive" });
  const [recentApps, setRecentApps] = useState([]);
  const [err, setErr] = useState(null);

  // Rebuild the list from settings + opportunistically GC any ghost
  // entries that earlier builds left behind (empty-string values that
  // showed up as "→ <empty pill>" rows).
  async function refresh() {
    const today = new Date().toISOString().slice(0, 10);
    const [all, recent] = await Promise.all([
      api.settings.all(),
      api.activity?.topApps?.(today, 16).catch(() => []),
    ]);
    const entries = Object.entries(all)
      .filter(([k]) => k.startsWith("activity.overrides."))
      .map(([k, v]) => ({
        app: k.replace("activity.overrides.", ""),
        category: v,
      }));
    // Drop empty values AND empty keys (the "" remnants from the old bug).
    const ghosts = entries.filter((x) => !x.app.trim() || !x.category);
    for (const g of ghosts) {
      try { await api.settings.delete("activity.overrides." + g.app); } catch {}
    }
    const live = entries
      .filter((x) => x.app.trim() && x.category)
      .sort((a, b) => a.app.localeCompare(b.app));
    setList(live);
    setRecentApps(uniqueRecentApps(recent));
  }
  useEffect(() => { refresh(); }, []);

  async function add() {
    const app = form.app.trim();
    if (!app) {
      setErr("Choose an app first.");
      return;
    }
    setErr(null);
    await api.settings.set("activity.overrides." + app, form.category);
    await refresh();
    setForm({ app: "", category: "productive" });
  }
  async function remove(app) {
    // Use the real delete IPC so the row doesn't linger as an empty-string
    // value (the old bug: `set(..., "")` left the key around with a blank
    // value, which then rendered as a ghost on next page load).
    await api.settings.delete("activity.overrides." + app);
    setList((l) => l.filter((x) => x.app !== app));
  }

  return (
    <div className="cat-overrides">
      <form className="cat-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input aria-label="App" placeholder="App name" value={form.app} onChange={(e) => setForm({ ...form, app: e.target.value })} />
        <select aria-label="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        <button className="ghost small" type="submit" disabled={!form.app.trim()}>Add</button>
      </form>
      {recentApps.length > 0 && <div className="pick-chips" aria-label="Recent apps">{recentApps.map((app) => <button key={app} type="button" aria-pressed={form.app.toLowerCase() === app.toLowerCase()} onClick={() => setForm((f) => ({ ...f, app }))}>{prettyAppName(app)}</button>)}</div>}
      {err && <p className="error" role="alert">{err}</p>}
      {list.map((x) => <Row key={x.app} label={prettyAppName(x.app)}>
        <select aria-label={"Category for " + x.app} value={x.category} onChange={async (e) => { await api.settings.set("activity.overrides." + x.app, e.target.value); refresh(); }}>{CATEGORIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        <button type="button" className="ghost small" aria-label={"Remove " + x.app} onClick={() => remove(x.app)}>Remove</button></Row>)}
    </div>
  );
}

function uniqueRecentApps(rows = []) {
  const seen = new Set();
  const out = [];
  for (const row of rows || []) {
    const app = String(row?.app || "").trim();
    if (!app) continue;
    const key = app.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(app);
  }
  return out.slice(0, 12);
}

function LanHubPanel({ setMsg }) {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState("");
  useEffect(() => {
    api.lanHub.status().then(setS).catch(() => {});
    return api.lanHub.onChange((next) => setS(next));
  }, []);
  // The code expires on its own; re-read status so it disappears on time.
  useEffect(() => {
    if (!s?.code) return undefined;
    const t = setTimeout(() => api.lanHub.status().then(setS), Date.parse(s.code.expiresAt) - Date.now() + 500);
    return () => clearTimeout(t);
  }, [s?.code?.expiresAt]);

  async function run(key, fn) {
    setBusy(key);
    try { setS(await fn()); } catch (e) { setMsg("Wi-Fi link: " + e.message); }
    finally { setBusy(""); }
  }

  if (!s) return null;
  const phones = s.devices || [];
  const time = (value) => new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="card set-group">
      <ToggleRow
        label="Sync over Wi-Fi when the server is down"
        sub={s.error || "Not encrypted, so only use it on networks you trust."}
        checked={!!s.enabled}
        disabled={busy === "toggle"}
        onChange={() => run("toggle", () => api.lanHub.setEnabled(!s.enabled))}
      />
      {phones.map((d) => <Row key={d.id} label={d.name} sub={"Last seen " + time(d.last_seen_at)}>
        <button type="button" className="ghost small" disabled={busy === "unlink:" + d.id} onClick={() => run("unlink:" + d.id, () => api.lanHub.unlink(d.id))}>Unlink</button></Row>)}
      {s.running && <Row label="Link a phone by code" sub={s.code ? "Works until " + new Date(s.code.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : undefined}>
        {s.code && <strong className="set-code">{s.code.code}</strong>}
        <button type="button" className="ghost small" disabled={busy === "code"} onClick={() => run("code", api.lanHub.newCode)}>{s.code ? "New code" : "Show code"}</button></Row>}
    </div>
  );
}

function CloudWellbeingPanel({ save, setMsg }) {
  const [status, setStatus] = useState(null);
  const [apiBase, setApiBase] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [busy, setBusy] = useState("");
  const [code, setCode] = useState(null);
  const [devices, setDevices] = useState([]);
  const [selfId, setSelfId] = useState(null);

  useEffect(() => { refresh(); }, []);
  async function refresh() {
    const s = await api.wellbeing.cloudStatus().catch(() => null);
    setStatus(s);
    const a = await api.settings.all().catch(() => ({}));
    setApiBase(a["cloud.apiBase"] || s?.apiBase || "");
    setAdminToken(a["cloud.adminToken"] || "");
    if (s?.paired) loadDevices();
  }

  const [tokenDead, setTokenDead] = useState(false);
  async function loadDevices() {
    const r = await api.routine.listDevices().catch(() => null);
    if (r?.ok) {
      setDevices(r.devices || []);
      setSelfId(r.self || null);
      // Token works but this desktop isn't in the list → it was unlinked
      // from another device. Either way: re-pair.
      setTokenDead(!!r.self && !(r.devices || []).some((d) => d.id === r.self));
    } else if (/401|Invalid device token|HTTP 401/i.test(r?.error || "")) {
      setDevices([]);
      setTokenDead(true);
    }
  }

  async function unlink(d) {
    const isSelf = d.id === selfId;
    setBusy("unlink:" + d.id);
    try {
      const r = await api.routine.revokeDevice(d.id);
      if (!r?.ok) throw new Error(r?.error || "revoke failed");
      setMsg(isSelf ? "This desktop unpaired." : `Unlinked “${d.name}”.`);
      await refresh();
    } catch (e) { setMsg("Unlink failed: " + e.message); }
    finally { setBusy(""); }
  }

  async function pairDesktop() {
    setBusy("pair"); setMsg("");
    try {
      save("cloud.apiBase", apiBase); save("cloud.adminToken", adminToken);
      const made = await api.routine.createPairingCode({ apiBase, adminToken });
      if (!made?.ok) throw new Error(made?.error || "could not create pairing code");
      const paired = await api.routine.pairDesktop({ apiBase, code: made.code });
      if (!paired?.ok) throw new Error(paired?.error || "pairing failed");
      setMsg("This PC is connected.");
      await refresh();
    } catch (e) { setMsg("Pair failed: " + e.message); }
    finally { setBusy(""); }
  }

  async function phoneCode() {
    setBusy("code"); setMsg("");
    try {
      save("cloud.apiBase", apiBase); save("cloud.adminToken", adminToken);
      const made = await api.routine.createPairingCode({ apiBase, adminToken });
      if (!made?.ok) throw new Error(made?.error || "could not create code");
      setCode({ code: made.code, expires_at: made.expires_at });
    } catch (e) { setMsg("Code failed: " + e.message); }
    finally { setBusy(""); }
  }

  // Web version: served by the sync API at /web. With an admin token we mint
  // a one-shot pairing code and pass it in the hash so the browser signs in
  // by itself; already-paired browsers ignore the code (it just expires).
  async function openWebApp() {
    setBusy("web"); setMsg("");
    try {
      const base = (apiBase || "").trim().replace(/\/+$/, "");
      if (!base) throw new Error("add the server address first");
      if (adminToken) {
        save("cloud.apiBase", base); save("cloud.adminToken", adminToken);
        const made = await api.routine.createPairingCode({ apiBase: base, adminToken });
        if (made?.ok) {
          await api.ext.open(`${base}/web#pair=${made.code}`);
          setMsg("Opened in your browser.");
          return;
        }
      }
      await api.ext.open(`${base}/web`);
      setMsg("Opened in your browser. Use Add a phone for a sign-in code.");
    } catch (e) { setMsg("Open failed: " + e.message); }
    finally { setBusy(""); }
  }

  async function syncNow() {
    setBusy("sync"); setMsg("");
    try {
      const res = await api.wellbeing.pullCloud();
      if (!res?.ok) throw new Error(res?.error || "sync failed");
      setMsg(res.note === "no-mobile-data"
        ? "No phone usage on the server yet - open Apex Mobile and tap Sync usage."
        : `Pulled ${res.count} apps · ${res.total_minutes} min from phone (${res.daysWritten} day${res.daysWritten === 1 ? "" : "s"}).`);
      await refresh();
    } catch (e) { setMsg("Sync failed: " + e.message); }
    finally { setBusy(""); }
  }

  async function toggleAuto() {
    const next = !status?.auto;
    const s = await api.wellbeing.setCloudAuto(next).catch(() => null);
    if (s) setStatus(s);
  }

  const paired = !!status?.paired;
  const time = (value) => new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const ready = !!apiBase && !!adminToken;

  return (
    <div className="card set-group">
      <Row label={paired ? "Connected" : "Not connected"} sub={status?.lastSyncAt ? "Last sync " + time(status.lastSyncAt) : paired ? undefined : "Add your server below, then connect."}>
        {paired && <button type="button" className="ghost small" onClick={syncNow} disabled={busy === "sync"}>{busy === "sync" ? "Syncing…" : "Sync now"}</button>}
        {paired
          ? <button type="button" className="primary small" onClick={phoneCode} disabled={busy === "code" || !ready}>Add a phone</button>
          : <button type="button" className="primary small" onClick={pairDesktop} disabled={busy === "pair" || !ready}>{busy === "pair" ? "Connecting…" : "Connect this PC"}</button>}
      </Row>

      {code && (
        <div className="pairing-qr-card">
          <img className="pairing-qr-img" src={`${apiBase}/pairing-codes/${code.code}/qr.png`} alt={`Pairing code ${code.code}`} width={164} height={164} />
          <div className="pairing-qr-info">
            <strong>Scan this in Apex Mobile, Settings</strong>
            <div className="pairing-qr-code">{code.code}</div>
            <small className="muted">Works once, until {new Date(code.expires_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
          </div>
        </div>
      )}

      {paired && tokenDead && (
        <Row alert label="Sync has stopped" sub="This PC was unlinked from another device.">
          <button type="button" className="primary small" onClick={pairDesktop} disabled={busy === "pair" || !ready}>Connect again</button></Row>
      )}
      {status?.lastError && !tokenDead && <p className="error" role="alert">Last sync failed: {status.lastError}</p>}

      <ToggleRow label="Sync phone screen time automatically" checked={!!status?.auto} disabled={!paired} onChange={toggleAuto} />

      {paired && devices.map((d) => <Row key={d.id} label={d.name + (d.id === selfId ? " (this PC)" : "")} sub={d.last_seen_at ? "Last seen " + time(d.last_seen_at) : undefined}>
        <button type="button" className="ghost small" onClick={() => unlink(d)} disabled={busy === "unlink:" + d.id}>Unlink</button></Row>)}

      <details className="set-fold" open={status && !paired ? true : undefined}>
        <summary><span className="set-name">Server</span></summary>
        <TextRow label="Address" placeholder="https://apex.example.com" value={apiBase} onChange={setApiBase} onSave={(v) => save("cloud.apiBase", v)} />
        <TextRow label="Server password" type="password" value={adminToken} onChange={setAdminToken} onSave={(v) => save("cloud.adminToken", v)} />
        <Row label="Apex in a browser"><button type="button" className="ghost small" onClick={openWebApp} disabled={busy === "web" || !apiBase}>Open</button></Row>
        {paired && <Row label="Pair this PC again"><button type="button" className="ghost small" onClick={pairDesktop} disabled={busy === "pair" || !ready}>Connect again</button></Row>}
      </details>
    </div>
  );
}

function CpTab({ all, setAll, save }) {
  const [selfStats, setSelfStats] = useState(null);
  const [loading, setLoading] = useState(false);

  async function refreshSelf() {
    setLoading(true);
    try { setSelfStats(await api.cp.self()); }
    finally { setLoading(false); }
  }

  const names = { leetcode: "LeetCode", codeforces: "Codeforces", codechef: "CodeChef" };
  return (
    <div className="set-group">
      {Object.entries(names).map(([id, name]) => {
        const r = selfStats?.results?.[id], key = "cp." + id;
        const sub = !r ? undefined : r.ok ? `${r.totalSolved ?? 0} solved${r.rating ? `, rating ${r.rating}` : ""}` : r.error;
        return <TextRow key={id} label={name} sub={sub} placeholder="Username" value={all[key] || ""} onChange={(v) => setAll({ ...all, [key]: v })} onSave={(v) => save(key, v)} />;
      })}
      <Row label="My numbers"><button type="button" className="ghost small" onClick={refreshSelf} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button></Row>
    </div>
  );
}


function OllamaTab({ all, setAll, save }) {
  const [models, setModels] = useState([]);
  const [ok, setOk] = useState(null);
  const [best, setBest] = useState(null);
  const [starting, setStarting] = useState(false);
  const [startMsg, setStartMsg] = useState("");

  const profile = (() => {
    try { return JSON.parse(all["user.profile"] || "{}"); } catch { return {}; }
  })();
  function saveProfile(next) {
    const json = JSON.stringify(next);
    setAll({ ...all, "user.profile": json });
    save("user.profile", json);
  }

  async function refresh() {
    const [r, b] = await Promise.all([
      api.ollama.listModels(),
      api.ollama.best().catch(() => ({ model: null })),
    ]);
    setModels(r?.models || []);
    setOk(r?.ok);
    setBest(b?.model || null);
  }

  async function startOllama() {
    setStarting(true);
    setStartMsg("");
    try {
      const r = await api.ollama.start?.();
      if (r?.ok) await refresh();
      else setStartMsg(r?.error || "Could not start Ollama.");
    } catch (e) {
      setStartMsg(e?.message || "Could not start Ollama.");
    } finally {
      setStarting(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  const autoStart = all["ollama.autoStart"] === "true" || all["ollama.autoStart"] === "1";

  return (
    <>
      <div className="settings-panel set-group">
        <h3>Ollama</h3>
        <Row label={ok ? "Running" : ok === null ? "Checking" : "Not running"} sub={startMsg || undefined} alert={!!startMsg}>
          {ok === false && <button type="button" className="primary small" onClick={startOllama} disabled={starting}>{starting ? "Starting…" : "Start"}</button>}</Row>
        <ToggleRow label="Start with Apex" checked={autoStart} onChange={(on) => { setAll({ ...all, "ollama.autoStart": String(on) }); save("ollama.autoStart", String(on)); }} />
        <Row label="Model for plans, reviews and recaps">
          <select aria-label="Model for plans, reviews and recaps" value={all["ollama.model"] || ""}
            onChange={(e) => { setAll({ ...all, "ollama.model": e.target.value }); save("ollama.model", e.target.value); }}>
            <option value="">Automatic{best ? ` (${best})` : ""}</option>
            {all["ollama.model"] && !models.includes(all["ollama.model"]) && <option value={all["ollama.model"]}>{all["ollama.model"]}</option>}
            {models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select></Row>
      </div>

      <Collapse title="About you">
      <div className="card" style={{ marginBottom: 0 }}>
        <div className="grid-2" style={{ marginTop: 8 }}>
          <div className="form-row">
            <label>Name</label>
            <input value={profile.name || ""}
              onChange={(e) => saveProfile({ ...profile, name: e.target.value })} />
          </div>
          <div className="form-row">
            <label>College</label>
            <input value={profile.college || ""}
              onChange={(e) => saveProfile({ ...profile, college: e.target.value })} />
          </div>
          <div className="form-row">
            <label>Major</label>
            <input value={profile.major || ""}
              onChange={(e) => saveProfile({ ...profile, major: e.target.value })} />
          </div>
          <div className="form-row">
            <label>Year</label>
            <input value={profile.year || ""}
              onChange={(e) => saveProfile({ ...profile, year: e.target.value })} />
          </div>
        </div>
        <div className="form-row">
          <label>Interests (comma-separated)</label>
          <input value={Array.isArray(profile.interests) ? profile.interests.join(", ") : (profile.interests || "")}
           
            onChange={(e) => saveProfile({ ...profile, interests: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
        </div>
        <div className="form-row">
          <label>Long-term goals</label>
          <textarea rows={2} value={profile.goals || ""}
           
            onChange={(e) => saveProfile({ ...profile, goals: e.target.value })} />
        </div>
        <div className="form-row">
          <label>Preferred tone</label>
          <input value={profile.tone || ""}
            onChange={(e) => saveProfile({ ...profile, tone: e.target.value })} />
        </div>
        <div className="form-row">
          <label>Anything else</label>
          <textarea rows={3} value={all["user.extraContext"] || ""}
           
            onChange={(e) => setAll({ ...all, "user.extraContext": e.target.value })}
            onBlur={(e) => save("user.extraContext", e.target.value)} />
        </div>
        <div className="form-row">
          <label>In your own words</label>
          <textarea
            rows={5}
            value={all["user.aboutMe"] || ""}
            onChange={(e) => setAll({ ...all, "user.aboutMe": e.target.value })}
            onBlur={(e) => save("user.aboutMe", e.target.value)}
            
          />
        </div>
      </div>
      </Collapse>
    </>
  );
}

// Renders the rich debug payload returned by api.srm.diagnose(). Shows a
// summary suggestion + a collapsed table of every fetch attempt so the
// user can see exactly what each URL/prefix combo did.
function GithubTab({ all, setAll, save }) {
  return (
    <div className="set-group">
      <TextRow label="Username" value={all["github.username"] || ""} onChange={(v) => setAll({ ...all, "github.username": v })} onSave={(v) => save("github.username", v)} />
      <TextRow label="Access token" sub="Optional. Raises GitHub's limits." type="password" value={all["github.token"] || ""} onChange={(v) => setAll({ ...all, "github.token": v })} onSave={(v) => save("github.token", v)} />
    </div>
  );
}

function DangerZone({ setMsg }) {
  return (
    <div className="set-group">
      <DangerRow
        label="Activity history"
        sub="Deletes recorded sessions and time entries. Tasks, schedule and goals stay."
        confirmWord="clear"
        buttonLabel="Clear"
        onConfirm={async () => {
          const r = await api.activity?.clearAll?.();
          if (r?.ok) setMsg("Activity history cleared.");
          else setMsg("Failed: " + (r?.error || "unknown"));
        }}
      />
      <DangerRow
        label="Schedule"
        sub="Deletes every class, calendar entry and course material."
        confirmWord="clear schedule"
        buttonLabel="Clear"
        onConfirm={async () => {
          const r = await api.schedule?.clearAll?.();
          if (r?.ok) setMsg("Schedule cleared. Re-sync or import to repopulate.");
          else setMsg("Failed: " + (r?.error || "unknown"));
        }}
      />
      <DangerRow
        label="Activity and schedule"
        sub="Tasks, notes, goals and connections stay."
        confirmWord="clear both"
        buttonLabel="Clear"
        onConfirm={async () => {
          const a = await api.activity?.clearAll?.();
          const b = await api.schedule?.clearAll?.();
          if (a?.ok && b?.ok) setMsg("Activity + schedule cleared.");
          else setMsg("Partial clear: activity=" + (a?.ok ? "ok" : "fail") + ", schedule=" + (b?.ok ? "ok" : "fail"));
        }}
      />
    </div>
  );
}

function DangerRow({ label, sub, confirmWord, buttonLabel, onConfirm }) {
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [input, setInput] = useState("");
  const close = () => { setAsking(false); setInput(""); };
  async function go(e) {
    e.preventDefault();
    if (input.trim().toLowerCase() !== confirmWord || busy) return;
    setBusy(true);
    try { await onConfirm(); } finally { setBusy(false); close(); }
  }
  return <>
    <Row label={label} sub={sub}>{!asking && <button type="button" className="ghost small set-danger" aria-label={buttonLabel + " " + label.toLowerCase()} onClick={() => setAsking(true)}>{buttonLabel}</button>}</Row>
    {asking && <form className="set-confirm" onSubmit={go}>
      <input autoFocus aria-label={`Type ${confirmWord} to confirm`} placeholder={`Type "${confirmWord}"`} value={input} onChange={(e) => setInput(e.target.value)} />
      <button className="small danger" disabled={busy || input.trim().toLowerCase() !== confirmWord}>{busy ? "Clearing…" : "Clear for good"}</button>
      <button type="button" className="ghost small" onClick={close}>Cancel</button>
    </form>}
  </>;
}

function BackupTab({ setMsg }) {
  const [dbInfo, setDbInfo] = useState(null);
  const [last, setLast] = useState("");
  useEffect(() => { api.backup.info().then(setDbInfo); api.settings.get("backup.lastAt").then((v) => setLast(v || "")).catch(() => {}); }, []);

  async function exportDb() {
    const res = await api.backup.export();
    if (res.ok) { const now = new Date().toISOString(); setLast(now); api.settings.set("backup.lastAt", now).catch(() => {}); setMsg("Backed up to " + res.path); setTimeout(() => setMsg(null), 3000); }
    else if (!res.canceled) setMsg("Error: " + (res.error || "unknown"));
  }
  async function importDb() {
    const res = await api.backup.import();
    if (res.ok) setMsg("Backup restored. Apex will restart.");
    else if (!res.canceled) setMsg("Error: " + (res.error || "unknown"));
  }

  const when = (value) => new Date(value).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="card set-group">
      <Row label="Back up" sub={[last && "Last backup " + when(last), dbInfo?.sizeBytes && (dbInfo.sizeBytes / 1048576).toFixed(0) + " MB"].filter(Boolean).join(", ")}>
        <button type="button" className="primary small" onClick={exportDb}>Save a backup</button></Row>
      <Row label="Restore" sub="Replaces everything in Apex. Your current data is kept as a copy.">
        <button type="button" className="ghost small" onClick={importDb}>Choose a backup</button></Row>
    </div>
  );
}


// ─── SpotifyTab ─────────────────────────────────────────────────────────
// OAuth connect/disconnect, focus playlist picker, auto-play toggle.
function SpotifyTab({ setMsg }) {
  const [status, setStatus] = useState({ connected: false });
  const [busy, setBusy] = useState(false);
  const [playlists, setPlaylists] = useState([]);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [showCustomId, setShowCustomId] = useState(false);
  const [customId, setCustomId] = useState("");

  async function refresh() {
    const s = await api.spotify.status();
    setStatus(s || {});
    setCustomId(s?.clientId || "");
  }
  useEffect(() => { refresh(); }, []);

  async function connect() {
    setBusy(true);
    setMsg("Opening Spotify auth…");
    try {
      const r = await api.spotify.connect();
      if (r?.ok) {
        setMsg("Connected to Spotify.");
        await refresh();
      } else {
        setMsg("Connect failed: " + (r?.error || "unknown"));
      }
    } finally { setBusy(false); }
  }
  async function disconnect() {
    if (!confirm("Disconnect Spotify and forget tokens?")) return;
    await api.spotify.disconnect();
    await refresh();
    setMsg("Disconnected.");
  }
  async function loadMine() {
    const r = await api.spotify.myPlaylists(50);
    setPlaylists(r?.items || []);
  }
  async function doSearch() {
    if (!search.trim()) { setSearchResults([]); return; }
    const r = await api.spotify.searchPlaylists(search.trim(), 20);
    setSearchResults(r?.items || []);
  }
  async function pickPlaylist(p) {
    await api.spotify.setFocusPlaylist({ uri: p.uri, name: p.name });
    setMsg(`Focus playlist set: ${p.name}`);
    await refresh();
  }
  async function clearPlaylist() {
    await api.spotify.setFocusPlaylist({ uri: null });
    await refresh();
  }
  async function toggleAutoPlay() {
    await api.spotify.setAutoPlayFocus(!status.autoPlayFocus);
    await refresh();
  }
  async function saveClientId() {
    await api.spotify.setClientId(customId.trim() || null);
    setMsg(customId.trim() ? "Custom client ID saved." : "Reverted to default client ID.");
    await refresh();
  }

  async function playNow() {
                setMsg("Testing focus playlist…");
                const r = await api.spotify.playFocusPlaylist();
                if (r?.ok) {
                  setMsg(`Playing on ${r.device || "active device"}.`);
                } else if (r?.code === "NO_DEVICES" || r?.code === "NO_ACTIVE_DEVICE") {
                  setMsg("No active Spotify device. Open Spotify on your desktop or phone, then try again.");
                } else if (r?.code === "PREMIUM_REQUIRED") {
                  setMsg("Spotify Premium is required for remote playback.");
                } else {
                  setMsg("Test failed: " + (r?.error || "unknown"));
                }
  }

  return (
    <>
      <div className="set-group">
        <Row label={status.connected ? status.user?.displayName || status.user?.id || "Connected" : "Not connected"} sub="Needs Spotify Premium and Spotify open on a device.">
          {status.connected ? <button type="button" className="ghost small" onClick={disconnect}>Disconnect</button>
            : <button type="button" className="primary small" onClick={connect} disabled={busy}>{busy ? "Opening…" : "Connect"}</button>}</Row>
        {status.connected && status.needsReconnectForPlaylistWrite && <Row label="Apex cannot change playlists yet" sub="Connect once more to allow it."><button type="button" className="ghost small" onClick={connect} disabled={busy}>Connect again</button></Row>}
        <details className="set-fold"><summary><span className="set-name">Use my own Spotify app</span></summary>
          <Row label="Client ID" sub="Redirect address: http://127.0.0.1:8000/callback"><input className="set-textbox" aria-label="Spotify client ID" value={customId} onChange={(e) => setCustomId(e.target.value)} />
            <button type="button" className="ghost small" onClick={saveClientId}>Save</button></Row>
        </details>
      </div>
      {status.connected && (
        <div className="set-group">
          <Row label="Focus playlist" sub={status.focusPlaylistUri ? status.focusPlaylistName || "Unnamed" : "None chosen"}>
            {status.focusPlaylistUri && <><button type="button" className="ghost small" onClick={playNow}>Play</button><button type="button" className="ghost small" onClick={clearPlaylist}>Clear</button></>}</Row>
          <ToggleRow label="Play when a focus timer starts" checked={!!status.autoPlayFocus} disabled={!status.focusPlaylistUri} onChange={toggleAutoPlay} />
          <Row label="Find a playlist">
            <input className="set-textbox" aria-label="Search playlists" value={search} placeholder="Search" onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doSearch()} />
            <button type="button" className="ghost small" onClick={loadMine}>My playlists</button></Row>

          {(searchResults.length > 0 || playlists.length > 0) && (
            <div
              className="spotify-playlist-grid"
              style={{ marginTop: 10 }}
            >
              {(searchResults.length > 0 ? searchResults : playlists).map((p) => {
                const isLiked = p.synthetic && p.uri === "apex:liked-songs";
                const isPrivate = p.private && !p.synthetic;
                return (
                  <button
                    key={p.uri}
                    type="button"
                    className={
                      "spotify-playlist-card" +
                      (isLiked ? " liked" : "") +
                      (isPrivate ? " private" : "")
                    }
                    onClick={() => pickPlaylist(p)}
                    title={`Set as focus playlist · ${p.tracks} tracks`}
                  >
                    {p.image ? (
                      <img src={p.image} alt="" />
                    ) : (
                      <div
                        className="spotify-playlist-fallback"
                        style={
                          isLiked
                            ? {
                                background:
                                  "linear-gradient(135deg, #4f1d8c, #aa2bd4)",
                                color: "#fff",
                              }
                            : undefined
                        }
                      >
                        {isLiked ? "♥" : "♪"}
                      </div>
                    )}
                    <div className="spotify-playlist-meta">
                      <strong>
                        {p.name}
                        {isPrivate && (
                          <span
                            className="pill gray"
                            style={{ marginLeft: 6, fontSize: 11 }}
                            title="Private playlist"
                          >
                            private
                          </span>
                        )}
                      </strong>
                      <small className="muted">
                        {isLiked
                          ? `${p.tracks} liked songs`
                          : `${p.owner ? `by ${p.owner} · ` : ""}${p.tracks} tracks`}
                      </small>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ─── RecallTab ────────────────────────────────────────────────────────────
// Timed on-device screen capture → local AI recap (P1: desktop, fully local,
// nothing leaves the device, no raw frames persisted).
function RecallTab({ setMsg }) {
  const [status, setStatus] = useState({ active: false });
  const [summaries, setSummaries] = useState([]);
  const [windowMin, setWindowMin] = useState(60);
  const [busy, setBusy] = useState(false);
  // persisted toggles / selects
  const [audio, setAudio] = useState(false);
  const [deep, setDeep] = useState(false);
  const [sync, setSync] = useState(true);
  const [preferLocal, setPreferLocal] = useState(false);
  const [modelMode, setModelMode] = useState("auto");
  const [geminiModel, setGeminiModel] = useState("gemini-2.5-flash-lite");
  const [hasKey, setHasKey] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [cloudMsg, setCloudMsg] = useState("");

  async function refresh() {
    try {
      setStatus((await api.recall?.status?.()) || { active: false });
      setSummaries((await api.recall?.summaries?.(20)) || []);
    } catch { /* ignore */ }
  }
  useEffect(() => {
    refresh();
    const g = (k, set, map = (v) => v) => api.settings?.get?.(k).then((v) => { if (v != null) set(map(v)); }).catch(() => {});
    g("recall.audio", setAudio, (v) => v === "1");
    g("recall.sync", setSync, (v) => v !== "0");
    g("recall.preferLocal", setPreferLocal, (v) => v === "1");
    g("recall.model", setModelMode);
    api.recall?.hasGeminiKey?.().then((r) => { setHasKey(!!r?.has); if (r?.model) setGeminiModel(r.model); }).catch(() => {});
    const off = api.recall?.onUpdate?.((s) => setStatus(s || { active: false }));
    const offRev = api.recall?.onReview?.(() => refresh());
    const t = setInterval(refresh, 5000);
    return () => { off?.(); offRev?.(); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setPref = (k, v) => api.settings?.set?.(k, v).catch(() => {});
  const toggle = (k, set) => (on) => { set(on); setPref(k, on ? "1" : "0"); };
  const setSel = (k, set) => (v) => { set(v); setPref(k, v); };

  async function removeRecap(id) {
    try { await api.recall.delete(id); refresh(); } catch (e) { setMsg("Delete failed: " + e.message); }
  }
  async function clearAll() {
    if (!confirm("Delete every recap here and on the phone? This can't be undone.")) return;
    try { const r = await api.recall.clear(); refresh(); setMsg(`Cleared ${r?.deleted ?? ""} recap(s).`); }
    catch (e) { setMsg("Clear failed: " + e.message); }
  }
  async function saveKey() {
    setCloudMsg("Saving…");
    try {
      const r = await api.recall.setGeminiKey(keyInput);
      if (!r?.ok) throw new Error(r?.error || "unknown");
      setHasKey(!!keyInput.trim()); setCloudMsg(keyInput.trim() ? "Saved (encrypted)." : "Cleared."); setKeyInput("");
    } catch (e) { setCloudMsg("Save failed: " + e.message); }
  }
  async function testKey() {
    setCloudMsg("Testing…");
    try { const r = await api.recall.testGeminiKey(); setCloudMsg(r?.ok ? `OK (${r.model}).` : "Failed: " + (r?.error || "")); }
    catch (e) { setCloudMsg("Failed: " + e.message); }
  }
  async function start() {
    setBusy(true); setMsg("");
    try {
      const r = await api.recall.start({ windowMinutes: +windowMin, audio, deep });
      if (!r?.ok) throw new Error(r?.error || "could not start");
      setMsg(`Recording for ${windowMin} min`); refresh();
    } catch (e) { setMsg("Screen recap: " + e.message); }
    finally { setBusy(false); }
  }
  async function stop() {
    setBusy(true);
    try { await api.recall.stop(); setMsg("Recap saved."); refresh(); }
    catch (e) { setMsg("Screen recap: " + e.message); }
    finally { setBusy(false); }
  }

  const remMin = status.active ? Math.ceil((status.remainingSeconds || 0) / 60) : 0;
  const cloud = modelMode !== "local";
  async function keep(s) {
    const n = await api.notes?.create?.({ title: `Focus: ${s.focus_task || "review"} · ${(s.started_at || "").slice(0, 10)}`, body: s.summary || "", source: "recall", ref_id: String(s.id), tags: ["focus"] });
    setMsg(n && n.id ? "Saved to Notes." : "Could not save the note.");
  }
  return (
    <div className="set-group">
      {status.active
        ? <Row label={"Recording" + (status.focusTask ? `: ${status.focusTask}` : "")} sub={status.summarizing ? "Writing the recap" : status.focusTask ? "Ends with your focus session" : `${remMin} min left`}>
            {!status.focusTask && <button type="button" className="ghost small" onClick={stop} disabled={busy}>Stop and write recap</button>}</Row>
        : <Row label="Record a recap" sub="Watches the screen, then writes what you did.">
            <select aria-label="Recap length" value={windowMin} onChange={(e) => setWindowMin(e.target.value)}>{[15, 30, 60, 90, 120].map((n) => <option key={n} value={n}>{n} min</option>)}</select>
            <button type="button" className="primary small" onClick={start} disabled={busy}>Start</button></Row>}
      <ToggleRow label="Include sound" checked={audio} onChange={toggle("recall.audio", setAudio)} />
      <ToggleRow label="Show recaps on the phone" checked={sync} onChange={toggle("recall.sync", setSync)} />
      <Row label="Written by" sub={cloud ? "Gemini sends screenshots to Google, which may train on data from free keys." : undefined}>
        <select aria-label="Recap model" value={modelMode} onChange={(e) => setSel("recall.model", setModelMode)(e.target.value)}>
          <option value="local">This PC only</option>
          <option value="auto">Automatic</option>
          <option value="cloud">Gemini first</option>
        </select></Row>
      {cloud && <>
        <ToggleRow label="Prefer this PC when it can" checked={preferLocal} onChange={toggle("recall.preferLocal", setPreferLocal)} />
        <ToggleRow label="Use Gemini for the next recap" checked={deep} disabled={!hasKey} onChange={setDeep} />
        <Row label="Gemini model"><select aria-label="Gemini model" value={geminiModel} onChange={(e) => setSel("recall.geminiModel", setGeminiModel)(e.target.value)}>
          <option value="gemini-2.5-flash-lite">2.5 Flash-Lite</option>
          <option value="gemini-2.5-flash">2.5 Flash</option>
          <option value="gemini-2.0-flash-lite">2.0 Flash-Lite</option>
          <option value="gemini-3.1-flash-lite">3.1 Flash-Lite</option>
          {!["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash-lite", "gemini-3.1-flash-lite"].includes(geminiModel) && <option value={geminiModel}>{geminiModel}</option>}
        </select></Row>
        <Row label="Gemini key" sub={cloudMsg || (hasKey ? "Saved" : undefined)}>
          <input className="set-textbox" type="password" aria-label="Gemini key" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} />
          <button type="button" className="ghost small" onClick={saveKey} disabled={!keyInput.trim() && !hasKey}>{keyInput.trim() || !hasKey ? "Save" : "Remove"}</button>
          {hasKey && <button type="button" className="ghost small" onClick={testKey}>Check</button>}</Row>
      </>}
      <details className="set-fold">
        <summary><span className="set-name">Past recaps</span><small>{summaries.length || "None"}</small></summary>
        {summaries.map((s) => <div key={s.id} className="recap-line">
          <span><strong>{new Date(s.started_at).toLocaleDateString([], { day: "numeric", month: "short" })}, {(s.started_at || "").slice(11, 16)} to {(s.ended_at || "").slice(11, 16)}{s.focus_task ? ` · ${s.focus_task}` : ""}</strong><p>{s.summary}</p></span>
          <Options dots label="Recap options" width={180}>{(close) => <div className="menu-list">
            <button type="button" onClick={() => { close(); keep(s); }}>Save as a note</button>
            <button type="button" className="danger" onClick={() => { close(); removeRecap(s.id); }}>Delete</button></div>}</Options>
        </div>)}
        {summaries.length > 0 && <button type="button" className="ghost small set-danger" onClick={clearAll}>Delete all recaps</button>}
      </details>
    </div>
  );
}

// ─── AppearanceTab ──────────────────────────────────────────────────────
// Theme picker with live preview swatches. Also exposes the legacy density
// + reduced-motion toggles if we add them later.
// Mini mock-up of a page in the preset's colours.
function ThemePreview({ p }) {
  const v = p.preview;
  return (
    <span className="theme-preview" style={{ background: v.bg }}>
      <span className="tp-side" style={{ background: v.card }}><i style={{ background: v.accent }} /><i style={{ background: v.text }} /><i style={{ background: v.text }} /></span>
      <span className="tp-card" style={{ background: v.card }}>
        <i style={{ background: v.text, width: "62%" }} />
        <i style={{ background: v.text, width: "40%", opacity: 0.5 }} />
        <b style={{ background: v.accent }} />
      </span>
    </span>
  );
}
const ACCENTS = [["Amber", "#fbbf24"], ["Orange", "#f97316"], ["Pink", "#ec4899"], ["Violet", "#8b5cf6"], ["Blue", "#3b82f6"], ["Cyan", "#06b6d4"], ["Green", "#10b981"], ["Red", "#ef4444"]];
function AppearanceTab({ all, setAll, save }) {
  const current = presetFor(all["ui.themePreset"], all["ui.theme"]);
  const mode = current.mode;
  const accent = all["ui.customAccent"] || "";
  const own = accent && !ACCENTS.some(([, hex]) => hex === accent);
  const chosen = { dark: presetFor(all["ui.themeDark"], "dark").id, light: presetFor(all["ui.themeLight"], "light").id };
  // In "Match Windows" both sets show, and picking one keeps following Windows.
  async function pick(p) {
    if (mode !== "auto") { const changes = await chooseTheme(p.id); return setAll((old) => ({ ...old, ...changes })); }
    const key = p.mode === "dark" ? "ui.themeDark" : "ui.themeLight";
    setAll((old) => ({ ...old, [key]: p.id }));
    await save(key, p.id);
    applyTheme();
  }
  async function setMode(next) { const changes = await chooseMode(next); setAll((old) => ({ ...old, ...changes })); }
  async function setAccent(hex) {
    setAll((old) => ({ ...old, "ui.customAccent": hex }));
    await save("ui.customAccent", hex);
    applyTheme();
  }
  const grid = (kind) => <div className="theme-grid v2" role="radiogroup" aria-label={kind === "dark" ? "Dark themes" : "Light themes"}>
    {THEME_PRESETS.filter((p) => p.mode === kind).map((p) => <button key={p.id} type="button" role="radio" className="theme-card v2"
      aria-checked={(mode === "auto" ? chosen[kind] : current.id) === p.id} onClick={() => pick(p)}><ThemePreview p={p} /><span className="theme-card-name">{p.label}</span></button>)}
  </div>;
  return (
    <>
      <div className="card appearance">
        <div className="set-row"><span>Theme</span><SegPick label="Theme mode" value={mode} items={[["dark", "Dark"], ["light", "Light"], ["auto", "Match Windows"]]} onChange={setMode} /></div>
        {mode === "auto" ? <><h4>When Windows is dark</h4>{grid("dark")}<h4>When Windows is light</h4>{grid("light")}</> : grid(mode)}
        <div className="set-row"><span>Accent</span><span className="accent-row" role="radiogroup" aria-label="Accent">
          <button type="button" role="radio" className="accent-auto" aria-checked={!accent} onClick={() => setAccent("")}><i style={{ background: current.preview.accent }} />From theme</button>
          {ACCENTS.map(([name, hex]) => <button key={hex} type="button" role="radio" className="accent-dot" aria-label={name} title={name} aria-checked={accent === hex} style={{ "--dot": hex }} onClick={() => setAccent(hex)} />)}
          <label className="accent-dot custom" title="Any colour" data-on={own || undefined} style={own ? { "--dot": accent } : undefined}><input type="color" aria-label="Any colour" value={accent || current.preview.accent} onChange={(e) => setAccent(e.target.value)} /></label>
        </span></div>
      </div>
      <ContrastCard all={all} setAll={setAll} save={save} />
      <SystemStartupCard all={all} setAll={setAll} save={save} />
    </>
  );
}

// ─── SystemStartupCard ──────────────────────────────────────────────────
// Start-with-Windows + close-to-tray toggles. Each flip writes the pref
// to settings AND calls window.applyStartup() so the OS-level state
// (registry login item, tray icon) lines up with the saved preference
// without needing a restart.
function SystemStartupCard({ all, setAll, save }) {
  const [status, setStatus] = useState(null);
  const [repairing, setRepairing] = useState(false);
  const [lastAction, setLastAction] = useState(null);
  useEffect(() => {
    refreshStatus();
  }, []);

  async function refreshStatus() {
    try {
      const next = await api.window?.startupStatus?.();
      if (next) setStatus(next);
    } catch {}
  }

  async function applyStartupSettings(action = "saved") {
    setRepairing(true);
    try {
      const r = await api.window?.applyStartup?.();
      if (r?.status) setStatus(r.status);
      else await refreshStatus();
      if (r?.ok) {
        setLastAction(action);
        setTimeout(() => setLastAction(null), 1800);
      }
      return r;
    } finally {
      setRepairing(false);
    }
  }

  async function flip(key, value) {
    setAll({ ...all, [key]: value ? "1" : "0" });
    await save(key, value ? "1" : "0");
    await applyStartupSettings("saved");
  }

  const trayOn = (all["ui.minimizeToTray"] ?? "0") === "1";
  const autoOn = (all["ui.autostart"] ?? "0") === "1";
  const osOn = !!status?.openAtLogin;
  return (
    <div className="card set-group">
      <ToggleRow
        label="Keep Apex running when I close the window"
        sub={trayOn?"Use Quit Apex in the tray to exit.":"Closing the window quits Apex and stops reminders."}
        checked={trayOn}
        onChange={(v) => flip("ui.minimizeToTray", v)}
      />
      <ToggleRow
        label="Start Apex with Windows"
        sub={trayOn ? "Starts hidden in the tray" : undefined}
        checked={autoOn}
        onChange={(v) => flip("ui.autostart", v)}
      />

      {status && (
        <div className="startup-status-panel">
          {autoOn && !osOn && (
            <div className="startup-actions">
              <button
                type="button"
                className="ghost small"
                disabled={repairing}
                onClick={() => applyStartupSettings("repaired")}
              >
                {repairing ? "Fixing…" : "Fix starting with Windows"}
              </button>
              {lastAction && (
                <small className="muted">
                  {lastAction === "repaired" ? "Startup entry repaired." : "Startup settings saved."}
                </small>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── ContrastCard ───────────────────────────────────────────────────────
// Toggle a high-contrast amplification mode. Sharpens borders, boosts text,
// saturates category swatches. Stored under `ui.contrast` = "high" | "normal".
function ContrastCard({ all, setAll, save }) {
  const v = all["ui.contrast"] === "high";
  let hidden = [];
  try { hidden = JSON.parse(all["ui.nav.hidden"] || "[]"); } catch { /* keep every page */ }
  async function showNetwork(on) {
    const value = JSON.stringify(on ? hidden.filter((id) => id !== "network") : [...hidden, "network"]);
    setAll({ ...all, "ui.nav.hidden": value });
    await save("ui.nav.hidden", value);
    window.dispatchEvent(new Event("apex:modules-changed"));
  }
  function set(on) {
    const next = on ? "high" : "normal";
    setAll({ ...all, "ui.contrast": next });
    save("ui.contrast", next);
    if (on) document.documentElement.dataset.contrast = "high";
    else delete document.documentElement.dataset.contrast;
  }
  return (
    <div className="card set-group">
      <ToggleRow
        label="High contrast"
        checked={v}
        onChange={set}
      />
      <ToggleRow label="Show Network in the sidebar" checked={!hidden.includes("network")} onChange={showNetwork} />
    </div>
  );
}
