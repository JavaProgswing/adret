import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {localDay} from './WorkspaceControls.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {duration,useClock,timerSecondsOn} from '../../hooks/useSessionLog.js';
import AppIcon from '../ui/AppIcon.jsx';
import {Spot} from '../ui/Art.jsx';
import {DayScene} from '../ui/Scenes.jsx';
import {shiftDay} from '../ui/DayStep.jsx';
import {prettyAppName} from '../../lib/appName.js';

const units=['productive','rest','leisure'];
const periods=['day','week','month'].map(key=>({key,label:key[0].toUpperCase()+key.slice(1)}));
const at=day=>new Date(day+'T12:00:00'),say=(day,look)=>at(day).toLocaleDateString([],look);
const long={weekday:'long',day:'numeric',month:'long'};
// "This week", "Last week" and "December" read better than a pair of dates.
function rangeTitle(r,today){
  if(r.period==='day')return r.from===today?'Today':r.from===shiftDay(today,-1)?'Yesterday':say(r.from,long);
  if(r.period==='month')return say(r.from,{month:'long',...(r.from.slice(0,4)!==today.slice(0,4)&&{year:'numeric'})});
  if(r.to===today)return 'This week';
  if(r.next&&shiftDay(r.next,6)>=today)return 'Last week';
  return say(r.from,{day:'numeric',month:'short'})+' to '+say(r.to,{day:'numeric',month:'short'});
}
// Minutes are enough once there is an hour.
const time=s=>duration(s<60?s:Math.round(s/60)*60);

export default function Wrapped({go}){
  const [unit,setPeriod]=useState('week'),[day,setDate]=useState(localDay);
  useEffect(()=>{
    try{
      const start=JSON.parse(sessionStorage.getItem('adret.wrap'));
      if(start){setPeriod(start.period);setDate(start.date);}
    }catch{}finally{sessionStorage.removeItem('adret.wrap');}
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
    const events=['adret:tasks-changed','adret:routine-change','focus'];
    events.forEach(e=>window.addEventListener(e,load));
    return()=>{alive=false;clearInterval(poll);off?.();changed?.();events.forEach(e=>window.removeEventListener(e,load));};
  },[unit,day,version,today]);
  const now=useClock(data?.timer);
  if(error)return <div role="alert" className="desk-row">{error}<button className="ghost" onClick={reload}>Retry</button></div>;
  if(!data||data.period!==unit||data.requested!==day)return <p role="status">Loading totals…</p>;
  const r=data,totals={...r.totals},current=r.to===today?r.timer:null;
  const delta=current?Math.max(0,timerSecondsOn(current,today,now)-(r.live?.seconds||0)):0;
  if(current&&units.includes(current.category))totals[current.category]+=delta;
  const days=r.days.map(d=>({...d,...(d.date===today&&current&&units.includes(current.category)?{[current.category]:d[current.category]+delta}:{})}));
  const peak=days.reduce((a,b)=>b.productive>a.productive?b:a),goal=r.goalMinutes*60;
  // A week always shows Monday to Sunday, so its shape is easy to compare.
  const chart=[...days];
  if(unit==='week')while(chart.length<7)chart.push({date:shiftDay(chart.at(-1).date,1),productive:0,rest:0,leisure:0,tasks:0,ahead:true});
  const height=Math.max(goal*1.15,3600,...chart.map(d=>units.reduce((n,k)=>n+d[k],0)));
  const change=totals.productive-r.before.seconds,span=unit==='day'?'the day before':(r.to===today?'last ':'the ')+unit+(r.to===today?' by this point':' before');
  const goalDays=days.filter(d=>d.productive>=goal).length,linked=r.topAreas.reduce((n,a)=>n+a.seconds,0);
  const tiles=[[r.tasks,'Tasks done'],[r.solved,'Problems solved'],[unit!=='day'&&goal>0&&goalDays+' of '+days.length,'Days at goal'],[r.longest>=60&&time(r.longest),'Longest session'],
    [totals.rest>=60&&time(totals.rest),'Breaks'],[totals.leisure>=60&&time(totals.leisure),'Leisure'],[r.projects.length,'Projects finished'],[r.goals,'Plan areas done']].filter(t=>t[0]).slice(0,6);
  const areas=[...r.topAreas,...(linked>0&&totals.productive-linked>=60?[{title:'Everything else',seconds:totals.productive-linked}]:[])];
  const apps=r.apps.filter(a=>a.active>=60).slice(0,5),habit=unit==='day'&&r.to===today&&r.rhythm?.[[0,6].includes(at(today).getDay())?'weekend':'weekday'];
  const nothing=!r.tasks&&!r.solved&&!apps.length&&!units.some(k=>totals[k]>=60);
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
    <div className="wrap-switch">
      <SegmentedTabs items={periods} label="Recap period" value={unit} onChange={setPeriod}/>
      <span className="wrap-step"><button className="ghost small" aria-label={'Previous '+unit} onClick={()=>openDay(r.prev)}>‹</button>
        <button className="ghost small" aria-label={'Next '+unit} disabled={!r.next} onClick={()=>openDay(r.next)}>›</button>
        {r.to!==today&&<button className="ghost small" onClick={()=>openDay(today)}>Today</button>}</span>
    </div>
    <header className="wrap-hero"><DayScene now={new Date()} points={totals.productive} goal={goal?goal*(unit==='day'?1:days.length):Math.max(r.before.seconds,3600)} turn={unit==='day'?1:unit==='week'?3:4}/>
      <h2>{rangeTitle(r,today)}</h2>
      <p><strong>{time(totals.productive)}</strong> focused{current?.category==='productive'&&<span className="wrap-live">Live</span>}</p>
      <ul>{Math.abs(change)>=60&&r.before.seconds>0&&(change>0||unit!=='day'||r.to!==today)&&<li>{time(Math.abs(change))} {change>0?'more':'less'} than {span}</li>}
        {unit!=='day'&&peak.productive>0&&<li>Best on {say(peak.date,unit==='week'?{weekday:'long'}:{weekday:'long',day:'numeric'})}, {time(peak.productive)}</li>}
        {unit==='day'&&goal>0&&<li>{totals.productive>=goal?'Goal reached':time(goal-totals.productive)+' to your goal'}</li>}</ul>
    </header>
    {tiles.length>0&&<dl className="wrap-tiles">{tiles.map(([value,label])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {nothing&&<Spot name="bars" title="Nothing to wrap up yet" action={r.to===today&&<button type="button" className="ghost small" onClick={()=>go('focus')}>Start a timer</button>}/>}
    {unit!=='day'&&!nothing&&<section className="wrap-card wrap-chart" data-month={unit==='month'||undefined}>
      <header><h3>Day by day</h3><span className="wrap-key"><i data-kind="productive"/>Focus<i data-kind="rest"/>Break<i data-kind="leisure"/>Leisure</span></header>
      <div className="wrap-bars">{goal>0&&<span className="wrap-goal" style={{bottom:100*goal/height+'%'}}><small>Goal</small></span>}
        {chart.map(d=>{
          const hint=say(d.date,long)+': '+time(d.productive)+' focused, '+d.tasks+(d.tasks===1?' task':' tasks');
          return <button key={d.date} type="button" disabled={d.ahead} data-best={d.date===peak.date&&d.productive>0||undefined} aria-label={hint} title={d.ahead?undefined:hint} onClick={()=>{setDate(d.date);setPeriod('day');}}>
            <span>{units.toReversed().map(k=>d[k]>0&&<i key={k} data-kind={k} style={{height:100*d[k]/height+'%'}}/>)}</span></button>;
        })}</div>
      <div className="wrap-days" aria-hidden="true">{chart.map((d,i)=><small key={d.date} data-now={d.date===today||undefined}>{unit==='week'?say(d.date,{weekday:'short'}):i%5===0||d.date===today?+d.date.slice(-2):''}</small>)}</div>
    </section>}
    <div className="wrap-lists">
      {areas.length>0&&<section className="wrap-card"><h3>Where focus went</h3>{areas.map(a=><Bar key={a.title} name={a.title} value={a.seconds} most={areas[0].seconds}/>)}</section>}
      {apps.length>0&&<section className="wrap-card"><h3>Apps</h3>{apps.map(a=><Bar key={a.name} name={prettyAppName(a.name)||a.name} icon={<AppIcon app={a.name} size={22}/>} value={a.active} most={apps[0].active}/>)}</section>}
      {(r.tasks>0||r.projects.length>0)&&<section className="wrap-card"><h3>Finished</h3><ul>{r.projects.slice(0,3).map((p,i)=><li key={'p'+i}>{p.title}</li>)}{r.finished.map((t,i)=><li key={i}>{t}</li>)}</ul>
        {r.tasks>r.finished.length&&<small>and {r.tasks-r.finished.length} more</small>}</section>}
    </div>
    {habit&&!current&&<p className="wrap-habit">You usually start around {habit.at} for {habit.minutes} minutes.
      <button className="ghost small" onClick={()=>{sessionStorage.setItem('adret.focusPreset',JSON.stringify({minutes:habit.minutes}));go('focus');}}>Set {habit.minutes} min timer</button></p>}
  </section>;
}
const Bar=({name,icon,value,most})=><div className="wrap-row">{icon}<span>{name}</span><b>{time(value)}</b><i><u style={{width:Math.max(3,100*value/most)+'%'}}/></i></div>;
