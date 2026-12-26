import {Glyph} from '../ui/Art.jsx';
import {Chevron} from '../ui/Options.jsx';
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
import { applyTheme } from "../../lib/theme.js";
import LensModule from "../LensModule.jsx";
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

// Every setting worth finding, so search can jump straight to it. `find` is the
// on-screen heading text the search scrolls to after switching tab.
const SETTINGS_INDEX = [
  {tab:'accountability',label:'Activity reminders & evening recap',find:'Activity reminders',section:'timing',keys:'recap ai return idle away leisure break overrun browsing reminder automatic night'},
  {tab:'tracking',label:'Automatic reviews',find:'Automatic reviews',keys:'screen vision detection focus task goals auto complete AI Brave alerts breaks idle'},
  {tab:"focus",label:"Weekly goals",find:"Weekly goals",keys:"targets progress weekly"},
  {tab:'general',label:'Sidebar',find:'Show Network',keys:'navigation network sidebar hide'},
  {tab:'accountability',label:'Reminders & focus checks',find:'Reminders',keys:'remind popup nudge work focus snooze accountability'},
  {tab:'accountability',label:'Exams, projects & leisure exceptions',find:'Pause reminders',section:'exceptions',keys:'exceptions exemptions proof exam project leisure recovery vision allow'},
  {tab:'assistant',label:'Local AI model',find:'Local AI model',keys:'ollama model assistant local qwen ai chat speed'},
  {tab:'assistant',label:'Assistant permissions',find:'What the assistant can use',keys:'privacy ai assistant diary journal local cloud notes context recap overview'},
  {tab:'assistant',label:'Journal lock & recovery',find:'Journal lock',keys:'passcode password lock recovery private reset journal'},
  {tab:'assistant',label:'Conversation privacy',find:'Conversation privacy',keys:'delete save chats history privacy'},
  {tab:'schedule',label:'SRM Academia',find:'SRM Academia',keys:'college classes sync sign in batch day order'},
  {tab:'schedule',label:'Import timetable from image',find:'Class schedule',keys:'college classes photo screenshot OCR timetable'},
  { tab: "general", label: "Theme presets", find: "Theme", keys: "appearance mode colour color dark light nord mocha midnight forest rose oled latte sand sky system windows" },
  { tab: "general", label: "Accent colour", find: "Accent", keys: "accent color purple teal" },
  { tab: "general", label: "High contrast", find: "High contrast", keys: "contrast readability oled" },
  { tab: "general", label: "Start with Windows, tray", find: "Keep Apex running", keys: "startup autostart tray minimize close window" },
  { tab: "accountability",section:"alerts", label: "Notifications", find: "Desktop notifications", keys: "notify reminders morning evening digest class deadline project practice alerts" },
  { tab: "focus", label: "Folder lock", find: "Folder lock", keys: "lock games folders unlock roadmap hold" },
  { tab: "focus", label: "Focus overlay (timer pill)", find: "Focus overlay", keys: "overlay hud pill always on top position fullscreen games video hide" },
  { tab: "focus", label: "Planning reminders", find: "Planning reminders", keys: "planner drift nudge auto arm llm" },
  { tab: "focus", label: "Screen recaps", find: "Screen recaps", keys: "recall screen capture check-in recap ai gemini" },
  { tab: "tracking", label: "Activity tracking", find: "Track app use", keys: "tracker foreground apps idle nudge break work target" },
  { tab: "tracking", label: "Bring Apex forward on distractions", find: "Bring Apex forward", keys: "strict guard distraction raise" },
  { tab: "tracking", label: "App categories (productive / distraction)", find: "App categories", keys: "category reclassify productive distraction app rules" },
  { tab: "mobile", label: "Phone pairing & sync", find: "Connected", keys: "phone android pair sync cloud qr" },
  { tab: "integrations", label: "Obsidian daily notes & reviews", find: "Daily notes & reviews", keys: "obsidian vault daily notes weekly review markdown" },
  { tab: "integrations", label: "Answer Lens module", find: "Answer Lens", keys: "overlay mcq questions answers screen phone adb solve tick" },
  { tab: "assistant", label: "Ollama", find: "Ollama", keys: "ai llm model ollama host local auto-start" },
  { tab: "assistant", label: "About you", find: "About you", keys: "profile name college major interests goals tone" },
  { tab: "integrations", label: "Spotify focus music", find: "Spotify", keys: "music playlist spotify" },
  { tab: "integrations", label: "GitHub", find: "GitHub", keys: "github token username repos" },
  { tab: "data", label: "Backup & restore", find: "Backup", keys: "backup restore export import database" },
  { tab: "data", label: "Clear data", find: "Clear", keys: "delete clear reset wipe" },
];

function searchSettings(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SETTINGS_INDEX
    .map((e) => {
      const hay = `${e.label} ${e.keys} ${e.tab}`.toLowerCase();
      const score = words.reduce((n, w) => n + (e.label.toLowerCase().includes(w) ? 3 : hay.includes(w) ? 1 : -100), 0);
      return { e, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.e);
}

// After switching tab, scroll the matching heading into view and flash its card.
function revealSetting(find) {
  const root = document.querySelector(".settings-content");
  if (!root) return;
  const want = find.toLowerCase();
  const el = [...root.querySelectorAll(".card-title, .settings-section-label, summary, h3, strong, .collapse-title, button")]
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
          <FocusOverlayCard />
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

// Reusable toggle row - label + optional sublabel on the left, a proper
// macOS-style switch on the right. Use this for any boolean setting so
// they all read the same.
function ToggleRow({ label, sub, checked, onChange, disabled }) {
  return (
    <label
      className={"settings-toggle-row" + (disabled ? " disabled" : "")}
    >
      <div className="settings-toggle-text">
        <div className="settings-toggle-label">{label}</div>
        {sub && <small className="muted settings-toggle-sub">{sub}</small>}
      </div>
      <span className={"settings-switch" + (checked ? " on" : "")}>
        <input
          type="checkbox"
          checked={!!checked}
          disabled={disabled}
          onChange={(e) => onChange?.(e.target.checked)}
        />
        <span className="settings-switch-track" aria-hidden>
          <span className="settings-switch-thumb" />
        </span>
      </span>
    </label>
  );
}

// Bare switch for card headers (same look as ToggleRow's).
function Switch({ checked, onChange, disabled, label }) {
  return (
    <label className={"settings-switch" + (checked ? " on" : "")} title={label} style={{ cursor: disabled ? "default" : "pointer" }}>
      <input
        type="checkbox"
        checked={!!checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange?.(e.target.checked)}
      />
      <span className="settings-switch-track" aria-hidden>
        <span className="settings-switch-thumb" />
      </span>
    </label>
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
        flash(p?.reason === "goals-complete" ? "Goals reached — folders unlocked." : "Folder lock off.");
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
    setBusy(true);
    try { setStatus(await api.folderLock.arm({})); flash("Lock armed."); }
    finally { setBusy(false); }
  }
  async function disarm() {
    setBusy(true);
    try {
      const r = await api.folderLock.stop();
      setStatus(r);
      if (r && r.ok === false) flash(r.message || "Can't unlock yet.");
      else flash("Lock off.");
    } finally { setBusy(false); }
  }

  const st = status || {};
  const done = st.done || 0, threshold = st.threshold || 0;
  const left = Math.max(0, threshold - done);
  const supported = st.supported !== false;
  const holdLocked = st.armed && st.hold && !st.satisfied;

  return (
    <>

      {!supported && (
        <div className="muted" style={{ marginBottom: 8 }}>
          Folder lock works on Windows only.
        </div>
      )}
      <div className="folderlock-list">
        {(st.folders || []).length === 0 && (
          <small className="muted">Apps in these folders close until enough goals are done.</small>
        )}
        {(st.folders || []).map((f) => (
          <div
            key={f}
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 0" }}
          >
            <code style={{ wordBreak: "break-all" }}>{f}</code>
            <button className="ghost danger" onClick={() => removeFolder(f)} disabled={holdLocked}>Remove</button>
          </div>
        ))}
      </div>
      <div className="desk-row" style={{ margin: "10px 0" }}>
        <button className="ghost small" onClick={addFolder} disabled={busy || holdLocked}>Add folder</button>
        <button className="ghost small" onClick={importRoadmap} disabled={busy}>Import goals from a file</button>
      </div>

      <hr className="soft" />
      <div className="form-row" style={{ maxWidth: 280 }}>
        <label>Unlock after this many goals done</label>
        <input
          type="number" min={1} max={st.total || 28} step={1}
          style={{ width: "100%" }}
          value={threshold}
          onChange={(e) => setStatus({ ...st, threshold: parseInt(e.target.value, 10) || 0 })}
          onBlur={(e) => setThreshold(e.target.value)}
          disabled={holdLocked}
        />
      </div>
      <ToggleRow
        label="Hold mode"
        sub="Can’t turn the lock off until the goals are done."
        checked={!!st.hold}
        onChange={setHold}
        disabled={holdLocked}
      />

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", margin: "10px 0" }}>
        {st.armed ? (
          <button className="danger" onClick={disarm} disabled={busy}>
            {holdLocked ? "Locked until goals are done" : "Turn lock off"}
          </button>
        ) : (
          <button className="primary" onClick={arm} disabled={busy || !supported}>Turn lock on</button>
        )}
        <small className="muted">
          {st.armed
            ? (left ? `${left} more goal${left === 1 ? "" : "s"} to unlock` : "Goals reached, unlocking")
            : ""}
        </small>
      </div>

      {note && (
        <div className="muted" style={{ marginTop: 10, padding: "8px 10px", borderRadius: 8, background: "var(--surface-2, rgba(127,127,127,.08))" }}>
          {note}
        </div>
      )}

    </>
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
        <div className="row" style={{ gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div className="form-row" style={{ margin: 0 }}>
            <label>Anchor date</label>
            <input
              type="date"
              value={all["timetable.anchorDate"] || ""}
              onChange={(e) => setAll({ ...all, "timetable.anchorDate": e.target.value })}
              onBlur={(e) => save("timetable.anchorDate", e.target.value)}
            />
          </div>
          <div className="form-row" style={{ margin: 0 }}>
            <label>Day order on that date</label>
            <select
              value={all["timetable.anchorOrder"] || "1"}
              onChange={(e) => { setAll({ ...all, "timetable.anchorOrder": e.target.value }); save("timetable.anchorOrder", e.target.value); }}
            >
              {[1, 2, 3, 4, 5].map((i) => <option key={i} value={i}>{i}</option>)}
            </select>
          </div>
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
    const interval = setInterval(refresh, 5000);
    return () => clearInterval(interval);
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

  const totalIncluded = items.filter((i) => i.include_in_ai).length;

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row between" style={{ alignItems: "baseline" }}>
        <small className="hint">The assistant uses the ones you include. They stay on this PC.</small>
        <div className="row" style={{ gap: 6 }}>
          {items.length > 0 && <span className="pill">{totalIncluded} of {items.length} included</span>}
          <button className="primary small" onClick={() => setAdding(true)}>
            + Add material
          </button>
        </div>
      </div>


      {groups.length > 0 && (
        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 12 }}>
          {groups.map(([code, list]) => (
            <div key={code} className="course-mat-group">
              <div className="section-label" style={{ marginBottom: 6 }}>
                {code === "-" ? "General" : code}
                {list[0]?.course_name && (
                  <span className="muted" style={{ marginLeft: 6 }}>
                    {list[0].course_name}
                  </span>
                )}
              </div>
              <div className="course-mat-list">
                {list.map((it) => (
                  <div key={it.id} className="course-mat-row">
                    <div className="course-mat-row-body">
                      <div className="course-mat-row-head">
                        <strong>{it.title || it.kind}</strong>
                        <span className="pill gray">{it.kind}</span>
                        <small className="muted">
                          {(it.body_len ?? it.body?.length ?? 0).toLocaleString()} chars
                        </small>
                      </div>
                      <small className="muted" style={{ display: "block" }}>
                        updated {it.updated_at ? new Date(it.updated_at + "Z").toLocaleDateString() : "-"}
                      </small>
                    </div>
                    <div className="course-mat-row-actions">
                      <label className="switch" title={it.include_in_ai ? "Stop sending to AI" : "Include in AI prompts"}>
                        <input
                          type="checkbox"
                          checked={!!it.include_in_ai}
                          onChange={() => toggleAi(it)}
                        />
                        <span>AI</span>
                      </label>
                      <button className="ghost xsmall" onClick={() => setEditing(it)}>Edit</button>
                      <button className="ghost xsmall" onClick={() => remove(it)} title="Delete">✕</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {(adding || editing) && (
        <CourseMaterialEditor
          courses={courses}
          material={editing}
          onClose={() => { setAdding(false); setEditing(null); }}
          onSaved={() => { setAdding(false); setEditing(null); refresh(); }}
        />
      )}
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
                <option value="">- general (no course) -</option>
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
            <span>Body - paste syllabus / notes</span>
            <button
              type="button"
              className="ghost xsmall"
              onClick={pickFile}
              title="Read .txt or .md from disk"
            >
              📄 Import file…
            </button>
          </label>
          <textarea
            rows={14}
            value={form.body}
            placeholder="Paste your syllabus / unit plan / notes here. Plain text only - Apex feeds (a slice of) this into every academic AI prompt."
            onChange={(e) => setForm({ ...form, body: e.target.value })}
          />
          <small className="muted" style={{ marginTop: 4 }}>
            {form.body.length.toLocaleString()} chars · cap is ~6 KB into the
            prompt; longer bodies are sliced.
          </small>
        </div>
        <div className="form-row">
          <label className="row" style={{ gap: 8, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={form.include_in_ai}
              onChange={(e) => setForm({ ...form, include_in_ai: e.target.checked })}
            />
            <span>Include in AI prompts (recommendations, plan, burnout, etc.)</span>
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

// Transparent always-on-top focus HUD: shows the current task timer + today's
// per-task time, hover-expands, corner-anchored (changeable).
function FocusOverlayCard() {
  const [on, setOn] = useState(false);
  const [pos, setPos] = useState("top-right");
  const [presence, setPresence] = useState("focus");
  const [hud,setHud]=useState({style:'standard',tone:'auto',opacity:'100'});
  useEffect(()=>{api.settings.get('ui.timerOverlay').then(v=>{if(v)setHud(JSON.parse(v));}).catch(()=>{});},[]);
  const [problem,report]=useState('');
  async function display(key,value){
    const next={...hud,[key]:value};
    try{await api.settings.set('ui.timerOverlay',JSON.stringify(next));setHud(next);report('');}catch(e){report(e.message);}
  }
  const [hideFull, setHideFull] = useState(true);
  useEffect(() => {
    api.settings?.get?.("overlay.hideFullscreen").then((v) => setHideFull(v !== "0")).catch(() => {});
    api.overlay?.enabled?.().then((v) => setOn(!!v)).catch(() => {});
    api.settings?.get?.("overlay.position").then((v) => { if (v) setPos(v); }).catch(() => {});
    api.settings?.get?.("overlay.presence").then((v) => { if (v) setPresence(v); }).catch(() => {});
  }, []);
  function toggle(v) { setOn(v); api.overlay?.toggle?.(v); }
  function move(p) { setPos(p); api.overlay?.setPosition?.(p); }
  function changePresence(v) { setPresence(v); api.settings?.set?.("overlay.presence", v); }
  function changeHideFull(v) { setHideFull(v); api.settings?.set?.("overlay.hideFullscreen", v ? "1" : "0"); }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row between" style={{ alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div className="card-title" style={{ margin: 0 }}>Focus overlay</div>
        </div>
        <div className="row" style={{ gap: 10, alignItems: "center" }}>
          <select value={presence} onChange={(e) => changePresence(e.target.value)} disabled={!on} title="When it shows">
            <option value="focus">While a timer runs</option>
            <option value="smart">Faint until it matters</option>
            <option value="always">Always visible</option>
          </select>
          <select value={pos} onChange={(e) => move(e.target.value)} disabled={!on} title="Corner">
            <option value="top-right">Top right</option>
            <option value="top-center">Top centre</option>
            <option value="top-left">Top left</option>
            <option value="bottom-right">Bottom right</option>
            <option value="bottom-center">Bottom centre</option>
            <option value="bottom-left">Bottom left</option>
          </select>
          <Switch checked={on} onChange={toggle} label="Focus overlay" />
        </div>
      </div>
      <div className="hud-prefs">
        {[['style','Layout',[['standard','Task and timer'],['compact','Compact'],['clock','Timer only']]],
          ['tone','Colour',[['auto','Match app'],['dark','Dark'],['light','Light']]],
          ['opacity','Opacity',[['100','100%'],['85','85%'],['70','70%'],['55','55%']]]].map(([key,label,opts])=>
           <label key={key}>{label}<select aria-label={'Overlay '+label} value={hud[key]} onChange={e=>display(key,e.target.value)}>
             {opts.map(([v,t])=><option key={v} value={v}>{t}</option>)}
           </select></label>)}
      </div>
      {problem&&<p role="alert">{problem}</p>}
      <label className="row" style={{ gap: 8, alignItems: "center", margin: "10px 0 0", cursor: on ? "pointer" : "default" }}>
        <input type="checkbox" checked={hideFull} disabled={!on} onChange={(e) => changeHideFull(e.target.checked)} />
        <span>Hide over fullscreen apps</span>
      </label>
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

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div style={{ minWidth: 260, flex: 1 }}>
          <div className="card-title" style={{ margin: 0 }}>Daily notes &amp; reviews</div>
          <small className="muted">
            {st?.ready
              ? <>Writing to <b>{vaultLabel}</b>. Today: <code>{st.daily.today}</code></>
              : st?.reason || "Loading…"}
          </small>
        </div>
        <Switch
          checked={!!st?.enabled}
          disabled={!st?.vault}
          onChange={(v) => set({ "obsidian.daily.enabled": v })}
          label="Obsidian daily notes"
        />
      </div>

      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 12, alignItems: "center" }}>
        <small className="muted" style={{ minWidth: 120 }}>Vault: {vaultLabel}</small>
        {st?.detected && (
          <button className="primary small" disabled={!!busy} onClick={() => run("detect", () => api.obsidian.useDetectedVault())}>
            Use “{st.detected.split(/[\\/]/).pop()}”
          </button>
        )}
        <button className="ghost small" disabled={!!busy} onClick={() => run("pick", () => api.obsidian.pickVault())}>
          {st?.vault ? "Change folder…" : "Pick folder…"}
        </button>
      </div>

      {st?.vault && (
        <small className="muted" style={{ display: "block", marginTop: 6 }}>
          From your Obsidian daily-notes settings: folder <code>{st.daily.folder || "/"}</code>, format <code>{st.daily.format}</code>
          {st.daily.template ? <>, template <code>{st.daily.template}</code></> : null}.
        </small>
      )}

      <div style={{ display: "grid", gap: 6, marginTop: 12 }}>
        <label className="row" style={{ gap: 8, alignItems: "center", margin: 0 }}>
          <input type="checkbox" checked={flag("obsidian.daily.logFocus")} onChange={(e) => set({ "obsidian.daily.logFocus": e.target.checked })} />
          <span>Log each finished focus block (one line, with how it ended)</span>
        </label>
        <label className="row" style={{ gap: 8, alignItems: "center", margin: "0 0 0 24px" }}>
          <input type="checkbox" disabled={!flag("obsidian.daily.logFocus")} checked={flag("obsidian.daily.logAllTimers")} onChange={(e) => set({ "obsidian.daily.logAllTimers": e.target.checked })} />
          <span className="muted">Also rest / leisure timers</span>
        </label>
        <label className="row" style={{ gap: 8, alignItems: "center", margin: 0 }}>
          <input type="checkbox" checked={flag("obsidian.daily.autoSummary")} onChange={(e) => set({ "obsidian.daily.autoSummary": e.target.checked })} />
          <span>Day summary when you close the day (and for days the app missed)</span>
        </label>
        <label className="row" style={{ gap: 8, alignItems: "center", margin: 0 }}>
          <input type="checkbox" checked={flag("obsidian.reviews.weeklyReminder")} onChange={(e) => set({ "obsidian.reviews.weeklyReminder": e.target.checked })} />
          <span>Sunday evening: write the weekly review and tell me</span>
        </label>
        <label className="row" style={{ gap: 8, alignItems: "center", margin: 0 }}>
          <input type="checkbox" checked={flag("obsidian.reviews.aiReflection")} onChange={(e) => set({ "obsidian.reviews.aiReflection": e.target.checked })} />
          <span>Local AI reflection in the weekly review <small className="muted">(Ollama · numbers only, never your journal)</small></span>
        </label>
        <label className="row" style={{ gap: 8, alignItems: "center", margin: 0 }}>
          <input type="checkbox" checked={flag("obsidian.daily.aiNextStep")} onChange={(e) => set({ "obsidian.daily.aiNextStep": e.target.checked })} />
          <span>“Tomorrow:” suggestion in the day summary <small className="muted">(Ollama · picks from open tasks)</small></span>
        </label>
      </div>

      <details style={{ marginTop: 10 }}>
        <summary className="muted" style={{ cursor: "pointer" }}>Headings &amp; folders</summary>
        <div style={{ display: "grid", gridTemplateColumns: "max-content minmax(160px, 260px)", gap: "6px 12px", marginTop: 8, alignItems: "center" }}>
          {[
            ["obsidian.daily.captureHeading", "Quick captures"],
            ["obsidian.daily.focusHeading", "Focus blocks"],
            ["obsidian.daily.summaryHeading", "Day summary"],
            ["obsidian.reviews.folder", "Weekly reviews folder"],
          ].map(([key, label]) => (
            <React.Fragment key={key}>
              <small className="muted">{label}</small>
              <input
                value={headings[key] ?? ""}
                onChange={(e) => setHeadings((h) => ({ ...h, [key]: e.target.value }))}
                onBlur={() => saveHeading(key)}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              />
            </React.Fragment>
          ))}
        </div>
      </details>

      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        <button className="ghost small" disabled={!st?.vault || !!busy} onClick={() => run("today", () => api.obsidian.openToday())}>
          Open today's note
        </button>
        <button className="ghost small" disabled={!st?.ready || !!busy} onClick={() => run("summary", () => api.obsidian.writeDaySummary())}>
          {busy === "summary" ? "Writing…" : "Write today's summary"}
        </button>
        <button className="primary small" disabled={!st?.ready || !!busy} onClick={() => run("week", () => api.obsidian.writeWeeklyReview({ open: true }))}>
          {busy === "week" ? "Writing…" : "Weekly review"}
        </button>
      </div>
      <small className="muted" style={{ display: "block", marginTop: 8 }}>
        Your notes are edited in place; generated blocks are replaced, never duplicated. The private journal is never written to the vault.
      </small>
    </div>
  );
}

// Planner agent: enable the always-on loop, pick the LLM route, and opt into
// auto-acting (arming a focus block for you on high-confidence drift).
function PlannerAgentCard() {
  const [dayStrip, setDayStrip] = useState(true);
  useEffect(() => {
    api.settings?.get?.("dashboard.dayPlan.visible").then((v) => setDayStrip(v !== "0")).catch(() => {});
  }, []);
  function toggleDayStrip(v) {
    setDayStrip(v);
    api.settings?.set?.("dashboard.dayPlan.visible", v ? "1" : "0");
    if (v) api.settings?.set?.("dashboard.dayPlan.snoozedOn", "");
  }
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
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row between" style={{ alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div className="card-title" style={{ margin: 0 }}>Suggest a next step when I drift</div>
        </div>
        <Switch checked={on} onChange={toggle} label="Planner agent" />
      </div>
      <div className="row" style={{ gap: 24, alignItems: "center", justifyContent: "flex-start", flexWrap: "wrap", marginTop: 12 }}>
        <label className="row" style={{ gap: 6, alignItems: "center", margin: 0, flexShrink: 0 }}>
          <span className="muted">Model</span>
          <select value={model} onChange={(e) => pickModel(e.target.value)} disabled={!on}>
            <option value="auto">Automatic</option>
            <option value="local">Local only</option>
            <option value="cloud" disabled={!hasCloud}>Gemini</option>
          </select>
        </label>
        <label className="row" style={{ gap: 8, alignItems: "center", margin: 0, cursor: on ? "pointer" : "default", maxWidth: 420 }}>
          <input type="checkbox" checked={autoAct} disabled={!on} onChange={(e) => setAuto(e.target.checked)} style={{ flexShrink: 0 }} />
          <span>Start a focus block for me when I drift far</span>
        </label>
        <label className="row" style={{ gap: 8, alignItems: "center", margin: 0, cursor: "pointer" }}>
          <input type="checkbox" checked={dayStrip} onChange={(e) => toggleDayStrip(e.target.checked)} style={{ flexShrink: 0 }} />
          <span>Show “Your day” on Today</span>
        </label>
      </div>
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

  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <ToggleRow label="Track app use" checked={!!status?.running} disabled={loading||!status} onChange={(on) => on ? start() : stop()} />
        <div className="settings-divider" />
        <div className="grid-2">
          <div className="form-row">
            <label>Break reminder after (minutes)</label>
            <input type="number" min={10} max={240} step={5}
              value={all["activity.nudgeAfterMin"] || 45}
              onChange={(e) => setAll({ ...all, "activity.nudgeAfterMin": e.target.value })}
              onBlur={(e) => save("activity.nudgeAfterMin", e.target.value)} />
          </div>
          <div className="form-row">
            <label>Count as away after (minutes)</label>
            <input type="number" min={1} max={60} step={1}
              value={all["activity.idleThresholdMin"] || 5}
              onChange={(e) => setAll({ ...all, "activity.idleThresholdMin": e.target.value })}
              onBlur={(e) => save("activity.idleThresholdMin", e.target.value)} />
          </div>
          <div className="form-row">
            <label>Distraction warning after (minutes)</label>
            <input type="number" min={2} max={120} step={1}
              value={all["activity.distractionNudgeMin"] || 10}
              onChange={(e) => setAll({ ...all, "activity.distractionNudgeMin": e.target.value })}
              onBlur={(e) => save("activity.distractionNudgeMin", e.target.value)} />
          </div>
          <div className="form-row">
            <label>Weekly work target (hours)</label>
            <input type="number" min={0} max={100} step={1}
              value={all["activity.weeklyTargetHours"] ?? 35}
              onChange={(e) => setAll({ ...all, "activity.weeklyTargetHours": e.target.value })}
              onBlur={(e) => save("activity.weeklyTargetHours", e.target.value)} />
          </div>
          <div className="form-row">
            <label className="row" style={{ gap: 8, alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox"
                checked={all["timer.strictGuard"] === "1"}
                onChange={(e) => {
                  const v = e.target.checked ? "1" : "0";
                  setAll({ ...all, "timer.strictGuard": v });
                  save("timer.strictGuard", v);
                }} />
              <span>Bring Apex forward on distractions during focus</span>
            </label>
          </div>
        </div>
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
      <form
        className="cat-overrides-form"
        onSubmit={(e) => { e.preventDefault(); add(); }}
      >
        <input
          placeholder="App name from recent activity"
          value={form.app}
          onChange={(e) => setForm({ ...form, app: e.target.value })}
        />
        <select
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
        >
          <option value="productive">Productive</option>
          <option value="neutral">Neutral</option>
          <option value="distraction">Distraction</option>
          <option value="leisure">Leisure</option>
          <option value="rest">Rest</option>
          <option value="other">Other</option>
        </select>
        <button className="primary" type="submit">Add</button>
      </form>
      <div className="cat-recent-apps" aria-label="Recent apps">
        {recentApps.length === 0 ? (
          <small className="muted">Recent apps appear here once the tracker records activity.</small>
        ) : (
          recentApps.map((app) => (
            <button
              key={app}
              type="button"
              className={form.app.toLowerCase() === app.toLowerCase() ? "active" : ""}
              onClick={() => setForm((f) => ({ ...f, app }))}
              title={app}
            >
              {prettyAppName(app)}
            </button>
          ))
        )}
      </div>
      {err && <small className="error" style={{ display: "block", marginBottom: 8 }}>{err}</small>}

      {list.length === 0 ? (
        <div className="cat-overrides-empty muted">
          No changes yet.
        </div>
      ) : (
        <ul className="cat-overrides-list">
          {list.map((x) => (
            <li key={x.app} className="cat-overrides-row">
              <div className="cat-overrides-app">
                <span title={x.app}>{prettyAppName(x.app)}</span>
              </div>
              <span className={`pill cat-overrides-pill cat-${x.category}`}>
                {x.category}
              </span>
              <button
                type="button"
                className="ghost xsmall"
                onClick={() => remove(x.app)}
                title="Remove override"
                aria-label={`Remove override for ${x.app}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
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
    <div className="card" style={{ marginBottom: 16 }}>
      <ToggleRow
        label="Sync over Wi-Fi when the server is down"
        sub={s.error || "Not encrypted, so only use it on networks you trust."}
        checked={!!s.enabled}
        disabled={busy === "toggle"}
        onChange={() => run("toggle", () => api.lanHub.setEnabled(!s.enabled))}
      />
      {phones.map((d) => (
        <div className="settings-line" key={d.id}>
          <div className="fill">
            <span>{d.name}</span>
            <small className="muted">Last seen {time(d.last_seen_at)}</small>
          </div>
          <button type="button" className="ghost small" disabled={busy === "unlink:" + d.id} onClick={() => run("unlink:" + d.id, () => api.lanHub.unlink(d.id))}>Unlink</button>
        </div>
      ))}
      {s.running && <div className="settings-line">
        {s.code
          ? <div className="fill"><strong className="pairing-qr-code" style={{ margin: 0 }}>{s.code.code}</strong><small className="muted">Until {new Date(s.code.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></div>
          : <span className="fill">Link a phone by code</span>}
        <button type="button" className="ghost small" disabled={busy === "code"} onClick={() => run("code", api.lanHub.newCode)}>{s.code ? "New code" : "Show code"}</button>
      </div>}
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
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="desk-row">
        <div className="fill">
          <div className="card-title" style={{ margin: 0 }}>{paired ? "Connected" : "Not connected"}</div>
          {status?.lastSyncAt && <small className="muted">Last sync {time(status.lastSyncAt)}</small>}
        </div>
        {paired && <button type="button" className="ghost small" onClick={syncNow} disabled={busy === "sync"}>{busy === "sync" ? "Syncing…" : "Sync now"}</button>}
        {paired
          ? <button type="button" className="primary small" onClick={phoneCode} disabled={busy === "code" || !ready}>Add a phone</button>
          : <button type="button" className="primary small" onClick={pairDesktop} disabled={busy === "pair" || !ready}>{busy === "pair" ? "Connecting…" : "Connect this PC"}</button>}
      </div>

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
        <div className="desk-row" role="alert">
          <span className="fill error">This PC was unlinked from another device, so sync has stopped.</span>
          <button type="button" className="primary small" onClick={pairDesktop} disabled={busy === "pair" || !ready}>Connect again</button>
        </div>
      )}
      {status?.lastError && !tokenDead && <p className="error" role="alert">Last sync failed: {status.lastError}</p>}

      <div className="settings-divider" />
      <ToggleRow label="Sync phone screen time automatically" checked={!!status?.auto} disabled={!paired} onChange={toggleAuto} />

      {paired && devices.map((d) => (
        <div key={d.id} className="settings-line">
          <div className="fill">
            <span>{d.name}{d.id === selfId ? " (this PC)" : ""}</span>
            {d.last_seen_at && <small className="muted">Last seen {time(d.last_seen_at)}</small>}
          </div>
          <button type="button" className="ghost small" onClick={() => unlink(d)} disabled={busy === "unlink:" + d.id}>Unlink</button>
        </div>
      ))}

      <details className="settings-more" open={status && !paired ? true : undefined}>
        <summary>Server</summary>
        <div className="form-row">
          <label>Address</label>
          <input value={apiBase} placeholder="https://apex.example.com" onChange={(e) => setApiBase(e.target.value)} onBlur={() => save("cloud.apiBase", apiBase)} />
        </div>
        <div className="form-row">
          <label>Server password</label>
          <input type="password" value={adminToken} onChange={(e) => setAdminToken(e.target.value)} onBlur={() => save("cloud.adminToken", adminToken)} />
        </div>
        <div className="desk-row">
          {paired && <button type="button" className="ghost small" onClick={pairDesktop} disabled={busy === "pair" || !ready}>Connect again</button>}
          <button type="button" className="ghost small" onClick={openWebApp} disabled={busy === "web" || !apiBase}>Open Apex in a browser</button>
        </div>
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

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-title">My handles</div>
      <HandleRow k="cp.leetcode"   label="LeetCode"   all={all} setAll={setAll} save={save} />
      <HandleRow k="cp.codeforces" label="Codeforces" all={all} setAll={setAll} save={save} />
      <HandleRow k="cp.codechef"   label="CodeChef"   all={all} setAll={setAll} save={save} />
      <div className="row" style={{ marginTop: 8 }}>
        <button className="primary" onClick={refreshSelf} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh stats"}
        </button>
      </div>
      {selfStats?.results && (
        <div style={{ marginTop: 10 }}>
          {Object.entries(selfStats.results).map(([plat, r]) => (
            <div key={plat} className="sub" style={{ marginTop: 6 }}>
              <strong>{({leetcode:"LeetCode",codeforces:"Codeforces",codechef:"CodeChef"})[plat]||plat}</strong>: {r.ok
                ? `@${r.handle} · solved ${r.totalSolved ?? "-"}${r.rating ? ` · rating ${r.rating}` : ""}`
                : <span className="muted">error - {r.error}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function HandleRow({ k, label, all, setAll, save }) {
  return (
    <div className="form-row">
      <label>{label}</label>
      <input
        value={all[k] || ""}
        placeholder={`your ${label} username`}
        onChange={(e) => setAll({ ...all, [k]: e.target.value })}
        onBlur={(e) => save(k, e.target.value)}
      />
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
      <div className="settings-panel">
        <div className="desk-row">
          <h3 className="fill" style={{ margin: 0 }}>Ollama</h3>
          {ok ? <span className="muted">Running</span> : ok === null ? null : <button className="primary small" onClick={startOllama} disabled={starting}>{starting ? "Starting…" : "Start"}</button>}
        </div>
        {startMsg && <p className="error" role="alert">{startMsg}</p>}
        <ToggleRow label="Start with Apex" checked={autoStart} onChange={(on) => { setAll({ ...all, "ollama.autoStart": String(on) }); save("ollama.autoStart", String(on)); }} />
        <div className="settings-line">
          <span className="fill">Model for plans, reviews and recaps</span>
          <select aria-label="Model for plans, reviews and recaps" value={all["ollama.model"] || ""} style={{ width: "auto", maxWidth: 260 }}
            onChange={(e) => { setAll({ ...all, "ollama.model": e.target.value }); save("ollama.model", e.target.value); }}>
            <option value="">Automatic{best ? ` (${best})` : ""}</option>
            {all["ollama.model"] && !models.includes(all["ollama.model"]) && <option value={all["ollama.model"]}>{all["ollama.model"]}</option>}
            {models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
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
            style={{ fontFamily: "var(--font-code)", fontSize: 12, lineHeight: 1.5 }}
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
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-title">GitHub</div>
      <div className="form-row">
        <label>Username</label>
        <input
          type="text"
          value={all["github.username"] || ""}
          placeholder="e.g. ada-lovelace"
          onChange={(e) => setAll({ ...all, "github.username": e.target.value })}
          onBlur={(e) => save("github.username", e.target.value.trim())}
        />
      </div>
      <div className="form-row" style={{ marginTop: 10 }}>
        <label>Access token (optional)</label>
        <input type="password" value={all["github.token"] || ""} placeholder="ghp_…"
          onChange={(e) => setAll({ ...all, "github.token": e.target.value })}
          onBlur={(e) => save("github.token", e.target.value)} />
      </div>
    </div>
  );
}

function DangerZone({ setMsg }) {
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <DangerRow
        label="Clear activity history"
        sub="Deletes recorded sessions and time entries. Tasks, schedule and goals stay."
        confirmWord="clear"
        buttonLabel="Clear activity"
        onConfirm={async () => {
          const r = await api.activity?.clearAll?.();
          if (r?.ok) setMsg("Activity history cleared.");
          else setMsg("Failed: " + (r?.error || "unknown"));
        }}
      />
      <hr className="soft" />
      <DangerRow
        label="Clear schedule"
        sub="Deletes every class, calendar entry and course material."
        confirmWord="clear schedule"
        buttonLabel="Clear schedule"
        onConfirm={async () => {
          const r = await api.schedule?.clearAll?.();
          if (r?.ok) setMsg("Schedule cleared. Re-sync or import to repopulate.");
          else setMsg("Failed: " + (r?.error || "unknown"));
        }}
      />
      <hr className="soft" />
      <DangerRow
        label="Clear activity and schedule"
        sub="Tasks, notes, goals and connections stay."
        confirmWord="DELETE EVERYTHING"
        buttonLabel="Clear both"
        destructive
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

function DangerRow({ label, sub, confirmWord, buttonLabel, onConfirm, destructive }) {
  const [stage, setStage] = useState("idle"); // idle | confirming | running
  const [input, setInput] = useState("");
  const matches = input.trim().toLowerCase() === confirmWord.toLowerCase();
  return (
    <div className="row between" style={{ gap: 12, alignItems: "flex-start", padding: "10px 0" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong>{label}</strong>
        <small className="muted" style={{ display: "block", marginTop: 4 }}>
          {sub}
        </small>
        {stage === "confirming" && (
          <div className="row" style={{ gap: 6, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
            <small className="muted">
              Type <code>{confirmWord}</code> to confirm:
            </small>
            <input
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value)}
              style={{ flex: 1, minWidth: 160, maxWidth: 320, height: 30 }}
              placeholder={confirmWord}
            />
            <button
              type="button"
              className={destructive ? "primary" : "primary"}
              disabled={!matches || stage === "running"}
              onClick={async () => {
                setStage("running");
                try { await onConfirm(); } finally {
                  setStage("idle"); setInput("");
                }
              }}
              style={destructive ? { background: "var(--distraction)", color: "#fff" } : undefined}
            >
              {stage === "running" ? "Clearing…" : "Confirm"}
            </button>
            <button
              type="button"
              className="ghost xsmall"
              onClick={() => { setStage("idle"); setInput(""); }}
            >
              Cancel
            </button>
          </div>
        )}
      </div>
      {stage === "idle" && (
        <button
          type="button"
          className={destructive ? "ghost" : "ghost"}
          onClick={() => setStage("confirming")}
          style={destructive ? { borderColor: "var(--distraction)", color: "var(--distraction)" } : undefined}
        >
          {buttonLabel}
        </button>
      )}
    </div>
  );
}

function BackupTab({ setMsg }) {
  const [dbInfo, setDbInfo] = useState(null);
  useEffect(() => { api.backup.info().then(setDbInfo); }, []);

  async function exportDb() {
    const res = await api.backup.export();
    if (res.ok) { setMsg("Backed up to " + res.path); setTimeout(() => setMsg(null), 3000); }
    else if (!res.canceled) setMsg("Error: " + (res.error || "unknown"));
  }
  async function importDb() {
    const res = await api.backup.import();
    if (res.ok) setMsg("Database replaced - Apex will relaunch.");
    else if (!res.canceled) setMsg("Error: " + (res.error || "unknown"));
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      {dbInfo?.modified && <p className="muted" style={{ marginBottom: 10 }}>Last saved {new Date(dbInfo.modified).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}, {(dbInfo.sizeBytes / 1048576).toFixed(1)} MB</p>}
      <div className="row">
        <button className="primary" onClick={exportDb}>Save a backup</button>
        <button onClick={importDb}>Restore a backup</button>
      </div>
      <small className="hint" style={{ display: "block", marginTop: 8 }}>
        Restoring replaces everything in Apex. Your current data is kept beside it as apex-prev.sqlite.
      </small>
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

  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row between" style={{ alignItems: "baseline" }}>
          <div>
            <div className="card-title" style={{ margin: 0 }}>Spotify</div>
          </div>
          <span
            className={"pill " + (status.connected ? "teal" : "gray")}
            title={status.connected ? "Connected" : "Not connected"}
          >
            {status.connected ? "connected" : "off"}
          </span>
        </div>

        <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          {!status.connected ? (
            <button className="primary" onClick={connect} disabled={busy}>
              {busy ? "Opening…" : "Connect Spotify"}
            </button>
          ) : (
            <>
              <small className="muted">
                Signed in as{" "}
                <strong>{status.user?.displayName || status.user?.id || "-"}</strong>
              </small>
              <button className="ghost" onClick={disconnect}>Disconnect</button>
            </>
          )}
          <button
            type="button"
            className="ghost xsmall"
            onClick={() => setShowCustomId((v) => !v)}
            title="Use your own Spotify Developer client_id"
          >
            {showCustomId ? "Hide" : "Use my own Spotify app"}
          </button>
        </div>

        {showCustomId && (
          <div className="form-row" style={{ marginTop: 10 }}>
            <label>
              Custom client_id <small className="muted">(optional - yours from developer.spotify.com)</small>
            </label>
            <div className="row" style={{ gap: 6 }}>
              <input
                value={customId}
                placeholder="leave blank to use the bundled default"
                onChange={(e) => setCustomId(e.target.value)}
                style={{ flex: 1 }}
              />
              <button className="ghost" onClick={saveClientId}>Save</button>
            </div>
            <small className="hint" style={{ marginTop: 4 }}>
              If using your own, register{" "}
              <code>http://127.0.0.1:8000/callback</code> as a redirect URI.
            </small>
          </div>
        )}

        {status.connected && status.needsReconnectForPlaylistWrite && (
          <div
            className="notice warn"
            style={{ marginTop: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}
          >
            <span style={{ flex: 1, minWidth: 220 }}>
              Spotify is connected, but this token is missing playlist write permission.
              Reconnect once to let Apex create/update Zen focus playlists.
            </span>
            <button className="ghost small" onClick={connect} disabled={busy}>
              Reconnect Spotify
            </button>
          </div>
        )}
      </div>

      {status.connected && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-title">Focus playlist</div>

          {status.focusPlaylistUri ? (
            <div
              className="row"
              style={{
                alignItems: "center",
                gap: 10,
                padding: "8px 10px",
                border: "1px solid var(--border)",
                borderRadius: 8,
                background: "var(--bg-elev)",
              }}
            >
              <span style={{ fontSize: 18 }}>▶</span>
              <strong style={{ flex: 1 }}>{status.focusPlaylistName || "(unnamed)"}</strong>
              <button className="ghost xsmall" onClick={clearPlaylist}>Clear</button>
            </div>
          ) : (
            <small className="muted">No focus playlist set yet.</small>
          )}

          <div className="row" style={{ gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
            <label className="switch" title="Start the focus playlist on productive timer">
              <input
                type="checkbox"
                checked={!!status.autoPlayFocus}
                onChange={toggleAutoPlay}
                disabled={!status.focusPlaylistUri}
              />
              <span>Play when a focus timer starts</span>
            </label>
            <button
              className="ghost xsmall"
              type="button"
              disabled={!status.focusPlaylistUri}
              onClick={async () => {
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
              }}
              title="Try playing the focus playlist right now"
            >
              Play now
            </button>
          </div>

          <small className="hint" style={{ display: "block", marginTop: 8 }}>Needs Spotify Premium and Spotify open on a device.</small>

          <hr className="soft" />

          <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button className="ghost" onClick={loadMine}>My playlists</button>
            <input
              value={search}
              placeholder="Search playlists…"
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && doSearch()}
              style={{ flex: 1, minWidth: 200 }}
            />
            <button className="ghost" onClick={doSearch} disabled={!search.trim()}>
              Search
            </button>
          </div>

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
  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        {status.active ? (
          <div className="desk-row">
            <div className="fill">
              <strong>Recording{status.focusTask ? `: ${status.focusTask}` : ""}</strong>
              <small className="muted" style={{ display: "block" }}>{status.summarizing ? "Writing the recap" : status.focusTask ? "Ends with your focus session" : `${remMin} min left`}</small>
            </div>
            {!status.focusTask && <button onClick={stop} disabled={busy}>Stop and write recap</button>}
          </div>
        ) : (
          <div className="desk-row">
            <label className="fill">Watch the screen and write a recap</label>
            <select aria-label="Recap length" value={windowMin} onChange={(e) => setWindowMin(e.target.value)} style={{ width: "auto" }}>
              {[15, 30, 60, 90, 120].map((n) => <option key={n} value={n}>{n} min</option>)}
            </select>
            <button className="primary small" onClick={start} disabled={busy}>Start</button>
          </div>
        )}
        <div className="settings-divider" />
        <ToggleRow label="Include sound" checked={audio} onChange={toggle("recall.audio", setAudio)} />
        <div className="settings-divider" />
        <ToggleRow label="Show recaps on the phone" checked={sync} onChange={toggle("recall.sync", setSync)} />
        <div className="settings-divider" />
        <div className="settings-line">
          <span className="fill">Written by</span>
          <select aria-label="Recap model" value={modelMode} onChange={(e) => setSel("recall.model", setModelMode)(e.target.value)} style={{ width: "auto" }}>
            <option value="local">This PC only</option>
            <option value="auto">Automatic</option>
            <option value="cloud">Gemini first</option>
          </select>
        </div>
        {modelMode !== "local" && <>
          <small className="muted">Gemini sends screenshots to Google. Google may train on data from free keys.</small>
          <ToggleRow label="Prefer this PC when it can" checked={preferLocal} onChange={toggle("recall.preferLocal", setPreferLocal)} />
          <ToggleRow label="Use Gemini for the next recap" checked={deep} disabled={!hasKey} onChange={setDeep} />
          <div className="settings-line">
            <span className="fill">Gemini model</span>
            <select aria-label="Gemini model" value={geminiModel} onChange={(e) => setSel("recall.geminiModel", setGeminiModel)(e.target.value)} style={{ width: "auto" }}>
              <option value="gemini-2.5-flash-lite">2.5 Flash-Lite</option>
              <option value="gemini-2.5-flash">2.5 Flash</option>
              <option value="gemini-2.0-flash-lite">2.0 Flash-Lite</option>
              <option value="gemini-3.1-flash-lite">3.1 Flash-Lite</option>
              {!["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash-lite", "gemini-3.1-flash-lite"].includes(geminiModel) && <option value={geminiModel}>{geminiModel}</option>}
            </select>
          </div>
          <div className="desk-row">
            <input className="fill" type="password" aria-label="Gemini key" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder={hasKey ? "Gemini key saved" : "Gemini key"} />
            <button className="ghost small" onClick={saveKey} disabled={!keyInput.trim() && !hasKey}>{keyInput.trim() || !hasKey ? "Save" : "Remove key"}</button>
            {hasKey && <button className="ghost small" onClick={testKey}>Check key</button>}
          </div>
          {cloudMsg && <small className="muted" role="status">{cloudMsg}</small>}
        </>}
      </div>

      <details className="card recall-history">
        <summary>
          <span><strong>Past recaps</strong> <span className="muted">{summaries.length}</span></span>
        </summary>
        <div className="recall-history-body">
          {summaries.length > 0 && (
            <div className="row between recall-history-actions">
              <span />
              <button className="ghost small danger" onClick={clearAll}>Clear all</button>
            </div>
          )}
        {summaries.length === 0 ? (
          <small className="muted">No recaps yet.</small>
        ) : (
          summaries.map((s) => (
            <div key={s.id} className="recall-history-row">
              <time>{(s.started_at || "").slice(0, 10)}</time>
              <div>
                <strong>
                  {(s.started_at || "").slice(11, 16)}–{(s.ended_at || "").slice(11, 16)}
                  {s.focus_task ? `, ${s.focus_task}` : ""}
                </strong>
                <small className="muted">{s.summary}</small>
              </div>
              <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                <button
                  className="ghost xsmall"
                  title="Save this recap as a searchable note"
                  onClick={async () => {
                    const title = `Focus: ${s.focus_task || "review"} · ${(s.started_at || "").slice(0, 10)}`;
                    const n = await api.notes?.create?.({
                      title, body: s.summary || "", source: "recall",
                      ref_id: String(s.id), tags: ["focus"],
                    });
                    setMsg(n && n.id ? "Saved recap to Notes." : "Could not save note.");
                  }}
                >Save as note</button>
                <button className="ghost xsmall danger" title="Delete this recap" onClick={() => removeRecap(s.id)}>Remove</button>
              </div>
            </div>
          ))
        )}
        </div>
      </details>
    </>
  );
}

// ─── AppearanceTab ──────────────────────────────────────────────────────
// Theme picker with live preview swatches. Also exposes the legacy density
// + reduced-motion toggles if we add them later.
// Mini mock-up of a page in the preset's colours.
function ThemePreview({ p }) {
  const v = p.preview;
  const pane = (bg, card, text, accent) => (
    <span className="tp-pane" style={{ background: bg }}>
      <span className="tp-side" style={{ background: card }} />
      <span className="tp-card" style={{ background: card }}>
        <i style={{ background: text, width: "62%" }} />
        <i style={{ background: text, width: "40%", opacity: 0.5 }} />
        <b style={{ background: accent }} />
      </span>
    </span>
  );
  return (
    <span className={"theme-preview" + (v.alt ? " split" : "")}>
      {pane(v.bg, v.card, v.text, v.accent)}
      {v.alt && pane(v.alt, "#ffffff", "#111827", "#6c4cf5")}
    </span>
  );
}

function AppearanceTab({ all, setAll, save }) {
  const current = all["ui.themePreset"] || presetFor(null, all["ui.theme"]).id;
  const customAccent = all["ui.customAccent"] || "";

  // Curated accents the user can set on top of any theme.
  const ACCENTS = [
    { name: "honey",      hex: "#e8a23a" },
    { name: "amber",      hex: "#fbbf24" },
    { name: "tangerine",  hex: "#f97316" },
    { name: "rose",       hex: "#ec4899" },
    { name: "violet",     hex: "#8b5cf6" },
    { name: "indigo",     hex: "#6366f1" },
    { name: "sky",        hex: "#3b82f6" },
    { name: "cyan",       hex: "#06b6d4" },
    { name: "emerald",    hex: "#10b981" },
    { name: "lime",       hex: "#84cc16" },
    { name: "ruby",       hex: "#ef4444" },
    { name: "ivory",      hex: "#e6edf3" },
  ];

  async function setTheme(id) {
    const preset = presetFor(id);
    const mode = preset.mode === "auto"
      ? (window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark")
      : preset.mode;
    setAll({ ...all, "ui.themePreset": id, "ui.theme": mode });
    await api.settings.set("ui.theme", mode);
    await save("ui.themePreset", id);
    applyTheme();
  }
  function setAccent(hex) {
    const v = (hex || "").trim();
    setAll({ ...all, "ui.customAccent": v });
    Promise.resolve(save("ui.customAccent", v)).then(() => applyTheme());
  }

  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="desk-row">
          <h3 className="fill">Theme</h3>
          <select aria-label="Theme preset" value={current} style={{width:'auto'}} onChange={e=>setTheme(e.target.value)}>
            {THEME_PRESETS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
        {['dark','light'].map(mode=><div key={mode} className="theme-group">
          <div className="theme-group-label">{mode==='dark'?'Dark':'Light'}</div>
          <div className="theme-grid v2 curated">
            {THEME_PRESETS.filter(p=>(p.featured||['graphite','paper'].includes(p.id))&&p.mode===mode).map(p=><button key={p.id} type="button"
              className={'theme-card v2'+(current===p.id?' active':'')} onClick={()=>setTheme(p.id)} aria-pressed={current===p.id}>
              <ThemePreview p={p}/><span className="theme-card-name">{p.label}</span>
            </button>)}
          </div>
        </div>)}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title">Accent</div>
        <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {ACCENTS.map((a) => (
            <button
              key={a.hex}
              type="button"
              className={"accent-chip" + (customAccent === a.hex ? " active" : "")}
              onClick={() => setAccent(a.hex)}
              title={a.name} aria-label={a.name}
              style={{
                background: a.hex,
                width: 28, height: 28, borderRadius: "50%",
                border: customAccent === a.hex
                  ? "3px solid var(--text)"
                  : "2px solid var(--border)",
                cursor: "pointer",
              }}
            />
          ))}
          <span className="muted" style={{ marginLeft: 8 }}>or</span>
          <input
            type="color"
            value={customAccent || "#e8a23a"}
            onChange={(e) => setAccent(e.target.value)}
            style={{ width: 36, height: 32, padding: 0, border: "1px solid var(--border)", borderRadius: 6, background: "transparent" }}
            title="Pick any colour"
          />
          {customAccent && (
            <button className="ghost xsmall" type="button" onClick={() => setAccent("")}>
              Reset
            </button>
          )}
        </div>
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
    <div className="card system-startup-card" style={{ marginBottom: 16 }}>
      <ToggleRow
        label="Keep Apex running when I close the window"
        sub={trayOn?"Use Quit Apex in the tray to exit.":"Closing the window quits Apex and stops reminders."}
        checked={trayOn}
        onChange={(v) => flip("ui.minimizeToTray", v)}
      />
      <div className="settings-divider" />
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
    <div className="card" style={{ marginBottom: 16 }}>
      <ToggleRow
        label="High contrast"
        checked={v}
        onChange={set}
      />
      <div className="settings-divider" />
      <ToggleRow label="Show Network in the sidebar" checked={!hidden.includes("network")} onChange={showNetwork} />
    </div>
  );
}
