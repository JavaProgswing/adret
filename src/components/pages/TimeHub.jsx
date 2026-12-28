import {usePage} from '../ui/Options.jsx';
import DailyLimits from '../DailyLimits.jsx';
import PastRecaps from '../PastRecaps.jsx';
import Shield from '../Shield.jsx';
import React,{useEffect,useState} from 'react';
import Focus from './Focus.jsx';
import useFocusState,{focusClock} from '../../hooks/useFocusState.js';
import api from '../../lib/api.js';
import {names,useSessionLog,useClock} from '../../hooks/useSessionLog.js';
import {SessionStrip,TimeSummary,TopWork} from '../workspace/TimeSummary.jsx';
import AccountabilityPanel from '../AccountabilityPanel.jsx';
import useAccountability from '../../hooks/useAccountability.js';
import Insights from './Insights.jsx';
import DayStep from '../ui/DayStep.jsx';
import {localDay} from '../workspace/WorkspaceControls.jsx';
import {PageHeader,SegmentedTabs} from '../ui/ProductUI.jsx';

const VIEWS=[{key:'focus',label:'Timer'},{key:'sessions',label:'Session history'},{key:'shield',label:'Protection'},{key:'activity',label:'App activity'},{key:'accountability',label:'Reminders'}];
export default function TimeHub({go,route}) {
  const [view,setView]=useState(route==='focus-accountability'?'accountability':route==='focus-shield'?'shield':route==='focus-activity'?'activity':route==='focus-sessions'?'sessions':'focus');
  useEffect(()=>{
    const showTimer=()=>setView('focus');
    const showExceptions=()=>setView('accountability');
    window.addEventListener('adret:show-timer',showTimer);
    window.addEventListener('adret:reminders',showExceptions);
    return ()=>{
      window.removeEventListener('adret:show-timer',showTimer);
      window.removeEventListener('adret:reminders',showExceptions);
    };
  },[]);
  const {state,error}=useFocusState();
  const [days,setDays]=useState(1),[end,setEnd]=useState(null),[filter,setFilter]=useState('all');
  const {data:log,error:failure}=useSessionLog(view==='sessions'?{days,...(end&&days!=='hour'?{date:end}:{})}:{days:1});
  const timer=state.timer,now=useClock(view==='focus'?null:timer);
  const {state:accountability}=useAccountability();
  function navigate(page){
    if(VIEWS.some(v=>v.key===page))setView(page);
    else if(page==='insights'||page==='daily-detail')setView('activity');
    else go(page);
  }
  const rows=log?.rows.filter(r=>filter==='all'||r.category===filter)||[];
  const [entries,pager]=usePage(rows,24,days+filter+end);
  return <div className="product-page time-hub"><PageHeader eyebrow="Time & focus"><SegmentedTabs items={VIEWS} value={view} onChange={setView} label="Time workspace"/></PageHeader>
    {(failure||error)&&<div className="product-notice error" role="alert">{failure||error}</div>}
    {timer&&view!=='focus'&&<div className="time-running" data-kind={timer.category}><i/><div><strong>{timer.title}</strong>{names[timer.category]!==timer.title&&<span>{names[timer.category]}</span>}</div><time>{focusClock(timer,now)}</time><button className="primary small" onClick={()=>setView('focus')}>Open timer</button></div>}
    {accountability?.exceptions.length>0&&view!=='accountability'&&<div className="time-exception-strip"><span>Reminders paused until {new Date(accountability.exceptions.at(-1).expires_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span><button className="ghost small" onClick={()=>api.accountability.resume()}>Resume</button></div>}
    {view==='shield'&&<div className="shield-view"><Shield/><DailyLimits/></div>}
    {view==='accountability'&&<AccountabilityPanel go={go}/>}
    {view==='focus'&&<Focus go={navigate} log={log} timer={timer}/>}
    {view==='activity'&&<Insights go={navigate} embedded/>}
    {view==='sessions'&&<section className="saved-sessions">
      <div className="block-between"><SegmentedTabs items={[{key:'hour',label:'Last hour'},{key:1,label:'Day'},{key:7,label:'7 days'},{key:30,label:'30 days'}]} value={days} onChange={setDays} label="Session history range"/>
        {days!=='hour'&&<DayStep value={end||localDay()} days={days} first={log?.first} onChange={d=>setEnd(d===localDay()?null:d)}/>}
        <select value={filter} aria-label="Session type" onChange={e=>setFilter(e.target.value)}><option value="all">All sessions</option>
          {['productive','rest','leisure'].map(k=><option key={k} value={k}>{names[k]}</option>)}</select></div>
      <TimeSummary log={log}/>
        {rows.length?<SessionStrip timer={timer} go={navigate} rows={entries}/>:log&&<div className="nothing-saved"><p className="subtle">Nothing timed {days==='hour'?'in the last hour':days===1?'on this day':'in these days'}.</p>
          {log.before&&filter==='all'&&<button type="button" className="ghost small" onClick={()=>{setDays(1);setEnd(log.before);}}>Last saved day</button>}</div>}
        {pager}
        <TopWork rows={rows} timer={timer} go={navigate}/>
        <PastRecaps/>
    </section>}
  </div>;
}
