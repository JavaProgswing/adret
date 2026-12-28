import React from 'react';
import {localDay} from './WorkspaceControls.jsx';
import {duration,names,timerSecondsOn,useClock,useSessionLog} from '../../hooks/useSessionLog.js';

const kinds=['productive','rest','leisure'];
export default function SessionWeek({timer,end,date,onChange}){
  const {data,error}=useSessionLog({date:end,days:7});
  const now=useClock(timer);
  const totals={...data?.totals};
  if(error)return <p role="alert">{error}</p>;
  if(!data)return null;
  const days=Array.from({length:7},(_,i)=>{
    const d=new Date(end+'T12:00:00');
    d.setDate(d.getDate()-6+i);
    const day=localDay(d);
    const times={productive:0,rest:0,leisure:0};
    for(const row of data.rows)if(row.date===day&&kinds.includes(row.category))times[row.category]+=row.seconds;
    if(timer&&kinds.includes(timer.category)){
      const amount=timerSecondsOn(timer,day,now);
      times[timer.category]+=amount;
      totals[timer.category]+=amount;
    }
    const total=Object.values(times).reduce((n,t)=>n+t,0);
    return {day,d,times,total};
  });
  if(!days.some(d=>d.total))return null;
  const max=Math.max(1,...days.map(d=>d.total));
  return <section aria-label="Time by day" className="session-week">
    <div className="block-between"><h2>{end===localDay()?'Last 7 days':'7 days ending '+new Date(end+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'})}</h2><div>{kinds.map(k=><span key={k} data-kind={k}>{names[k]} · {duration(totals[k])}</span>)}</div></div>
    <div className="week-bars">{days.map(({day,d,times,total})=>{
      const label=d.toLocaleDateString([],{weekday:'short',day:'numeric'});
      const hint=[label,...kinds.map(k=>names[k]+' '+duration(times[k]))].join(' · ');
      return <button className="ghost" key={day} title={hint} aria-label={hint} aria-pressed={day===date} onClick={()=>onChange(day)}>
        <small>{label}</small><span className="week-meter">{kinds.map(k=><i key={k} data-kind={k} style={{width:times[k]/max*100+'%'}}/>)}</span>
        <b>{total?duration(total):'—'}</b>
      </button>;
    })}</div>
  </section>;
}
