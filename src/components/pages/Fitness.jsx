import React,{useCallback,useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {clock,dayName,far,gap,lastKnown,long,mean,news,shift,span,usual,whole} from '../../lib/fitness.mjs';
import {insights} from '../../lib/insights.mjs';
import {MEASURES,place,word} from '../../lib/health.mjs';
import {PageHeader,SegmentedTabs} from '../ui/ProductUI.jsx';
import {Glyph,Spot,Tile} from '../ui/Art.jsx';
import {DayLine,Measure,Night,Trail,Week} from '../workspace/FitnessCharts.jsx';
import Trends from '../workspace/FitnessTrends.jsx';
import {Plan} from '../workspace/FitnessToday.jsx';
import HealthAlerts from '../workspace/HealthAlerts.jsx';
import FitnessDevices from '../workspace/FitnessDevices.jsx';
import ReadWatch from '../workspace/ReadWatch.jsx';
import {OffOnWatch} from '../workspace/WatchSettings.jsx';

/** The step goal, changed where it is shown. */
function Goal({goal,onSave}){
  const [text,setText]=useState(null);
  const save=()=>{const n=Math.round(Number(text)/100)*100;setText(null);if(n>=1000&&n<=60000&&n!==goal)onSave(n);};
  return text===null?<button type="button" className="link-button" title="Change the goal" onClick={()=>setText(String(goal))}>{whole(goal)}</button>
    :<input type="number" autoFocus aria-label="Steps a day" min="1000" max="60000" step="500" value={text} onChange={e=>setText(e.target.value)} onBlur={save} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')setText(null);}}/>;
}
/** What a measure means: the value on its usual range, what the last month looked like, and who says so. */
function About({m,day,days,onClose}){
  const now=m.read(day)||0,all=days.map(m.read).filter(Boolean),at=now||mean(all),spread=[['Lowest',Math.min(...all)],['Average',mean(all)],['Highest',Math.max(...all)]];
  return <section className="set-card fit-card fit-about" aria-label={m.name}>
    <header><h2>{m.name}</h2>{m.scale&&<span>{[word(m,at),m.range].filter(Boolean).join(' · ')}</span>}<button type="button" className="ghost small icon-button" aria-label="Close" onClick={onClose}><Glyph kind="close" size={15}/></button></header>
    {m.scale&&<div className="fit-scale" role="img" aria-label={`${m.say(at)}, ${word(m,at)}`}>
      {m.parts?m.parts.map(([to,name],i)=><i key={name} data-on={word(m,at)===name||undefined} style={{left:(i?place(m,m.parts[i-1][0]):0)*100+'%',width:(place(m,to)-(i?place(m,m.parts[i-1][0]):0))*100+'%'}}><small>{name}</small></i>)
        :<i data-on style={{left:place(m,m.good[0])*100+'%',width:(place(m,m.good[1])-place(m,m.good[0]))*100+'%'}}/>}
      <b style={{left:place(m,at)*100+'%'}}><small>{m.say(at)}</small></b></div>}
    <dl>{spread.map(([name,v])=><div key={name}><dt>{name}</dt><dd>{m.say(v)}</dd></div>)}</dl>
    {m.text&&<p>{m.text} <button type="button" className="link-button" onClick={()=>api.ext.open(m.url)}>{m.source}</button></p>}
  </section>;
}
const TABS=[{key:'days',label:'Overview'},{key:'trends',label:'Trends'},{key:'alerts',label:'Alerts'},{key:'devices',label:'Devices'}];
// The rest is said where it belongs: distance and energy at the steps, variability and breathing at the night.
const CARDS=['sleep','rest','pulse','stress','spo2'];
const said=e=>String(e?.message||e).replace(/^.*?Error: /,'');
export default function Fitness({go}){
  const [data,setData]=useState(null),[date,setDate]=useState(''),[back,setBack]=useState(0),[view,setView]=useState(''),[tab,setTab]=useState('days'),[brought,setBrought]=useState(''),[live,setLive]=useState(null),[error,setError]=useState(''),[hint,setHint]=useState(''),[around,setAround]=useState({}),[now,setNow]=useState(null),[old,setOld]=useState(null),[patterns,setPatterns]=useState(null);
  const top=useRef(null),about=useRef(null);
  const load=useCallback(()=>api.fitness.overview().then(setData).catch(e=>setError(said(e))),[]);
  useEffect(()=>{
    load();
    const off=api.fitness.onChanged(m=>{if(m&&'live' in m)setLive(m.live);else if(m?.asleep)setHint(m.asleep==='asked'?'Done with the watch. Turn Bluetooth on again on the phone.':'Bluetooth on the phone comes back within four minutes.');else if(!m?.step&&!('share' in (m||{})))load();});
    return()=>{off?.();api.fitness.live(false);};
  },[load]);
  // What a reading brought is said for a moment.
  useEffect(()=>{if(!brought)return;const t=setTimeout(()=>setBrought(''),6000);return()=>clearTimeout(t);},[brought]);
  // Today opens empty until the first steps arrive. The newest day with something in it says more.
  const shown=date||data?.days[0]?.date||data?.today;
  useEffect(()=>{if(!shown)return;let on=true;api.fitness.around(shown).then(a=>on&&setAround(a||{})).catch(()=>on&&setAround({}));return()=>{on=false;};},[shown,data]);
  useEffect(()=>{if(!data)return;let on=true;api.fitness.today().then(t=>on&&setNow(t)).catch(()=>{});return()=>{on=false;};},[data]);
  useEffect(()=>{if(!data||tab!=='trends')return;let on=true;api.fitness.patterns().then(p=>on&&setPatterns(p)).catch(e=>on&&setError(said(e)));return()=>{on=false;};},[data,tab]);
  // Days from long ago come without their hours until they are opened.
  useEffect(()=>{if(!data||!date||data.days.some(d=>d.date===date)||!data.past.some(d=>d.date===date)){setOld(null);return;}let on=true;api.fitness.day(date).then(d=>on&&setOld(d)).catch(()=>{});return()=>{on=false;};},[date,data]);
  if(!data)return error?<p role="alert">{error}</p>:null;
  const {today,goal}=data,days=data.days.length?data.days:data.past,w=data.watch,ready=w?.ready;
  // An unread watch says so on its own button, so only what came of pressing it is told here.
  const sync=async()=>{setError('');setHint('');setBrought('');try{await api.fitness.sync();const now=await api.fitness.overview();setBrought(news(data,now));setData(now);}catch(e){setError(said(e));load();}};
  const devices=<FitnessDevices data={data} onChange={setData} onRead={sync} news={brought} go={go}/>;
  if(!days.length)return <div className="product-page fitness-page">
    <PageHeader title="Fitness"/><Spot name="camp" title="Nothing measured yet"/>{devices}</div>;
  const every=[...data.days,...data.past],lean=every.find(d=>d.date===shown),day=old?.date===shown?old:lean||{date:shown},isToday=shown===today,first=every.at(-1).date;
  const pick=d=>{setDate(d);setBack(Math.floor(gap(d,today)/7));};
  const saveGoal=async n=>{await api.fitness.goal(n);load();};
  const steps=live?.steps&&isToday?Math.max(live.steps,day.steps||0):day.steps||0,left=goal-steps;
  const near=span(every,shown,30).filter(d=>MEASURES.some(m=>m.read(d))),have=MEASURES.filter(m=>near.some(m.read)&&!(m.key==='pulse'&&near.some(d=>d.hr?.rest))),chosen=have.find(m=>m.key===view);
  const fortnight=span(every,shown,14),facts=insights({days:data.days,past:data.past,today,date:shown,goal,work:data.work,away:data.away,plan:data.plan}).slice(0,2);
  async function begin(item){
    setError('');
    const r=await api.timer.start({...(item.key==='focus'?{title:item.name,kind:'productive',task_id:item.task}:{title:'Walk',kind:'walk'}),planned_minutes:item.minutes,preserveExisting:true}).catch(e=>({error:said(e)}));
    if(r?.error)setError(r.error);else setNow(await api.fitness.today());
  }
  function toggleLive(){setError('');setLive(live===null?{}:null);api.fitness.live(live===null).catch(e=>{setLive(null);setError(said(e));});}
  return <div className="product-page fitness-page">
    <PageHeader title="Fitness" actions={ready&&['days','alerts'].includes(tab)&&<ReadWatch watch={w} news={brought} onRead={sync}/>}><SegmentedTabs items={TABS} value={tab} onChange={setTab} label="Fitness view"/></PageHeader>
    {error&&tab!=='devices'?<p role="alert">{error}</p>:hint&&<p role="status">{hint}</p>}
    {tab==='trends'&&<Trends data={data} patterns={patterns} date={shown} focus={view} onFocus={key=>{setView(key);setTab('days');setTimeout(()=>about.current?.scrollIntoView({behavior:'smooth',block:'center'}),60);}} onOpen={d=>{pick(d);setTab('days');}} onAsk={message=>{sessionStorage.setItem('adret.assistantStart',JSON.stringify({message}));go?.('assistant');}}/>}
    {tab==='alerts'&&<HealthAlerts data={data} onChange={setData}/>}{tab==='devices'&&devices}
    {tab==='days'&&<><span ref={top}/>
    <Week days={span(every,shift(today,-7*back),7)} goal={goal} date={shown} today={today} onPick={pick} onEarlier={shift(today,-7*back-6)>first?()=>setBack(back+1):null} onLater={back>0?()=>setBack(back-1):null}/>
    <section className="fit-hero"><Trail key={shown+goal} steps={steps} goal={goal}/>
      <div><p>{dayName(shown,today)}</p><strong>{whole(steps)}</strong><p>of <Goal goal={goal} onSave={saveGoal}/> steps{left<=0?', reached':isToday?`, ${whole(left)} to go`:''}</p>{(day.meters||day.kcal)&&<p className="fit-more">{[day.meters&&far(day.meters),day.kcal&&whole(day.kcal)+' kcal'].filter(Boolean).join(' · ')}</p>}</div>
      {ready&&isToday&&<button type="button" className="ghost small fit-live" data-on={live?.bpm?true:undefined} aria-pressed={live!==null} title={live===null?undefined:'Stop'} onClick={toggleLive}><Glyph kind="heart" size={15}/>{live===null?'Live pulse':live.bpm?live.bpm+' bpm':'Connecting…'}</button>}</section>
    {isToday&&<Plan plan={now?.plan} onStart={begin}/>}
    {have.some(m=>CARDS.includes(m.key))&&<div className="fit-measures">{have.filter(m=>CARDS.includes(m.key)).map(m=>{
      const now=m.read(day),last=now?null:lastKnown(every,shown,m.read),mid=now&&usual(near,shown,m.read);
      return <Measure key={m.key} id={m.key} icon={m.icon} name={m.name} value={now?m.say(now):last?m.say(last.value):'–'} old={!now} note={last?dayName(last.date,today):mid?'usually '+m.say(mid):' '} days={fortnight} read={m.read} date={shown} on={chosen===m} onOpen={()=>setView(chosen===m?'':m.key)}/>;})}</div>}
    <span ref={about}/>{chosen&&<About key={chosen.key} m={chosen} day={day} days={near} onClose={()=>setView('')}/>}
    {ready&&w.set&&<OffOnWatch set={w.set} onChange={setData}/>}
    {facts.length>0&&<ul className="fit-finds">{facts.map(f=><li key={f.value}><Tile kind={f.icon}/><div><b>{f.value}</b><span>{f.text}</span></div></li>)}</ul>}
    {(day.hours||day.pulse||day.sleep||around.work?.length>0)&&<section className="set-card fit-card"><DayLine key={shown} day={day} next={every.find(d=>d.date===shift(shown,1))} work={around.work} classes={around.classes} now={isToday?new Date().getHours()*60+new Date().getMinutes():undefined}/></section>}
    {(day.sleep||day.workouts)&&<div className="card-pair fit-day">
      {day.sleep&&<section className="set-card fit-card"><Night day={day} before={every.find(d=>d.date===shift(shown,-1))}/></section>}
      {day.workouts&&<section className="set-card fit-card"><header><h2>Exercise</h2></header><ul className="fit-workouts">{day.workouts.map(x=><li key={x.at}><b>{x.name}</b><span>{[clock(x.at),long(x.minutes),x.meters&&far(x.meters),x.kcal&&whole(x.kcal)+' kcal'].filter(Boolean).join(' · ')}</span></li>)}</ul></section>}
    </div>}</>}
  </div>;
}
