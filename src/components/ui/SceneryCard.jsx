import React,{useMemo,useState} from 'react';
import {Scenery,saveScenes,useScenes} from './Scenes.jsx';
import {EVERYDAY,FESTIVE,SCENES,WEATHERS,nextOccasion,occasionOn,sceneFor,smartScene,weatherFor} from '../../lib/scenes.mjs';
import {SegPick} from '../workspace/OverlaySettings.jsx';
import {More,Row,ToggleRow} from './Rows.jsx';
import {Options} from './Options.jsx';
import {WeatherRow} from './Weather.jsx';

const NAME=Object.fromEntries(SCENES.map(s=>[s.key,s.name])),DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const shortDate=md=>new Date('2024-'+md+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
export function SceneGrid({keys,value,onPick,label='Scenery',now}){
  return <div className="scene-grid" role="radiogroup" aria-label={label}>{keys.map(key=><button type="button" role="radio" key={key} aria-checked={value===key} onClick={()=>onPick(key)}>
    <span><Scenery name={key} now={now} share={.7} shape="card" shade={false}/></span><small>{NAME[key]}</small></button>)}</div>;
}
/** Settings, General: which picture is shown when. */
export default function SceneryCard(){
  const prefs=useScenes(),[now]=useState(()=>new Date()),[hour,setHour]=useState(()=>now.getHours()+now.getMinutes()/60),[look,setLook]=useState('');
  const [day,setDay]=useState(now.getDay()),[own,setOwn]=useState({name:'',date:'',scene:'birthday'});
  const at=new Date(now);at.setHours(Math.floor(hour),Math.round(hour%1*60),0,0);
  const thumb=useMemo(()=>{const d=new Date(now);d.setHours(Math.round(hour)%24,0,0,0);return d;},[now,Math.round(hour)]);
  const shown=look||(prefs.mode==='week'?prefs.week[day]:sceneFor(now,prefs)),next=nextOccasion(now,prefs.own);
  const pick=key=>{setLook(prefs.mode==='daily'?key:'');if(prefs.mode==='one')saveScenes({one:key});else if(prefs.mode==='week')saveScenes({week:prefs.week.map((w,i)=>i===day?key:w)});};
  return <><div className="card appearance scenery">
    <div className="scene-stage"><Scenery key={shown} name={shown} now={at} share={Math.min(1,Math.max(0,(hour-5)/17))} weather={weatherFor(now,prefs,shown)} sky={prefs.sky} shade={false}/>
      <strong>{NAME[shown]}</strong><input type="range" aria-label="Time of day" min="0" max="23.9" step=".1" value={hour} onChange={e=>setHour(+e.target.value)}/></div>
    <Row label="Scenery" sub={prefs.mode==='daily'&&!occasionOn(now,prefs.own)?smartScene(now,prefs.day).why:''}><SegPick label="Scenery" value={prefs.mode} items={[['daily','Fits my day'],['week','By weekday'],['one','Always the same']]} onChange={mode=>{setLook('');saveScenes({mode});}}/></Row>
    {prefs.mode==='week'&&<div className="scene-week" role="radiogroup" aria-label="Weekday">{[1,2,3,4,5,6,0].map(i=><button type="button" role="radio" key={i} aria-checked={day===i} onClick={()=>{setLook('');setDay(i);}}><b>{DAYS[i]}</b><small>{NAME[prefs.week[i]]}</small></button>)}</div>}
    <SceneGrid keys={[...EVERYDAY,'plain']} value={shown} onPick={pick} now={thumb}/>
    <ToggleRow label="Holidays and occasions" sub={next&&prefs.occasions?`Next: ${next.name}, ${next.date.toLocaleDateString([],{day:'numeric',month:'short'})}`:''} checked={prefs.occasions} onChange={v=>saveScenes({occasions:v})}/>
    <ToggleRow label="Match the timer to the task" checked={prefs.tasks} onChange={v=>saveScenes({tasks:v})}/>
    <WeatherRow/>
    <Row label="Weather in the picture"><select aria-label="Weather in the picture" value={prefs.weather} onChange={e=>saveScenes({weather:e.target.value})}>
      {WEATHERS.map(w=><option key={w} value={w}>{w==='auto'?prefs.sky?'As it is outside':'Changes by day':w==='thunder'?'Storm':w[0].toUpperCase()+w.slice(1)}</option>)}</select></Row>
    <Row label="Your days" sub={prefs.own.map(o=>o.name+', '+shortDate(o.date)).join(' · ')}>
      <Options label={prefs.own.length?'Edit':'Add a day'} width={330}>{()=><div className="own-days">
        {prefs.own.map((o,i)=><p key={i}><span>{o.name}<small>{shortDate(o.date)} · {NAME[o.scene]}</small></span><button type="button" className="ghost small" aria-label={'Remove '+o.name} onClick={()=>saveScenes({own:prefs.own.filter((_,k)=>k!==i)})}>✕</button></p>)}
        <form onSubmit={e=>{e.preventDefault();if(!own.date||!own.name.trim())return;saveScenes({own:[...prefs.own,{name:own.name.trim(),date:own.date.slice(5),scene:own.scene}]});setOwn({name:'',date:'',scene:'birthday'});}}>
          <input aria-label="Name of the day" placeholder="Asha’s birthday" maxLength={40} value={own.name} onChange={e=>setOwn({...own,name:e.target.value})}/>
          <input type="date" aria-label="Date" value={own.date} onChange={e=>setOwn({...own,date:e.target.value})}/>
          <select aria-label="Picture" value={own.scene} onChange={e=>setOwn({...own,scene:e.target.value})}>{[...FESTIVE,...EVERYDAY].map(k=><option key={k} value={k}>{NAME[k]}</option>)}</select>
          <button className="primary small">Add</button></form></div>}</Options></Row>
  </div>
  <More title="Festive pictures" hint={FESTIVE.length+' scenes'}><SceneGrid label="Festive pictures" keys={FESTIVE} value={look} onPick={setLook} now={thumb}/></More></>;
}
