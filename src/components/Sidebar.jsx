import {Mark} from './ui/Art.jsx';
import React, { useEffect, useState } from "react";
import api from "../lib/api.js";
import {MODULES} from "../lib/modules.mjs";

// Crisp stroke icons (24-grid, currentColor) — consistent weight, no emoji,
// no system-font dependency. Sized by .nav-icon svg in CSS.
function Icon({ children }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const ICONS = {
  assistant:(<Icon><path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z"/></Icon>),
  focus: (<Icon><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/></Icon>),
  today: (
    <Icon>
      <rect x="3" y="3" width="7.5" height="9" rx="1.6" />
      <rect x="13.5" y="3" width="7.5" height="5.5" rx="1.6" />
      <rect x="13.5" y="12" width="7.5" height="9" rx="1.6" />
      <rect x="3" y="15.5" width="7.5" height="5.5" rx="1.6" />
    </Icon>
  ),
  plan: (
    <Icon>
      <rect x="3" y="5" width="18" height="16" rx="2.2" />
      <path d="M8 3v4M16 3v4M3 10h18" />
      <path d="M9 15.5h5.5M12.2 13l2.6 2.5-2.6 2.5" />
    </Icon>
  ),
  journal: (
    <Icon>
      <path d="M5 4.5h10.5A3.5 3.5 0 0 1 19 8v12H8.5A3.5 3.5 0 0 1 5 16.5z" />
      <path d="M8.5 8h7M8.5 12h7M8.5 16h4" />
    </Icon>
  ),
  notes: (
    <Icon>
      <path d="M6 3.5h8l5 5V20.5H6z" />
      <path d="M14 3.5V9h5" />
      <path d="M9 13h6M9 16.5h4" />
    </Icon>
  ),
  insights: (
    <Icon>
      <path d="M4 19V9M10 19V5M16 19v-7M22 19V3" />
      <path d="M2.5 19.5h20" />
    </Icon>
  ),
  progress: (
    <Icon>
      <path d="M8 21h8M12 17v4" />
      <path d="M7 4h10v4a5 5 0 0 1-10 0z" />
      <path d="M7 6H4.5a2.5 2.5 0 0 0 2.6 3.9M17 6h2.5a2.5 2.5 0 0 1-2.6 3.9" />
    </Icon>
  ),
  network: (
    <Icon>
      <circle cx="9.5" cy="8.5" r="3.4" />
      <path d="M3.5 20c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2" />
      <path d="M16 5.6a3.4 3.4 0 0 1 0 5.8M18.6 14.9c1.3.9 2.2 2.3 2.5 4.1" />
    </Icon>
  ),
  practice: (
    <Icon>
      <path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4l-3 16" />
    </Icon>
  ),
  settings: (
    <Icon>
      <path d="M4 7h9M17.5 7H20M4 17h4M12.5 17H20" />
      <circle cx="15" cy="7" r="2.4" />
      <circle cx="10" cy="17" r="2.4" />
    </Icon>
  ),
};

function SidebarGroup({group,compact,current,navButton}) {
  const key='apex.fold.sidebar.'+group;
  const [open,setOpen]=useState(()=>{
    try{return localStorage.getItem(key)!=='0';}catch{return true;}
  });
  const items=MODULES.filter(item=>item.group===group);
  const active=items.some(item=>item.id===current);
  function toggleGroup(){
    try{localStorage.setItem(key,open?'0':'1');}catch{}
    setOpen(!open);
  }
  return <>
    {compact?<span className="nav-group-label" aria-hidden/>:
      <button type="button" className="nav-group-label nav-group-toggle" aria-expanded={open}
        data-active={active} onClick={toggleGroup}>
        {group}<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
          <path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>}
    {(open||compact)&&items.map(item=>navButton(item.id))}
  </>;
}

export default function Sidebar({ current, onChange, pages, onPalette, onCapture, onReminders, reminderCount }) {
  // Collapsed state persists across reboots via settings.ui.sidebar.
  const [wideCollapsed,setWideCollapsed]=useState(false);
  const [narrow,setNarrow]=useState(()=>window.matchMedia('(min-width:761px) and (max-width:980px)').matches);
  const [narrowCollapsed,setNarrowCollapsed]=useState(()=>{
    try{return localStorage.getItem('apex.sidebar.narrow')!=='expanded';}catch{return true;}
  });
  const collapsed=narrow?narrowCollapsed:wideCollapsed;
  useEffect(()=>{
    const query=window.matchMedia('(min-width:761px) and (max-width:980px)');
    const update=()=>setNarrow(query.matches);
    query.addEventListener('change',update);
    return ()=>query.removeEventListener('change',update);
  },[]);
  const [version,setVersion]=useState('');
  useEffect(()=>{api.app?.version?.().then(setVersion).catch(()=>{});},[]);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  useEffect(() => {
    let mounted = true;
    api.settings?.get?.("ui.sidebar")?.then((v) => {
      if (mounted) setWideCollapsed(v === "collapsed");
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  function toggle() {
    const next = !collapsed;
    const value=next?'collapsed':'expanded';
    if(narrow){
      setNarrowCollapsed(next);
      try{localStorage.setItem('apex.sidebar.narrow',value);}catch{}
    }else{
      setWideCollapsed(next);
      api.settings?.set?.('ui.sidebar',value)?.catch(()=>{});
    }
  }
  useEffect(() => {
    document.documentElement.dataset.sidebar = collapsed ? "collapsed" : "expanded";
  }, [collapsed]);

  useEffect(() => {
    setMobileMoreOpen(false);
  }, [current]);

  const bell=<button className="reminder-bell" type="button" title="Reminders" aria-label="Reminders" onClick={()=>{setMobileMoreOpen(false);onReminders();}}>
    <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 6 2.5 8H3.5C3.5 15 6 15 6 9M10 20a2.5 2.5 0 0 0 4 0"/></svg>
    {!!reminderCount&&<i/>}</button>;
  const mobilePrimary = ["today", "plan", "focus", "journal"];
  const mobileSecondary = ["assistant", "notes", "progress", "network", "practice", "settings"];

  function navButton(key, compact = false) {
    const page = pages[key];
    if (!page) return null;
    const active = current === key;
    return (
      <button
        type="button"
        key={key}
        className={"nav-item" + (active ? " active" : "") + (compact ? " mobile-item" : "")}
        data-nav={key}
        onClick={() => onChange(key)}
        title={page.label}
        aria-label={page.label}
        aria-current={active ? "page" : undefined}
      >
        <span className="nav-icon" aria-hidden>{ICONS[key] || "•"}</span>
        <span className="nav-label">{page.label}</span>
      </button>
    );
  }

  return (
    <aside className={"sidebar" + (collapsed ? " collapsed" : "")}>
      <div className="brand" title={collapsed ? "APEX - click to expand" : ""}>
        {!collapsed && <><Mark/><span className="brand-text">Apex</span></>}
        {!collapsed&&bell}
        <button
          type="button"
          className="sidebar-collapse"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand" : "Collapse"}
        >
          {collapsed ? "›" : "‹"}
        </button>
      </div>
      <nav className="nav-list desktop-nav-list" aria-label="Primary navigation">
        {collapsed&&bell}
        {['Work','Personal','Growth','Preferences'].map(group=><SidebarGroup key={group} group={group} compact={collapsed} current={current} navButton={navButton}/>)}
      </nav>
      <nav className="mobile-nav-list" aria-label="Primary navigation">
        {mobilePrimary.map((key) => navButton(key, true))}
        <button
          type="button"
          className={"nav-item mobile-item" + (mobileSecondary.includes(current) ? " active" : "")}
          onClick={() => setMobileMoreOpen(true)}
          aria-expanded={mobileMoreOpen}
          aria-controls="mobile-more-menu"
        >
          <span className="nav-icon mobile-more-icon" aria-hidden>•••</span>
          <span className="nav-label">More</span>
        </button>
      </nav>
      <div className="sidebar-quick-wrap">
        <button type="button" className="nav-item nav-item-cmd" onClick={onCapture} aria-label="Capture a task, note or focus block" title="Quick capture"><span className="nav-icon" aria-hidden>{ICONS.notes}</span><span className="nav-label">Capture</span></button>
        {!collapsed&&version&&<span className="sidebar-version">Apex {version}</span>}
        <button
          type="button"
          className="nav-item nav-item-cmd"
          onClick={() => {
            setMobileMoreOpen(false);
            onPalette();
          }}
          title="Quick actions"
          aria-label="Open quick actions"
        >
          <span className="nav-icon" aria-hidden>+</span>
          <span className="nav-label">Quick actions</span>
        </button>
      </div>
      {mobileMoreOpen && (
        <div
          className="mobile-more-scrim"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMobileMoreOpen(false);
          }}
        >
          <div
            className="mobile-more-menu"
            id="mobile-more-menu"
            role="dialog"
            aria-modal="true"
            aria-label="More destinations"
          >
            <div className="mobile-more-head">
              <div>
                <small>APEX</small>
                <strong>More</strong>{bell}
              </div>
              <button
                type="button"
                className="ghost"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close more destinations"
              >
                Close
              </button>
            </div>
            <div className="mobile-more-links">
              {mobileSecondary.map((key) => navButton(key, true))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
