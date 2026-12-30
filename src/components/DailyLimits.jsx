import React,{useEffect,useState} from 'react';
import api from '../lib/api.js';
import '../styles/limits.css';
import {Tile} from './ui/Art.jsx';
import {ToggleRow} from './ui/Rows.jsx';
import {LockedNote,useLock} from './ui/Held.jsx';

const time=n=>n<60?n+' min':Math.floor(n/60)+' h'+(n%60?' '+n%60+' min':'');
const choice=n=>n===null?'No limit':n===0?'Blocked':time(n)+' a day';

export default function DailyLimits(){
  const [data,setData]=useState(null),[error,setError]=useState('');
  const locked=useLock();
  useEffect(()=>{
    const load=()=>api.limits.state().then(setData).catch(e=>setError(e.message));
    load();
    const timer=setInterval(load,15000),off=api.limits.onChanged?.(load);
    return ()=>{clearInterval(timer);off?.();};
  },[]);
  async function save(input){
    setError('');
    try{const r=await api.limits.save(input);if(r?.ok===false)throw Error(r.error);setData(r);}catch(e){setError(e.message);}
  }
  if(!data)return error?<div className="product-notice error" role="alert">{error}</div>:null;
  return <section className="settings-panel daily-limits">
    <label className="shield-head"><h2>Daily limits</h2>
      {locked?<LockedNote until={locked}/>:<input role="switch" type="checkbox" aria-label="Daily limits" checked={data.enabled} onChange={e=>save({enabled:e.target.checked})}/>}
    </label>
    {error&&<div className="product-notice error" role="alert">{error}</div>}
    {data.enabled&&<><div className="limit-cards">{data.groups.map(g=>{
      const max=g.limit===null?null:g.limit+g.extra,full=max!==null&&g.used>=max;
      const phone=g.phone.average>0||g.phone.today>0;
      return <article key={g.key} className="limit-card" data-full={full||undefined}>
        <header><Tile kind={{games:'pad',social:'chat'}[g.key]||'video'}/><div className="limit-name"><strong>{g.label}</strong>
          <small>{max===null?time(g.used)+' today':max===0?'Blocked today':full?'Done for today':time(max-g.used)+' left'}</small></div></header>
        {max!==null&&<div className="limit-bar" aria-hidden="true"><i style={{width:(max===0?100:Math.min(100,g.used/max*100))+'%'}}/></div>}
        <dl><div><dt>This PC today</dt><dd>{time(g.used)}{max?' of '+time(max):''}</dd></div>
          {phone&&<><div><dt>Phone today</dt><dd>{time(g.phone.today)}</dd></div><div><dt>Phone, daily average</dt><dd>{time(g.phone.average)}</dd></div></>}</dl>
        <select aria-label={g.label+' limit'} disabled={!!locked} value={String(g.tomorrow!==undefined?g.tomorrow:g.limit)}
          onChange={e=>save({limits:{[g.key]:e.target.value==='null'?null:+e.target.value}})}>
          {data.choices.map(n=><option key={n} value={n}>{choice(n)}</option>)}<option value="null">No limit</option>
        </select>
        {g.tomorrow!==undefined&&<small className="limit-tomorrow">{choice(g.tomorrow)} from tomorrow</small>}
      </article>;})}</div>
      <ToggleRow label="Puzzle for 10 more minutes" sub="Offered when a limit runs out." checked={data.puzzle} disabled={!!locked} onChange={puzzle=>save({puzzle})}/></>}
  </section>;
}
