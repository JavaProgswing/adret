import React, { useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api.js";
import { prettyAppName } from "../lib/appName.js";
import AppIcon from "./ui/AppIcon.jsx";
import { Glyph, Tile } from "./ui/Art.jsx";
import { Options } from "./ui/Options.jsx";
import { SegmentedTabs } from "./ui/ProductUI.jsx";

export const SHIELD_MODES = [
  { key: "off", label: "Off", text: "Nothing is blocked" },
  { key: "relaxed", label: "Remind", text: "A notification when you drift" },
  { key: "strict", label: "Block", text: "Covers the app until you go back" },
  { key: "locked", label: "Lock", text: "Blocks, and the timer cannot be stopped" },
];
const KINDS = { social: "chat", video: "video", games: "pad" };
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** What each level does, drawn: a window, a note on it, the mountain over it, the mountain with a lock. */
function Scene({ mode }) {
  return (
    <svg className="shield-scene" viewBox="0 0 160 84" aria-hidden="true">
      <rect className="w-back" x="22" y="10" width="116" height="66" rx="8" />
      <path className="w-bar" d="M22 18a8 8 0 0 1 8-8h100a8 8 0 0 1 8 8v5H22z" />
      <g className="w-dots"><circle cx="31" cy="16.5" r="2" /><circle cx="38" cy="16.5" r="2" /><circle cx="45" cy="16.5" r="2" /></g>
      {(mode === "off" || mode === "relaxed") && <g className="w-lines"><rect x="34" y="34" width="42" height="28" rx="4" /><path d="M86 37h38M86 47h30M86 57h34" /></g>}
      {mode === "relaxed" && <g className="w-note"><rect x="86" y="50" width="66" height="26" rx="7" /><circle cx="99" cy="63" r="5" /><path d="M110 59.500h32M110 66.500h20" /></g>}
      {(mode === "strict" || mode === "locked") && <g>
        <path className="w-sky" d="M22 23h116v45a8 8 0 0 1-8 8H30a8 8 0 0 1-8-8z" />
        <circle className="w-sun" cx="116" cy="38" r="6" />
        <path className="w-far" d="m22 70 26-22 18 12 24-24 48 40v0a8 8 0 0 1-8 8H30a8 8 0 0 1-8-8z" transform="translate(0 -8)" />
        <path className="w-hill" d="m40 76 38-42 38 42z" /><path className="w-snow" d="m78 34 10 11-6 4-4-3-5 4-5-5z" />
      </g>}
      {mode === "locked" && <g className="w-lock"><circle cx="126" cy="66" r="14" /><path d="M121 65v-3.500a5 5 0 0 1 10 0V65" /><rect x="119" y="65" width="14" height="9" rx="2.2" /></g>}
    </svg>
  );
}

function Picker({ picked, onToggle, disabled, label }) {
  const [apps, setApps] = useState(null), [query, setQuery] = useState("");
  const asked = useRef(false);
  const load = () => { if (!asked.current) { asked.current = true; api.shield.apps().then((r) => setApps(Array.isArray(r) ? r : [])).catch(() => setApps([])); } };
  const typed = query.trim().toLowerCase();
  const rows = (apps || []).filter((a) => !typed || a.app.includes(typed) || prettyAppName(a.app).toLowerCase().includes(typed));
  const known = rows.some((a) => a.app === typed || prettyAppName(a.app).toLowerCase() === typed);
  return (
    <span onPointerDown={load} onFocus={load}>
      <Options label={label} width={300} align="start" disabled={disabled} className="shield-picker">
        <input data-first aria-label="Find an app or type a website" placeholder="App or website" value={query} maxLength={60} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && typed) { e.preventDefault(); onToggle(rows.length && !known && rows[0].app.startsWith(typed) ? rows[0].app : typed); setQuery(""); } }} />
        <div className="shield-found">
          {typed && !known && <button type="button" onClick={() => { onToggle(typed); setQuery(""); }}><Glyph kind="link" size={20} /><b>{query.trim()}</b><small>Website</small></button>}
          {[["Open now", rows.filter((a) => a.open)], ["Used lately", rows.filter((a) => !a.open)]].map(([title, list]) => list.length > 0 && <div key={title} role="group" aria-label={title}><h5>{title}</h5>
            {list.slice(0, 16).map((a) => <button key={a.app} type="button" aria-pressed={picked.includes(a.app)} onClick={() => onToggle(a.app)}>
              <AppIcon app={a.app} size={24} /><b>{prettyAppName(a.app)}</b></button>)}</div>)}
          {apps === null && <p>Looking…</p>}
        </div>
      </Options>
    </span>
  );
}
function Chips({ items, onRemove, disabled }) {
  return items.map((app) => <span className="shield-chip" key={app}><AppIcon app={app} size={18} />{prettyAppName(app)}
    <button type="button" aria-label={"Remove " + prettyAppName(app)} disabled={disabled} onClick={() => onRemove(app)}>×</button></span>);
}

/** The way out of a locked block, asked twice and counted. */
function EmergencyStop({ stops, onError }) {
  const [sure, setSure] = useState(false);
  const { left = 0, max = 0 } = stops || {};
  async function end() {
    setSure(false); onError("");
    const r = await api.focus.emergencyStop().catch((e) => ({ ok: false, error: e.message }));
    if (r?.ok === false) onError(r.error);
  }
  return (
    <footer className="shield-card shield-foot" aria-label="Emergency stop">
      <p>{sure ? "End this block now?" : left ? `${left} of ${max} emergency stops left today` : "No emergency stops left today"}</p>
      {sure ? <><button type="button" className="ghost" onClick={() => setSure(false)}>Keep going</button><button type="button" className="ghost danger" onClick={end}>End block</button></>
        : <button type="button" className="ghost danger" disabled={!left} onClick={() => setSure(true)}><Glyph kind="stop" size={16} />Emergency stop</button>}
    </footer>
  );
}

/** How focus timers are protected. The rules apply to every timer, wherever it is started. */
export default function Shield() {
  const [data, setData] = useState(null), [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const load = () => api.shield.state().then((s) => { if (live && s?.mode) setData(s); }).catch((e) => setError(e.message));
    load();
    const off = [api.zen.onUpdate(load), api.timer.onUpdate(load)];
    return () => { live = false; off.forEach((f) => f?.()); };
  }, []);
  const most = useMemo(() => Math.max(1, ...(data?.pulls || []).map((p) => p.times)), [data]);
  if (!data) return error ? <div className="product-notice error" role="alert">{error}</div> : null;
  async function save(input) {
    setError("");
    const r = await api.shield.save(input).catch((e) => ({ ok: false, error: e.message }));
    if (r?.ok === false) setError(r.error); else setData(r);
  }
  async function start() {
    setError("");
    const minutes = Number(localStorage.getItem("adret.block.focus")) || 25;
    const r = await api.focus.start({ mode: "focus", title: "Focus", outcome: "Focus", planned_minutes: minutes, checkin_minutes: 0 }).catch((e) => ({ ok: false, error: e.message }));
    if (r?.ok === false) setError(r.error);
  }
  const fixed = !!data.fixed, on = data.mode !== "off", session = data.session;
  const key = data.only ? "allowed" : "blocked", picked = data[key];
  const toggle = (app) => save({ [key]: picked.includes(app) ? picked.filter((a) => a !== app) : [...picked, app] });
  const minutes = Number(localStorage.getItem("adret.block.focus")) || 25;
  return (
    <section className="shield-page" aria-label="Focus protection">
      <header className="shield-head"><h2>During focus timers</h2>
        {fixed ? <span className="shield-fixed"><Glyph kind="lock" size={16} />Locked until {clock(data.fixed)}</span>
          : data.focusing && data.mode === "locked" && session?.mode !== "locked" ? <button type="button" className="ghost small" onClick={() => save({ mode: "locked", lockNow: true })}>Lock this timer too</button>
          : !data.focusing && on && <button type="button" className="primary small" onClick={start}>Start {minutes} min</button>}
      </header>
      <div className="shield-modes" role="radiogroup" aria-label="How strict">
        {SHIELD_MODES.map((m) => <label key={m.key} data-on={data.mode === m.key || undefined}>
          <input type="radio" name="shield-mode" checked={data.mode === m.key} disabled={fixed} onChange={() => save({ mode: m.key })} />
          <Scene mode={m.key} /><strong>{m.label}</strong><small>{m.text}</small></label>)}
      </div>
      {error && <div className="product-notice error" role="alert">{error}</div>}
      {(on || data.pulls.length > 0) && <div className="shield-two">
      {on && <section className="shield-rules shield-card" aria-label="What to block">
        <SegmentedTabs label="What to block" value={data.only ? "only" : "some"} onChange={(k) => !fixed && save({ only: k === "only" })}
          items={[{ key: "some", label: "Block distractions" }, { key: "only", label: "Allow only my apps" }]} />
        {!data.only && <div className="shield-kinds">{data.groups.map((g) => <label key={g.key} data-on={g.on || undefined}>
          <input type="checkbox" checked={g.on} disabled={fixed} onChange={() => save({ skip: data.groups.filter((x) => (x.key === g.key ? g.on : !x.on)).map((x) => x.key) })} />
          <Tile kind={KINDS[g.key]} /><span>{g.label}</span><i aria-hidden="true" /></label>)}</div>}
        <div className="shield-list"><span>{data.only ? "Allowed" : "Also block"}</span>
          <Chips items={picked} disabled={fixed} onRemove={toggle} />
          <Picker key={key} label={picked.length ? "Add" : data.only ? "Choose apps" : "Add an app or website"} picked={picked} onToggle={toggle} disabled={fixed} /></div>
      </section>}
      {data.pulls.length > 0 && <section className="shield-pulls shield-card"><h3>Pulled you away this week</h3>
        {data.pulls.map((p) => <div key={p.app + p.site}><AppIcon app={p.app} size={28} /><p><span>{p.site || prettyAppName(p.app)}{p.site && <small>in {prettyAppName(p.app)}</small>}</span><strong>{p.times === 1 ? "Once" : p.times + " times"}</strong>
          <i><b style={{ width: p.times / most * 100 + "%" }} /></i></p></div>)}</section>}
      </div>}
      {fixed && <EmergencyStop stops={data.stops} onError={setError} />}
    </section>
  );
}
