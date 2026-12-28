import React, { useEffect, useState } from "react";
import api from "../lib/api.js";
import "../styles/sentinel.css";

// Always-visible marker while Sentinel is listening, wherever the user is in
// the app. Clicking it opens Settings → Sentinel.
export default function SentinelIndicator({ go }) {
  const [s, setS] = useState(null);
  useEffect(() => {
    if (!api?.sentinel) return undefined;
    api.sentinel.status().then(setS).catch(() => {});
    return api.sentinel.onUpdate(setS);
  }, []);
  if (!s?.running) return null;
  return (
    <button
      type="button"
      className={"sentinel-indicator" + (s.speaking ? " speaking" : "")}
      onClick={() => { try { sessionStorage.setItem("adret.settings.tab", "sentinel"); } catch { /* ignore */ } go("settings"); }}
      title={`Sentinel listening · ${s.saved} saved · stops ${new Date(s.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
    >
      <i aria-hidden /> Sentinel{s.saved ? ` · ${s.saved}` : ""}
    </button>
  );
}
