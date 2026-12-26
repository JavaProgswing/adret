import React,{useEffect,useState} from 'react';
import Fold from '../ui/Fold.jsx';
import api from '../../lib/api.js';
import {localDay} from './WorkspaceControls.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {duration,names,useClock,timerSecondsOn} from '../../hooks/useSessionLog.js';
import {SymbolIcon} from './TimeSummary.jsx';

const units=['productive','rest','leisure'];
const periods=['day','week','month'].map(key=>({key,label:key[0].toUpperCase()+key.slice(1)}));
const stamp=day=>new Date(day+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'});
const rangeTitle=r=>r.period==='day'?(r.to===localDay()?'Today':stamp(r.from)):stamp(r.from)+' – '+stamp(r.to);

export default function Wrapped({go}){
  const [unit,setPeriod]=useState('week'),[day,setDate]=useState(localDay);
  useEffect(()=>{
    try{
      const start=JSON.parse(sessionStorage.getItem('apex.wrap'));
      if(start){setPeriod(start.period);setDate(start.date);}
    }catch{}finally{sessionStorage.removeItem('apex.wrap');}
  },[]);
  const [data,set]=useState(null),[version,refresh]=useState(0),[error,fail]=useState('');
  const [today,resetToday]=useState(localDay);
  const reload=()=>refresh(i=>i+1);
  useEffect(()=>{
    let alive=true,rev=0;
    async function load(){
      const current=++rev;
      try{
        const [r,timer]=await Promise.all([api.focus.wrapped({date:day,period:unit,withRhythm:true}),api.timer.active()]);
        if(!alive||current!==rev)return;
        set({...r,timer,requested:day});fail('');
      }catch(e){if(alive&&current===rev)fail(e.message);}
    }
    load();
    const off=api.timer.onUpdate(load),changed=api.focus.onChanged(load);
    const poll=setInterval(()=>{if(localDay()!==today){resetToday(localDay());setDate(d=>d===today?localDay():d);}else load();},30000);
    const events=['apex:tasks-changed','apex:routine-change','focus'];
    events.forEach(e=>window.addEventListener(e,load));
    return()=>{alive=false;clearInterval(poll);off?.();changed?.();events.forEach(e=>window.removeEventListener(e,load));};
  },[unit,day,version,today]);
  const now=useClock(data?.timer);
  if(error)return <div role="alert" className="desk-row">{error}<button className="ghost" onClick={reload}>Retry</button></div>;
  if(!data||data.period!==unit||data.requested!==day)return <p role="status">Loading totals…</p>;
  const r=data,totals={...r.totals},current=r.to===today?r.timer:null;
  const delta=current?Math.max(0,timerSecondsOn(current,today,now)-(r.live?.seconds||0)):0;
  if(current&&units.includes(current.category))totals[current.category]+=delta;
  const chart=r.days.map(d=>({...d,productive:d.productive+(d.date===today&&current?.category==='productive'?delta:0)}));
  const peak=chart.reduce((a,b)=>b.productive>a.productive?b:a);
  const goal=r.goalMinutes*60;
  const goalDays=chart.filter(d=>d.productive>=goal).length;
  const focusDays=chart.filter(d=>d.productive>0).length;
  const total=units.reduce((n,k)=>n+totals[k],0);
  function ask(){
    sessionStorage.setItem('apex.assistantStart',JSON.stringify({mode:'overview',period:unit,date:r.to}));go('assistant');
  }
  function openDay(value){
    // When returning to the current period, keep today available for check-ins.
    if(unit!=='day'&&value===r.next){
      const last=new Date(value+'T12:00:00');
      if(unit==='week')last.setDate(last.getDate()+6);
      else last.setMonth(last.getMonth()+1,0);
      value=localDay(last)>today?today:localDay(last);
    }
    setDate(value);
  }
  return <section className="wrap-sheet">
    <div className="block-between wrap-switch">
      <SegmentedTabs items={periods} label="Recap period" value={unit} onChange={setPeriod}/>
      <div className="desk-row">
        <button className="ghost small" aria-label={'Previous '+unit} onClick={()=>openDay(r.prev)}>‹</button>
        <strong>{rangeTitle(r)}</strong>
        <button className="ghost small" aria-label={'Next '+unit} disabled={!r.next} onClick={()=>openDay(r.next)}>›</button>
        {r.to!==today&&<button className="ghost small" onClick={()=>openDay(today)}>Today</button>}
      </div>
      <button className="ghost small" onClick={ask}>Recap</button>
    </div>
    <div className="wrap-metrics">{units.map(k=><div key={k} data-kind={k}>
      <span><SymbolIcon type={k} size={16}/>{names[k]}{current?.category===k&&<small>Live</small>}</span><b>{duration(totals[k])}</b>
    </div>)}<div data-kind="tasks"><span><SymbolIcon type="tasks" size={16}/>Tasks done</span><b>{r.tasks}</b></div></div>
    {total>0&&<div className="wrap-strip">{units.map(k=><i key={k} data-kind={k} style={{width:100*totals[k]/total+'%'}}/>)}</div>}
    <div className="wrap-line">{r.goals>0&&<span>{r.goals} {r.goals===1?'plan area':'plan areas'} done</span>}{!!r.attempts&&<span>Practice · {r.solved} solved in {r.attempts} {r.attempts===1?'attempt':'attempts'}</span>}
      {!!r.projects.length&&<span>{r.projects.length} {r.projects.length===1?'project':'projects'} finished</span>}
      {unit!=='day'&&<span>{focusDays} {focusDays===1?'focus day':'focus days'}</span>}
      {goal>0&&<span>{unit==='day'?(totals.productive>=goal?'Focus goal reached':duration(goal-totals.productive)+' to goal'):goalDays+' / '+chart.length+' days at '+duration(goal)+' focus'}</span>}
    </div>
    {unit!=='day'&&<div className="wrap-chart">
      <div className="block-between"><h3>Focus by day</h3>{peak.productive>0&&<span>Best day · {stamp(peak.date)} · {duration(peak.productive)}</span>}</div>
      <div className="wrap-bars">{chart.map((d,i)=>{
        const hint=stamp(d.date)+' · '+duration(d.productive)+' focused · '+d.tasks+' tasks';
        return <button key={d.date} type="button" aria-label={hint} title={hint} onClick={()=>{setDate(d.date);setPeriod('day');}}>
          <i style={{height:Math.max(2,d.productive/Math.max(peak.productive,1)*90),opacity:d.productive?1:0.18}}/>
          <small>{chart.length<12||i%5===0?+d.date.slice(-2):''}</small></button>;
      })}</div>
    </div>}
    {r.rhythm&&(r.rhythm.weekday||r.rhythm.weekend)&&<section className="focus-pattern">
      <div className="block-between"><h3>When you usually start</h3><small>Completed timers · last 28 days</small></div>
      {['weekday','weekend'].map(key=>{
        const slot=r.rhythm[key];if(!slot)return null;
        return <div className="desk-row" key={key}>
          <strong>{key==='weekday'?'Weekdays':'Weekends'} · {slot.at}</strong>
          <span className="subtle fill">{slot.days} days near this time · usually {slot.minutes} min</span>
          <button disabled={!!current} className="ghost small" onClick={()=>{
            sessionStorage.setItem('apex.focusPreset',JSON.stringify({minutes:slot.minutes}));go('focus');
          }}>Set {slot.minutes} min timer</button>
        </div>;
      })}
    </section>}
    <div className="wrap-highlights">
      <section>{!!r.projects.length&&<><h3>Projects finished</h3>{r.projects.slice(0,4).map((p,i)=><div key={i}>{p.title}</div>)}</>}<h3>Completed tasks</h3>{r.finished.map((t,i)=><div key={i}>{t}</div>)}{!r.tasks&&<small>No completed tasks</small>}{r.tasks>5&&<small>+ {r.tasks-5} more</small>}</section>
      <section><h3>Focus by area</h3>{r.topAreas.map((a,i)=><div key={i}><span>{a.title}</span><b>{duration(a.seconds)}</b></div>)}{!r.topAreas.length&&<small>No linked sessions</small>}</section>
    </div>
    {r.activity.active>0&&<Fold name="wrapped.apps" title="Apps" summary={duration(r.activity.active)+' active'}>
      {r.apps.map(a=><div className="wrap-app" key={a.name}><span>{a.name}</span><small>{duration(a.active)}</small></div>)}
    </Fold>}
  </section>;
}
