import React, { useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api.js";
import {applyTheme} from "../lib/theme.js";
import useDialogFocus from "../hooks/useDialogFocus.js";

// Cmd/Ctrl+K opens the action launcher. Designed as a verb-first command
// palette: most rows are ACTIONS that execute immediately rather than just
// navigations. Pages are still jumpable via "Go to ..." rows. Quick task
// capture is the empty-state default - type and press Enter to create.
export default function CommandPalette({ open, onClose, onNavigate, pages={} }) {
  const [q, setQ] = useState("");
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [idx, setIdx] = useState(0);
  const [tasks, setTasks] = useState([]);
  const [currentTheme, setCurrentTheme] = useState("dark");
  const [activeTimer, setActiveTimer] = useState(null);
  const inputRef = useRef(null);
  const dialogRoot=useRef(null);
  useDialogFocus(open,dialogRoot,onClose);

  useEffect(() => {
    if (!open) return;
    setQ("");setError('');
    setIdx(0);
    (async () => {
      try {
        const [t, theme, timer] = await Promise.all([
          api.tasks?.list?.({ completed: false, kind: "task" }) ?? [],
          api.settings?.get?.("ui.theme"),
          api.timer?.active?.(),
        ]);
        setTasks(t || []);
        if (theme) setCurrentTheme(theme);
        setActiveTimer(timer || null);
      } catch { /* ignore */ }
    })();
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  // Helper that executes an action and closes the palette unless told not to.
  const close = onClose;
  function go(page) { onNavigate(page); close(); }

  // ─── Action catalog ───────────────────────────────────────────────────
  const actions = useMemo(() => {
    const a = [];
    // - Timer -
    if (!activeTimer) {
      for(const [minutes,title] of [[25,'Focus'],[45,'Deep work'],[60,'Study']])a.push({kind:'Timer',icon:'◷',label:`Set up a ${minutes}-minute ${title.toLowerCase()} block`,keywords:`timer ${minutes} focus study`,run:()=>{sessionStorage.setItem('apex.focusPreset',JSON.stringify({minutes,title}));go('focus');}});
    } else {
      a.push({ kind: "Timer", icon: "■", label: "Stop active timer",
        keywords: "timer stop end", run: async () => {
          return api.timer.stop();
        } });
      a.push({ kind: "Timer", icon: "+", label: "Extend timer by 5 min",
        keywords: "timer extend more", run: async () => {
          return api.timer.extend(5);
        } });
    }

    // - Quick capture -
    a.push({ kind: "Capture", icon: "✎", label: "Brain dump",
      keywords: "brain dump capture jot note", run: () => go("plan") });
    a.push({ kind: "Capture", icon: "+", label: "New task...",
      keywords: "new task add create", run: () => {
        // Stay open and switch input prompt to "task: ..." mode.
        setQ("task: ");
        setTimeout(() => inputRef.current?.focus(), 0);
      }, stayOpen: true });

    // - AI / planning -
    a.push({ kind: "AI", icon: "✱", label: "Plan my day with Assistant",
      keywords: "plan day morning brief ai apex", run: () => {sessionStorage.setItem('apex.assistantStart',JSON.stringify({message:'Help me choose one realistic next action from my plan.'}));go("assistant");} });
    a.push({ kind: "AI", icon: "✱", label: "Evening review",
      keywords: "evening review reflection day", run: () => go("journal") });

    // - Notes (second brain) -
    a.push({ kind: "Notes", icon: "✎", label: "New note",
      keywords: "note new second brain capture write link tag", run: async () => {
        const note=await api.notes.create({title:"Untitled",body:""});if(!note?.id)throw Error("The note could not be created");localStorage.setItem('apex.notes.lastOpen',String(note.id));
        if((await api.notes.vaultStatus())?.enabled)return api.notes.openInObsidian(note.id);
        window.dispatchEvent(new CustomEvent('apex:note-open',{detail:{id:note.id}}));go("notes");
      } });
    a.push({ kind: "Notes", icon: "⌕", label: "Search notes",
      keywords: "notes search find backlink tag second brain", run: () => go("notes") });

    // Optional services open their own status/setup screens.
    a.push({kind:"Planner",icon:"+",label:"Timetable settings",keywords:"import from image classes schedule",run:()=>{sessionStorage.setItem('apex.settings.tab','schedule');go('settings');}});
    a.push({kind:"Connections",icon:"+",label:"Open music controls",keywords:"spotify play pause focus playlist music",run:()=>go('music')});

    // - Theme - dark/light quick switcher, same pair as the Appearance picker.
    const themes = [
      ["dark", "Dark"], ["light", "Light"],
    ];
    for (const [key, label] of themes) {
      a.push({
        kind: "Theme", icon: "🎨",
        label: `Switch theme: ${label}` + (currentTheme === key ? "  (current)" : ""),
        keywords: `theme palette appearance ${key} ${label}`,
        run: async () => {
          await api.settings.set("ui.theme", key);
          await api.settings.set("ui.themePreset",key==='light'?'paper':'graphite');
          await applyTheme();
          close();
        },
      });
    }

    // - Page jumps -
    const PAGES=Object.entries(pages).map(([key,value])=>[key,value.label]);
    PAGES.push(['focus-activity','Activity'],['focus-accountability','Reminders & exceptions'],['music','Music']);
    for (const [key, label] of PAGES) {
      a.push({
        kind: "Go to", icon: "→", label: `Go to ${label}`,
        keywords: `go to navigate jump ${key} ${label}`,
        run: () => go(key),
      });
    }

    // - Tasks (open) - quick navigate to a task
    for (const t of tasks.slice(0, 25)) {
      a.push({
        kind: "Task", icon: "✓", label: t.title,
        keywords: `task ${t.title} ${t.category || ""} ${t.course_code || ""}`,
        sub: `P${t.priority} · ${t.category || "-"}`,
        run: () => go("plan"),
      });
    }

    return a;
  }, [tasks, currentTheme, activeTimer, pages]);

  // ─── Filter ─────────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    // Detect "task: foo" mode - let the user create a task inline.
    const taskMatch = q.match(/^task:\s*(.+)$/i);
    if (taskMatch) {
      const title = taskMatch[1].trim();
      return [{
        kind: "Capture", icon: "+", label: `Create task: "${title}"`,
        keywords: title,
        sub: "Press Enter to save",
        run: async () => {
          await api.tasks.create({ title, priority: 3, category: "Deep work" });
          window.dispatchEvent(new Event("apex:tasks-changed"));
          close();
        },
      }];
    }
    if (!q.trim()) return actions.slice(0, 30);
    const needle = q.toLowerCase();
    return actions
      .map((a) => ({
        a,
        score:
          score(a.label.toLowerCase(), needle) * 2 +
          score((a.keywords || "").toLowerCase(), needle) +
          (a.kind ? score(a.kind.toLowerCase(), needle) : 0),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 40)
      .map((x) => x.a);
  }, [q, actions]);

  // Group by `kind` for visual separation.
  const grouped = useMemo(() => {
    const g = {};
    filtered.forEach((a) => {
      if (!g[a.kind]) g[a.kind] = [];
      g[a.kind].push(a);
    });
    return g;
  }, [filtered]);

  async function execute(item){
    if(busy)return;setBusy(true);setError('');
    try{const result=await item.run?.();if(result?.ok===false)throw Error(result.error||'The action could not finish');if(!item.stayOpen)close();}
    catch(e){setError(e.message||'The action could not finish');}
    finally{setBusy(false);}
  }
  function onKey(e) {
    if(e.key==='ArrowDown'){setIdx(i=>Math.min(Math.max(0,filtered.length-1),i+1));e.preventDefault();}
    else if(e.key==='ArrowUp'){setIdx(i=>Math.max(0,i-1));e.preventDefault();}
    else if(e.key==='Enter'){e.preventDefault();if(filtered[idx])execute(filtered[idx]);}
    else if(e.key==='Escape')close();
  }

  if (!open) return null;

  // Build flat-render-list with group headers for index alignment.
  let runningIdx = 0;
  const blocks = Object.entries(grouped).map(([kind, list]) => {
    const start = runningIdx;
    runningIdx += list.length;
    return { kind, list, start };
  });

  return (
    <div
      ref={dialogRoot} className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div
        className="modal cmd-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Quick actions"
        style={{ width: 680, padding: 0 }}
      >
        <div className="cmd-input-wrap">
          <span className="cmd-prefix" aria-hidden>⌘</span>
          <input
            ref={inputRef}
            aria-label="Search commands and actions"
            placeholder="Type a command, or task: ... to capture"
            value={q}
            onChange={(e) => { setQ(e.target.value); setIdx(0); }}
            onKeyDown={onKey}
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="cmd-results"
            aria-autocomplete="list"
            aria-activedescendant={filtered.length ? "cmd-option-" + idx : undefined}
          />
          {q && (
            <button
              type="button"
              className="cmd-clear"
              onClick={() => { setQ(""); inputRef.current?.focus(); }}
              title="Clear"
              aria-label="Clear search"
            >
              ✕
            </button>
          )}
        </div>
        {error&&<div className="product-notice error" role="alert">{error}</div>}
        <div id="cmd-results" className="cmd-results" role="listbox" aria-label="Available actions">
          {filtered.length === 0 && (
            <div className="muted" style={{ padding: 16, textAlign: "center" }}>
              No matching actions. Type "task: …" to capture a new task.
            </div>
          )}
          {blocks.map((b) => (
            <div key={b.kind} className="cmd-group">
              <div className="cmd-group-title">{b.kind}</div>
              {b.list.map((a, j) => {
                const i = b.start + j;
                const active = i === idx;
                return (
                  <div
                    key={i}
                    id={"cmd-option-" + i}
                    className={"cmd-row" + (active ? " active" : "")}
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setIdx(i)}
                    aria-disabled={busy}
                    onClick={()=>execute(a)}
                  >
                    <span className="cmd-icon" aria-hidden>{a.icon}</span>
                    <div className="cmd-meta">
                      <div className="cmd-label">{a.label}</div>
                      {a.sub && <div className="cmd-sub muted">{a.sub}</div>}
                    </div>
                    {active && (
                      <span className="cmd-enter" aria-hidden>↵</span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="cmd-footer">
          <span><kbd>↑↓</kbd> navigate</span>
          <span><kbd>↵</kbd> run</span>
          <span><kbd>esc</kbd> close</span>
          <span style={{ marginLeft: "auto" }} className="muted">
            {filtered.length} action{filtered.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>
    </div>
  );
}

// Very small fuzzy score: +6 for substring, +1 per matched char in order.
function score(hay, needle) {
  if (!needle) return 1;
  if (!hay) return 0;
  if (hay.includes(needle)) return 6;
  let s = 0, j = 0;
  for (let i = 0; i < hay.length && j < needle.length; i++) {
    if (hay[i] === needle[j]) { s++; j++; }
  }
  return j === needle.length ? s : 0;
}
