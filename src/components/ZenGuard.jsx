import React, { useEffect, useState } from "react";
import api from "../lib/api.js";
import { prettyAppName } from "../lib/appName.js";

// The block screen of a strict or locked session, over whatever page is open.
export default function ZenGuard() {
  const [seen, setSeen] = useState(null);
  useEffect(() => {
    const offViolation = api.zen?.onViolation?.((p) => {
      if (p?.session && p.session.mode !== "relaxed") setSeen(p);
    });
    const offUpdate = api.zen?.onUpdate?.((p) => { if (p?.ended || p?.session === null) setSeen(null); });
    return () => { offViolation?.(); offUpdate?.(); };
  }, []);
  return seen ? <ZenStrictOverlay violation={seen} mode={seen.session.mode} onDismiss={() => setSeen(null)} /> : null;
}

function ZenStrictOverlay({ violation, mode, onDismiss }) {
  const [wait, setWait] = useState(3);
  const [puzzle, setPuzzle] = useState(null);
  const [open, setOpen] = useState(false);
  const appName = prettyAppName(violation.foreground?.app) || "Blocked app";
  const locked = mode === "locked";
  useEffect(() => {
    setWait(3); setPuzzle(null); setOpen(false);
    const id = setInterval(() => setWait((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(id);
  }, [violation]);
  async function solve(input) {
    const r = await api.zen.puzzle(input);
    if (r?.done) { setPuzzle(null); setOpen(true); } else setPuzzle(r?.ask ? r : null);
  }
  return (
    <div className="zen-lock-scrim">
      <div className="zen-lock-panel intrusive" role="dialog" aria-label={`${appName} is blocked`}>
        <h3>{open ? `${appName} is open for 5 minutes` : `${appName} is blocked`}</h3>
        {!puzzle && !open && <p className="zen-lock-copy">{locked ? "It opens again when this block ends." : "It is not part of this block."}</p>}
        {puzzle && <Puzzle key={puzzle.id + puzzle.ask} q={puzzle} onAnswer={(choice) => solve({ id: puzzle.id, choice })} />}
        <div className="zen-lock-actions">
          <button className="primary" onClick={onDismiss} disabled={wait > 0}>{wait > 0 ? `Ready in ${wait}` : "Back to focus"}</button>
          {!locked && !puzzle && !open && <button className="ghost" onClick={() => solve()}>Use it for 5 minutes</button>}
        </div>
      </div>
    </div>
  );
}

// The answers are checked outside this page. A wrong one brings a new question after a short wait.
function Puzzle({ q, onAnswer }) {
  const [ready, setReady] = useState(!q.wait);
  useEffect(() => {
    if (!q.wait) return undefined;
    const id = setTimeout(() => setReady(true), q.wait);
    return () => clearTimeout(id);
  }, [q]);
  return (
    <div className="zen-puzzle">
      <small role="status">{q.right === false ? "Not quite. Here is a new one." : `Puzzle ${q.step} of ${q.of}`}</small>
      <strong>{q.ask}</strong>
      <div>{q.choices.map((c) => <button key={c} className="ghost" disabled={!ready} onClick={() => { setReady(false); onAnswer(c); }}>{c}</button>)}</div>
    </div>
  );
}
