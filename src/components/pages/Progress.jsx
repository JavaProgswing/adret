import {Spot,Tile} from '../ui/Art.jsx';
import React, { useEffect, useMemo, useState } from "react";
import api from "../../lib/api.js";

// Progress: points for the things that move you forward (tasks, focus,
// journal, notes, LeetCode/Codeforces, peer research), streaks that reward
// showing up, levels and achievements. Everything is derived from data Adret
// already has - see electron/services/points/score.cjs for the rules.

const PARTS = {
  tasks: { name: "Tasks", color: "var(--accent)" },
  focus: { name: "Focus", color: "var(--productive)" },
  journal: { name: "Journal", color: "var(--mobile)" },
  notes: { name: "Notes", color: "var(--rest)" },
  solves: { name: "Practice", color: "var(--leisure)" },
  peers: { name: "Peers", color: "#2dd4bf" },
  streaks: { name: "Streaks", color: "var(--distraction)" },
};
const GOALS = [40, 60, 80, 100, 150, 200];

function fmtDay(iso) {
  return new Date(iso + "T12:00:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}
function relDay(iso, today) {
  if (iso === today) return "Today";
  const y = new Date(today + "T12:00:00");
  y.setDate(y.getDate() - 1);
  const yIso = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
  return iso === yIso ? "Yesterday" : fmtDay(iso);
}

export default function Progress({ go }) {
  const [s, setS] = useState(null);
  const [err, setErr] = useState(""), [all, setAll] = useState(false);

  async function load(force = false) {
    try {
      const r = await api.points?.summary?.({ days: 84, force });
      if (r?.error) setErr(r.error);
      else { setS(r); setErr(""); }
    } catch (e) { setErr(e?.message || "Could not load points."); }
  }
  useEffect(() => {
    load(true);
    const off = api.timer?.onUpdate?.(() => load(true));
    const iv = setInterval(() => load(false), 60_000);
    return () => { off?.(); clearInterval(iv); };
  }, []);

  async function setGoal(g) {
    await api.settings?.set?.("points.dailyGoal", String(g));
    load(true);
  }

  if (err) return <p role="alert">{err} <button className="ghost small" onClick={() => load(true)}>Try again</button></p>;
  if (!s) return <p className="muted" role="status">Counting…</p>;

  const goal = s.goal || 80;
  const weekDelta = s.week - s.lastWeek;
  const earned = s.achievements.filter((a) => a.earned).length;
  const upcoming = s.achievements.filter((a) => !a.earned).slice(0, 3);
  const streaks = [
    { key: "journal", label: "Journal", icon: "pen", todo: "Write a few lines", action: () => go?.("journal") },
    { key: "practice", label: "Practice", icon: "dsa", todo: "Solve one problem", action: () => go?.("practice") },
    { key: "focus", label: "Focus", icon: "timer", todo: "25 minutes on the timer", action: () => go?.("focus") },
    { key: "active", label: "Active days", icon: "sun", todo: `Reach ${s.rules.activeDay} points`, action: () => go?.("today") },
  ];

  return (
    <div className="product-page progress-page milestones">
      <dl className="ms-top">
        <div><Tile kind="sun"/>
          <dt>Today</dt>
          <dd>{s.today.total}<small> of <select aria-label="Daily goal" value={goal} onChange={(e) => setGoal(Number(e.target.value))}>
            {[...new Set([...GOALS, goal])].sort((a, b) => a - b).map((g) => <option key={g} value={g}>{g}</option>)}</select> points</small></dd>
          <progress aria-label="Points today" max={goal} value={Math.min(goal, s.today.total)} />
        </div>
        <div><Tile kind="calendar"/>
          <dt>This week</dt>
          <dd>{s.week}<small> points</small></dd>
          <small>{s.lastWeek ? `${Math.abs(weekDelta)} ${weekDelta >= 0 ? "more" : "fewer"} than last week` : "First week"}</small>
        </div>
        <div><Tile kind="medal"/>
          <dt>Level {s.level.level}</dt>
          <dd>{s.level.next - s.total}<small> points to level {s.level.level + 1}</small></dd>
          <progress aria-label={`Progress to level ${s.level.level + 1}`} max={s.level.span} value={s.level.into} />
        </div>
      </dl>

      <section className="ms-streaks" aria-label="Streaks">{streaks.map((c) => {
        const st = s.streaks[c.key];
        return <button type="button" key={c.key} data-lit={st.current > 0 || undefined} onClick={c.action}>
          <span><Tile kind={st.current ? "flame" : c.icon} quiet={!st.current} /><strong>{c.label}</strong></span>
          <b>{st.current}<small> {st.current === 1 ? "day" : "days"}</small></b>
          <small>{st.doneToday ? "Done today" : c.todo}{st.best > st.current && ` · best ${st.best}`}</small></button>;
      })}</section>

      <Earned items={s.recent} today={s.today.date} goal={goal}>
        <section className="ms-card"><header><h3>{all ? "Achievements" : "Next up"}</h3><button type="button" className="ghost small" onClick={() => setAll(!all)}>{all ? "Show next" : `${earned} of ${s.achievements.length} earned`}</button></header>
          <div className="ms-list" data-all={all || undefined}>{(all ? s.achievements : upcoming).map((a) => <div key={a.id}><Tile kind={a.earned ? "medal" : "lock"} quiet={!a.earned} />
            <span><strong>{a.label}</strong><small>{a.detail}</small></span></div>)}{!all && !upcoming.length && <p className="muted">All of them earned.</p>}</div></section>
        {s.days.some((d) => d.total > 0) && <section className="ms-card"><header><h3>Last 12 weeks</h3><small>{s.days.filter((d) => d.total >= goal).length} days at goal</small></header>
          <PointsCalendar days={s.days} goal={goal} /></section>}
      </Earned>
      <Rules r={s.rules} />
    </div>
  );
}

function PointsCalendar({ days, goal }) {
  // Pad to start on a Monday, columns = weeks.
  const first = new Date(days[0].date + "T12:00:00");
  const pad = (first.getDay() + 6) % 7;
  const cells = [...Array(pad).fill(null), ...days];
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const level = (t) => (t <= 0 ? 0 : t < goal * 0.33 ? 1 : t < goal * 0.66 ? 2 : t < goal ? 3 : 4);
  return (
    <>
      <div className="focus-cal points-cal" role="img" aria-label="Daily points over the last 12 weeks">
        <div className="focus-cal-days">{["M", "", "W", "", "F", "", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
        {weeks.map((col, i) => (
          <div key={i} className="focus-cal-week">
            {[...col, ...Array(7 - col.length).fill(null)].map((c, j) => c
              ? <i key={c.date} className={"lv l" + level(c.total)} title={`${fmtDay(c.date)}: ${c.total} points`} />
              : <i key={"pad" + j} className="lv future" />)}
          </div>
        ))}
      </div>
      <div className="focus-cal-foot">
        <span className="focus-cal-legend" aria-hidden>less <i className="lv l0" /><i className="lv l1" /><i className="lv l2" /><i className="lv l3" /><i className="lv l4" /> goal</span>
      </div>
    </>
  );
}

/** Each day as a bar of what the points came from. The chosen day has a card of its own beside it. */
function Earned({ items, today, goal, children }) {
  const days = useMemo(() => {
    const out = [];
    for (const e of items) {
      if (out.at(-1)?.date !== e.date) out.push({ date: e.date, total: 0, parts: {}, rows: [] });
      const day = out.at(-1), row = day.rows.find((x) => x.label === e.label && x.part === e.part);
      day.total += e.points; day.parts[e.part] = (day.parts[e.part] || 0) + e.points;
      if (row) { row.points += e.points; row.times++; } else day.rows.push({ ...e, times: 1 });
    }
    return out.slice(0, 9);
  }, [items]);
  const [chosen, setChosen] = useState("");
  const day = days.find((d) => d.date === chosen) || days[0];
  const most = Math.max(goal, ...days.map((d) => d.total));
  return <div className="ms-main">
    <section className="ms-card"><header><h3>Points by day</h3>{day && <small>Goal {goal}</small>}</header>
      {!day ? <Spot name="bars" title="No points yet">Finish a task or a timer to earn the first ones.</Spot> : <div className="ms-days-list" role="group" aria-label="Days">{days.map((d) => <button type="button" key={d.date} aria-pressed={d === day} onClick={() => setChosen(d.date)}>
        <span>{relDay(d.date, today)}</span>
        <i>{Object.entries(d.parts).map(([k, n]) => <u key={k} title={`${PARTS[k]?.name}: ${n}`} style={{ width: `${100 * n / most}%`, background: PARTS[k]?.color }} />)}</i>
        <b>{d.total}</b></button>)}</div>}</section>
    {day && <section className="ms-card ms-day" key={day.date}><header><h3>{relDay(day.date, today)}</h3><small>{day.total} points</small></header>
      <ul>{[...day.rows].sort((a, b) => b.points - a.points).map((e) => <li key={e.part + e.label}><i style={{ background: PARTS[e.part]?.color }} title={PARTS[e.part]?.name} />
        <span>{e.label}{e.times > 1 && <small> {e.times} times</small>}</span><b>+{e.points}</b></li>)}</ul></section>}
    {children}
  </div>;
}

function Rules({ r }) {
  const rows = [
    ["Finish a task", `${r.task}`, `+${r.taskUrgent} if urgent · +${r.taskOnTime} if on time`],
    ["Habit tick", `${r.habit}`, ""],
    ["Focus timer", `${r.focusPer10}`, `every 10 min · up to ${r.focusDailyCap} a day`],
    ["Journal entry", `${r.journal}`, `${r.journalMinWords}+ words · +${r.journalLong} at ${r.journalLongWords} words`],
    ["Note created or edited", `${r.note}`, `up to ${r.noteDailyCap} a day`],
    ["Note on someone's topic", `${r.peerNote}`, ""],
    ["Follow-up done", `${r.task + r.followup}`, ""],
    ["Problem solved", `${r.solve}`, `+${r.solveHard} for hard or 1600+`],
    ["Journal or practice streak", `${r.streakStep}`, `each day · up to ${r.streakCap}`],
  ];
  return (
    <section className="ms-card ms-rules"><header><h3>What earns points</h3></header><dl>
      {rows.map(([a, b, c]) => <div key={a}><dd>+{b}</dd><dt>{a}{c && <small>{c}</small>}</dt></div>)}
    </dl></section>
  );
}
