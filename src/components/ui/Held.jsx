import React, { useEffect, useState } from "react";
import api from "../../lib/api.js";
import { Glyph } from "./Art.jsx";

/** When the running locked block ends, or null. */
export function useLock() {
  const [until, setUntil] = useState(null);
  useEffect(() => {
    let live = true;
    const take = (session) => { if (live) setUntil(session?.mode === "locked" ? session.ends_at : null); };
    api.zen.active().then(take).catch(() => {});
    const off = api.zen.onUpdate((p) => take(p?.ended ? null : p?.session));
    return () => { live = false; off?.(); };
  }, []);
  return until;
}
export function LockedNote({ until }) {
  return <span className="shield-fixed"><Glyph kind="lock" size={16} />Locked until {new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>;
}
/** Settings a locked block depends on: still readable, but nothing in here can be changed. */
export function Held({ children }) {
  const until = useLock();
  return <fieldset className="held" disabled={!!until}>{until && <LockedNote until={until} />}{children}</fieldset>;
}
