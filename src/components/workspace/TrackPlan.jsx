import React from 'react';
import api from '../../lib/api.js';
import {Tile} from '../ui/Art.jsx';
import {Options} from '../ui/Options.jsx';

const WEEK=[[1,'Monday'],[2,'Tuesday'],[3,'Wednesday'],[4,'Thursday'],[5,'Friday'],[6,'Saturday'],[0,'Sunday']];
const step=(n,by)=>Math.min(240,Math.max(5,by>0?Math.floor(n/15)*15+15:Math.ceil(n/15)*15-15));

/** Every track with its days and minutes set in place: order on the left, the week in the middle. */
export default function TrackPlan({lanes,act,busy,edit,open}){
  const active=lanes.filter(l=>l.status==='active').sort((a,b)=>a.plan_order-b.plan_order||a.id-b.id);
  const rest=lanes.filter(l=>l.status!=='active');
  const save=(l,changes)=>act(()=>api.workspace.saveLane({id:l.id,...changes}));
  const load=n=>active.filter(l=>l.weekdays?.includes(n)).reduce((sum,l)=>sum+l.target_minutes,0);
  return <section className="track-plan" aria-label="Order and days">
    {active.length>0&&<div className="track-row track-week" aria-hidden="true"><span/><span/><div className="track-days">{WEEK.map(([n,name])=><small key={n}>{name[0]}<b>{load(n)?Math.round(load(n)/6)/10+'h':'–'}</b></small>)}</div><span/><span/></div>}
    {active.map((l,i)=><article className="track-row" key={l.id}>
      <span className="track-move">
        <button type="button" aria-label={'Move '+l.title+' up'} disabled={busy||!i} onClick={()=>act(()=>api.workspace.moveLane(l.id,-1))}><Arrow up/></button>
        <button type="button" aria-label={'Move '+l.title+' down'} disabled={busy||i===active.length-1} onClick={()=>act(()=>api.workspace.moveLane(l.id,1))}><Arrow/></button></span>
      <button type="button" className="track-name" onClick={()=>open(l)}><Tile of={[l.title]} other="book"/><strong>{l.title}</strong></button>
      <div className="track-days" role="group" aria-label={'Days for '+l.title}>{WEEK.map(([n,name])=>{const on=!!l.weekdays?.includes(n);return <button type="button" key={n} aria-label={name} aria-pressed={on} disabled={busy}
        onClick={()=>save(l,{weekdays:on?l.weekdays.filter(d=>d!==n):[...(l.weekdays||[]),n].sort((a,b)=>a-b)})}>{name[0]}</button>;})}</div>
      <div className="track-time" role="group" aria-label={'Minutes for '+l.title}>
        <button type="button" aria-label="Less time" disabled={busy||l.target_minutes<=5} onClick={()=>save(l,{target_minutes:step(l.target_minutes,-1)})}>−</button>
        <span>{l.target_minutes} min</span>
        <button type="button" aria-label="More time" disabled={busy||l.target_minutes>=240} onClick={()=>save(l,{target_minutes:step(l.target_minutes,1)})}>+</button></div>
      <Options dots label={'Options for '+l.title} width={180}>{close=><>
        <button type="button" className="ghost small" onClick={()=>{close();edit(l);}}>Edit</button>
        <button type="button" className="ghost small" disabled={busy} onClick={()=>{close();save(l,{status:'parked'});}}>Park</button>
        <button type="button" className="ghost small" disabled={busy} onClick={()=>{close();save(l,{status:'completed'});}}>Mark finished</button></>}</Options>
    </article>)}
    <div className="track-rest">
      {rest.map(l=><button type="button" key={l.id} className="ghost small" disabled={busy} title={l.status==='parked'?'Parked':'Finished'} onClick={()=>save(l,{status:'active'})}>+ {l.title}</button>)}
      <button type="button" className="ghost small track-new" onClick={()=>edit()}>New track</button></div>
  </section>;
}
const Arrow=({up})=><svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" style={up?{transform:'rotate(180deg)'}:undefined}><path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>;
