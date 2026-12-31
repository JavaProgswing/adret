import AppBreakdown from '../workspace/AppBreakdown.jsx';
import DayStep,{shiftDay} from '../ui/DayStep.jsx';
import AppIcon from '../ui/AppIcon.jsx';
import {prettyAppName} from '../../lib/appName.js';
import {usePage} from '../ui/Options.jsx';
import {duration as timeSpent} from '../../hooks/useSessionLog.js';
import React, { useEffect, useMemo, useState } from "react";
import api from "../../lib/api.js";
import { EmptyState, SegmentedTabs } from "../ui/ProductUI.jsx";
import { clock } from "../../lib/shortTime.mjs";

// Insights: where the time went, how it compares with the previous period,
// which hours you focus (or drift) in, and the apps behind it - with the
// category of each app fixable in place, since everything here depends on it.

const RANGES = [
  { key: "1", label: "Day" },
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "3 months" },
  { key: "365", label: "1 year" },
];

const CATEGORIES = [
  ["productive", "Focus", "var(--productive)"],
  ["neutral", "Neutral", "var(--neutral)"],
  ["leisure", "Leisure", "var(--leisure)"],
  ["distraction", "Drift", "var(--distraction)"],
  ["rest", "Rest", "var(--rest)"],
  ["mobile", "Phone", "var(--mobile)"],
];
const CAT_CYCLE = ["productive", "neutral", "leisure", "distraction"];

function localIsoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function fmt(value) {
  const minutes = Math.max(0, Math.round(Number(value) || 0));
  if (minutes < 60) return minutes + "m";
  const h = Math.floor(minutes / 60), r = minutes % 60;
  return h + "h" + (r ? " " + r + "m" : "");
}
function hourLabel(hour) {
  const d = new Date();
  d.setHours(hour % 24, 0, 0, 0);
  return clock(d);
}
function sumCats(rows, keys) {
  const out = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const r of rows) for (const k of keys) out[k] += Number(r[k]) || 0;
  return out;
}
// Best 2-hour window by average minutes per observed day.
function bestWindow(hours, key) {
  let best = null;
  for (let h = 0; h < 23; h++) {
    const a = hours[h], b = hours[h + 1];
    const days = Math.max(a.days, b.days);
    const minutes = (a[key] || 0) + (b[key] || 0);
    if (!days || minutes < 10) continue;
    const score = minutes / days;
    if (!best || score > best.score) best = { hour: h, score, days };
  }
  return best;
}

export default function Insights({ go, embedded=false }) {
  const [range, setRange] = useState("1");
  const [view,setView]=useState(embedded?"samples":"overview");
  const [trend, setTrend] = useState([]);
  const [apps, setApps] = useState([]);
  const [profile, setProfile] = useState(null);
  const [week, setWeek] = useState(null);
  const [history, setHistory] = useState([]); // 12 weeks of daily totals for the calendar
  const [timers, setTimers] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const days = Number(range);
  const today=localIsoDate(),[picked,setPicked]=useState(null),[first,setFirst]=useState(null);
  const end=picked||today,start=shiftDay(end,1-days);
  const back=Math.round((new Date(today+'T12:00:00')-new Date(end+'T12:00:00'))/86400000);
  useEffect(()=>{const off=api.timer.onUpdate?.(()=>setReload(n=>n+1));return()=>off?.();},[]);

  useEffect(() => {
    if(view==="samples")return;
    let alive = true;
    setLoading(true);setMessage("");
    Promise.all([
      api.activity.trend(back + days * 2 + 1),
      api.activity.topAppsRange
        ? api.activity.topAppsRange(start, end, 12)
        : api.activity.topApps(end, 12),
      api.activity.hourProfile ? api.activity.hourProfile(shiftDay(end,1-Math.max(days, 7)), end) : null,
      api.activity.weekWork(),
      api.activity.trend(7 * 12),
      api.activity.timerStats ? api.activity.timerStats(start, end) : null,
    ])
      .then(([t, a, p, w, h, ts]) => {
        if (!alive) return;
        setHistory(h || []);
        setTimers(ts || null);
        setTrend(t || []);
        setApps(a || []);
        setProfile(p || null);
        setWeek(w || null);
      })
      .catch((e) => alive && setMessage(e?.message || "Insights could not be loaded."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [days, start, end, reload, view==="samples"]);

  const keys = CATEGORIES.map((c) => c[0]);
  const current = useMemo(() => trend.filter((d) => d.date >= start&&d.date<=end), [trend, start, end]);
  const previous = useMemo(() => {
    const prevStart = shiftDay(end,1-days*2);
    return trend.filter((d) => d.date >= prevStart && d.date < start);
  }, [trend, days, start]);
  const now = useMemo(() => sumCats(current, keys), [current]);
  const before = useMemo(() => sumCats(previous, keys), [previous]);
  const tracked = keys.reduce((s, k) => s + now[k], 0);
  const focusShare = tracked ? Math.round((now.productive / tracked) * 100) : 0;
  const hasPrev = previous.some((d) => keys.some((k) => d[k]));
  const periodWord = days === 1 ? "the day before" : days === 7 ? "the week before" : days === 30 ? "the month before" : days === 90 ? "the 3 months before" : "the year before";

  function delta(key, goodUp) {
    if (!hasPrev) return null;
    const diff = now[key] - before[key];
    if (Math.abs(diff) < 5) return { text: `same as ${periodWord}`, tone: "flat" };
    const good = goodUp ? diff > 0 : diff < 0;
    return { text: `${diff > 0 ? "▲" : "▼"} ${fmt(Math.abs(diff))} vs ${periodWord}`, tone: good ? "good" : "bad" };
  }

  const hours = profile?.hours || [];
  const focusPeak = hours.length ? bestWindow(hours, "productive") : null;
  const driftPeak = hours.length ? bestWindow(hours, "distraction") : null;
  const maxHour = Math.max(1, ...hours.map((h) => (h.days ? (h.productive + h.distraction) / h.days : 0)));
  // Long ranges read by week or month; one row a day would run off the page.
  const chart = useMemo(() => {
    if (days <= 30) return current;
    const out = new Map();
    current.forEach((d, i) => {
      const key = days === 365 ? d.date.slice(0, 7) : Math.floor(i / 7);
      if (!out.has(key)) out.set(key, { date: d.date, ...Object.fromEntries(keys.map((k) => [k, 0])) });
      for (const k of keys) out.get(key)[k] += Number(d[k]) || 0;
    });
    return [...out.values()];
  }, [current, days]);
  const maxDay = Math.max(1, ...chart.map((d) => keys.reduce((s, k) => s + (Number(d[k]) || 0), 0)));
  const appMax = Math.max(1, ...apps.map((a) => a.minutes || 0));
  const usedCats = CATEGORIES.filter(([k]) => now[k] > 0);

  async function recategorize(app) {
    const i = CAT_CYCLE.indexOf(app.category);
    const next = CAT_CYCLE[(i + 1) % CAT_CYCLE.length];
    setApps((list) => list.map((a) => (a.app === app.app ? { ...a, category: next } : a)));
    try { await api.tracker?.categorize?.(app.app, next); } catch (e) {setApps(list=>list.map(a=>a.app===app.app?{...a,category:app.category}:a));setMessage(e.message||"Category could not be saved.");}
  }

  const [appRows,appPages]=usePage(apps,7,range+end);
  const metrics = [
    { label: "Productive apps", value: fmt(now.productive), d: delta("productive", true), tone: "focus" },
    { label: "Drift", value: fmt(now.distraction), d: delta("distraction", false), tone: "drift" },
    { label: "Productive share", value: tracked ? `${focusShare}%` : "-", sub: tracked ? `of ${fmt(tracked)} tracked` : "Nothing tracked yet" },
    week && week.targetHours
      ? { label: "This week", value: week.onPace ? "On pace" : `${fmt(week.behindMin)} behind`, sub: `${fmt(week.minutes)} of ${week.targetHours}h`, tone: week.onPace ? "good" : "warn" }
      : { label: "Leisure", value: fmt(now.leisure), d: delta("leisure", true) },
  ];

  return (
    <div className="product-page insights-page insights-v2" data-view={view}>
      <div className="activity-navigation">
        <div className="activity-title"><h2>{embedded?'App activity':'Insights'}</h2>
          <select aria-label="Activity time range" value={range} onChange={e=>setRange(e.target.value)}>
            {RANGES.map(r=><option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
          <DayStep value={end} days={days} first={view==='samples'&&first?localIsoDate(new Date(first)):undefined} onChange={d=>setPicked(d===today?null:d)}/>
        </div>
        <SegmentedTabs label="Insights view" value={view} onChange={setView} items={[{key:"samples",label:"By app"},{key:"overview",label:"Overview"},{key:"details",label:"Apps & history"}]}/>
      </div>

      {view!=="samples" && message && <div className="product-notice" role="status">{message}</div>}

      {view==='samples'?<AppBreakdown key={days+end} days={days} date={picked||undefined} reload={reload} go={go} onFirst={setFirst} totals={()=>setView('overview')}/>:<>
      <div className="insights-metrics">
        {metrics.map((m) => (
          <article key={m.label} className={"insights-metric" + (m.tone ? " tone-" + m.tone : "")}>
            <span>{m.label}</span>
            <strong>{loading ? "…" : m.value}</strong>
            {m.d ? <small className={"delta " + m.d.tone}>{m.d.text}</small> : m.sub ? <small>{m.sub}</small> : null}
          </article>
        ))}
      </div>

      <div className="insights-grid insights-main-grid">
        <section className="product-panel">
          <div className="insights-panel-head">
            <h2>Where the time went</h2>
            <span className="muted">{fmt(tracked)}</span>
          </div>
          {!loading && tracked === 0 ? (
            <EmptyState title="No activity yet" detail="Turn on the tracker or sync your phone." action={go && <button className="ghost small" onClick={() => go("settings")}>Tracking settings</button>} />
          ) : days === 1 ? (
            <div className="insights-split">
              {usedCats.map(([k, label, color]) => (
                <div key={k} className="insights-split-row">
                  <span>{label}</span>
                  <div className="insights-bar"><i style={{ width: `${(now[k] / tracked) * 100}%`, background: color }} /></div>
                  <b>{fmt(now[k])}</b>
                </div>
              ))}
            </div>
          ) : (
            <div className={"insight-days" + (days === 30 ? " dense" : "")}>
              {chart.map((day) => {
                const total = keys.reduce((s, k) => s + (Number(day[k]) || 0), 0);
                const d = new Date(day.date + "T12:00:00");
                return (
                  <div className="insight-day" key={day.date}>
                    <span>{days === 365 ? d.toLocaleDateString([], { month: "short" }) : days === 90 ? d.toLocaleDateString([], { day: "numeric", month: "short" }) : days > 7 ? d.getDate() : d.toLocaleDateString([], { weekday: "short" })}</span>
                    <div className="insight-day-track" title={fmt(total)}>
                      <div className="insight-day-stack" style={{ width: `${(total / maxDay) * 100}%` }}>
                        {CATEGORIES.map(([k, label, color]) => {
                          const v = Number(day[k]) || 0;
                          if (!v || !total) return null;
                          return <i key={k} style={{ width: `${(v / total) * 100}%`, background: color }} title={`${label}: ${fmt(v)}`} />;
                        })}
                      </div>
                    </div>
                    <small>{fmt(total)}</small>
                  </div>
                );
              })}
            </div>
          )}
          {usedCats.length > 0 && (
            <div className="insight-legend">
              {usedCats.map(([k, label, color]) => <span key={k}><i style={{ background: color }} />{label}</span>)}
            </div>
          )}
        </section>

        <section className="product-panel">
          <div className="insights-panel-head">
            <h2>Your hours</h2>
            <span className="muted">{profile?.days ? `${profile.days} day${profile.days === 1 ? "" : "s"}` : ""}</span>
          </div>
          {hours.some((h) => h.total) ? (
            <>
              <div className="insights-peaks">
                <div>
                  <span>Best focus</span>
                  <strong>{focusPeak ? `${hourLabel(focusPeak.hour)}–${hourLabel(focusPeak.hour + 2)}` : "-"}</strong>
                  {focusPeak && <small>~{fmt(focusPeak.score)} a day</small>}
                </div>
                <div>
                  <span>Drift peak</span>
                  <strong className={driftPeak ? "bad" : ""}>{driftPeak ? `${hourLabel(driftPeak.hour)}–${hourLabel(driftPeak.hour + 2)}` : "None"}</strong>
                  {driftPeak && <small>~{fmt(driftPeak.score)} a day</small>}
                </div>
              </div>
              <div className="insights-hours" role="img" aria-label="Focus and drift by hour of day">
                {hours.map((h) => {
                  const f = h.days ? h.productive / h.days : 0;
                  const x = h.days ? h.distraction / h.days : 0;
                  return (
                    <div key={h.hour} className="insights-hour" title={`${hourLabel(h.hour)}: ${fmt(f)} focus, ${fmt(x)} drift (per day)`}>
                      <div className="insights-hour-stack">
                        <i className="drift" style={{ height: `${(x / maxHour) * 100}%` }} />
                        <i className="focus" style={{ height: `${(f / maxHour) * 100}%` }} />
                      </div>
                      <span>{h.hour % 6 === 0 ? hourLabel(h.hour) : ""}</span>
                    </div>
                  );
                })}
              </div>
              <p className="insights-tip muted">
                {focusPeak
                  ? `Protect ${hourLabel(focusPeak.hour)}–${hourLabel(focusPeak.hour + 2)} for your hardest task.`
                  : "Use a focus timer a few times to find your best hours."}
                {profile?.days < 7 ? " Gets sharper after a week of data." : ""}
              </p>
            </>
          ) : (
            <EmptyState title="Not enough data" detail="Hours appear after a day or two of tracking." />
          )}
        </section>
      </div>

      <div className="insights-grid insights-detail-grid">
        <section className="product-panel">
          <div className="insights-panel-head">
            <h2>Productive app time</h2>
            <span className="muted">last 12 weeks</span>
          </div>
          <FocusCalendar history={history} />
        </section>
        <section className="product-panel">
          <div className="insights-panel-head">
            <h2>Timer sessions</h2>
            <span className="muted">{RANGES.find((x) => x.key === range)?.label.toLowerCase()}</span>
          </div>
          <TimerPanel t={timers} />
        </section>
      </div>

      <section className="product-panel insights-app-panel">
        <div className="insights-panel-head">
          <h2>Top apps</h2>
          <span className="muted">Click a category to fix it</span>
        </div>
        {apps.length ? (
          <div className="insights-apps">
            {appRows.map((a) => (
              <div className="insights-app" key={a.app}>
                <strong title={a.app}><AppIcon app={a.app} size={24}/>{prettyAppName(a.app) || "Unknown"}</strong>
                <div className="insights-bar"><i style={{ width: `${(a.minutes / appMax) * 100}%`, "--fill": `var(--${a.category || "neutral"})` }} /></div>
                <button type="button" className={"insights-cat cat-" + (a.category || "neutral")} onClick={() => recategorize(a)} title="Change category">
                  {(CATEGORIES.find((c) => c[0] === a.category) || CATEGORIES[1])[1]}
                </button>
                <b>{fmt(a.minutes)}</b>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="Nothing tracked" detail="Apps show up here as the tracker runs." />
        )}{appPages}
      </section></>}
    </div>
  );
}

// GitHub-style grid of daily focus minutes: one column per week, Mon-Sun.
function FocusCalendar({ history }) {
  const byDate = new Map(history.map((d) => [d.date, Number(d.productive) || 0]));
  const today = new Date();
  // Start on the Monday 11 weeks before this week's Monday.
  const start = new Date(today);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - 7 * 11);
  const weeks = [];
  for (let w = 0; w < 12; w++) {
    const col = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(start);
      day.setDate(start.getDate() + w * 7 + d);
      const iso = localIsoDate(day);
      col.push({ iso, future: day > today, minutes: byDate.get(iso) || 0 });
    }
    weeks.push(col);
  }
  const all = weeks.flat().filter((c) => !c.future);
  const max = Math.max(60, ...all.map((c) => c.minutes));
  const level = (m) => (m <= 0 ? 0 : m < max * 0.25 ? 1 : m < max * 0.5 ? 2 : m < max * 0.75 ? 3 : 4);
  // Streak of days with at least 30 focused minutes, ending today (or yesterday).
  let streak = 0;
  const days = [...all].reverse();
  for (let i = days[0]?.minutes >= 30 ? 0 : 1; i < days.length && days[i].minutes >= 30; i++) streak++;
  const best = all.reduce((a, c) => (c.minutes > (a?.minutes || 0) ? c : a), null);
  const active = all.filter((c) => c.minutes >= 30).length;
  return (
    <>
      <div className="focus-cal" role="img" aria-label="Daily focus over the last 12 weeks">
        <div className="focus-cal-days">{["M", "", "W", "", "F", "", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
        {weeks.map((col, i) => (
          <div key={i} className="focus-cal-week">
            {col.map((c) => (
              <i
                key={c.iso}
                className={"lv" + (c.future ? " future" : " l" + level(c.minutes))}
                title={c.future ? "" : `${new Date(c.iso + "T12:00:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}: ${fmt(c.minutes)} focus`}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="focus-cal-foot">
        <span><b>{streak}</b> day streak</span>
        <span><b>{active}</b> days with 30m+</span>
        {best && best.minutes > 0 && <span>best <b>{fmt(best.minutes)}</b></span>}
        <span className="focus-cal-legend" aria-hidden>less <i className="lv l0" /><i className="lv l1" /><i className="lv l2" /><i className="lv l3" /><i className="lv l4" /> more</span>
      </div>
    </>
  );
}

function TimerPanel({ t }) {
  if (!t || !t.count) {
    return <EmptyState title="No timers yet" detail="Saved timers appear here." />;
  }
  const e = t.ended || {};
  const parts = [
    ["completed", "done", "var(--productive)"],
    ["stopped", "stopped early", "var(--leisure)"],
    ["interrupted", "switched", "var(--rest)"],
    ["cancelled", "cancelled", "var(--distraction)"],
  ].filter(([k]) => e[k]);
  return (
    <div className="timer-panel">
      <div className="timer-panel-stats">
        <div><strong>{t.count}</strong><span>sessions</span></div>
        <div><strong>{timeSpent(t.total*60)}</strong><span>total</span></div>
        <div><strong>{fmt(t.average)}</strong><span>average</span></div>
        <div><strong>{t.completionRate}%</strong><span>finished</span></div>
      </div>
      <div className="timer-panel-bar" aria-label="How sessions ended">
        {parts.map(([k, label, color]) => (
          <i key={k} style={{ flex: e[k], background: color }} title={`${e[k]} ${label}`} />
        ))}
      </div>
      <div className="timer-panel-legend">
        {parts.map(([k, label, color]) => <span key={k}><i style={{ background: color }} />{e[k]} {label}</span>)}
      </div>
      {t.longest && <p className="muted timer-panel-note">Longest: <b>{t.longest.title}</b> · {timeSpent(t.longest.minutes*60)}{t.topHour != null ? ` · most often started around ${hourLabel(t.topHour)}` : ""}</p>}
    </div>
  );
}
