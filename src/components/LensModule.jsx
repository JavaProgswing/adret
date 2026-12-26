import React, { useEffect, useState } from "react";
import api from "../lib/api.js";

// Settings → Connections. The module switch; its options appear only when on.
export default function LensModule() {
  const [s, setS] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(null);
  useEffect(() => {
    api.lens
      .status()
      .then(setS)
      .catch((e) => setError(e.message));
    return api.lens.onUpdate(setS);
  }, []);
  async function act(fn) {
    setError("");
    try {
      setS(await fn());
    } catch (e) {
      setError(e.message);
    }
  }
  const on = !!s?.enabled;
  const problem = error || s?.error;
  return (
    <section className={`module-toggle ${on ? "enabled" : ""}`}>
      <div className="module-mark" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4m0 6v4a2 2 0 0 1-2 2h-4m-6 0H5a2 2 0 0 1-2-2v-4"/>
          <circle cx="12" cy="12" r="4"/>
        </svg>
      </div>
      <div>
        <strong>
          Answer Lens
        </strong>
        <p>
          {on
            ? `${s.hotkey} starts and stops it.`
            : "Reads practice questions on your screen or phone and marks the answers beside them."}
        </p>
        {on && (
          <div
            style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}
          >
            <button
              type="button"
              className="small"
              onClick={() => act(api.lens.toggle)}
            >
              {s.running ? "Stop" : "Start"}
            </button>
            <select
              style={{ width: "auto" }}
              aria-label="Look at"
              value={s.config.source}
              onChange={(e) =>
                act(() => api.lens.setConfig({ source: e.target.value }))
              }
            >
              <option value="screen">This screen</option>
              <option value="phone">Android phone (USB)</option>
            </select>
            <button type="button" className="ghost small" onClick={() => act(() => api.lens.study())}>
              {s.study ? "Replace study file" : "Add study file"}
            </button>
            {s.study && <button type="button" className="ghost small" onClick={() => act(() => api.lens.study(true))}>
              Remove file
            </button>}
          </div>
        )}
        {on && s.study && <p>{s.study.name}</p>}
        {on && s.config.source === "phone" && (
          <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:12}}>
            <label style={{display:"flex",alignItems:"center",gap:7}}>
              <input type="checkbox" checked={s.config.phoneMarkers} onChange={e=>act(()=>api.lens.setConfig({phoneMarkers:e.target.checked}))}/>
              Start phone markers with Lens
            </label>
            {s.running && s.config.phoneMarkers && (s.markers ? <span>Connected</span> :
              <button className="ghost small" type="button" onClick={()=>act(()=>api.lens.setConfig({phoneMarkers:true}))}>Reconnect markers</button>)}
          </div>
        )}
        {on && s.code && (
          <div style={{ marginTop: 12 }}>
            <pre style={{ maxHeight: 260, overflow: "auto", padding: 12, borderRadius: 8, border: "1px solid var(--line, rgba(128,128,128,.3))", fontSize: 12.5, whiteSpace: "pre" }}>{s.code}</pre>
            <button type="button" className="ghost small" onClick={() => navigator.clipboard.writeText(s.code).then(() => setCopied(s.code), () => setError("Could not copy the code"))}>
              {copied === s.code ? "Copied" : "Copy code"}
            </button>
          </div>
        )}
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
      </div>
      <button
        type="button"
        className="ghost small"
        disabled={!s}
        aria-pressed={on}
        onClick={() => act(() => api.lens.setEnabled(!on))}
      >
        {on ? "Turn off" : "Turn on"}
      </button>
    </section>
  );
}
