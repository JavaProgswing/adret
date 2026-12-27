import React,{useEffect,useState} from 'react';
import api from '../lib/api.js';
import '../styles/limits.css';
import {Tile} from './ui/Art.jsx';

const time=n=>n<60?n+' min':Math.floor(n/60)+' h'+(n%60?' '+n%60+' min':'');
const choice=n=>n===null?'No limit':n===0?'Blocked':time(n)+' a day';

export default function DailyLimits(){
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    const load=()=>api.limits.state().then(setData).catch(e=>setError(e.message));
    load();
    const timer=setInterval(load,15000),off=api.limits.onChanged?.(load);
    return ()=>{clearInterval(timer);off?.();};
  },[]);
  async function save(input){
    setError('');
    try{setData(await api.limits.save(input));}catch(e){setError(e.message);}
  }
  if(!data)return error?<div className="product-notice error" role="alert">{error}</div>:null;
  return <section className="settings-panel daily-limits">
    <label className="preference-row">
      <span className="fill"><strong>Daily limits</strong><small>When time runs out, Apex covers the screen. Lower limits apply now, higher ones from tomorrow.</small></span>
      <input role="switch" type="checkbox" aria-label="Daily limits" checked={data.enabled} onChange={e=>save({enabled:e.target.checked})}/>
    </label>
    <label className="preference-row" data-off={!data.enabled||undefined}>
      <span className="fill"><strong>Puzzle for extra time</strong><small>Two short questions before the 10 more minutes.</small></span>
      <input role="switch" type="checkbox" aria-label="Puzzle for extra time" disabled={!data.enabled} checked={data.puzzle} onChange={e=>save({puzzle:e.target.checked})}/>
    </label>
    {error&&<div className="product-notice error" role="alert">{error}</div>}
    {data.groups.map(g=>{
      const max=g.limit===null?null:g.limit+g.extra,full=max!==null&&g.used>=max;
      return <div key={g.key} className="limit-row" data-full={full||undefined} data-off={!data.enabled||undefined}>
        <Tile kind={{games:'pad',social:'chat'}[g.key]||'video'}/><div className="limit-name"><strong>{g.label}</strong>
          <small>{time(g.used)} on this PC{max===null?'':' of '+time(max)}{g.phone.average>0&&' · phone '+time(g.phone.today)+' today, '+time(g.phone.average)+' a day this week'}</small></div>
        <div className="limit-bar" aria-hidden="true"><i style={{width:(max===null?0:max===0?100:Math.min(100,g.used/max*100))+'%'}}/></div>
        <select aria-label={g.label+' limit'} disabled={!data.enabled} value={String(g.tomorrow!==undefined?g.tomorrow:g.limit)}
          onChange={e=>save({limits:{[g.key]:e.target.value==='null'?null:+e.target.value}})}>
          {data.choices.map(n=><option key={n} value={n}>{choice(n)}</option>)}<option value="null">No limit</option>
        </select>
        {g.tomorrow!==undefined&&<small className="limit-tomorrow">{choice(g.tomorrow)} starts tomorrow. Today stays at {choice(g.limit).toLowerCase()}.</small>}
      </div>;})}
    <small className="subtle">Study videos on YouTube are not counted. Phone limits are set on the phone.</small>
  </section>;
}
