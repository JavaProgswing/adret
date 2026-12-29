import React, { useEffect, useMemo, useState } from "react";
import api from "../lib/api.js";
import { prettyAppName } from "../lib/appName.js";
import "../../electron/limits/summit.js";
import "../../electron/limits/summit.css";
import quotes from "../../electron/limits/quotes.json";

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
  // One site in a browser is blocked, not the browser.
  const appName = violation.foreground?.site || prettyAppName(violation.foreground?.app) || "This app";
  const locked = mode === "locked";
  const quote = useMemo(() => globalThis.adretQuote(quotes), [violation]);
  // The top of the mountain is the end of this block.
  const scene = useMemo(() => {
    const { ends_at, planned_minutes } = violation.session, left = (Date.parse(ends_at) - Date.now()) / 60000;
    return globalThis.adretSummit({ share: planned_minutes > 0 && left > 0 ? 1 - left / planned_minutes : 0 });
  }, [violation]);
  useEffect(() => {
    setWait(3); setPuzzle(null); setOpen(false);
    const id = setInterval(() => setWait((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(id);
  }, [violation]);
  async function solve(input) {
    const r = await api.zen.puzzle(input);
    if (r?.done) { setPuzzle(null); setOpen(true); } else setPuzzle(r?.ask ? r : null);
  }
  const { ends_at, planned_minutes, title } = violation.session;
  const left = Math.max(0, (Date.parse(ends_at) - Date.now()) / 60000) || 0;
  return (
    <div className="block-screen" role="dialog" aria-label={`${appName} is blocked`}>
      <div dangerouslySetInnerHTML={{ __html: scene }} />
      <div className="block-text">
        <p className="block-why">{open ? `${appName} is open for 5 minutes` : locked ? `${appName} opens when this block ends` : `${appName} is not part of this block`}</p>
        {puzzle ? <Puzzle key={puzzle.id + puzzle.ask} q={puzzle} onAnswer={(choice) => solve({ id: puzzle.id, choice })} />
          : <div><blockquote>{quote.text}</blockquote><p className="block-by">{quote.by}</p></div>}
        {!puzzle && <p className="block-next">{planned_minutes > 0 && left > 0 && <small>{Math.ceil(left)} min to the top</small>}<span>{title}</span></p>}
        <div className="block-actions">
          <button className="block-main" onClick={onDismiss} disabled={wait > 0}>{wait > 0 ? `Ready in ${wait}` : "Back to focus"}</button>
          {!locked && !puzzle && !open && <button onClick={() => solve()}>Use it for 5 minutes</button>}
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
    <div className="block-puzzle">
      <p className="block-why" role="status">{q.right === false ? "Not quite. Here is a new one." : `Puzzle ${q.step} of ${q.of}`}</p>
      <h2>{q.ask}</h2>
      <div className="block-choices">{q.choices.map((c) => <button key={c} disabled={!ready} onClick={() => { setReady(false); onAnswer(c); }}>{c}</button>)}</div>
    </div>
  );
}
