import WeekInsights from '../workspace/WeekInsights.jsx';
import DayRecap from '../workspace/DayRecap.jsx';
import Wrapped from '../workspace/Wrapped.jsx';
import {usePage} from '../ui/Options.jsx';
import Fold from '../ui/Fold.jsx';
import SessionWeek from '../workspace/SessionWeek.jsx';
import {duration as elapsed,useSessionLog} from '../../hooks/useSessionLog.js';
import {TimeSummary,SessionRows} from '../workspace/TimeSummary.jsx';
import useFocusState from '../../hooks/useFocusState.js';
import React,{useState,useEffect} from 'react';
import api from '../../lib/api.js';
import Progress from './Progress.jsx';
import {PageHeader,SegmentedTabs} from '../ui/ProductUI.jsx';
import {DailyProgress,ProgressHistory,duration} from '../workspace/PlanProgress.jsx';
import {localDay} from '../workspace/WorkspaceControls.jsx';
export default function ProgressOverview({go}) {
  const [tab,setTab]=useState(()=>sessionStorage.getItem('apex.wrap')?'wrapped':'week'),[date,setDate]=useState(localDay()),[daily,setDaily]=useState(null),[error,setError]=useState('');
  const [weekEnd,setWeekEnd]=useState(localDay);
  // A recap notification opens the day it is about, or the week or month in Wrapped.
  useEffect(()=>{
    const show=()=>{
      let to;try{to=JSON.parse(sessionStorage.getItem('apex.recap'));}catch{}
      sessionStorage.removeItem('apex.recap');
      if(!to?.date)return;
      if(to.period==='day'){setDate(to.date);setWeekEnd(to.date);setTab('effort');return;}
      sessionStorage.setItem('apex.wrap',JSON.stringify(to));setTab('');requestAnimationFrame(()=>setTab('wrapped'));
    };
    show();window.addEventListener('apex:recap',show);
    return()=>window.removeEventListener('apex:recap',show);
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
  const [areas,setAreas]=useState([]),[saving,setSaving]=useState(false);
  useEffect(()=>{api.workspace.list().then(d=>setAreas(d.lanes.filter(l=>l.status==='active'))).catch(()=>{});},[]);
  async function log(fn){
    setSaving(true);
    try{await fn();setDaily(await api.workspace.daily(date));setError('');return true;}
    catch(e){setError(e.message);return false;}
    finally{setSaving(false);}
  }
  const [sessions,pager]=usePage(timed?.rows||[],6,date);
  const grouped=new Map();
  for(const row of timed?.rows||[]){
    if(!row.task_id)continue;
    const entry=grouped.get(row.task_id)||{...row,seconds:0};
    entry.seconds+=row.seconds;
    grouped.set(row.task_id,entry);
  }
  return <div className="product-page progress-overview ws-page"><PageHeader eyebrow="Progress"><SegmentedTabs value={tab} onChange={setTab} label="Progress view" items={[{key:'week',label:'This week'},{key:'effort',label:'Day'},{key:'wrapped',label:'Wrapped'},{key:'milestones',label:'Milestones'}]}/></PageHeader>
    {(error||logError)&&<div className="product-notice" role="alert">{error||logError}</div>}
    {tab==='week'?<WeekInsights go={go}/>:tab==='effort'?<><div className="progress-date-control"><label><input type="date" aria-label="Progress overview date" max={localDay()} value={date} onChange={e=>{if(e.target.value){setDate(e.target.value);setWeekEnd(e.target.value);}}}/></label><span>{daily?.paused?'Time off — optional effort':daily?.breaks?.length?'Classes paused · personal plan continues':''}</span></div>
    <SessionWeek timer={state.timer} date={date} end={weekEnd} onChange={setDate}/>
    {daily?<><TimeSummary log={timed} date={date} timer={state.timer}/>
    <DayRecap date={date} areas={areas} go={go}/>
    <Fold name="progress.tasks" className="effort-areas" title="Tasks" initial={!!(grouped.size||timed?.completed.length)} summary={(timed?.completed.length||0)+' completed · '+grouped.size+' timed'}>
      {!grouped.size&&!timed?.completed.length&&<p>No task timers or completed tasks for this day.</p>}
      {[...grouped.values()].map(t=><article className="effort-area" key={t.task_id}><div><strong>{t.title}</strong><p>{t.result||(t.outcome!==t.title?t.outcome:'')}</p></div><span>{timed.completed.some(c=>c.id===t.task_id)?'Completed':t.task_done?'Now complete':'Open'}</span><b>{elapsed(t.seconds)}{t.estimated_minutes?' / '+duration(t.estimated_minutes)+' est.':''}</b></article>)}
      {timed?.completed.filter(t=>!grouped.has(t.id)).map(t=><article key={t.id} className="effort-area"><div><strong>{t.title}</strong></div><span>Completed</span><b>{new Date(t.completed_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</b></article>)}
      <button className="ghost small" onClick={()=>go('plan')}>Open Planner</button>
    </Fold>
    <Fold name="progress.areas" className="effort-areas" title="Plan areas" summary={daily.done+' of '+daily.total+' done'}>
      <DailyProgress daily={daily} date={date} act={log} busy={saving} areas={areas}/>
    </Fold>
    <Fold name="progress.week" title="Week by area"><ProgressHistory daily={daily}/></Fold>
    {!!timed?.rows.length&&<Fold name="progress.sessions" title="Session log" summary={timed.rows.length+' saved'}><SessionRows timer={state.timer} go={go} rows={sessions}/>{pager}</Fold>}
    </>:<p className="muted">Loading your recorded effort…</p>}</>:tab==='wrapped'?<Wrapped go={go}/>:<Progress go={go}/>}
  </div>;
}
