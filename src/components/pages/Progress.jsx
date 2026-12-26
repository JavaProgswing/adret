import {Tile} from '../ui/Art.jsx';
import React, { useEffect, useMemo, useState } from "react";
import api from "../../lib/api.js";
import Fold from "../ui/Fold.jsx";

// Progress: points for the things that move you forward (tasks, focus,
// journal, notes, LeetCode/Codeforces, peer research), streaks that reward
// showing up, levels and achievements. Everything is derived from data Apex
// already has - see electron/services/points/score.cjs for the rules.

const PART_COLOR = {
  tasks: "var(--accent)",
  focus: "var(--productive)",
  journal: "var(--mobile)",
  notes: "var(--rest)",
  solves: "var(--leisure)",
  peers: "#2dd4bf",
  streaks: "var(--distraction)",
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
  const [err, setErr] = useState("");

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
          <dd>{s.today.total}<small> of {goal} points</small></dd>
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

      <section className="work-list" aria-label="Streaks">
        <header><h2>Streaks</h2></header>
        {streaks.map((c) => {
          const st = s.streaks[c.key];
          return <article key={c.key} className="work-row"><Tile kind={st.current ? "flame" : c.icon} quiet={!st.current} />
            <button type="button" className="row-open" onClick={c.action}>
              <strong>{c.label}</strong>
              <small>{st.doneToday ? "Done today" : c.todo + (st.current ? " to keep it" : " to start")}</small>
            </button>
            <span className="work-side"><small>Best {st.best}</small><b className="ms-days" data-lit={st.current > 0 || undefined}>{st.current} {st.current === 1 ? "day" : "days"}</b></span>
          </article>;
        })}
      </section>

      <Fold name="milestones.achievements" title="Achievements" summary={`${earned} of ${s.achievements.length}`}>
        {[...upcoming, ...s.achievements.filter((a) => a.earned)].map((a) => <article key={a.id} className="work-row"><Tile kind={a.earned ? "medal" : "lock"} quiet={!a.earned} />
          <span className="row-text"><strong>{a.label}</strong><small>{a.detail}</small></span>
          <span className="work-side"><small>{a.earned ? "Earned" : "Next"}</small></span>
        </article>)}
      </Fold>
      <Fold name="milestones.calendar" title="Last 12 weeks" summary={`${s.days.filter((d) => d.total >= goal).length} days at goal`}>
        <PointsCalendar days={s.days} goal={goal} />
      </Fold>
      <Fold name="milestones.recent" title="Recent points" summary={s.today.total ? `${s.today.total} today` : ""}>
        {s.recent.length ? <RecentFeed items={s.recent} today={s.today.date} /> : <p className="muted">No points yet.</p>}
      </Fold>
      <Fold name="milestones.rules" title="Goal and rules" summary={`${goal} a day`}>
        <label className="ms-goal">Daily goal<select value={goal} onChange={(e) => setGoal(Number(e.target.value))}>
          {[...new Set([...GOALS, goal])].sort((a, b) => a - b).map((g) => <option key={g} value={g}>{g} points</option>)}
        </select></label>
        <Rules r={s.rules} />
      </Fold>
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
            {col.map((c, j) => c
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

function RecentFeed({ items, today }) {
  const groups = useMemo(() => {
    const out = [];
    for (const e of items) {
      if (!out.length || out[out.length - 1].date !== e.date) out.push({ date: e.date, items: [] });
      out[out.length - 1].items.push(e);
    }
    return out;
  }, [items]);
  return (
    <div className="progress-feed">
      {groups.map((g) => (
        <div key={g.date} className="progress-feed-day">
          <div className="progress-feed-date">{relDay(g.date, today)} <span>+{g.items.reduce((s, e) => s + e.points, 0)}</span></div>
          {g.items.map((e, i) => (
            <div key={i} className="progress-feed-row">
              <i style={{ background: PART_COLOR[e.part] }} />
              <span className="progress-feed-label">{e.label}</span>
              <b>+{e.points}</b>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function Rules({ r }) {
  const rows = [
    ["Finish a task", `${r.task}`, `+${r.taskUrgent} if P1/P2, +${r.taskOnTime} if before the deadline`],
    ["Habit tick", `${r.habit}`, ""],
    ["Focus timer", `${r.focusPer10} per 10 min`, `+${r.timerDone} if it runs to the end · up to ${r.focusDailyCap} a day`],
    ["Journal entry", `${r.journal}`, `${r.journalMinWords}+ words · +${r.journalLong} at ${r.journalLongWords} words`],
    ["Note created or edited", `${r.note}`, `up to ${r.noteDailyCap} a day`],
    ["Peer topic note (Peers/…)", `${r.peerNote}`, ""],
    ["Peer follow-up done", `${r.task + r.followup}`, ""],
    ["LeetCode / Codeforces solve", `${r.solve}`, `+${r.solveHard} for hard / 1600+`],
    ["Journal or practice streak", `+${r.streakStep} per day`, `up to +${r.streakCap} a day`],
  ];
  return (
    <table className="progress-rules-table">
      <tbody>
        {rows.map(([a, b, c]) => <tr key={a}><td>{a}</td><td><b>{b}</b></td><td className="muted">{c}</td></tr>)}
      </tbody>
    </table>
  );
}
