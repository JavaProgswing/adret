import React, { useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api.js";
import { SegmentedTabs } from "./ui/ProductUI.jsx";

// LiveTimer - universal "what am I doing right now" timer.
// Pinned to the top of the Dashboard. When idle, shows a "Start" call-to-
// action. When running, shows a countdown ring, the activity title +
// description, and quick actions (extend, stop, cancel).
//
// Activity is persisted in live_timer (singleton) on the main process. On
// stop/cancel, an activity_sessions row is written with source='timer' so
// the Top-apps strip and category totals reflect it.

const KIND_OPTIONS = [
  { key: "task",        label: "Task",        category: "productive", desc: "Focused work on a real task" },
  { key: "study",       label: "Study",       category: "productive", desc: "Reading, watching lectures, notes" },
  { key: "habit",       label: "Habit",       category: "productive", desc: "A routine you're stacking" },
  { key: "exercise",    label: "Exercise",    category: "rest",       desc: "Workout, run, gym, sport" },
  { key: "outdoor",     label: "Outdoor",     category: "rest",       desc: "Walk, errand, sunlight" },
  { key: "rest",        label: "Rest",        category: "rest",       desc: "Nap, meditation, eyes closed" },
  { key: "sleep",       label: "Sleep",       category: "rest",       desc: "Long sleep" },
  { key: "social",      label: "Social",      category: "leisure",    desc: "Hanging out, calls, meals with people" },
  { key: "leisure",     label: "Leisure",     category: "leisure",    desc: "Music, reading for fun" },
  { key: "gaming",      label: "Gaming",      category: "leisure",    desc: "Video games" },
  { key: "distraction", label: "Distraction", category: "distraction", desc: "Social media, doomscrolling - being honest" },
  { key: "break",       label: "Break",       category: "neutral",    desc: "Short break between work blocks" },
  { key: "transit",     label: "Transit",     category: "neutral",    desc: "Commuting, travel" },
  { key: "other",       label: "Other",       category: "neutral",    desc: "Anything else" },
];


// "What for?" preset chips that show up when the user picks `break` or
// `rest`. Each one prefills title + description + a sensible duration.
// Specific contexts beat a generic "Break" entry in the day's log and
// give the planner / evening-review better signal.
const BREAK_PRESETS = [
  { icon: "🚶", title: "Stretch / walk",  desc: "Stand up, move around, get the blood flowing.", minutes: 5 },
  { icon: "👀", title: "Eyes off-screen", desc: "20-20-20 rule - look 20 ft away for 20 seconds, repeat.", minutes: 5 },
  { icon: "💧", title: "Snack / drink",   desc: "Hydrate, grab a snack.", minutes: 10 },
  { icon: "🌳", title: "Outside",         desc: "Step outside, get sunlight + fresh air.", minutes: 15 },
  { icon: "🚿", title: "Reset (shower)",  desc: "Shower / freshen up to reset focus.", minutes: 20 },
  { icon: "📱", title: "Phone check",     desc: "Triage notifications, then back to work.", minutes: 5 },
  { icon: "🍴", title: "Meal",            desc: "Eat away from the desk.", minutes: 30 },
  { icon: "💬", title: "Social",          desc: "Talk to a friend / family for a few minutes.", minutes: 15 },
  { icon: "🧘", title: "Breathing",       desc: "Box-breathing or short meditation.", minutes: 5 },
  { icon: "😴", title: "Power nap",       desc: "Nap with an alarm - under 30 min so you don't go deep.", minutes: 20 },
  { icon: "🛋️", title: "Just rest",       desc: "Sit, stare, do nothing.", minutes: 10 },
];

export default function LiveTimer({ tasks = [], onChanged, onZen }) {
  const [active, setActive] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [showStart, setShowStart] = useState(false);
  // After a timer auto-stops we keep a "just finished" strip with the
  // logged block + one-click ways to keep going (same task, fresh block)
  // or take a sized break. Extending after the bell is the common case —
  // it shouldn't require re-typing anything.
  const [finished, setFinished] = useState(null);
  // Active leisure segment - runs independently of the live_timer state
  // so the user can be "off the clock" without having to start a fake
  // timer. Polled alongside the regular timer refresh.
  const [leisure, setLeisure] = useState(null);
  const [zen, setZen] = useState(null);
  const [showMore, setShowMore] = useState(false);
  // Away/idle awareness while a timer runs — so a focus block can't quietly
  // claim minutes you spent away from the desk.
  const [away, setAway] = useState(false);
  const [awayMin, setAwayMin] = useState(0);
  const lastIdlePollRef = useRef(0);
  const awayTimerIdRef = useRef(null);
  const tickRef = useRef(null);

  async function refresh() {
    try {
      const [t, l, z] = await Promise.all([
        api.timer.active(),
        api.leisure?.active?.() ?? Promise.resolve(null),
        api.zen?.active?.() ?? Promise.resolve(null),
      ]);
      setActive(t || null);
      setLeisure(l || null);
      setZen(z || null);
      onChanged?.(t || null);
    } catch {
      setActive(null);
    }
  }
  async function startLeisureSegment(label) {
    await api.leisure?.start?.({ label, estimatedMinutes: 15 });
    await refresh();
  }
  async function extendLeisureSegment(mins) {
    await api.leisure?.extend?.(mins);
    await refresh();
  }
  async function stopLeisureSegment() {
    await api.leisure?.stop?.();
    await refresh();
  }
  async function handleEmergencyStop() {
    await api.focus?.emergencyStop?.();
    setZen(null);
    setShowMore(false);
    refresh();
  }

  // Initial load + subscribe to push updates from main.
  useEffect(() => {
    refresh();
    const off = api.timer.onUpdate?.((t) => {
      setActive(t || null);
      onChanged?.(t || null);
    });
    const offZen = api.zen?.onUpdate?.((payload) => {
      setZen(payload?.session || null);
    });
    return () => {
      off?.();
      offZen?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setShowMore(false);
  }, [active?.id]);

  // 1Hz tick to drive the countdown/leisure elapsed time without re-fetching.
  // Snap `now` to the present the instant a timer activates — otherwise the
  // first render uses a `now` frozen from when the tick was last running.
  useEffect(() => {
    if (!active && !leisure) return;
    setNow(Date.now());
    tickRef.current = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tickRef.current);
  }, [active, leisure]);

  // Poll the system idle state while a timer runs; accumulate away minutes
  // per block (reset when a new timer starts). powerMonitor works even when
  // the per-app tracker is off.
  useEffect(() => {
    if (!active) { setAway(false); return; }
    if (awayTimerIdRef.current !== active.id) {
      awayTimerIdRef.current = active.id;
      setAwayMin(0);
    }
    lastIdlePollRef.current = Date.now();
    let cancelled = false;
    const poll = async () => {
      try {
        const s = await api.tracker?.status?.();
        if (cancelled) return;
        const isAway = !!s?.idle;
        const nowMs = Date.now();
        if (isAway) setAwayMin((m) => m + (nowMs - lastIdlePollRef.current) / 60000);
        lastIdlePollRef.current = nowMs;
        setAway(isAway);
      } catch { /* ignore */ }
    };
    poll();
    const id = setInterval(poll, 20_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [active?.id]);

  // Auto-finish when the timer has been at/under 0 for 45s — long enough to
  // hit "+10m keep going" without racing the auto-stop, short enough that an
  // abandoned bell still logs itself.
  const AUTO_STOP_GRACE_MS = 45_000;
  const overdueSince = useRef(null);
  useEffect(() => {
    if (!active) {
      overdueSince.current = null;
      return;
    }
    const remaining = remainingSec(active, now);
    if (remaining > 0) { overdueSince.current = null; return; } // extended past 0 — re-arm
    if (!overdueSince.current) overdueSince.current = Date.now();
    if (Date.now() - overdueSince.current > AUTO_STOP_GRACE_MS) {
      const justFinished = active;
      (async () => {
        await api.timer.stop();
        overdueSince.current = null;
        const elapsed = Math.round(
          (Date.now() - new Date(justFinished.started_at).getTime()) / 60000,
        );
        const wasProductive =
          justFinished.category === "productive" ||
          ["task", "study", "habit"].includes(justFinished.kind);
        // Longer focus → longer break (rough rule of thumb).
        const breakMinutes = wasProductive && elapsed >= 25
          ? (elapsed >= 90 ? 15 : elapsed >= 50 ? 10 : 5)
          : null;
        setFinished({ row: justFinished, elapsed, breakMinutes });
        refresh();
      })();
    }
  }, [active, now]);

  // One click: fresh block on the same activity. Used from the finished
  // strip; mirrors everything except duration.
  async function goAgain(row, minutes = 25) {
    await api.timer.start({
      kind: row.kind,
      category: row.category,
      title: row.title,
      description: row.description || null,
      planned_minutes: minutes,
      task_id: row.task_id || null,
    });
    setFinished(null);
    refresh();
  }

  if (!active) {
    return (
      <>
        {finished && (
          <div className="break-suggest">
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>
                ✓ {finished.elapsed}m of “{finished.row.title}” logged
              </strong>
              <small className="muted" style={{ display: "block", marginTop: 2 }}>
                {finished.breakMinutes
                  ? `Keep the streak going, or take a ${finished.breakMinutes}-min break first.`
                  : "Back at it, or done for now?"}
              </small>
            </div>
            <div className="row" style={{ gap: 6, flexShrink: 0 }}>
              <button
                className="primary small"
                onClick={() => goAgain(finished.row, 25)}
                title="New 25-min block on the same activity"
              >
                ▶ Go again · 25m
              </button>
              <button
                className="ghost small"
                onClick={() => goAgain(finished.row, 10)}
                title="Short 10-min wrap-up block"
              >
                +10m
              </button>
              {finished.breakMinutes && (
                <button
                  className="ghost small"
                  onClick={async () => {
                    await api.timer.start({
                      kind: "break",
                      category: "neutral",
                      title: "Stretch / walk",
                      description:
                        "Stand up, move around. Auto-suggested after " +
                        `${finished.elapsed}m of focus.`,
                      planned_minutes: finished.breakMinutes,
                    });
                    setFinished(null);
                    refresh();
                  }}
                  title="Quick break"
                >
                  Break {finished.breakMinutes}m
                </button>
              )}
              <button
                className="ghost xsmall"
                onClick={() => setFinished(null)}
                title="Dismiss"
                aria-label="Dismiss"
              >
                ✕
              </button>
            </div>
          </div>
        )}
        {/* Leisure mode - a parallel "I'm on a break" state. Lives next
            to the work-timer slot so the dashboard always reflects what
            the user is actually doing. */}
        {leisure ? (
          <LeisureStrip
            seg={leisure}
            now={now}
            onExtend={extendLeisureSegment}
            onStop={stopLeisureSegment}
          />
        ) : (
          <FocusLauncher
            tasks={tasks}
            onStarted={refresh}
            onZen={onZen}
            onLeisure={() => startLeisureSegment("On a break")}
            onMore={() => setShowStart(true)}
          />
        )}
        {showStart && (
          <StartTimerModal
            tasks={tasks}
            onClose={() => setShowStart(false)}
            onStarted={() => {
              setShowStart(false);
              refresh();
            }}
          />
        )}
      </>
    );
  }

  const remaining = remainingSec(active, now);
  const total = (active.planned_minutes + (active.extended_minutes || 0)) * 60;
  const elapsed = Math.max(0, total - remaining);
  const pct = total > 0 ? Math.min(100, (elapsed / total) * 100) : 0;
  const isLow = remaining > 0 && remaining <= 120;
  const isOver = remaining <= 0;
  const cat = active.category || "neutral";
  const lockedByZen = zen?.mode === "locked" && remaining > 0;

  return (
    <div className={`live-timer running cat-${cat}` + (isLow ? " low" : "") + (isOver ? " over" : "")}>
      <Ring pct={pct} cat={cat} />
      <div className="live-timer-body">
        <div className="live-timer-head">
          <span className={`pill cat-${cat}-pill`}>
            {prettyKind(active.kind)}
          </span>
          <strong className="live-timer-title" title={active.title}>
            {active.title}
          </strong>
        </div>
        {active.description && (
          <div className="live-timer-desc" title={active.description}>
            {active.description}
          </div>
        )}
        <div className="live-timer-meta muted">
          {fmt(elapsed)} elapsed
          {active.extended_minutes ? (
            <> · +{active.extended_minutes}m extended</>
          ) : null}
          {awayMin >= 1 ? (
            <> · <span className="timer-away-stat">{Math.round(awayMin)}m away</span></>
          ) : null}
          {lockedByZen ? <> · locked by Zen</> : null}
        </div>
        {away && (
          <div className="timer-away-now">⏸ You're away — this time isn't focus.</div>
        )}
      </div>
      <div className="live-timer-clock">
        <div className={"live-timer-time" + (isOver ? " over" : isLow ? " low" : "")}>
          {isOver ? "Time's up" : fmt(remaining)}
        </div>
        {isOver && (
          <small className="muted live-timer-autostop">Ready to log, extend, or stop.</small>
        )}
        <div className="live-timer-actions">
          {!zen && onZen && !isOver && (
            <button
              className="ghost xsmall"
              onClick={onZen}
              title="Protect this timer from distracting apps"
            >
              Add shield
            </button>
          )}
          {isOver ? (
            // Past zero the common move is "keep going" — make it the loud one.
            <button
              className="primary small"
              onClick={async () => {
                await api.timer.extend(10);
                refresh();
              }}
              title="Add 10 minutes and keep this block running"
            >
              +10m keep going
            </button>
          ) : (
            <>
              <button
                className="ghost xsmall"
                onClick={async () => {
                  await api.timer.extend(5);
                  refresh();
                }}
                title="Extend by 5 minutes"
              >
                +5
              </button>
              <button
                className="ghost xsmall"
                onClick={async () => {
                  await api.timer.extend(15);
                  refresh();
                }}
                title="Extend by 15 minutes"
              >
                +15
              </button>
            </>
          )}
          <button
            className="primary small"
            onClick={async () => {
              const result = await api.timer.stop();
              if (result?.locked) {
                setZen(result.session || zen);
                return;
              }
              refresh();
            }}
            title={lockedByZen ? "Locked focus ends when the timer reaches zero" : "Stop and log this timer"}
            disabled={lockedByZen}
          >
            {lockedByZen ? "Locked" : "■ Stop"}
          </button>
          <button
            className="ghost xsmall"
            onClick={async () => {
              if (lockedByZen) return;
              if (
                elapsed >= 60 &&
                !confirm("Cancel this timer? Less than a minute will be discarded; >1m logs as cancelled.")
              ) {
                return;
              }
              const result = await api.timer.cancel();
              if (result?.locked) {
                setZen(result.session || zen);
                return;
              }
              refresh();
            }}
            title={lockedByZen ? "Locked focus cannot be cancelled early" : "Cancel - discard if <1m, else log as cancelled"}
            disabled={lockedByZen}
          >
            ✕
          </button>
          <button
            className={"ghost xsmall live-timer-more" + (showMore ? " active" : "")}
            onClick={() => setShowMore((v) => !v)}
            title="Show extra timer controls"
            aria-expanded={showMore}
          >
            More
          </button>
        </div>
        {showMore && (
          <div className="live-timer-more-menu" role="group" aria-label="Expanded timer controls">
            <button
              type="button"
              className="live-timer-emergency-button"
              onDoubleClick={handleEmergencyStop}
              title="Double-click to force-end focus everywhere"
            >
              Emergency stop
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
// Idle state of the Today bar: one sliding choice - Focus, Shield or Break -
// with that mode's few options inline and a single start button. The full
// timer dialog (every kind, description, custom length) is behind "More".
const LAUNCH_MODES = [
  { key: "focus", label: "Focus", icon: "◉", detail: "Timed focus block, optionally on a task" },
  { key: "shield", label: "Shield", icon: "⛨", detail: "Block distracting apps while you focus" },
  { key: "break", label: "Break", icon: "☕", detail: "Log a break so it doesn't count as drift" },
];
const FOCUS_LENGTHS = [25, 50, 90];
const BREAK_QUICK = [
  { title: "Stretch / walk", minutes: 5, icon: "🚶" },
  { title: "Snack / drink", minutes: 10, icon: "💧" },
  { title: "Outside", minutes: 15, icon: "🌳" },
  { title: "Meal", minutes: 30, icon: "🍴" },
];

function FocusLauncher({ tasks, onStarted, onZen, onLeisure, onMore }) {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem("apex.launcher.mode") || "focus"; } catch { return "focus"; }
  });
  const [what, setWhat] = useState("");
  const [minutes, setMinutes] = useState(() => {
    try { return +localStorage.getItem("apex.launcher.minutes") || 25; } catch { return 25; }
  });
  const [busy, setBusy] = useState(false);
  // Which way the options should slide in (+1 = from the right).
  const [dir, setDir] = useState(0);
  const openTasks = (tasks || []).filter((t) => !t.completed);

  function pickMode(m) {
    const from = LAUNCH_MODES.findIndex((x) => x.key === mode);
    const to = LAUNCH_MODES.findIndex((x) => x.key === m);
    setDir(to > from ? 1 : to < from ? -1 : 0);
    setMode(m);
    try { localStorage.setItem("apex.launcher.mode", m); } catch { /* private window */ }
  }
  function pickMinutes(m) {
    setMinutes(m);
    try { localStorage.setItem("apex.launcher.minutes", String(m)); } catch { /* private window */ }
  }

  const linked = openTasks.find((t) => t.title.toLowerCase() === what.trim().toLowerCase());

  async function startFocus() {
    setBusy(true);
    try {
      await api.timer.start({
        kind: "task",
        category: "productive",
        title: what.trim() || "Focus block",
        planned_minutes: minutes,
        task_id: linked?.id ?? null,
      });
      setWhat("");
      onStarted();
    } finally { setBusy(false); }
  }
  async function startBreak(b) {
    setBusy(true);
    try {
      await api.timer.start({ kind: "break", category: "neutral", title: b.title, planned_minutes: b.minutes });
      onStarted();
    } finally { setBusy(false); }
  }

  return (
    <div className={"live-timer idle-slim focus-launcher v2 mode-" + mode}>
      <SegmentedTabs items={LAUNCH_MODES} value={mode} onChange={pickMode} label="What now" className="launcher-modes" />

      <div className="launcher-body" key={mode} data-dir={dir}>
        {mode === "focus" && (
          <>
            <input
              className="launcher-input"
              list="launcher-tasks"
              value={what}
              placeholder={openTasks[0] ? `What are you working on? e.g. ${openTasks[0].title}` : "What are you working on?"}
              onChange={(e) => {
                setWhat(e.target.value);
                const t = openTasks.find((x) => x.title.toLowerCase() === e.target.value.trim().toLowerCase());
                if (t?.estimated_minutes) pickMinutes(Math.min(180, t.estimated_minutes));
              }}
              onKeyDown={(e) => e.key === "Enter" && !busy && startFocus()}
              aria-label="What are you working on"
            />
            <datalist id="launcher-tasks">
              {openTasks.slice(0, 40).map((t) => <option key={t.id} value={t.title} />)}
            </datalist>
            <div className="launcher-chips" role="group" aria-label="Length">
              {FOCUS_LENGTHS.map((m) => (
                <button key={m} type="button" className={"chip" + (minutes === m ? " active" : "")} onClick={() => pickMinutes(m)}>{m}m</button>
              ))}
              {!FOCUS_LENGTHS.includes(minutes) && <button type="button" className="chip active">{minutes}m</button>}
            </div>
            <button className="primary small launcher-go" onClick={startFocus} disabled={busy}>
              ▶ Start{linked ? " task" : ""}
            </button>
          </>
        )}

        {mode === "shield" && (
          <>
            <span className="launcher-hint">Choose apps to block or allow, then focus without them.</span>
            <button className="primary small launcher-go" onClick={onZen}>Set up shield</button>
          </>
        )}

        {mode === "break" && (
          <>
            <div className="launcher-chips" role="group" aria-label="Break">
              {BREAK_QUICK.map((b) => (
                <button key={b.title} type="button" className="chip" onClick={() => startBreak(b)} disabled={busy} title={`${b.title}, ${b.minutes} min`}>
                  <span aria-hidden>{b.icon}</span> {b.minutes}m
                </button>
              ))}
            </div>
            <button className="ghost small launcher-go" onClick={onLeisure} disabled={busy} title="Open-ended: stop it when you're back">
              Open-ended break
            </button>
          </>
        )}

        <button className="ghost small dayplan-icon" onClick={onMore} title="More options" aria-label="More timer options">⋯</button>
      </div>
    </div>
  );
}

// Full "Start a timer" dialog (the ⋯ on the Today bar). Kinds are grouped
// under one sliding choice; the title field doubles as the task picker.
const KIND_GROUPS = [
  { key: "work", label: "Work", kinds: ["task", "study", "habit"] },
  { key: "rest", label: "Rest", kinds: ["break", "rest", "exercise", "outdoor", "sleep"] },
  { key: "fun", label: "Fun", kinds: ["leisure", "social", "gaming", "distraction"] },
  { key: "other", label: "Other", kinds: ["transit", "other"] },
];
const MODAL_DURATIONS = [15, 25, 45, 60, 90];

function groupOf(kind) {
  return (KIND_GROUPS.find((g) => g.kinds.includes(kind)) || KIND_GROUPS[0]).key;
}

function StartTimerModal({ tasks, onClose, onStarted }) {
  const [kind, setKind] = useState(() => {
    try { return localStorage.getItem("apex.timer.kind") || "task"; } catch { return "task"; }
  });
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [minutes, setMinutes] = useState(25);
  const [busy, setBusy] = useState(false);
  const titleRef = useRef(null);

  const group = groupOf(kind);
  const kindMeta = KIND_OPTIONS.find((k) => k.key === kind) || KIND_OPTIONS[0];
  const openTasks = (tasks || []).filter((t) => !t.completed);
  const linked = group === "work" ? openTasks.find((t) => t.title.toLowerCase() === title.trim().toLowerCase()) : null;
  const endsAt = new Date(Date.now() + (minutes || 0) * 60000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  useEffect(() => {
    titleRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function pickKind(k) {
    setKind(k);
    try { localStorage.setItem("apex.timer.kind", k); } catch { /* private window */ }
  }
  function pickGroup(g) {
    const first = KIND_GROUPS.find((x) => x.key === g).kinds[0];
    pickKind(first);
    if (g === "rest" && minutes > 15) setMinutes(10);
  }
  function onTitle(v) {
    setTitle(v);
    const t = openTasks.find((x) => x.title.toLowerCase() === v.trim().toLowerCase());
    if (t?.estimated_minutes) setMinutes(Math.min(600, t.estimated_minutes));
  }

  async function start() {
    if (!minutes || busy) return;
    setBusy(true);
    try {
      await api.timer.start({
        kind,
        category: kindMeta.category,
        title: title.trim() || (group === "work" ? "Focus block" : prettyKind(kind)),
        description: description.trim() || null,
        planned_minutes: Math.max(1, Math.round(+minutes)),
        task_id: linked?.id ?? null,
      });
      onStarted();
    } finally { setBusy(false); }
  }

  const groupKinds = KIND_GROUPS.find((g) => g.key === group).kinds;

  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal timer-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="start-timer-title"
        onSubmit={(e) => { e.preventDefault(); start(); }}
      >
        <header className="timer-modal-head">
          <h3 id="start-timer-title">Start a timer</h3>
          <button type="button" className="ghost small dayplan-icon" onClick={onClose} aria-label="Close">✕</button>
        </header>

        <SegmentedTabs
          items={KIND_GROUPS.map((g) => ({ key: g.key, label: g.label }))}
          value={group}
          onChange={pickGroup}
          label="Kind of activity"
          className={"timer-groups group-" + group}
        />
        {groupKinds.length > 1 && (
          <div className="timer-kinds" role="group" aria-label="Activity">
            {groupKinds.map((k) => {
              const meta = KIND_OPTIONS.find((o) => o.key === k);
              return (
                <button key={k} type="button" className={"chip" + (kind === k ? " active" : "")} onClick={() => pickKind(k)} title={meta?.desc}>
                  {meta?.label || k}
                </button>
              );
            })}
          </div>
        )}

        <label className="timer-field">
          <span>What are you doing?</span>
          <input
            ref={titleRef}
            list={group === "work" ? "timer-modal-tasks" : undefined}
            value={title}
            onChange={(e) => onTitle(e.target.value)}
            placeholder={group === "work" ? (openTasks[0] ? `e.g. ${openTasks[0].title}` : "e.g. LeetCode #14") : prettyKind(kind)}
          />
          {group === "work" && (
            <datalist id="timer-modal-tasks">
              {openTasks.slice(0, 60).map((t) => <option key={t.id} value={t.title} />)}
            </datalist>
          )}
          {linked && <small className="timer-linked">Linked to task · P{linked.priority}</small>}
        </label>

        {group === "rest" && (
          <div className="timer-presets" role="group" aria-label="Quick breaks">
            {BREAK_PRESETS.slice(0, 8).map((b) => (
              <button
                key={b.title}
                type="button"
                className={"timer-preset" + (title === b.title ? " active" : "")}
                onClick={() => { setTitle(b.title); setDescription(b.desc); setMinutes(b.minutes); }}
                title={b.desc}
              >
                <span aria-hidden>{b.icon}</span>
                <span>{b.title}</span>
                <small>{b.minutes}m</small>
              </button>
            ))}
          </div>
        )}

        <div className="timer-duration">
          <div className="timer-stepper">
            <button type="button" className="ghost small dayplan-icon" onClick={() => setMinutes((m) => Math.max(5, (+m || 0) - 5))} aria-label="5 minutes less">−</button>
            <input
              type="number"
              min={1}
              max={600}
              value={minutes}
              onChange={(e) => setMinutes(Math.min(600, Math.max(0, +e.target.value || 0)))}
              aria-label="Minutes"
            />
            <span className="timer-unit">min</span>
            <button type="button" className="ghost small dayplan-icon" onClick={() => setMinutes((m) => Math.min(600, (+m || 0) + 5))} aria-label="5 minutes more">+</button>
          </div>
          <div className="timer-chips">
            {MODAL_DURATIONS.map((d) => (
              <button key={d} type="button" className={"chip" + (+minutes === d ? " active" : "")} onClick={() => setMinutes(d)}>{d}</button>
            ))}
          </div>
        </div>

        {showNote ? (
          <textarea
            className="timer-note"
            rows={2}
            value={description}
            placeholder="Context - with friends, chapter 4, on the balcony…"
            onChange={(e) => setDescription(e.target.value)}
          />
        ) : (
          <button type="button" className="link-button timer-add-note" onClick={() => setShowNote(true)}>+ Add a note</button>
        )}

        <footer className="timer-modal-foot">
          <span className="muted">{minutes ? `Ends at ${endsAt}` : "Set a length"}</span>
          <button type="button" className="ghost small" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary small" disabled={!minutes || busy}>▶ Start {minutes ? `${minutes}m` : ""}</button>
        </footer>
      </form>
    </div>
  );
}
function Ring({ pct, cat }) {
  const r = 28;
  const c = 2 * Math.PI * r;
  const dash = (pct / 100) * c;
  return (
    <svg className={`live-timer-ring cat-${cat}`} viewBox="0 0 64 64" width={64} height={64}>
      <circle cx="32" cy="32" r={r} className="ring-track" />
      <circle
        cx="32"
        cy="32"
        r={r}
        className="ring-progress"
        strokeDasharray={`${dash} ${c}`}
        transform="rotate(-90 32 32)"
      />
    </svg>
  );
}

// ─── helpers ────────────────────────────────────────────────────────────
function remainingSec(active, now) {
  if (!active) return 0;
  const start = new Date(active.started_at).getTime();
  const total =
    ((active.planned_minutes || 0) + (active.extended_minutes || 0)) * 60;
  // Clamp elapsed to >= 0. While no timer runs the 1Hz tick is paused, so
  // `now` is stale; the first frame after start would otherwise compute a
  // negative elapsed and flash an inflated time (e.g. 45:00) before settling
  // on the real countdown.
  const elapsed = Math.max(0, Math.floor((now - start) / 1000));
  return total - elapsed;
}
function fmt(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return `${h}h ${String(mm).padStart(2, "0")}m`;
  }
  return `${m}:${String(r).padStart(2, "0")}`;
}
function prettyKind(k) {
  const o = KIND_OPTIONS.find((x) => x.key === k);
  return o?.label || k || "Activity";
}

// Compact strip shown while the user is in "leisure mode". Replaces the
// "Ready to focus?" line. Shows how long the break has been running and
// gives quick +5/+10/+15 extend buttons. Stop fires `leisure:stop` which
// closes the open segment.
function LeisureStrip({ seg, now, onExtend, onStop }) {
  const start = seg?.started_at
    ? new Date((seg.started_at.length === 19 ? seg.started_at + "Z" : seg.started_at))
    : new Date();
  const elapsedSec = Math.max(0, Math.floor((now - start.getTime()) / 1000));
  const elapsedMin = Math.floor(elapsedSec / 60);
  const estimated = seg?.estimated_minutes || null;
  const overdue = estimated && elapsedMin > estimated;
  return (
    <div className={"live-timer leisure-strip" + (overdue ? " overdue" : "")}>
      <div className="leisure-strip-left">
        <div className="leisure-strip-title">
          <span className="leisure-pulse" aria-hidden />
          {seg.label || "On a break"}
        </div>
        <small className="muted">
          {fmt(elapsedSec)}
          {estimated ? ` / ~${estimated}m est` : ""}
          {overdue ? " · over" : ""}
        </small>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <button className="ghost xsmall" onClick={() => onExtend(5)} title="Extend by 5 min">+5</button>
        <button className="ghost xsmall" onClick={() => onExtend(10)} title="Extend by 10 min">+10</button>
        <button className="ghost xsmall" onClick={() => onExtend(15)} title="Extend by 15 min">+15</button>
        <button className="primary small" onClick={onStop} title="Back to work">
          Resume work
        </button>
      </div>
    </div>
  );
}
