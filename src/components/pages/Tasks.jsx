import {sure} from '../../lib/ask.js';
import {Spot,Tile} from '../ui/Art.jsx';
import {Options} from '../ui/Options.jsx';
import {duration,useSessionLog} from '../../hooks/useSessionLog.js';
import React, { useEffect, useMemo, useState } from "react";
import api from "../../lib/api.js";
import { toggleTaskWithCheer } from "../../lib/celebrate.js";
import {StepsButton,StepList} from '../workspace/StepList.jsx';
import { SegmentedTabs } from "../ui/ProductUI.jsx";
import { daysUntil, niceDate } from "../../lib/date.js";
import useListMotion from '../../hooks/useListMotion.js';
import {editTask,lookOf,useTaskLists} from '../../hooks/useTaskLists.js';
import {ruleLabel} from '../../lib/repeat.mjs';
import {showUndo} from '../../lib/celebrate.js';
import {taskDetail} from '../../lib/quick-bar.mjs';
import BrainDumpModal from "../BrainDumpModal.jsx";
import TaskTransferModal from "../TaskTransferModal.jsx";

// `kind` is the top-level tab: task / habit / interest. Course work goes under
// `category=Academics` with `course_code`; interests used to live on their own
// page and are now filtered here.
const KINDS = [
  { key: "task", label: "Tasks" },
  { key: "habit", label: "Habits" },
  { key: "interest", label: "Interests" },
];

const SORT_OPTIONS = [
  { value: "priority", label: "Priority" },
  { value: "deadline", label: "Deadline" },
  { value: "recent", label: "Recently added" },
  { value: "category", label: "Category" },
];

const GROUP_OPTIONS = [
  { value: "deadline", label: "By date" },
  { value: "category", label: "By category" },
  { value: "priority", label: "By priority" },
  { value: "none", label: "One list" },
];
// Tasks open by date. Habits and interests have none, so they stay one list.
const viewOf = (kind) => {
  const plain = { sortBy: "priority", groupBy: kind === "task" ? "deadline" : "none" };
  try { return { ...plain, ...JSON.parse(localStorage.getItem("adret.tasks.view." + kind)) }; } catch { return plain; }
};
const GROUP_DAY = { Today: 0, Tomorrow: 1 };

export default function Tasks({ embedded = false, go, selectedKind="task" }) {
  const [tasks, setTasks] = useState([]);
  const [kind, setKind] = useState(selectedKind);
  const [completed, setCompleted] = useState(false); // false / true / null(any)
  const [category, setCategory] = useState("");
  const [q, setQ] = useState(()=>selectedKind==='task'?sessionStorage.getItem('adret.plannerSearch')||'':'');
  useEffect(()=>{
    if(selectedKind!=='task')return;
    sessionStorage.removeItem('adret.plannerSearch');
    const find=e=>{setQ(e.detail);setCompleted(false);setCategory('');sessionStorage.removeItem('adret.plannerSearch');};
    window.addEventListener('adret:find-task',find);
    return()=>window.removeEventListener('adret:find-task',find);
  },[selectedKind]);
  const [view, setView] = useState(() => viewOf(selectedKind)), { sortBy, groupBy } = view;
  const look = (patch) => { const next = { ...view, ...patch }; setView(next); localStorage.setItem("adret.tasks.view." + kind, JSON.stringify(next)); };
  useEffect(() => { setView(viewOf(kind)); }, [kind]);
  const [showBrainDump, setShowBrainDump] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [importToast, setImportToast] = useState(null);
  const [quickTitle, setQuickTitle] = useState(""), [read, setRead] = useState(null);
  const [streaks, setStreaks] = useState({});
  const lists = useTaskLists(), listRef = useListMotion(), dragged = React.useRef(null);


  const {data:taskLog}=useSessionLog({withTasks:true});
  async function reload() {
    const filter = { kind };
    if (completed !== null) filter.completed = completed;
    if (category) filter.category = category;
    if (q.trim()) filter.q = q.trim();
    const rows = await api.tasks.list(filter);
    setTasks(rows);
    if (kind === "habit") setStreaks(await api.tasks.habitStreaksFor(rows.map((t) => t.id)).catch(() => ({})));
  }
  // "Lab report friday 1h p1" says its own date, length and priority.
  useEffect(() => {
    if (kind !== "task" || !quickTitle.trim()) { setRead(null); return; }
    let live = true;
    const t = setTimeout(() => api.tasks.read(quickTitle).then((r) => live && setRead(r)).catch(() => {}), 120);
    return () => { live = false; clearTimeout(t); };
  }, [quickTitle, kind]);
  useEffect(() => {
    reload(); /* eslint-disable-next-line */
  }, [kind, completed, category, q]);

  // Import goals from a roadmap-tracker HTML file → tasks tagged "roadmap".
  // Deterministic parse in main (no AI); re-importing skips days already added.
  async function importRoadmap() {
    if (!api.roadmap?.import || !api.settings?.pickFile) return;
    const filePath = await api.settings.pickFile([{ name: "Roadmap (HTML)", extensions: ["html", "htm"] }]);
    if (!filePath) return;
    const r = await api.roadmap.import(filePath);
    if (!r?.ok) { setImportToast({ added: 0, summary: r?.error || "Import failed." }); return; }
    setImportToast({
      added: r.added,
      summary: `${r.skipped ? `${r.skipped} already present · ` : ""}Tagged “roadmap”. Lock folders until they’re done in Settings → Focus lock.`,
    });
    reload();
  }

  // Cmd/Ctrl+Shift+B → open brain dump while on Tasks. (Cmd+Shift+N is
  // already wired globally to quick-capture in App.jsx.)
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setShowBrainDump(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function toggle(id, anchor) {
    const t = tasks.find((x) => x.id === id) || { id, completed: false };
    await toggleTaskWithCheer(t, anchor);
    reload();
  }
  useEffect(() => {
    const onChanged = () => reload();
    window.addEventListener("adret:tasks-changed", onChanged);
    return () => window.removeEventListener("adret:tasks-changed", onChanged);
  });
  async function change(label, id, title, patch) {
    const r = await api.quick.edit({ label, changes: [{ id, title, patch }] });
    if (r.ok) showUndo(label);
    reload();
  }
  const remove = (t) => change(`Deleted “${t.title}”`, t.id, t.title, { delete: true });
  const saveSteps = async (t, steps) => { await api.tasks.update(t.id, { steps }); reload(); };

  async function quickAdd(e) {
    e?.preventDefault?.();
    const typed = quickTitle.trim();
    if (!typed) return;
    const said = kind === "task" ? await api.tasks.read(typed).catch(() => null) : null;
    await api.tasks.create({
      kind,
      title: said?.title || typed,
      description: "",
      deadline: said?.due || null,
      priority: kind === "interest" ? 4 : said?.priority || 3,
      category: category || (said && said.category !== "Personal" ? said.category : kind === "interest" ? "Project" : "Deep work"),
      course_code: null,
      estimated_minutes: kind === "interest" ? null : said?.minutes || 25,
      recurrence_rule: kind === "habit" ? "daily" : null,
      tags: [],
      links: [],
      status: kind === "interest" ? "idea" : "idea",
      progress: 0,
      source: "tasks-quick-add",
    });
    setQuickTitle("");
    setQ("");setCompleted(false);reload();
  }

  // Finished tasks are cleared by age, whatever the list is showing.
  async function clearFinished(days, count) {
    if (!await sure(`Delete ${count} finished ${count === 1 ? "task" : "tasks"}? Time spent stays, points from them go.`)) return;
    await api.tidy.clearTasks({ days });
    reload();
  }

  // Snooze: bump deadline forward by N days. Without a deadline, set one to
  // tomorrow morning.
  async function snooze(t, days = 1) {
    const base = t.deadline ? new Date(t.deadline) : new Date();
    if (!t.deadline) base.setHours(9, 0, 0, 0);
    base.setDate(base.getDate() + days);
    await api.tasks.update(t.id, {
      ...t,
      deadline: base.toISOString(),
      tags: t.tags || [],
      links: t.links || [],
    });
    reload();
  }

  // Bump priority up/down (P1 = urgent, P5 = someday). Wraps inside [1, 5].
  async function bumpPriority(t, delta) {
    const next = Math.max(1, Math.min(5, (t.priority || 3) + delta));
    if (next === t.priority) return;
    await api.tasks.update(t.id, {
      ...t,
      priority: next,
      tags: t.tags || [],
      links: t.links || [],
    });
    reload();
  }

  // Stats: derive from the full open list ignoring search/category filters so
  // the strip remains a stable picture of "what's on my plate".
  const [allOpen, setAllOpen] = useState([]);
  useEffect(() => {
    api.tasks
      .list({ kind, completed: false })
      .then(setAllOpen)
      .catch(() => setAllOpen([]));
  }, [kind, tasks]);

  const stats = useMemo(() => buildStats(allOpen), [allOpen]);

  const activeFilters = [
    completed === false ? "Open" : completed === true ? "Done" : "All",
    category || null,
    q.trim() ? `Search: ${q.trim()}` : null,
    groupBy !== "none" && groupBy !== "deadline"
      ? GROUP_OPTIONS.find((o) => o.value === groupBy)?.label
      : null,
  ].filter(Boolean);

  // Sorted / grouped view of `tasks`
  const sorted = useMemo(() => sortTasks(tasks, sortBy), [tasks, sortBy]);
  const groups = useMemo(() => groupTasks(sorted, groupBy) || [["", sorted]], [sorted, groupBy]);
  const heads = groups.length > 1 || groupBy !== "none" && completed !== true;
  const [drop, setDrop] = useState("");
  async function moveTo(label) {
    setDrop("");
    const t = tasks.find((x) => x.id === dragged.current);
    dragged.current = null;
    if (!t || deadlineBucket(t) === label) return;
    const day = new Date();
    day.setDate(day.getDate() + (GROUP_DAY[label] ?? 0));
    const old = t.deadline && t.deadline.length > 10 ? new Date(t.deadline) : null;
    let deadline = null;
    if (label in GROUP_DAY) {
      deadline = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
      if (old) deadline = new Date(deadline + "T" + String(old.getHours()).padStart(2, "0") + ":" + String(old.getMinutes()).padStart(2, "0")).toISOString();
    }
    await change(label in GROUP_DAY ? `Moved to ${label.toLowerCase()}` : "Date removed", t.id, t.title, { deadline });
  }

  return (
    <>
      {!embedded&&<SegmentedTabs items={KINDS} value={kind} onChange={setKind} label="Kind"/>}
      {importToast && (
        <div className="tasks-import-toast">
          <div>
            <strong>
              {importToast.export ? (
                "Export complete"
              ) : (
                <>
                  Imported {importToast.added} task
                  {importToast.added === 1 ? "" : "s"}
                </>
              )}
            </strong>
            {importToast.summary && (
              <small className="muted">{importToast.summary}</small>
            )}
          </div>
          <button className="ghost xsmall" onClick={() => setImportToast(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="planner-input">
      <form className="task-quick-add" onSubmit={quickAdd}>
        <input
          aria-label={'New '+kind}
          placeholder={'Add '+(kind==='interest'?'an ':'a ')+kind+'…'}
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
        />
        {quickTitle.trim()&&<button className="primary" type="submit">Add</button>}
      </form>
        <button className="ghost" onClick={()=>editTask({defaults:{kind,title:(read?.title||quickTitle).trim(),category:category||undefined,...(read?.due?{deadline:read.due}:{}),...(read?.minutes?{estimated_minutes:read.minutes}:{})}})}>New with details</button>
      </div>
      {read&&taskDetail(read)&&<p className="task-read" role="status"><strong>{read.title}</strong>{taskDetail(read)}</p>}
      <div className="desk-row planner-query" data-bare={!stats.open||undefined}>
        {stats.open>0&&<span className="subtle">{stats.open} open{stats.overdue?' · '+stats.overdue+' overdue':''}{stats.dueToday?' · '+stats.dueToday+' due today':''}</span>}
        {(!!stats.open||q||completed!==false)&&<input type="search" className="spacer" aria-label="Search tasks" placeholder="Search" value={q} onChange={e=>setQ(e.target.value)}/>}
        <Options label={activeFilters.filter(x=>x!=='Open'&&!x.startsWith('Search:')).join(' · ')||'Filters'} title="Task filters" active={!!category||completed!==false||sortBy!=='priority'||groupBy!==(kind==='task'?'deadline':'none')}>
          <label>
            <span>Status</span>
            <select
              value={
                completed === false
                  ? "open"
                  : completed === true
                    ? "done"
                    : "all"
              }
              onChange={(e) => {
                const v = e.target.value;
                setCompleted(v === "open" ? false : v === "done" ? true : null);
              }}
            >
              <option value="open">Open</option>
              <option value="done">Done</option>
              <option value="all">All</option>
            </select>
          </label>
          <label>
            <span>Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {lists.map(({name}) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label>
            <span>Sort</span>
            <select value={sortBy} onChange={(e) => look({ sortBy: e.target.value })}>
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Group</span>
            <select
              value={groupBy}
              onChange={(e) => look({ groupBy: e.target.value })}
            >
              {GROUP_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>

          <button className="ghost small" onClick={()=>{setCompleted(false);setCategory("");look({sortBy:"priority",groupBy:kind==="task"?"deadline":"none"});setQ("");}}>Reset filters</button>
        </Options>
        <Options label="Tools" width={225}>{close=><>
          <button className="ghost small" onClick={()=>{close();editTask({lists:true});}}>Edit lists</button>
          <button className="ghost small" onClick={()=>{close();setShowBrainDump(true);}}>AI inbox</button>
          <button className="ghost small" onClick={()=>{close();setShowTransfer(true);}}>Import / export</button>
          <button className="ghost small" onClick={()=>{close();importRoadmap();}}>Import roadmap</button>
          <ClearFinished onPick={(days,n)=>{close();clearFinished(days,n);}}/>
        </>}</Options>
      </div>
      {tasks.length === 0 ? (
        <div className="planner-blank">{q||category||completed!==false?<Spot name="lens" title={`No matching ${kind}s`} action={<button className="ghost small" onClick={()=>{setQ('');setCategory('');setCompleted(false);}}>Show open {kind}s</button>}/>
          :<Spot name={{habit:'sprout',interest:'telescope'}[kind]||'summit'} title={{habit:'No habits yet',interest:'Curious about something?'}[kind]||'All clear'} action={<button className="ghost small" onClick={()=>setCompleted(true)}>View completed</button>}>
            {{habit:'Add something small to do each day.',interest:'Keep the things you want to look into one day.'}[kind]}</Spot>}</div>
      ) : (
        <div className="card list-motion" ref={listRef}>
          {groups.flatMap(([label, rows]) => [heads && <h3 key={"g:" + label} className="task-group" data-late={label === "Overdue" || undefined} data-drop={drop === label || undefined}
            onDragOver={(e) => { if (groupBy === "deadline" && (label in GROUP_DAY || label === "No deadline")) { e.preventDefault(); setDrop(label); } }}
            onDragLeave={() => setDrop("")} onDrop={(e) => { e.preventDefault(); moveTo(label); }}>{label === "No deadline" ? "No date" : label}<small>{rows.length}</small></h3>, ...rows.map((t) => (
            <TaskRow
              key={t.id}
              t={t}
              go={go}
              under={groupBy === "deadline" ? label : ""} streak={streaks[t.id]}
              onDrag={groupBy === "deadline" ? (on) => { dragged.current = on ? t.id : null; } : null}
              taskSeconds={taskLog?.taskSeconds}
              onToggle={toggle}
              onEdit={(x) => editTask({ id: x.id })} lists={lists} saveSteps={saveSteps}
              onDelete={remove}
              onSnooze={snooze}
              onBumpPriority={bumpPriority}
            />
          ))])}
        </div>
      )}

      <BrainDumpModal
        open={showBrainDump}
        onClose={() => setShowBrainDump(false)}
        onCreated={(info) => {
          setShowBrainDump(false);
          setImportToast(info);
          reload();
          // Auto-dismiss the toast after a bit so the page stays clean.
          setTimeout(() => setImportToast(null), 8000);
        }}
      />
      <TaskTransferModal
        open={showTransfer}
        currentKind={kind}
        onClose={() => setShowTransfer(false)}
        onDone={(info) => {
          setShowTransfer(false);
          setImportToast(info);
          reload();
          setTimeout(() => setImportToast(null), 8000);
        }}
      />
    </>
  );
}

function TaskRow({ t, under, streak, onDrag, lists, saveSteps, taskSeconds, onToggle, onEdit, onDelete, onSnooze, onBumpPriority, go }) {
  const [showSteps, setShowSteps] = useState(false);
  const steps = t.steps || [];
  const isInterest = t.kind === "interest";
  const deadlineInfo = t.deadline
    ? (() => {
        const d = daysUntil(t.deadline);
        const cls =
          d != null && d < 0
            ? "rose"
            : d != null && d <= 1
              ? "rose"
              : d != null && d <= 3
                ? "amber"
                : "gray";
        const txt =
          d != null && d < 0 ? (under === "Overdue" ? new Date(t.deadline).toLocaleDateString([], { day: "numeric", month: "short" }) : `overdue ${Math.abs(d)}d`) : niceDate(t.deadline);
        // Under "Today" only the hour is news.
        if (under === "Today" || under === "Tomorrow") return t.deadline.length > 10 ? { cls: "gray", txt: new Date(t.deadline).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) } : null;
        return { cls, txt };
      })()
    : null;
  const startTimer=()=>{sessionStorage.setItem('adret.focusTask',String(t.id));go?.('focus');};

  return (
    <div data-row={t.id} className={"task-row" + (t.completed ? " done" : "")} draggable={!!onDrag && !t.completed} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; onDrag?.(true); }} onDragEnd={() => onDrag?.(false)}>
      <div className="task-row-check">
        {!isInterest ? (
          <input
            type="checkbox"
            checked={!!t.completed}
            onChange={(e) => onToggle(t.id, e.currentTarget)}
            aria-label={`Toggle ${t.title}`}
          />
        ) : (
          <span className="task-interest-dot" title="Interest" />
        )}
      </div>

      <Tile of={[t.title,t.kind==="habit"?"":t.category]} other={isInterest?"bulb":t.kind==="habit"?"flame":"task"} look={lookOf(t,lists)}/>
      <button type="button" className="task-row-body" title="Edit" onClick={() => onEdit(t)}>
        <div className="task-row-title">{t.title}</div>
        {(t.category ||
          t.course_code ||
          deadlineInfo ||
          taskSeconds?.[t.id] || t.estimated_minutes ||
          (isInterest && t.status) ||
          (isInterest && typeof t.progress === "number" && t.progress > 0) ||
          t.recurrence_rule) && (
          <div className="task-row-meta">
            {isInterest && <span className="pill">{t.status || "idea"}</span>}
            {t.course_code && <span className="pill">{t.course_code}</span>}
            {t.category && <span className="pill gray">{t.category}</span>}
            {deadlineInfo && (
              <span className={"pill " + deadlineInfo.cls}>
                {deadlineInfo.txt}
              </span>
            )}
            {taskSeconds?.[t.id]>0&&<span className="task-meta-text">{duration(taskSeconds[t.id])} spent</span>}
            {t.estimated_minutes ? (
              <span className="task-meta-text">{duration(t.estimated_minutes*60)} planned</span>
            ) : null}
            {isInterest && typeof t.progress === "number" && t.progress > 0 && (
              <span className="task-meta-text">{t.progress}%</span>
            )}
            {t.recurrence_rule && (
              <span className="task-meta-text">
                ↻ {ruleLabel(t.recurrence_rule)}
              </span>
            )}
          </div>
        )}
        {t.description && <div className="task-row-desc">{t.description}</div>}
      </button>
      {streak?.week&&<span className="habit-week" title={streak.current>1?streak.current+' days in a row':''}>{streak.week.map(d=><i key={d.date} data-done={d.done||undefined} title={new Date(d.date+'T12:00:00').toLocaleDateString([],{weekday:'long'})+(d.done?': done':': not done')}/>)}{streak.current>1&&<small>{streak.current} days</small>}</span>}
      {steps.length>0&&<StepsButton steps={steps} open={showSteps} title={t.title} onClick={()=>setShowSteps(!showSteps)}/>}

      <Options dots label={'Options for '+t.title} width={190}>{close=><>
        {!isInterest && !t.completed && <button className="ghost small" onClick={startTimer}>Set timer</button>}
        <button className="ghost small" onClick={()=>{close();onEdit(t);}}>Edit</button>
        {!isInterest && !t.completed && <button className="ghost small" onClick={()=>{close();onSnooze(t,1);}}>Push deadline a day</button>}
        <button className="ghost small" disabled={t.priority<=1} onClick={()=>onBumpPriority(t,-1)}>More urgent · P{t.priority}</button>
        <button className="ghost small" disabled={t.priority>=5} onClick={()=>onBumpPriority(t,+1)}>Less urgent</button>
        <button className="ghost small danger" onClick={()=>{close();onDelete(t);}}>Delete</button>
      </>}</Options>
      {showSteps&&steps.length>0&&<StepList steps={steps} save={next=>saveSteps(t,next)}/>}
    </div>
  );
}

// ─── helpers ───────────────────────────────────────────────────────────

function buildStats(rows) {
  let open = 0,
    overdue = 0,
    dueToday = 0,
    dueWeek = 0,
    untimed = 0;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(todayStart);
  todayEnd.setDate(todayEnd.getDate() + 1);
  const weekEnd = new Date(todayStart);
  weekEnd.setDate(weekEnd.getDate() + 7);
  for (const t of rows || []) {
    if (t.completed) continue;
    open++;
    if (!t.deadline) {
      untimed++;
      continue;
    }
    const d = new Date(t.deadline);
    if (Number.isNaN(+d)) {
      untimed++;
      continue;
    }
    if (d < todayStart) overdue++;
    else if (d < todayEnd) dueToday++;
    else if (d < weekEnd) dueWeek++;
  }
  return { open, overdue, dueToday, dueWeek, untimed };
}

function sortTasks(rows, sortBy) {
  const arr = [...(rows || [])];
  if (sortBy === "priority") {
    // Lower priority number = higher importance. Tiebreak by deadline.
    return arr.sort((a, b) => {
      const pa = a.priority ?? 3,
        pb = b.priority ?? 3;
      if (pa !== pb) return pa - pb;
      return deadlineKey(a) - deadlineKey(b);
    });
  }
  if (sortBy === "deadline") {
    return arr.sort((a, b) => deadlineKey(a) - deadlineKey(b));
  }
  if (sortBy === "category") {
    return arr.sort(
      (a, b) =>
        (a.category || "").localeCompare(b.category || "") ||
        deadlineKey(a) - deadlineKey(b),
    );
  }
  // recent - most-recently-added first; fall back to id order
  return arr.sort((a, b) => (b.id || 0) - (a.id || 0));
}

function deadlineKey(t) {
  if (!t.deadline) return Number.POSITIVE_INFINITY;
  const v = +new Date(t.deadline);
  return Number.isNaN(v) ? Number.POSITIVE_INFINITY : v;
}

function groupTasks(rows, groupBy) {
  if (groupBy === "none") return null;
  const map = new Map();
  for (const t of rows) {
    let key;
    if (groupBy === "category") {
      key = t.category || "Uncategorized";
    } else if (groupBy === "priority") {
      key = `P${t.priority || 3}`;
    } else if (groupBy === "deadline") {
      key = deadlineBucket(t);
    } else {
      key = "All";
    }
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(t);
  }
  // Preserve a sensible order per group type.
  if (groupBy === "deadline") {
    const order = [
      "Overdue",
      "Today",
      "Tomorrow",
      "This week",
      "Later",
      "No deadline",
    ];
    return order.filter((k) => map.has(k)).map((k) => [k, map.get(k)]);
  }
  if (groupBy === "priority") {
    return ["P1", "P2", "P3", "P4", "P5"]
      .filter((k) => map.has(k))
      .map((k) => [k, map.get(k)]);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function deadlineBucket(t) {
  if (!t.deadline) return "No deadline";
  const d = new Date(t.deadline);
  if (Number.isNaN(+d)) return "No deadline";
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setDate(tomorrowStart.getDate() + 1);
  const dayAfter = new Date(tomorrowStart);
  dayAfter.setDate(dayAfter.getDate() + 1);
  const weekEnd = new Date(todayStart);
  weekEnd.setDate(weekEnd.getDate() + 7);
  if (d < todayStart) return "Overdue";
  if (d < tomorrowStart) return "Today";
  if (d < dayAfter) return "Tomorrow";
  if (d < weekEnd) return "This week";
  return "Later";
}

function ClearFinished({onPick}){
  const [n,setN]=useState(null);
  useEffect(()=>{api.tidy.taskCounts().then(setN).catch(()=>{});},[]);
  if(!n?.all)return null;
  return [[30,'Delete done over a month ago',n.month],[7,'Delete done over a week ago',n.week],[0,'Delete all finished',n.all]].filter(([,,count],i,all)=>count>0&&count!==all[i+1]?.[2])
    .map(([days,label,count])=><button type="button" className="ghost small danger" key={days} onClick={()=>onPick(days,count)}>{label} <small>{count}</small></button>);
}
