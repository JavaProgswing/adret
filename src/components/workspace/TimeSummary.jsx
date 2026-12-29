import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {sessionChoice,sessionPayload} from '../../lib/session-actions.mjs';
import {Chevron} from '../ui/Options.jsx';
import BlockRecap,{useBlockRecaps} from './BlockRecap.jsx';
import AppIcon from '../ui/AppIcon.jsx';
import {Tile} from '../ui/Art.jsx';
import {prettyAppName} from '../../lib/appName.js';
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

export function TimeSummary({log,timer,goal,compact=false,date,children}){
  const now=useClock(timer);
  const totals=currentTotals(log,timer,now,date);
  if(compact)return <div className="today-totals">
    {Object.keys(names).slice(0,3).map(type=><span key={type} data-kind={type}><SymbolIcon type={type} size={15}/>{names[type]} <b>{log?duration(totals[type]):'—'}</b>{goal>0&&type==='productive'&&' / '+duration(goal*60)}</span>)}
    <span data-kind="tasks"><SymbolIcon type="tasks" size={15}/>{log?.completed.length??'—'} done</span>{children}
  </div>;
  return <section className="day-stats"  aria-label="Time by activity and tasks completed">
    {['productive','rest','leisure','tasks'].map(type=>{
      const done=type==='tasks',active=type===timer?.category&&(!date||timerSecondsOn(timer,date,now)>0);
      const count=new Set(log?.rows.filter(r=>r.category===type).map(r=>r.block_start)).size;
      return <div key={type} data-kind={type}>
        <span><SymbolIcon type={type} size={16}/>{done?'Tasks done':names[type]}</span>
        <strong>{!log?'—':done?log.completed.length:duration(totals[type])}</strong>
        {goal&&type==='productive'?<small>{Math.floor((totals[type]||0)*100/(60*goal))}% of {duration(goal*60)} goal</small>:
         <small>{done?(date?'':log?.completed[0]?.title||''):active?'Timer running':count?count+(count===1?' session':' sessions'):''}</small>}
      </div>;
    })}
  </section>;
}

/** What a session says about itself, and starting it again. */
function useSession(r,{go,timer,onStarted,recap}){
  const date=new Date(r.started_at), end=new Date(r.block_end||r.ended_at);
  const fmt=d=>d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  const [error,fail]=useState(''),[busy,wait]=useState(false);
  const saving=useRef(false);
  const {minutes,resume}=sessionChoice(r);
  const [length,setLength]=useState(minutes);
  const valid=Number.isInteger(+length)&&+length>=5&&+length<=240;
  const reason={manual:'Manual',completed:'Finished',stopped:'Ended early',interrupted:'Switched',cancelled:'Cancelled',expired:'Finished'}[r.reason];
  // Only what the row does not say already: a session called Focus needs no "Focus" under it.
  const kind=names[r.category]||r.category,seen=r.activity;
  const about=[r.category!=='productive'&&kind!==r.title&&kind,r.task_done&&'Task done',reason!=='Finished'&&reason,r.clipped&&'Last hour only'].filter(Boolean).join(' · ');
  async function start(){
    if(timer||saving.current||!valid)return;
    saving.current=true;wait(true);fail('');
    try{
      const result=await api.focus.start(sessionPayload(r,+length,Number(localStorage.getItem('adret.block.check')??10)));
      if(!result||result.ok===false)throw Error(result?.error||'Could not start this session.');
      onStarted?.();go('focus');
    }catch(e){fail(e.message.replace(/^.*?Error: /,''));}
    finally{saving.current=false;wait(false);}
  }
  return {fmt,date,end,about,seen,error,facts:<>
      {r.outcome&&r.outcome!==r.title&&<p>{r.outcome}</p>}{r.result&&r.result!==r.outcome&&<p>{r.result}</p>}
      <ul><li>{fmt(new Date(r.block_start))} to {fmt(end)}</li>
        {seen?.app&&<li><AppIcon app={seen.app} size={18}/>{prettyAppName(seen.app)||seen.app}</li>}
        {seen?.idle>=60000&&<li>{duration(seen.idle/1000)} away</li>}
        {seen?.drift>=60000&&<li data-warn>{duration(seen.drift/1000)} off task</li>}</ul>
      <BlockRecap recap={recap} small/>
      {(!timer||r.task_id&&!r.task_done)&&<div className="record-do">
        {!timer&&['productive','rest','leisure'].includes(r.category)&&<><button type="button" disabled={busy||!valid} className="primary small" onClick={start}>{resume?'Resume':'Repeat'}</button>
          <label><input aria-label="Minutes" type="number" min="5" max="240" value={length} onChange={e=>setLength(e.target.value)}/> min</label></>}
        {r.task_id&&!r.task_done&&<button type="button" className="ghost small" onClick={()=>{sessionStorage.setItem('adret.plannerSearch',r.task_title||r.title);go('plan');}}>Open task</button>}
      </div>}
      {error&&<p role="alert">{error}</p>}</>};
}
function Session({r,compact,go,timer}){
  const [open,expand]=useState(false),{fmt,date,about,facts}=useSession(r,{go,timer,onStarted:()=>expand(false)});
  return <article data-kind={r.category} data-open={open||undefined}>
    <button type="button" className="record-toggle" aria-expanded={open} onClick={()=>expand(!open)}>
      <time>{fmt(date)}{!compact&&<small>{date.toLocaleDateString([],{month:'short',day:'numeric'})}</small>}</time>
      <SymbolIcon type={r.category}/>
      <span><strong>{r.title}</strong>{about&&<small>{about}</small>}</span>
      <b>{duration(r.seconds)}{!compact&&r.planned_seconds>r.seconds+59&&<small>of {duration(r.planned_seconds)}</small>}</b>
      <Chevron open={open}/>
    </button>
    {open&&<div className="record-detail">{facts}</div>}
  </article>;
}
/** A card that would open past the edge pulls the strip along, so all of it can be reached. */
function follow(e){
  const card=e.currentTarget,strip=card.closest('.session-strip'),until=performance.now()+460;
  if(!strip||card.dataset.follow)return;
  card.dataset.follow='1';
  const step=()=>{
    const c=card.getBoundingClientRect(),s=strip.getBoundingClientRect(),over=c.right-s.right+2;
    if(over>0)strip.scrollLeft+=over;else if(c.left<s.left)strip.scrollLeft+=c.left-s.left-2;
    if(performance.now()<until&&card.matches(':hover,:focus-within,[data-open]'))requestAnimationFrame(step);else delete card.dataset.follow;
  };
  requestAnimationFrame(step);
}
/** One session in the strip: a slim card that opens sideways under the pointer, on focus, or for good on a click. */
function SessionCard({r,go,timer,open,onOpen,recap}){
  const {fmt,date,about,facts}=useSession(r,{go,timer,recap}),planned=Math.max(r.planned_seconds||0,r.seconds,1);
  return <article className="strip-card" data-kind={r.category} data-open={open||undefined} onPointerEnter={follow} onFocus={follow}>
    <button type="button" aria-expanded={open} onClick={onOpen}>
      <span><SymbolIcon type={r.category} size={20}/><time>{fmt(date)}</time></span>
      <b>{duration(r.seconds)}</b><strong>{r.title}</strong><small>{about}</small>
      <i aria-hidden="true"><u style={{width:100*r.seconds/planned+'%'}}/></i></button>
    <div className="strip-more record-detail">{facts}</div>
  </article>;
}
/** A plain mouse wheel moves a strip sideways until it reaches an end, then the page scrolls as usual. */
function useStrip(){
  const strip=useRef(null);
  useEffect(()=>{
    const el=strip.current;if(!el)return;
    const wheel=e=>{
      if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
      const end=el.scrollWidth-el.clientWidth;
      if(end<2||e.deltaY<0&&el.scrollLeft<=0||e.deltaY>0&&el.scrollLeft>=end-1)return;
      e.preventDefault();el.scrollLeft+=e.deltaY;
    };
    el.addEventListener('wheel',wheel,{passive:false});
    return ()=>el.removeEventListener('wheel',wheel);
  },[]);
  return strip;
}
/** `ticked` are finished tasks no session names; `plain` is for one day whose date is already said above. */
export function SessionStrip({rows=[],ticked=[],plain=false,timer,go}){
  const [open,setOpen]=useState(null),strip=useStrip(),{found}=useBlockRecaps(rows);
  const days=[];
  for(const r of rows){const day=new Date(r.started_at).toDateString();if(days.at(-1)?.day!==day)days.push({day,rows:[]});days.at(-1).rows.push(r);}
  const card=r=><SessionCard key={r.id} r={r} recap={found[r.block_start]} go={go} timer={timer} open={open===r.id} onOpen={()=>setOpen(open===r.id?null:r.id)}/>;
  if(plain)return <div className="session-strip" ref={strip}><section><div>
    {[...rows.map(r=>[r.started_at,card(r)]),...ticked.map(t=>[t.completed_at,<article className="strip-card strip-done" data-kind="tasks" key={'t'+t.id}><div>
      <span><SymbolIcon type="tasks" size={20}/><time>{new Date(t.completed_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></span><b>Done</b><strong title={t.title}>{t.title}</strong></div></article>])]
      .sort((a,b)=>new Date(b[0])-new Date(a[0])).map(([,c])=>c)}</div></section></div>;
  return <div className="session-strip" ref={strip}>{days.map(d=>{
    const work=d.rows.filter(r=>r.category==='productive').reduce((n,r)=>n+r.seconds,0),date=new Date(d.day);
    return <section key={d.day} aria-label={date.toDateString()}><header><strong>{date.toDateString()===new Date().toDateString()?'Today':date.toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'})}</strong>{work>0&&<small>{duration(work)} focus</small>}</header>
      <div>{d.rows.map(card)}</div></section>;})}</div>;
}
export function SessionRows({rows=[],limit,compact=false,timer,go}){
  return <div className={'record-list'+(compact?' compact':'')}>{rows.slice(0,limit).map(r=><Session key={r.id} r={r} go={go} timer={timer} compact={compact}/>)}</div>;
}
/** Where the focus time went, by what it was called: slim cards, widest share first, that open like the sessions do. */
export function TopWork({rows,timer,go}){
  const [open,setOpen]=useState(''),[busy,wait]=useState(false),[error,fail]=useState(''),strip=useStrip();
  const by=new Map();
  for(const r of rows)if(r.category==='productive'){
    const t=by.get(r.title)||{title:r.title,seconds:0,times:0,longest:0,last:r};
    t.seconds+=r.seconds;t.times++;t.longest=Math.max(t.longest,r.seconds);if(r.started_at>t.last.started_at)t.last=r;by.set(r.title,t);
  }
  const top=[...by.values()].sort((a,b)=>b.seconds-a.seconds).slice(0,12),total=[...by.values()].reduce((n,t)=>n+t.seconds,0);
  async function again(t){
    wait(true);fail('');
    try{
      const result=await api.focus.start(sessionPayload(t.last,sessionChoice(t.last).minutes,Number(localStorage.getItem('adret.block.check')??10)));
      if(!result||result.ok===false)throw Error(result?.error||'Could not start this.');
      go('focus');
    }catch(e){fail(e.message.replace(/^.*?Error: /,''));}finally{wait(false);}
  }
  if(top.length<2)return null;
  return <section className="top-work"><h3>Where focus went</h3><div className="session-strip" ref={strip}><section><div>
    {top.map(t=><article key={t.title} className="strip-card strip-work" data-kind="productive" data-open={open===t.title||undefined} onPointerEnter={follow} onFocus={follow}>
      <button type="button" aria-expanded={open===t.title} onClick={()=>setOpen(open===t.title?'':t.title)}>
        <span><Tile of={[t.title]} other="target"/><time>{Math.max(1,Math.round(100*t.seconds/total))}%</time></span>
        <b>{duration(t.seconds)}</b><strong>{t.title}</strong><i aria-hidden="true"><u style={{width:100*t.seconds/top[0].seconds+'%'}}/></i></button>
      <div className="strip-more record-detail"><ul><li>{t.times===1?'1 session':t.times+' sessions'}</li>{t.times>1&&<li>{duration(t.seconds/t.times)} on average</li>}{t.times>1&&<li>{duration(t.longest)} at the longest</li>}
        <li>Last on {new Date(t.last.started_at).toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'})}</li></ul>
        {!timer&&<div className="record-do"><button type="button" className="primary small" disabled={busy} onClick={()=>again(t)}>Start again</button></div>}{error&&open===t.title&&<p role="alert">{error}</p>}</div>
    </article>)}</div></section></div></section>;
}
