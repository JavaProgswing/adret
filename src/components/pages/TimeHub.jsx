import {usePage} from '../ui/Options.jsx';
import DailyLimits from '../DailyLimits.jsx';
import ZenMode from '../ZenMode.jsx';
import React,{useEffect,useState} from 'react';
import Focus from './Focus.jsx';
import useFocusState,{focusClock} from '../../hooks/useFocusState.js';
import {names,useSessionLog,useClock} from '../../hooks/useSessionLog.js';
import {SessionRows,TimeSummary} from '../workspace/TimeSummary.jsx';
import AccountabilityPanel from '../AccountabilityPanel.jsx';
import useAccountability from '../../hooks/useAccountability.js';
import Insights from './Insights.jsx';
import {PageHeader,SegmentedTabs} from '../ui/ProductUI.jsx';

const VIEWS=[{key:'focus',label:'Timer'},{key:'sessions',label:'Session history'},{key:'shield',label:'Protection'},{key:'activity',label:'App activity'},{key:'accountability',label:'Reminders'}];
export default function TimeHub({go,route}) {
  const [view,setView]=useState(route==='focus-accountability'?'accountability':route==='focus-shield'?'shield':route==='focus-activity'?'activity':route==='focus-sessions'?'sessions':'focus');
  useEffect(()=>{
    const showTimer=()=>setView('focus');
    const showExceptions=()=>setView('accountability');
    window.addEventListener('apex:show-timer',showTimer);
    window.addEventListener('apex:reminders',showExceptions);
    return ()=>{
      window.removeEventListener('apex:show-timer',showTimer);
      window.removeEventListener('apex:reminders',showExceptions);
    };
  },[]);
  const {state,error}=useFocusState();
  const [days,setDays]=useState(1),[filter,setFilter]=useState('all');
  const {data:log,error:failure}=useSessionLog({days:view==='sessions'?days:1});
  const timer=state.timer,now=useClock(view==='focus'?null:timer);
  const {state:accountability}=useAccountability();
  function navigate(page){
    if(VIEWS.some(v=>v.key===page))setView(page);
    else if(page==='insights'||page==='daily-detail')setView('activity');
    else go(page);
  }
  const rows=log?.rows.filter(r=>filter==='all'||r.category===filter)||[];
  const [entries,pager]=usePage(rows,8,days+filter);
  return <div className="product-page time-hub"><PageHeader eyebrow="Time & focus"><SegmentedTabs items={VIEWS} value={view} onChange={setView} label="Time workspace"/></PageHeader>
    {(failure||error)&&<div className="product-notice error" role="alert">{failure||error}</div>}
    {timer&&view!=='focus'&&<div className="time-running" data-kind={timer.category}><i/><div><strong>{timer.title}</strong><span>{names[timer.category]}</span></div><time>{focusClock(timer,now)}</time><button className="primary small" onClick={()=>setView('focus')}>Open timer</button></div>}
    {accountability?.exceptions.length>0&&view!=='accountability'&&<div className="time-exception-strip"><span>{accountability.exceptions.length} active · until {new Date(accountability.exceptions[0].expires_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span><button className="ghost small" onClick={()=>setView('accountability')}>View allowances</button></div>}
    {view==='shield'&&<><DailyLimits/><ZenMode openSignal={1} onExit={()=>setView('focus')}/></>}
    {view==='accountability'&&<AccountabilityPanel go={go}/>}
    {view==='focus'&&<Focus go={navigate} log={log} timer={timer}/>}
    {view==='activity'&&<Insights go={navigate} embedded/>}
    {view==='sessions'&&<section className="saved-sessions">
      <div className="block-between"><SegmentedTabs items={[{key:'hour',label:'Last hour'},{key:1,label:'Today'},{key:7,label:'7 days'},{key:30,label:'30 days'}]} value={days} onChange={setDays} label="Session history range"/>
        <select value={filter} aria-label="Session type" onChange={e=>setFilter(e.target.value)}><option value="all">All sessions</option>
          {['productive','rest','leisure'].map(k=><option key={k} value={k}>{names[k]}</option>)}</select></div>
      <TimeSummary log={log}/>
        {rows.length?<SessionRows timer={timer} go={navigate} rows={entries} limit={8}/>:<p className="subtle">Nothing timed in this period.</p>}
        {pager}
    </section>}
  </div>;
}
