import React, { useEffect, useRef, useState } from "react";
import api from "../lib/api.js";
import "../styles/sentinel.css";

// Settings → Sentinel (test feature). Start/stop, live state, recent clips
// with transcript + playback, and the few options that matter. Everything is
// stored locally; phone control is opt-in.
const DURATIONS = [[30, "30 min"], [60, "1 hour"], [120, "2 hours"], [240, "4 hours"], [480, "8 hours"]];

function ago(iso) {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ${m % 60}m ago`;
}
function clock(iso) {
  return iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
}

export default function SentinelPanel({ setMsg }) {
  const [s, setS] = useState(null);
  const [clips, setClips] = useState([]);
  const [minutes, setMinutes] = useState(120);
  const [playing, setPlaying] = useState(null); // { path, url }
  const [remote, setRemote] = useState(null);
  const [busy, setBusy] = useState(false);
  const urlRef = useRef(null);

  async function load() {
    const [st, rc] = await Promise.all([api.sentinel.status(), api.sentinel.recent({ days: 3, limit: 40 })]);
    setS(st);
    setClips(Array.isArray(rc) ? rc : []);
  }
  useEffect(() => {
    load();
    const off1 = api.sentinel.onUpdate((st) => setS(st));
    const off2 = api.sentinel.onSegment(() => api.sentinel.recent({ days: 3, limit: 40 }).then((rc) => setClips(rc || [])));
    return () => { off1?.(); off2?.(); if (urlRef.current) URL.revokeObjectURL(urlRef.current); };
  }, []);

  async function toggle() {
    setBusy(true);
    try {
      const r = s?.running ? await api.sentinel.stop() : await api.sentinel.start({ minutes });
      if (r?.ok === false) setMsg?.(r.error || "Sentinel could not start");
    } finally { setBusy(false); }
  }
  async function setCfg(patch) {
    const config = await api.sentinel.setConfig(patch);
    setS((x) => ({ ...x, config }));
  }
  async function play(clip) {
    if (playing?.path === clip.path) { setPlaying(null); return; }
    const r = await api.sentinel.audio(clip.path);
    if (r?.error) { setMsg?.(r.error); return; }
    const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
    setPlaying({ path: clip.path, url: urlRef.current });
  }
  async function testRemote() {
    setRemote({ checking: true });
    setRemote(await api.sentinel.testRemote());
  }

  if (!s) return <div className="muted">Loading…</div>;
  const cfg = s.config || {};
  const levelPct = Math.min(100, Math.round(Math.sqrt(s.level || 0) * 400));
  const micSilent = s.running && s.silentSince && Date.now() - new Date(s.silentSince).getTime() > 8000;

  return (
    <div className="sentinel">
      <section className={"card sentinel-hero" + (s.running ? " live" : "")}>
        <div className="sentinel-state">
          <span className={"sentinel-dot" + (s.running ? (s.speaking ? " speaking" : " on") : "")} aria-hidden />
          <div>
            <strong>{s.running ? (s.speaking ? "Hearing speech…" : "Listening") : "Off"}</strong>
            <small className="muted">
              {s.running
                ? `Since ${clock(s.startedAt)}${s.source === "phone" ? " · started from phone" : ""} · stops ${clock(s.until)}`
                : "Saves only speech in Indian languages, with a few seconds either side."}
            </small>
          </div>
        </div>
        {s.running && (
          <div className="sentinel-meter" title="Input level"><i style={{ width: `${levelPct}%` }} /></div>
        )}
        <div className="sentinel-actions">
          {!s.running && (
            <select value={minutes} onChange={(e) => setMinutes(+e.target.value)} aria-label="Run for">
              {DURATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          )}
          <button type="button" className={s.running ? "ghost" : "primary"} onClick={toggle} disabled={busy}>
            {s.running ? "Stop" : "Start listening"}
          </button>
        </div>
        {s.running && (
          <div className="sentinel-stats muted">
            <span>{s.saved} saved</span>
            <span>{s.skipped} ignored</span>
            {s.queue > 0 && <span>{s.queue} transcribing</span>}
            {s.model && <span>model {s.model}</span>}
            {s.device && <span title={s.device}>{s.device.slice(0, 28)}</span>}
          </div>
        )}
        {micSilent && <div className="sentinel-warn">The microphone is sending silence. Check that it isn't muted and that Windows → Privacy → Microphone allows desktop apps.</div>}
        {s.error && <div className="sentinel-warn">{s.error}</div>}
      </section>

      <section className="card">
        <div className="row between">
          <div className="card-title">Recent clips</div>
          <button type="button" className="ghost small" onClick={() => api.sentinel.openFolder()}>Open folder</button>
        </div>
        {clips.length === 0 ? (
          <p className="muted sentinel-empty">Nothing saved yet. Clips land in <code>{cfg.dir}</code>, one folder per day.</p>
        ) : (
          <ul className="sentinel-clips">
            {clips.map((c) => (
              <li key={c.path}>
                <div className="sentinel-clip-head">
                  <span className="sentinel-clip-time">{clock(c.started_at)}</span>
                  <span className="pill">{c.language}</span>
                  <span className="muted">{Math.round(c.seconds)}s · {ago(c.started_at)}</span>
                  <span className="sentinel-clip-tools">
                    <button type="button" className="ghost xsmall" onClick={() => play(c)}>{playing?.path === c.path ? "Close" : "Play"}</button>
                    <button type="button" className="ghost xsmall" onClick={() => api.sentinel.openFolder(c.path)}>Show</button>
                  </span>
                </div>
                <p className={"sentinel-clip-text" + (c.unclear ? " unclear" : "")} lang={c.language}>
                  {c.text || "Speech detected — words unclear"}
                </p>
                {c.translation && <p className="sentinel-clip-tr muted">{c.translation}</p>}
                {playing?.path === c.path && <audio controls autoPlay src={playing.url} className="sentinel-audio" />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card sentinel-settings">
        <div className="card-title">Options</div>
        <label className="sentinel-row">
          <span>Save to<small className="muted">{cfg.dir}</small></span>
          <button type="button" className="ghost small" onClick={async () => { const r = await api.sentinel.pickFolder(); if (r?.config) setS((x) => ({ ...x, config: r.config })); }}>Change</button>
        </label>
        <label className="sentinel-row">
          <span>Buffer before / after speech<small className="muted">Seconds kept around each stretch of speech</small></span>
          <span className="row" style={{ gap: 6 }}>
            <input type="number" min="0" max="10" step="0.5" value={cfg.pre} onChange={(e) => setCfg({ pre: e.target.value })} aria-label="Seconds before" />
            <input type="number" min="0" max="10" step="0.5" value={cfg.post} onChange={(e) => setCfg({ post: e.target.value })} aria-label="Seconds after" />
          </span>
        </label>
        <label className="sentinel-row">
          <span>Speech model<small className="muted">Bigger is more accurate and slower; falls back automatically when memory is short</small></span>
          <select value={cfg.model} onChange={(e) => setCfg({ model: e.target.value })}>
            {["tiny", "base", "small", "medium"].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label className="sentinel-row">
          <span>Also keep English<small className="muted">Off: only Indian languages (code-mixed Hinglish counts)</small></span>
          <input type="checkbox" checked={cfg.keepEnglish === "1"} onChange={(e) => setCfg({ keepEnglish: e.target.checked ? "1" : "0" })} />
        </label>
        <label className="sentinel-row">
          <span>English translation<small className="muted">Adds a translated line to each clip; doubles the work</small></span>
          <input type="checkbox" checked={cfg.translate === "1"} onChange={(e) => setCfg({ translate: e.target.checked ? "1" : "0" })} />
        </label>
        <label className="sentinel-row">
          <span>Phone control<small className="muted">Let your paired phone start and stop Sentinel. Only on/off and counts go through the cloud.</small></span>
          <input type="checkbox" checked={cfg.remote === "1"} onChange={(e) => setCfg({ remote: e.target.checked ? "1" : "0" })} />
        </label>
        {cfg.remote === "1" && (
          <div className="sentinel-row">
            <span className="muted">{remote?.checking ? "Checking…" : remote ? (remote.ok ? `Cloud reachable · ${remote.cloud?.armed ? "armed" : "not armed"}` : remote.error) : "Check the phone link"}</span>
            <button type="button" className="ghost small" onClick={testRemote}>Test</button>
          </div>
        )}
        <details className="sentinel-advanced">
          <summary>Advanced</summary>
          <label className="sentinel-row">
            <span>Python<small className="muted">A Python with faster-whisper, silero-vad and sounddevice</small></span>
            <input value={cfg.python} onChange={(e) => setCfg({ python: e.target.value })} style={{ minWidth: 320 }} />
          </label>
          <label className="sentinel-row">
            <span>Stop after at most (hours)</span>
            <input type="number" min="1" max="24" value={cfg.maxHours} onChange={(e) => setCfg({ maxHours: e.target.value })} />
          </label>
        </details>
        <p className="muted sentinel-note">Runs entirely on this PC. Recording other people can require their consent where you live — use it where that's fine.</p>
      </section>
    </div>
  );
}
