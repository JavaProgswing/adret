import Reminders from './components/Reminders.jsx';
import React, {lazy,Suspense,useEffect,useState} from "react";
import FocusReturnBar from './components/FocusReturnBar.jsx';
import AccountabilityPrompt from './components/AccountabilityPrompt.jsx';
import {MODULES,normalizeRoute,activeModule,navigationModules} from './lib/modules.mjs';
import Sidebar from "./components/Sidebar.jsx";
import CommandPalette from "./components/CommandPalette.jsx";
import QuickCaptureModal from "./components/QuickCaptureModal.jsx";
import { applyTheme } from "./lib/theme.js";
import PageErrorBoundary from "./components/PageErrorBoundary.jsx";
import api from "./lib/api.js";
import useRecallRecorder from "./hooks/useRecallRecorder.js";
import SentinelIndicator from "./components/SentinelIndicator.jsx"; // [sentinel]
import { announceProgress, celebrateFocus, checkMilestones } from "./lib/celebrate.js";

const COMPONENTS={today:lazy(()=>import('./components/pages/Workspace.jsx')),plan:lazy(()=>import('./components/pages/Plan.jsx')),focus:lazy(()=>import('./components/pages/TimeHub.jsx')),notes:lazy(()=>import('./components/pages/Notes.jsx')),journal:lazy(()=>import('./components/pages/Journal.jsx')),assistant:lazy(()=>import('./components/pages/Assistant.jsx')),progress:lazy(()=>import('./components/pages/ProgressOverview.jsx')),network:lazy(()=>import('./components/pages/People.jsx')),practice:lazy(()=>import('./components/pages/Practice.jsx')),settings:lazy(()=>import('./components/pages/Settings.jsx')),music:lazy(()=>import('./components/pages/Spotify.jsx'))};
const PAGES=Object.fromEntries(MODULES.map(module=>[module.id,{...module,Comp:COMPONENTS[module.id]}]));
for(const [id,parent]of Object.entries({'focus-sessions':'focus','focus-activity':'focus','focus-accountability':'focus','focus-shield':'focus','plan-schedule':'plan',music:'music'}))PAGES[id]={label:parent==='music'?'Music':PAGES[parent].label,Comp:COMPONENTS[parent],hidden:true};

export default function App() {
  // App-root recorder: streams loopback audio to main while a Recall session
  // with audio is armed (no-op otherwise).
  useRecallRecorder();
  const [page, setPage] = useState(() => {
    try {
      const saved = window.localStorage.getItem("apex.lastPage");
      return normalizeRoute(saved);
    } catch {
      return "today";
    }
  });
  const [hiddenModules,setHiddenModules]=useState([]);
  useEffect(()=>{const load=()=>api.settings.get('ui.nav.hidden').then(value=>{try{const ids=JSON.parse(value||'[]');setHiddenModules(Array.isArray(ids)?ids:[]);}catch{setHiddenModules([]);}}).catch(()=>{});load();window.addEventListener('apex:modules-changed',load);return()=>window.removeEventListener('apex:modules-changed',load);},[]);
  const NAV_PAGES=Object.fromEntries(navigationModules(hiddenModules).map(module=>[module.id,PAGES[module.id]]));
  const [inbox,showInbox]=useState(null),[reminderCount,setReminderCount]=useState(0);
  function openReminder(r){
    if(r.kind==='followup'){
      if(page==='network')window.dispatchEvent(new CustomEvent('apex:followup',{detail:r.id}));
      else{sessionStorage.setItem('apex.followup',String(r.id));navigate('network');}
    }else if(r.kind==='practice'){
      if(page==='practice')window.dispatchEvent(new Event('apex:practice-due'));
      else{sessionStorage.setItem('apex.practice.due','1');navigate('practice');}
    }else if(r.kind==='project'){
      if(page==='today')window.dispatchEvent(new CustomEvent('apex:projects',{detail:r.title}));
      else{
        sessionStorage.setItem('apex.workspaceTab','Projects');
        sessionStorage.setItem('apex.projectSearch',r.title);
        navigate('today');
      }
    }else{
      sessionStorage.setItem('apex.plannerSearch',r.title);
      if(page==='plan')window.dispatchEvent(new CustomEvent('apex:find-task',{detail:r.title}));
      else navigate('plan');
    }
  }
  useEffect(()=>{
    const show=e=>showInbox(e.detail||{});
    window.addEventListener('apex:open-reminders',show);
    return()=>window.removeEventListener('apex:open-reminders',show);
  },[]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [plannerProposal, setPlannerProposal] = useState(null);

  function navigate(route) {
    if(page==='today'&&route==='today')window.dispatchEvent(new Event('apex:home'));
    setPage(normalizeRoute(route));
  }

  // Hydrate the theme on mount. Default = "dark". Stored in settings as
  // `ui.theme`; applied via a data attr on <html> so the CSS theme blocks
  // pick it up. Settings → Appearance writes to the same key. We also
  // re-apply any custom accent override (`ui.customAccent`), high-contrast
  // mode (`ui.contrast`), and per-token colour overrides (`ui.customColors`).
  useEffect(() => {
    // Shared with the capture popup + focus overlay windows (src/lib/theme.js).
    applyTheme({ persistMigration: true });
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      // Cmd/Ctrl+K still opens Quick Actions - that's the one shortcut
      // users actually muscle-memorise. Ctrl+1..5 page jumps and
      // Cmd+Shift+N quick capture were removed; they cluttered the UI
      // labels for almost no real-world usage.
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === "Escape") {
        if (quickOpen) setQuickOpen(false);
        else if (paletteOpen) setPaletteOpen(false);
        else if (plannerProposal) setPlannerProposal(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [quickOpen, paletteOpen, plannerProposal]);

  // Keep the user's place between restarts and expose a useful window title.
  useEffect(() => {
    try { window.localStorage.setItem("apex.lastPage", page); } catch { /* optional */ }
    document.title = `${PAGES[page].label} - Apex`;
  }, [page]);

  // Subscribe to the global Ctrl/Cmd+Shift+N shortcut from main.cjs so the
  // capture also opens when Apex isn't focused.
  useEffect(() => {
    if (!api?.shortcuts?.onQuickCapture) return;
    const off = api.shortcuts.onQuickCapture(() => setQuickOpen(true));
    return () => off?.();
  }, []);

  // Planner-agent live interventions. A proposal is either a suggestion
  // (Accept/Decline/Snooze) or an already-auto-armed block (Undo).
  useEffect(() => {
    if (!api?.planner?.onPropose) return;
    const off = api.planner.onPropose((payload) => setPlannerProposal(payload || null));
    return () => off?.();
  }, []);

  // Notification clicks route here (main emits nav:goto).
  useEffect(() => {
    const off = api?.notifier?.onNavGoto?.((p) => {
      if(p?.reminders){showInbox(p);return;}
      if(p?.recap){
        if(document.querySelector('.assistant-conversation')){
          window.dispatchEvent(new CustomEvent('apex:recap',{detail:p.recap}));
          return;
        }
        sessionStorage.setItem('apex.assistantStart',JSON.stringify({mode:'overview',date:p.recap.date,period:p.recap.period,recap:p.recap.id}));
      }
      if (p?.route) navigate(p.route);
    });
    return () => off?.();
  }, []);

  // Finished focus blocks get their moment wherever the user is in the app.
  useEffect(() => {
    if (!api?.timer?.onFinished) return;
    const off = api.timer.onFinished((p) => {
      celebrateFocus(p, {
        startBreak: (minutes) => api.focus.start({mode:"rest",title:"Break",planned_minutes:minutes}),
      });
      announceProgress();
    });
    return () => off?.();
  }, []);

  // Level-ups, achievements and the daily points goal: re-check shortly
  // after anything that earns points, and every few minutes regardless.
  useEffect(() => {
    let t = null;
    const soon = () => { clearTimeout(t); t = setTimeout(() => checkMilestones(), 1500); };
    window.addEventListener("apex:progress", soon);
    checkMilestones();
    const iv = setInterval(checkMilestones, 5 * 60 * 1000);
    return () => { window.removeEventListener("apex:progress", soon); clearTimeout(t); clearInterval(iv); };
  }, []);

  const Active = PAGES[page].Comp;

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Reminders request={inbox} close={()=>showInbox(null)} go={openReminder} updateBadge={setReminderCount}/>
      <Sidebar reminderCount={reminderCount} onReminders={()=>showInbox({})}
          current={activeModule(page)}
        onChange={navigate}
        pages={NAV_PAGES}
        onPalette={() => setPaletteOpen(true)}
        onCapture={()=>setQuickOpen(true)}
      />
      <main className="main" id="main-content" tabIndex="-1">
        <AccountabilityPrompt go={navigate}/>
        <FocusReturnBar go={navigate} current={activeModule(page)}/>
        <div className="sr-only" role="status" aria-live="polite">
          {PAGES[page].label} page
        </div>
        <PageErrorBoundary
          key={page}
          label={PAGES[page].label}
          onNavigate={navigate}
        >
          <Suspense fallback={<section className="page-loading" role="status">Opening {PAGES[page].label}...</section>}><Active go={navigate} route={page}/></Suspense>
        </PageErrorBoundary>
      </main>
      <SentinelIndicator go={navigate} />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={navigate}
        pages={NAV_PAGES}
      />
      <QuickCaptureModal
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        onCreated={() => { setQuickOpen(false); window.dispatchEvent(new Event("apex:tasks-changed")); }}
      />
      {plannerProposal && (
        <PlannerProposalToast
          proposal={plannerProposal}
          onClose={() => setPlannerProposal(null)}
        />
      )}
    </div>
  );
}

// Live intervention from the planner agent. Two shapes:
//  - a suggestion → Accept (arms the Zen/timer) / Decline / Snooze
//  - autoArmed    → the block already started → Undo / Keep
function PlannerProposalToast({ proposal, onClose }) {
  const [busy, setBusy] = useState(false);
  const action = proposal.action || { type: "none" };

  async function accept() {
    setBusy(true);
    try {
      if (action.type === "zen") {
        await api.zen?.start?.({
          mode: "relaxed", planned_minutes: action.minutes || 25,
          title: action.title || "Focus",
        });
      } else if (action.type === "timer") {
        await api.timer?.start?.({
          kind: "study", category: "productive",
          title: action.title || "Focus", planned_minutes: action.minutes || 25,
        });
      }
      await api.planner?.accept?.(proposal);
      onClose?.();
    } finally { setBusy(false); }
  }
  async function decline() {
    setBusy(true);
    try { await api.planner?.decline?.(proposal.id); onClose?.(); }
    finally { setBusy(false); }
  }
  async function undo() {
    setBusy(true);
    try { await api.planner?.undo?.(proposal.undoId); onClose?.(); }
    finally { setBusy(false); }
  }

  const autoArmed = !!proposal.autoArmed;
  return (
    <div className="routine-toast planner-toast" role="status" aria-live="polite">
      <div>
        <strong>{autoArmed ? "Apex stepped in" : "Apex suggestion"}</strong>
        <small className="muted">{proposal.message}</small>
      </div>
      <div className="row" style={{ gap: 6, flexShrink: 0 }}>
        {autoArmed ? (
          <>
            <button className="ghost small" onClick={undo} disabled={busy}>
              {busy ? "..." : "Undo"}
            </button>
            <button className="primary small" onClick={onClose} disabled={busy}>
              Keep
            </button>
          </>
        ) : (
          <>
            {action.type !== "none" && (
              <button className="primary small" onClick={accept} disabled={busy}>
                {busy ? "..." : action.type === "zen"
                  ? `Zen ${action.minutes || 25}m` : `Focus ${action.minutes || 25}m`}
              </button>
            )}
            <button className="ghost small" onClick={decline} disabled={busy}>
              Not now
            </button>
            <button className="ghost xsmall" onClick={onClose} aria-label="Dismiss suggestion">
              x
            </button>
          </>
        )}
      </div>
    </div>
  );
}

