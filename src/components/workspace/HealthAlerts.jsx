import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {dayName,whole} from '../../lib/fitness.mjs';
import {Tile} from '../ui/Art.jsx';
import {Card,Switch} from '../ui/Rows.jsx';

const said=e=>String(e?.message||e).replace(/^.*?Error: /,'');
const NUDGES=[
  ['move','foot','A walk while the goal is in reach',f=>f.steps?`${whole(f.steps)} of ${whole(f.goal)} steps so far`:`Your goal is ${whole(f.goal)} steps`],
  ['bed','moon','Time for bed',f=>f.guard?'Your evening check-in asks at that time':`Tonight at ${f.from}, to be in bed by ${f.at}`],
  ['rest','heart','Resting pulse above usual',f=>f.usual?`${f.now?`${f.now} today, usually ${f.usual}`:`Usually ${f.usual}`}. Speaks up from ${f.from}`:`Needs ${f.needs-f.mornings} more ${f.needs-f.mornings===1?'morning':'mornings'} to know yours`],
];
/** What needs no watch, and what is read from the body. */
export const DAY=['move','bed'],BODY=['rest','pulse','stress','oxygen'];
// `line` is the scale a limit is set on, `usual` the limit to start from, `below` when low is what counts.
const READINGS=[
  {key:'pulse',icon:'heart',name:'High pulse while still',line:[50,150],usual:110,limit:n=>`From ${n} bpm`,worst:n=>`Highest ${n} bpm`},
  {key:'stress',icon:'wind',name:'High stress',line:[10,100],usual:81,limit:n=>`From ${n}`,worst:n=>`Highest ${n}`},
  {key:'oxygen',icon:'drop',name:'Low oxygen',line:[86,100],usual:90,below:true,limit:n=>`Below ${n}%`,worst:n=>`Lowest ${n}%`},
];
/** The limit on its line, with the furthest reading of the last month beside it. */
function Level({r,limit,fact,disabled,onChange}){
  const choices=Object.keys(fact.hits).map(Number),at=n=>Math.min(1,Math.max(0,(n-r.line[0])/(r.line[1]-r.line[0])))*100+'%',value=limit||r.usual;
  return <div className="fit-level" data-below={r.below||undefined} style={{'--at':at(value),'--from':at(choices[0]),'--to':at(choices.at(-1))}}>
    {fact.worst>0&&<i style={{left:at(fact.worst)}}/>}
    <input type="range" aria-label={`${r.name}, limit`} aria-valuetext={r.limit(value)} min={choices[0]} max={choices.at(-1)} step={choices[1]-choices[0]} disabled={disabled} value={value} onChange={e=>onChange(Number(e.target.value))}/></div>;
}
function Item({icon,name,sub,last,dim,extra,children,control}){
  return <div className="fit-alert" data-off={dim||undefined}><Tile kind={icon} quiet={dim}/><div><b>{name}</b><small>{sub}{last&&<> · {last}</>}{extra}</small></div>{children}{control}</div>;
}
/** What Adret says about the body, here and on the phone, next to what it would be about today. `only` are the ones that belong here. */
export default function HealthAlerts({data,onChange,only}){
  const [set,setSet]=useState(null),[facts,setFacts]=useState(null),[status,setStatus]=useState(null),[error,setError]=useState(''),[telling,setTelling]=useState('');
  const failed=e=>setError(said(e));
  useEffect(()=>{api.fitness.alerts().then(setSet).catch(failed);api.notifier.status().then(setStatus).catch(()=>{});},[]);
  useEffect(()=>{api.fitness.alertFacts().then(setFacts).catch(failed);},[data]);
  if(!set||!facts)return error?<p role="alert">{error}</p>:null;
  const save=patch=>{setError('');setSet({...set,...patch});api.fitness.alerts(patch).then(setSet).catch(failed);};
  const silent=!!status&&(!status.enabled||status.kinds.health===false),watch=data.watch?.ready&&data.watch.set;
  async function allow(){
    try{if(!status.enabled)await api.notifier.setEnabled(true);await api.notifier.setKindEnabled('health',true);setStatus(await api.notifier.status());}catch(e){failed(e);}
  }
  async function measure(key){
    setError('');setTelling(key);
    try{onChange(await api.fitness.setOnWatch({[key]:true}));}catch(e){failed(e);}finally{setTelling('');}
  }
  const last=key=>facts[key].said>0&&`said ${dayName(new Date(facts[key].said-new Date(facts[key].said).getTimezoneOffset()*6e4).toISOString().slice(0,10),data.today).toLowerCase()}`;
  return <>
    {error&&<p role="alert">{error}</p>}
    {silent&&<section className="set-card fit-off"><Tile kind="bell"/><div><b>Notifications for health are off</b></div><button type="button" className="primary small" onClick={allow}>Turn on</button></section>}
    <Card title="Adret tells you about" className="fit-alerts">{NUDGES.filter(([key])=>only.includes(key)).map(([key,icon,name,sub])=>
      <Item key={key} icon={icon} name={name} sub={sub(facts[key])} last={set[key]&&last(key)} dim={silent||!set[key]} control={<Switch label={name} checked={set[key]} disabled={silent} onChange={v=>save({[key]:v})}/>}/>)}
    {READINGS.filter(r=>only.includes(r.key)).map(r=>{
      const f=facts[r.key],on=set[r.key]>0,off=watch&&watch[r.key]===false;
      return <Item key={r.key} icon={r.icon} name={r.name} dim={silent||!on} last={on&&last(r.key)}
        sub={telling===r.key?'Telling the watch…':off?'Off on your watch':f.days?<><i className="fit-key-dot"/>{r.worst(f.worst)} in 30 days</>:'Nothing measured yet'}
        extra={off&&!telling&&<> · <button type="button" className="link-button" onClick={()=>measure(r.key)}>Turn it on</button></>}
        control={<Switch label={r.name} checked={on} disabled={silent} onChange={v=>save({[r.key]:v?r.usual:0})}/>}>
        <Level r={r} limit={set[r.key]} fact={f} disabled={silent||!on} onChange={n=>save({[r.key]:n})}/>
        <span>{on?r.limit(set[r.key]):'Off'}{on&&f.days>0&&<small>{f.hits[set[r.key]]?`${f.hits[set[r.key]]} of ${f.days} days`:`none of ${f.days} days`}</small>}</span></Item>;})}</Card></>;
}
