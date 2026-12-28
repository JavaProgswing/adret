import {Spot} from '../ui/Art.jsx';
import DayStep,{shiftDay} from '../ui/DayStep.jsx';
import WeekInsights from '../workspace/WeekInsights.jsx';
import DayRecap from '../workspace/DayRecap.jsx';
import Wrapped from '../workspace/Wrapped.jsx';
import SessionWeek from '../workspace/SessionWeek.jsx';
import {useSessionLog} from '../../hooks/useSessionLog.js';
import {TimeSummary,SessionStrip} from '../workspace/TimeSummary.jsx';
import useFocusState from '../../hooks/useFocusState.js';
import React,{useState,useEffect} from 'react';
import api from '../../lib/api.js';
import Progress from './Progress.jsx';
import {PageHeader,SegmentedTabs} from '../ui/ProductUI.jsx';
import {localDay} from '../workspace/WorkspaceControls.jsx';
export default function ProgressOverview({go}) {
  const [tab,setTab]=useState(()=>sessionStorage.getItem('adret.wrap')?'wrapped':'week'),[date,setDate]=useState(localDay()),[daily,setDaily]=useState(null),[error,setError]=useState('');
  const [weekEnd,setWeekEnd]=useState(localDay);
  // A recap notification opens the day it is about, or the week or month in Wrapped.
  useEffect(()=>{
    const show=()=>{
      let to;try{to=JSON.parse(sessionStorage.getItem('adret.recap'));}catch{}
      sessionStorage.removeItem('adret.recap');
      if(!to?.date)return;
      if(to.period==='day'){setDate(to.date);setWeekEnd(to.date);setTab('effort');return;}
      sessionStorage.setItem('adret.wrap',JSON.stringify(to));setTab('');requestAnimationFrame(()=>setTab('wrapped'));
    };
    show();window.addEventListener('adret:recap',show);
    return()=>window.removeEventListener('adret:recap',show);
  },[]);
  const [today,setToday]=useState(localDay);
  useEffect(()=>{
    const tick=setInterval(()=>{
      const next=localDay();
      if(today!==next){setToday(next);setDate(d=>d===today?next:d);setWeekEnd(d=>d===today?next:d);}
    },15000);
    return ()=>clearInterval(tick);
  },[today]);
  const {data:timed,error:logError}=useSessionLog({date});
  const {state}=useFocusState();
  useEffect(()=>{
    let alive=true;
    setDaily(null);
    api.workspace.daily(date).then(d=>{if(alive){setDaily(d);setError('');}}).catch(e=>{if(alive)setError(e.message);});
    return()=>{alive=false;};
  },[date,state.timer?.started_at]);
  const [areas,setAreas]=useState([]);
  useEffect(()=>{api.workspace.list().then(d=>setAreas(d.lanes.filter(l=>l.status==='active'))).catch(()=>{});},[]);
  // Tasks a session already names are not listed twice.
  const ticked=(timed?.completed||[]).filter(t=>!timed.rows.some(r=>r.task_id===t.id));
  return <div className="product-page progress-overview ws-page"><PageHeader eyebrow="Progress"><SegmentedTabs value={tab} onChange={setTab} label="Progress view" items={[{key:'week',label:'This week'},{key:'effort',label:'Day'},{key:'wrapped',label:'Wrapped'},{key:'milestones',label:'Milestones'}]}/></PageHeader>
    {(error||logError)&&<div className="product-notice" role="alert">{error||logError}</div>}
    {tab==='week'?<WeekInsights go={go} onDay={d=>{setDate(d);setWeekEnd(d);setTab('effort');}}/>:tab==='effort'?<><div className="progress-date-control"><DayStep value={date} onChange={d=>{setDate(d);if(d>weekEnd||d<=shiftDay(weekEnd,-7))setWeekEnd(d);}}/><span>{daily?.paused?'Time off — optional effort':daily?.breaks?.length?'Classes paused · personal plan continues':''}</span></div>
    <SessionWeek timer={state.timer} date={date} end={weekEnd} onChange={setDate}/>
    {daily?<>{!timed||timed.rows.length||ticked.length||state.timer?<TimeSummary log={timed} date={date} timer={state.timer}/>:<Spot name="cup" title={date===today?'Nothing timed yet today':'Nothing timed that day'} action={date===today&&<button type="button" className="ghost small" onClick={()=>go('focus')}>Start a timer</button>}/>}
    <DayRecap date={date} areas={areas} go={go}/>
    {(!!timed?.rows.length||ticked.length>0)&&<section className="day-done"><h2>What you did</h2>
      <SessionStrip key={date} plain timer={state.timer} go={go} rows={timed?.rows||[]} ticked={ticked}/>
    </section>}
    </>:<p className="muted">Loading your recorded effort…</p>}</>:tab==='wrapped'?<Wrapped go={go}/>:<Progress go={go}/>}
  </div>;
}
