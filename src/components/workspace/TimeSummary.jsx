import React,{useState,useRef} from 'react';
import api from '../../lib/api.js';
import {sessionChoice,sessionPayload} from '../../lib/session-actions.mjs';
import {Chevron} from '../ui/Options.jsx';
import {duration,names,useClock,currentTotals,timerSecondsOn} from '../../hooks/useSessionLog.js';

export function SymbolIcon({type,size=18}){
  const shapes={
    productive:<><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></>,
    rest:<><path d="M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 10h1a3 3 0 1 1 0 6h-1M8 3v3m5-3v3"/></>,
    leisure:<><path d="M4 13q1-7 5-7h6q4 0 5 7l1 4q0 5-6-1H9q-6 6-6 1zM7 11h4m-2-2v4m6-1h.1m2-2h.1"/></>,
    tasks:<><rect x="3" y="3" width="18" height="18" rx="5"/><path d="m7 12 3 3 7-7"/></>,
    play:<path d="M6 4v16l13-8Z" fill="currentColor"/>,
    tune:<><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></>
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" aria-hidden="true">{shapes[type]||shapes.productive}</svg>;
}

export function TimeSummary({log,timer,goal,compact=false,date}){
  const now=useClock(timer);
  const totals=currentTotals(log,timer,now,date);
  if(compact)return <div className="today-totals">
    {Object.keys(names).slice(0,3).map(type=><span key={type} data-kind={type}><SymbolIcon type={type} size={15}/>{names[type]} <b>{log?duration(totals[type]):'—'}</b>{goal>0&&type==='productive'&&' / '+duration(goal*60)}</span>)}
    <span data-kind="tasks"><SymbolIcon type="tasks" size={15}/>{log?.completed.length??'—'} done</span>
  </div>;
  return <section className="day-stats"  aria-label="Time by activity and tasks completed">
    {['productive','rest','leisure','tasks'].map(type=>{
      const done=type==='tasks',active=type===timer?.category&&(!date||timerSecondsOn(timer,date,now)>0);
      const count=new Set(log?.rows.filter(r=>r.category===type).map(r=>r.block_start)).size;
      return <div key={type} data-kind={type}>
        <span><SymbolIcon type={type} size={16}/>{done?'Tasks done':names[type]}{active&&<i className="time-live" title="Includes current timer"/>}</span>
        <strong>{!log?'—':done?log.completed.length:duration(totals[type])}</strong>
        {goal&&type==='productive'?<small>{Math.floor((totals[type]||0)*100/(60*goal))}% of {duration(goal*60)} goal</small>:
         <small>{done?(log?.completed[0]?.title||'No tasks closed'):active?'Timer running':count?count+(count===1?' session':' sessions'):'No sessions'}</small>}
      </div>;
    })}
  </section>;
}

function Session({r,compact,go,timer}){
  const date=new Date(r.started_at), end=new Date(r.block_end||r.ended_at);
  const fmt=d=>d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  const [open,expand]=useState(false),[error,fail]=useState(''),[busy,wait]=useState(false);
  const saving=useRef(false);
  const {minutes,resume,used}=sessionChoice(r);
  const [length,setLength]=useState(minutes);
  const valid=Number.isInteger(+length)&&+length>=5&&+length<=240;
  const reason={manual:'Manual',completed:'Finished',stopped:'Ended early',interrupted:'Switched',cancelled:'Cancelled',expired:'Finished'}[r.reason];
  async function start(){
    if(timer||saving.current||!valid)return;
    saving.current=true;wait(true);fail('');
    try{
      const result=await api.focus.start(sessionPayload(r,+length,Number(localStorage.getItem('apex.block.check')??10)));
      if(!result||result.ok===false)throw Error(result?.error||'Could not start this session.');
      expand(false);go('focus');
    }catch(e){fail(e.message.replace(/^.*?Error: /,''));}
    finally{saving.current=false;wait(false);}
  }
  return <article data-kind={r.category}>
    <button type="button" className="record-toggle" aria-expanded={open} onClick={()=>expand(!open)}>
      <time>{fmt(date)}{!compact&&<small>{date.toLocaleDateString([],{month:'short',day:'numeric'})}</small>}</time>
      <SymbolIcon type={r.category}/>
      <span><strong>{r.title}</strong><small>{[names[r.category]||r.category,r.task_id?(r.task_done?'Task done':'Linked task'):r.lane_id?'Plan area':'',reason,r.clipped?'Last hour only':''].filter(Boolean).join(' · ')}</small></span>
      <b>{duration(r.seconds)}{!compact&&r.planned_seconds>0&&<small>{used===r.seconds?'of ':'part of '}{duration(r.planned_seconds)}</small>}</b>
      <Chevron open={open}/>
    </button>
    {open&&<div className="record-detail">
      <small>{fmt(new Date(r.block_start))} – {fmt(end)} · {duration(used)} elapsed{r.planned_seconds?' of '+duration(r.planned_seconds):''}</small>
      {r.outcome&&r.outcome!==r.title&&<p>{r.outcome}</p>}
      {r.last_checkin&&<small>{r.last_checkin.replaceAll('_',' ')}</small>}
      {r.activity_review&&<small>Activity · {r.activity_review}</small>}
      {r.result&&<p>{r.result}</p>}
      <div className="desk-row">
        {timer?<button className="ghost small" onClick={()=>go('focus')}>View running timer</button>:
        ['productive','rest','leisure'].includes(r.category)&&<>
          <label>Minutes <input aria-label="Session minutes" type="number" min="5" max="240" value={length} onChange={e=>setLength(e.target.value)}/></label>
          <button type="button" disabled={busy||!valid} className="primary small" onClick={start}>{resume?'Resume':'Repeat'} {names[r.category].toLowerCase()}</button>
        </>}
        {r.task_id&&!r.task_done&&<button type="button" className="ghost small" onClick={()=>{sessionStorage.setItem('apex.plannerSearch',r.task_title||r.title);go('plan');}}>Open task</button>}
      </div>
      {!!r.task_done&&!timer&&<small>The original task stays complete.</small>}
      {error&&<p role="alert">{error}</p>}
    </div>}
  </article>;
}
export function SessionRows({rows=[],limit,compact=false,timer,go}){
  return <div className={'record-list'+(compact?' compact':'')}>{rows.slice(0,limit).map(r=><Session key={r.id} r={r} go={go} timer={timer} compact={compact}/>)}</div>;
}
