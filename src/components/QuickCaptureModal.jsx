import React, { useEffect, useRef, useState } from "react";
import api from "../lib/api.js";
import useDialogFocus from "../hooks/useDialogFocus.js";

// Quick-capture modal - triggered by Cmd/Ctrl+Shift+N from anywhere
// (including when Apex is in the background, via a globalShortcut in
// main.cjs). One input, Enter to save, Esc to cancel.
//
// Smart parsing of the title line:
//   • "p1 finish auth"   → priority 1
//   • "lc 14"            → category "DSA"
//   • "1h read paper"    → estimated_minutes 60
//   • "30m walk"         → estimated_minutes 30
//   • "due fri make slides" → deadline next Friday 5pm
//   • "@health drink water"  → category Health
// Everything else becomes the title.
export default function QuickCaptureModal({ open, onClose, onCreated, popup = false }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState("");
  const [answer, setAnswer] = useState(null); // `?` questions answered by the local model
  const [dailyReady, setDailyReady] = useState(false);
  const inputRef = useRef(null);
  const dialogRoot=useRef(null);
  useDialogFocus(open,dialogRoot,onClose);

  // `d:` captures go to today's Obsidian daily note when that's set up.
  useEffect(() => {
    if (!open) return;
    api.obsidian?.status?.().then((s) => setDailyReady(!!s?.ready)).catch(() => {});
  }, [open]);

  // In the popup window Esc must close it (there's no app shell to catch it).
  useEffect(() => {
    if (!open || !popup) return;
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, popup, onClose]);

  // Popup: show what happened for a moment, then close.
  function finished(label) {
    if (!popup) { onCreated?.(label); return; }
    setDone(label);
    setText("");
    setTimeout(() => onCreated?.(label), 650);
  }

  useEffect(() => {
    if (open) {
      setText("");
      setErr(null);
      setDone("");
      setAnswer(null);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  if (!open) return null;

  async function submit(e) {
    e?.preventDefault?.();
    const raw = text.trim();
    if (!raw) return;
    setBusy(true);
    setErr(null);
    try {
      // `note:` / `n:` prefix → capture straight into the second brain (Notes)
      // instead of creating a task. [[links]] and #tags are parsed on save.
      // `?` → ask Apex (local Ollama, with the user's profile context). Answer shows inline.
      const askMatch = raw.match(/^\?\s*([\s\S]+)/);
      if (askMatch && api.assistant?.quickAnswer) {
        setAnswer({ q: askMatch[1].trim(), text: "", loading: true });
        const r = await api.assistant.quickAnswer(askMatch[1].trim());
        setAnswer({ q: askMatch[1].trim(), text: r?.ok ? r.content : (r?.error || "Ollama isn't running. Open Settings → Connections to set up a local model."), loading: false, error: !r?.ok });
        return;
      }
      // `f:` / `focus:` → start a focus block on the live timer ("f: 50m Two Sum", default 25m).
      const focusMatch = raw.match(/^(?:f|focus):\s*([\s\S]*)/i);
      if (focusMatch && api.focus?.start) {
        const f = parseFocus(focusMatch[1]);
        const r = await api.focus.start({title:f.title,outcome:f.title,planned_minutes:f.minutes,checkin_minutes:Number(localStorage.getItem('apex.block.check')??10)});
        if (r?.ok === false || r?.error) { setErr(r.error || "Couldn't start the timer."); return; }
        finished(`Focus ${f.minutes}m started${f.title ? ` · ${f.title}` : ""}`);
        return;
      }
      // `d:` / `log:` → a line in today's Obsidian daily note ("d: [] x" makes it a task there).
      const dailyMatch = raw.match(/^(?:d|log):\s*([\s\S]+)/i);
      if (dailyMatch && api.obsidian?.capture) {
        const r = await api.obsidian.capture(dailyMatch[1].trim());
        if (r?.ok === false || r?.error) { setErr(r.error || "Couldn't write to Obsidian."); return; }
        finished(`Added to ${r.note.replace(/\.md$/, "")}`);
        return;
      }
      // `j:` / `journal:` → a timestamped moment in today's journal (works locked).
      const journalMatch = raw.match(/^(?:j|journal):\s*([\s\S]+)/i);
      if (journalMatch && api.dayNotes?.appendMoment) {
        const r = await api.dayNotes.appendMoment(journalMatch[1].trim());
        if (!r?.ok) { setErr(r?.error || "Couldn't add to the journal."); return; }
        finished(`Journal · ${r.time}`);
        return;
      }
      const noteMatch = raw.match(/^(?:note|n)[:\s]+([\s\S]+)/i);
      if (noteMatch && api.notes?.create) {
        const body = noteMatch[1].trim();
        await api.notes.create({ body, source: "capture", tags: ["quick"] });
        finished("Note saved");
        return;
      }
      const parsed = parseQuickInput(raw);
      await api.tasks.create({
        title: parsed.title,
        description: "",
        category: parsed.category || "Personal",
        priority: parsed.priority || 3,
        deadline: parsed.deadline || null,
        estimated_minutes: parsed.estimated_minutes || null,
        kind: parsed.kind || "task",
        tags: ["quick"],
        links: [],
      });
      finished("Task added");
    } catch (e2) {
      setErr(e2?.message || "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  // Where this will go: a task (default), a note (`note:`), or today's daily note (`d:`).
  const trimmed = text.trim();
  const destMatch = trimmed.match(/^(?:d|log):\s*([\s\S]*)/i) ? "daily"
    : trimmed.match(/^(?:f|focus):/i) ? "focus"
    : trimmed.startsWith("?") ? "ask"
    : trimmed.match(/^(?:j|journal):/i) ? "journal"
    : trimmed.match(/^(?:note|n)[:\s]+([\s\S]+)/i) ? "note" : "task";
  const destBody = destMatch === "task" ? trimmed
    : destMatch === "ask" ? trimmed.slice(1).trim()
    : trimmed.replace(/^(?:d|log):\s*|^(?:f|focus):\s*|^(?:j|journal):\s*|^(?:note|n)[:\s]+/i, "");
  const focusPreview = destMatch === "focus" ? parseFocus(destBody) : null;
  const preview = trimmed && destMatch === "task" ? parseQuickInput(trimmed) : null;

  return (
    <div
      ref={dialogRoot}
      className={"modal-scrim quick-capture-scrim" + (popup ? " quick-capture-popup" : "")}
      style={popup ? {
        alignItems: "flex-start",
        justifyContent: "center",
        padding: 12,
        background: "transparent",
        backdropFilter: "none",
      } : {
        alignItems: "flex-start",
        paddingTop: "15vh",
        background: "rgba(0, 0, 0, 0.6)",
        backdropFilter: "blur(4px)"
      }}
      onClick={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div
        className="quick-capture-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Quick capture"
        style={{
        width: "100%",
        maxWidth: 600,
        background: "var(--bg-elev)",
        borderRadius: 16,
        boxShadow: "0 12px 40px rgba(0,0,0,0.5), 0 0 0 1px var(--border)",
        overflow: "hidden"
      }}>
        <form onSubmit={submit} className="quick-capture-form" style={{
          display: "flex",
          alignItems: "center",
          padding: "16px 20px",
          borderBottom: preview ? "1px solid var(--border)" : "none"
        }}>
          <div className="quick-capture-prefix" style={{
            fontSize: 24,
            fontWeight: 300,
            color: "var(--accent)",
            marginRight: 16
          }}>+</div>
          <input
            ref={inputRef}
            aria-label="What needs doing?"
            value={text}
            placeholder="Quick capture - what needs doing?"
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
            spellCheck={false}
            style={{
              flex: 1,
              background: "transparent",
              border: "none",
              fontSize: 20,
              outline: "none",
              color: "var(--text)"
            }}
          />
          <button
            type="submit"
            className="primary"
            disabled={busy || !text.trim()}
            style={{ padding: "8px 16px", borderRadius: 8 }}
          >
            {busy ? "…" : "Capture"}
          </button>
        </form>
        {answer && (
          <div className="quick-capture-answer" role="status" style={{
            padding: "12px 20px",
            borderTop: "1px solid var(--border)",
            maxHeight: popup ? 150 : 260,
            overflowY: "auto",
            whiteSpace: "pre-wrap",
            fontSize: 14,
            lineHeight: 1.45,
            color: answer.error ? "var(--rose-fg, var(--text))" : "var(--text)"
          }}>
            {answer.loading ? <span className="muted">Thinking…</span> : answer.text}
          </div>
        )}
        {done && (
          <div className="quick-capture-done" role="status" style={{
            padding: "10px 20px",
            fontSize: 14,
            color: "var(--accent)",
            borderTop: "1px solid var(--border)"
          }}>
            ✓ {done}
          </div>
        )}
        {!preview && destMatch !== "task" && destBody && (
          <div className="quick-capture-preview muted" style={{
            padding: "12px 20px",
            background: "var(--bg-card)",
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            fontSize: 14
          }}>
            <strong className="text" style={{ color: "var(--text)" }}>
              {destMatch === "focus" ? (focusPreview.title || "Focus") : destBody.replace(/^(?:\[ ?\]|todo:)\s*/i, "")}
            </strong>
            {destMatch === "daily" && /^(?:\[ ?\]|todo:)/i.test(destBody) && <span className="pill">task</span>}
            {destMatch === "focus" && <span className="pill">{focusPreview.minutes}m</span>}
            <span className="pill teal">
              {destMatch === "daily" ? "today's daily note" : destMatch === "focus" ? "start focus timer" : destMatch === "ask" ? "ask Apex" : destMatch === "journal" ? "journal · timestamped" : "note"}
            </span>
            {destMatch === "daily" && !dailyReady && <span className="pill amber">Obsidian not set up</span>}
          </div>
        )}
        {preview && (
          <div className="quick-capture-preview muted" style={{
            padding: "12px 20px",
            background: "var(--bg-card)",
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            fontSize: 14
          }}>
            <span>
              <strong className="text" style={{ color: "var(--text)" }}>{preview.title}</strong>
            </span>
            {preview.priority != null && (
              <span className="pill rose">P{preview.priority}</span>
            )}
            {preview.category && (
              <span className="pill gray">{preview.category}</span>
            )}
            {preview.estimated_minutes && (
              <span className="pill">~{preview.estimated_minutes}m</span>
            )}
            {preview.deadline && (
              <span className="pill amber">
                due {new Date(preview.deadline).toLocaleString([], {
                  weekday: "short",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </span>
            )}
            {preview.kind && preview.kind !== "task" && (
              <span className="pill teal">{preview.kind}</span>
            )}
          </div>
        )}
        <div className="quick-capture-hints muted" style={{
          padding: "12px 20px",
          display: "flex",
          gap: 12,
          flexWrap: "wrap",
          fontSize: 12,
          borderTop: preview ? "1px solid var(--border)" : "1px solid var(--border)",
          background: "rgba(0,0,0,0.2)"
        }}>
          <span><kbd>p1</kbd>–<kbd>p5</kbd> priority</span>
          <span><kbd>30m</kbd> / <kbd>1h</kbd></span>
          <span><kbd>due fri</kbd></span>
          <span><kbd>@health</kbd></span>
          <span><kbd>!habit</kbd></span>
          <span><kbd>note:</kbd> note</span>
          <span title="Timestamped line in today's journal, even when it's locked"><kbd>j:</kbd> journal</span>
          <span title="Start a focus block, e.g. f: 50m Two Sum"><kbd>f:</kbd> focus</span>
          <span title="Ask Apex (local AI)"><kbd>?</kbd> ask</span>
          {dailyReady && <span title="Adds a line to today's Obsidian daily note"><kbd>d:</kbd> daily note</span>}
          <span style={{ marginLeft: "auto" }}><kbd>Esc</kbd> close</span>
        </div>
        {err && <div className="error" style={{ padding: "8px 20px", background: "var(--rose-bg)", color: "var(--rose-fg)" }}>{err}</div>}
      </div>
    </div>
  );
}

// "50m Two Sum" / "1h essay" / "essay" → { minutes, title } for a focus block (default 25m, 5–240).
function parseFocus(text) {
  let s = " " + String(text || "") + " ";
  let minutes = 25;
  const m = s.match(/\s(\d+)\s*(h|hr|hrs|hours?|m|min|mins?|minutes?)\b/i);
  if (m) {
    minutes = m[2].toLowerCase().startsWith("h") ? +m[1] * 60 : +m[1];
    s = s.replace(m[0], " ");
  }
  return { minutes: Math.max(5, Math.min(240, minutes)), title: s.replace(/\s+/g, " ").trim() };
}

// ─── tiny smart-input parser ────────────────────────────────────────────
const CATEGORY_MAP = {
  "@dsa": "DSA",        "lc": "DSA",
  "@academics": "Academics",   "@class": "Academics",
  "@project": "Project",       "@build": "Project",
  "@social": "Social",
  "@personal": "Personal",
  "@health": "Health",         "@gym": "Health",
  "@leisure": "Leisure",
  "@deep": "Deep work",        "@work": "Deep work",
};

function parseQuickInput(raw) {
  let s = " " + raw + " ";
  const out = { title: raw };

  // Priority
  const p = s.match(/\sp([1-5])\b/i);
  if (p) { out.priority = +p[1]; s = s.replace(p[0], " "); }

  // Estimate
  const est = s.match(/\s(\d+)\s*(h|hr|hrs|hours?|m|min|mins?|minutes?)\b/i);
  if (est) {
    const n = +est[1];
    const unit = est[2].toLowerCase();
    out.estimated_minutes = unit.startsWith("h") ? n * 60 : n;
    s = s.replace(est[0], " ");
  }

  // Kind
  const kind = s.match(/\s!(task|habit|interest)\b/i);
  if (kind) { out.kind = kind[1].toLowerCase(); s = s.replace(kind[0], " "); }

  // Category - explicit @-prefixed first, then bare keywords
  const cat = s.match(/\s(@[a-z]+)\b/i);
  if (cat) {
    const k = cat[1].toLowerCase();
    if (CATEGORY_MAP[k]) {
      out.category = CATEGORY_MAP[k];
      s = s.replace(cat[0], " ");
    }
  }
  if (!out.category) {
    for (const k of Object.keys(CATEGORY_MAP)) {
      if (k.startsWith("@")) continue;
      const re = new RegExp("\\s" + k + "\\b", "i");
      if (re.test(s)) { out.category = CATEGORY_MAP[k]; break; }
    }
  }

  // Deadline - "due tomorrow", "due fri", "due 5pm", "due in 2h"
  const due = s.match(/\sdue\s+([a-z0-9: ]+?)(?=\s|$)/i);
  if (due) {
    const target = due[1].toLowerCase();
    const d = parseRelativeDate(target);
    if (d) {
      out.deadline = d.toISOString();
      s = s.replace(due[0], " ");
    }
  }

  out.title = s.trim().replace(/\s{2,}/g, " ") || raw;
  return out;
}

function parseRelativeDate(target) {
  const now = new Date();
  if (/^today$/.test(target)) {
    const d = new Date(now); d.setHours(17, 0, 0, 0); return d;
  }
  if (/^tomorrow$/.test(target) || /^tmrw$/.test(target)) {
    const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d;
  }
  const dows = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const dow = target.slice(0, 3);
  if (dows[dow] != null) {
    const d = new Date(now);
    const target7 = (dows[dow] - now.getDay() + 7) % 7 || 7;
    d.setDate(d.getDate() + target7);
    d.setHours(17, 0, 0, 0);
    return d;
  }
  // "in 2h" / "in 30m"
  const inN = target.match(/^in\s*(\d+)\s*(h|m)/);
  if (inN) {
    const d = new Date(now);
    if (inN[2] === "h") d.setHours(d.getHours() + +inN[1]);
    else d.setMinutes(d.getMinutes() + +inN[1]);
    return d;
  }
  // "5pm" / "11am"
  const t = target.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)$/);
  if (t) {
    const d = new Date(now);
    let hr = +t[1] % 12;
    if (t[3] === "pm") hr += 12;
    d.setHours(hr, +(t[2] || 0), 0, 0);
    if (d < now) d.setDate(d.getDate() + 1);
    return d;
  }
  return null;
}

