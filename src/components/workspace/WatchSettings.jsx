import React,{useState} from 'react';
import api from '../../lib/api.js';
import {Tile} from '../ui/Art.jsx';
import {Row,Switch} from '../ui/Rows.jsx';
import {DOING} from '../../lib/watches.mjs';
import {useWatchStep} from '../../hooks/useWatchStep.js';

const PULSE=[['off','Off'],['smart','Smart'],['1','Every minute'],['10','Every 10 minutes'],['30','Every 30 minutes']];
const MEASURED=[['pulse','Pulse',PULSE],['oxygen','Blood oxygen all day'],['stress','Stress all day'],['sleep','Detailed sleep'],['breathing','Breathing in sleep']];
const steps=(all,say)=>[[0,'Off'],...all.map(n=>[n,say(n)])];
const BUZZES=[['highPulse','High pulse',steps([100,110,120,130,140,150],n=>`From ${n} bpm`)],['lowOxygen','Low oxygen',steps([90,85,80],n=>`Below ${n}%`)],['stand','Time to stand'],['reached','Goal reached']];
const NAMES={pulse:'Pulse',oxygen:'Blood oxygen',stress:'Stress',sleep:'Detailed sleep'},LEFT='adret.fitness.leftOff';
const said=e=>String(e?.message||e).replace(/^.*?Error: /,'');
/** What to say while the watch is told. The phone may have to let go of it first. */
function useDoing(){const step=useWatchStep('set')?.step;return step==='ask'||step==='hand'?DOING[step]:'Telling the watch…';}
/** Says once what the watch could measure but does not, because then the page has a gap that nothing else explains. */
export function OffOnWatch({set,onChange}){
  const doing=useDoing(),[left,setLeft]=useState(()=>(localStorage.getItem(LEFT)||'').split(',')),[state,setState]=useState('');
  const off=Object.keys(NAMES).filter(k=>set[k]===false||set[k]==='off').filter(k=>!left.includes(k));
  if(!off.length)return null;
  const names=off.map((k,i)=>i?NAMES[k].toLowerCase():NAMES[k]),all=names.length>1?names.slice(0,-1).join(', ')+' and '+names.at(-1):names[0];
  async function turnOn(){
    setState('now');
    try{onChange(await api.fitness.setOnWatch(Object.fromEntries(off.map(k=>[k,k==='pulse'?'smart':true]))));setState('');}catch(e){setState(said(e));}
  }
  const leave=()=>{const next=[...left,...off];localStorage.setItem(LEFT,next.join(','));setLeft(next);};
  return <section className="set-card fit-off"><Tile kind="timer"/><div><b>{all} {names.length>1?'are':'is'} off on your watch</b>
    <span role={state&&state!=='now'?'alert':undefined}>{state==='now'?doing:state||'Measuring more uses more of its battery.'}</span></div>
    <button type="button" className="ghost small" disabled={state==='now'} onClick={leave}>Leave off</button><button type="button" className="primary small" disabled={state==='now'} onClick={turnOn}>Turn on</button></section>;
}
/** What the watch measures and when it buzzes. It keeps this itself, so every app that reads the watch sees the same. */
export default function WatchSettings({set,onChange}){
  const doing=useDoing(),[wished,setWished]=useState({}),[error,setError]=useState('');
  async function save(key,value){
    setError('');setWished(w=>({...w,[key]:value}));
    try{onChange(await api.fitness.setOnWatch({[key]:value}));}
    catch(e){setError(said(e));onChange(await api.fitness.overview());}
    finally{setWished(({[key]:_,...rest})=>rest);}
  }
  const rows=all=>all.filter(([key])=>set[key]!==undefined).map(([key,name,choices])=>{
    const waits=key in wished,value=waits?wished[key]:set[key],pick=v=>save(key,typeof set[key]==='number'?Number(v):v);
    return <Row key={key} label={name} sub={waits?doing:undefined}>{choices
      ?<select aria-label={name} disabled={waits} value={value} onChange={e=>pick(e.target.value)}>{choices.map(([v,text])=><option key={v} value={v}>{text}</option>)}</select>
      :<Switch label={name} checked={value} disabled={waits} onChange={pick}/>}</Row>;
  });
  const groups=[['The watch measures',rows(MEASURED)],['It buzzes for',rows(BUZZES)]].filter(([,all])=>all.length);
  return groups.length>0&&<section className="set-card fit-on-watch">{error&&<p role="alert">{error}</p>}{groups.map(([name,all])=><div key={name}><h2>{name}</h2>{all}</div>)}</section>;
}
