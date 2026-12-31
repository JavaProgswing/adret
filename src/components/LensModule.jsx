import React, { useEffect, useState } from "react";
import api from "../lib/api.js";
import { LinkCard, Row, ToggleRow } from "./ui/Rows.jsx";
import LensPhone from "./LensPhone.jsx";

// Settings → Connections. The card opens to its switch and options.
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
  return <LinkCard title="Answer Lens" kind="scan" on={on} status={!s ? "Loading…" : on ? (s.running ? "Running. " : "") + s.hotkey + " starts and stops it" : "Marks answers beside practice questions on your screen or phone"}>
    <ToggleRow label="Answer Lens" sub={on ? undefined : "Adds the shortcut and its options."} checked={on} disabled={!s} onChange={(value) => act(() => api.lens.setEnabled(value))} />
    {on && <>
      <Row label="Look at"><select aria-label="Look at" value={s.config.source} onChange={(e) => act(() => api.lens.setConfig({ source: e.target.value }))}>
          <option value="screen">This screen</option><option value="phone">Android phone</option></select>
        <button type="button" className={s.running ? "ghost small" : "primary small"} onClick={() => act(api.lens.toggle)}>{s.running ? "Stop" : "Start"}</button></Row>
      {s.config.source === "phone" && <LensPhone phone={s.phone} act={(action, data) => act(() => api.lens.phone(action, data))} />}
      {s.config.source === "phone" && <ToggleRow label="Show markers on the phone" sub={s.running && s.config.phoneMarkers ? (s.markers ? "Connected" : "Not connected") : undefined} checked={s.config.phoneMarkers} onChange={(value) => act(() => api.lens.setConfig({ phoneMarkers: value }))} />}
      {s.config.source === "phone" && s.running && s.config.phoneMarkers && !s.markers && <Row label="Markers"><button className="ghost small" type="button" onClick={() => act(() => api.lens.setConfig({ phoneMarkers: true }))}>Reconnect</button></Row>}
      <Row label="Study file" sub={s.study?.name || "Answers come from this first"}>
        {s.study && <button type="button" className="ghost small" onClick={() => act(() => api.lens.study(true))}>Remove</button>}
        <button type="button" className="ghost small" onClick={() => act(() => api.lens.study())}>{s.study ? "Replace" : "Choose"}</button></Row>
      {s.code && <div className="lens-code"><pre>{s.code}</pre><button type="button" className="ghost small" onClick={() => navigator.clipboard.writeText(s.code).then(() => setCopied(s.code), () => setError("Could not copy the code"))}>{copied === s.code ? "Copied" : "Copy code"}</button></div>}
    </>}
    {problem && <p className="error" role="alert">{problem}</p>}
  </LinkCard>;
}
