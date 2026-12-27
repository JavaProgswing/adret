import React, { useEffect, useState } from "react";
import api from "../lib/api.js";
import { prettyAppName } from "../lib/appName.js";
import AppIcon from "./ui/AppIcon.jsx";
import { Glyph } from "./ui/Art.jsx";

const NAMES = { relaxed: "Reminders on", strict: "Distractions blocked", locked: "Locked until the end" };
/** The protection on the running timer, as one line inside it. */
export default function ShieldLine() {
  const [session, setSession] = useState(null);
  useEffect(() => {
    let live = true;
    api.zen.active().then((s) => { if (live) setSession(s || null); }).catch(() => {});
    const off = [
      api.zen.onUpdate((p) => setSession(p?.session || null)),
      api.zen.onViolation((p) => { if (p?.session) setSession(p.session); }),
    ];
    return () => { live = false; off.forEach((f) => f?.()); };
  }, []);
  if (!session) return null;
  const n = session.violations || 0, allowed = session.allowed_apps || [];
  return <p className="shield-line"><Glyph kind={session.mode === "locked" ? "lock" : session.mode === "relaxed" ? "bell" : "shield"} size={16} />
    {NAMES[session.mode] || NAMES.strict}{n > 0 && ` · ${n} ${n === 1 ? "distraction" : "distractions"}`}
    {allowed.length > 0 && <span className="shield-apps">Only {allowed.slice(0, 6).map((app) => <span key={app} title={prettyAppName(app)}><AppIcon app={app} size={18} /></span>)}{allowed.length > 6 && `+${allowed.length - 6}`}</span>}</p>;
}
