import React,{useCallback,useEffect,useState} from 'react';
import api from '../../lib/api.js';
import AppIcon from '../ui/AppIcon.jsx';
import {Tile} from '../ui/Art.jsx';
import {prettyAppName} from '../../lib/appName.js';
import {showUndo} from '../../lib/celebrate.js';
import {duration} from './PlanProgress.jsx';

const HOUR=3600000;
const clock=ms=>new Date(ms).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
const hour=ms=>new Date(ms).toLocaleTimeString([],{hour:'numeric'});
const said=e=>String(e?.message||e).replace(/^.*?Error: /,'');

/** The day as two lines: what the PC saw, and what the timers covered. */
function Strip({day}){
  const all=[...day.strip,...day.timers];
  if(!all.length)return null;
  const from=Math.floor(Math.min(...all.map(s=>s.from))/HOUR)*HOUR,to=Math.max(from+4*HOUR,Math.ceil(Math.max(...all.map(s=>s.to))/HOUR)*HOUR);
  const at=ms=>(ms-from)/(to-from)*100+'%',hours=Math.round((to-from)/HOUR),step=Math.max(1,Math.ceil(hours/7));
  const bar=(rows,name)=><div className="day-line"><span>{name}</span><div>{rows.map(s=><i key={s.from+s.kind} data-kind={s.kind} title={clock(s.from)+' to '+clock(s.to)} style={{left:at(s.from),width:'calc('+(s.to-s.from)/(to-from)*100+'% - 1px)'}}/>)}</div></div>;
  return <div className="day-strip" role="img" aria-label={duration(day.work)+' of work and '+duration(day.play)+' of leisure on this PC'}>
    {day.strip.length>0&&bar(day.strip,'On this PC')}{bar(day.timers,'Timers')}
    <div className="day-line day-hours"><span/><div>{Array.from({length:Math.floor(hours/step)+1},(_,i)=>from+i*step*HOUR).filter(ms=>ms<to).map(ms=><small key={ms} style={{left:at(ms)}}>{hour(ms)}</small>)}</div></div>
    {day.strip.length>0&&<p><span data-kind="work">Work {duration(day.work)}</span><span data-kind="play">Leisure {duration(day.play)}</span></p>}
  </div>;
}

function Untimed({block,areas,tasks,save,busy}){
  const [target,setTarget]=useState('');
  const app=prettyAppName(block.app),name=block.topic||app;
  return <article className="work-row"><AppIcon app={block.app} size={32}/>
    <div className="row-text"><strong>{name}</strong><small>{clock(block.from)} to {clock(block.to)}{block.topic?' in '+app:''}</small></div>
    <select aria-label={'What '+name+' was for'} value={target} onChange={e=>setTarget(e.target.value)}>
      <option value="">No task</option>
      {tasks.length>0&&<optgroup label="Tasks">{tasks.map(t=><option key={t.id} value={'t'+t.id}>{t.title}</option>)}</optgroup>}
      {areas.length>0&&<optgroup label="Plan areas">{areas.map(a=><option key={a.id} value={'a'+a.id}>{a.title}</option>)}</optgroup>}
    </select>
    <button type="button" className="ghost small" disabled={busy} onClick={()=>save(block,name,target)}>Save {duration(block.minutes)}</button>
  </article>;
}

/** What is left of a day, each line with the button that settles it. */
export default function DayRecap({date,areas,go}){
  const [day,setDay]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const load=useCallback(()=>api.focus.day(date).then(d=>{setDay(d);}).catch(e=>setError(said(e))),[date]);
  useEffect(()=>{
    setDay(null);setError('');load();
    const off=api.quick.onChanged?.(load),timer=api.timer.onUpdate?.(load),changed=api.focus.onChanged?.(load);
    window.addEventListener('apex:tasks-changed',load);
    return()=>{off?.();timer?.();changed?.();window.removeEventListener('apex:tasks-changed',load);};
  },[load]);
  if(!day||day.date!==date)return error?<div className="product-notice error" role="alert">{error}</div>:null;
  async function act(fn){
    setBusy(true);setError('');
    try{const r=await fn();if(r?.ok===false)throw Error(r.error);window.dispatchEvent(new Event('apex:tasks-changed'));return true;}
    catch(e){setError(said(e));return false;}
    finally{setBusy(false);}
  }
  const edit=async(label,rows,patch)=>{if(await act(()=>api.quick.edit({label,changes:rows.map(t=>({id:t.id,title:t.title,patch:patch||t.patch}))})))showUndo(label);};
  const save=(block,name,target)=>act(()=>api.focus.manual({mode:'focus',title:name,outcome:name,task_id:target[0]==='t'?+target.slice(1):null,lane_id:target[0]==='a'?+target.slice(1):null,
    planned_minutes:block.minutes,end:new Date(block.to).toISOString()}));
  const move='Move to '+day.to;
  return <div className="day-recap">
    <Strip day={day}/>
    {error&&<div className="product-notice error" role="alert">{error}</div>}
    {day.untimed.length>0&&!day.running&&<section className="work-list"><header><h2>Work without a timer</h2></header>
      {day.untimed.map(b=><Untimed key={b.from} block={b} areas={areas} tasks={day.open} save={save} busy={busy}/>)}</section>}
    {day.open.length>0&&<section className="work-list"><header><h2>Still open</h2>
      {day.open.length>1&&<button type="button" className="ghost small" disabled={busy} onClick={()=>edit(day.open.length+' tasks moved to '+day.to,day.open)}>Move all to {day.to}</button>}</header>
      {day.open.map(t=><article className="work-row" key={t.id}><Tile of={[t.title,t.category]}/>
        <div className="row-text"><strong>{t.title}</strong>{t.due&&t.due<date&&<small>Due {new Date(t.due+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'})}</small>}</div>
        <button type="button" className="ghost small" disabled={busy} onClick={()=>edit('“'+t.title+'” done',[t],{done:true})}>Done</button>
        <button type="button" className="ghost small" disabled={busy} onClick={()=>edit('“'+t.title+'” moved to '+day.to,[t])}>{move}</button>
      </article>)}
      {day.more>0&&<button type="button" className="ghost small" onClick={()=>go('tasks')}>{day.more} more in Tasks</button>}
    </section>}
    {day.missed.length>0&&!day.running&&<section className="work-list"><header><h2>Not started</h2></header>
      {day.missed.map(a=><article className="work-row" key={a.id}><Tile of={[a.title]} other="book"/>
        <div className="row-text"><strong>{a.title}</strong>{a.next&&<small>{a.next}</small>}</div>
        <button type="button" className="ghost small" disabled={busy} onClick={async()=>{if(await act(()=>api.focus.start({mode:'focus',title:a.title,outcome:a.next||a.title,lane_id:a.id,planned_minutes:a.minutes,checkin_minutes:Number(localStorage.getItem('apex.block.check')??10)})))go('focus');}}>Start {a.minutes} min</button>
      </article>)}</section>}
  </div>;
}
