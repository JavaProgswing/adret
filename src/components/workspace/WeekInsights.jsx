import {Spot,Tile} from '../ui/Art.jsx';
import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';

const time=m=>{m=Math.round(m);return m<60?m+'m':Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':'');};
const short=date=>new Date(date+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
const TOTALS=[['timed','Timed focus',time,'timer'],['pc','Work apps on PC',time,'laptop'],['fun','Social, video, games on phone',time,'phone',true],['tasks','Tasks done',n=>n,'task']];
const ABOUT={limits:'phone',study:'book',task:'calendar'};

export function openFinding(action,go) {
  if(action.kind==='study'){
    sessionStorage.setItem('adret.workspaceTab','Learning');sessionStorage.setItem('study.group',action.track);go('today');
  }else if(action.kind==='task'){
    sessionStorage.setItem('adret.plannerSearch',action.title);go('plan');
  }else go(action.kind==='limits'?'focus-shield':'focus');
}
/** The last seven full days: what stands out, and where each track is. */
export default function WeekInsights({go,onDay}) {
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    const load=()=>api.insights.report().then(r=>{if(live){setData(r);setError('');}}).catch(e=>{if(live)setError(e.message);});
    load();
    window.addEventListener('adret:tasks-changed',load);
    return ()=>{live=false;window.removeEventListener('adret:tasks-changed',load);};
  },[]);
  if(error)return <p role="alert">{error}</p>;
  if(!data)return <p className="muted">Reading your last seven days…</p>;
  // A first week is one invitation, not a page of zeros.
  if(!TOTALS.some(([k])=>data.totals[k]||data.before[k])&&!data.findings.length)return <Spot name="bars" title="Your week shows up here" action={<button type="button" className="primary small" onClick={()=>go('focus')}>Start a timer</button>}>Focus, app time and finished tasks, side by side.</Spot>;
  function ask(message){
    sessionStorage.setItem('adret.assistantStart',JSON.stringify({message}));go('assistant');
  }
  return <div className="week-insights">
    <dl className="week-totals">{TOTALS.map(([key,name,show,icon,less])=>{
      const now=data.totals[key],was=data.before[key],change=was?Math.round((now/was-1)*100):0;
      return <div key={key}><Tile kind={icon}/><dt>{name}</dt><dd>{show(now)}</dd>
        <dd className="week-change" data-good={Math.abs(change)>=5&&(change<0)===!!less||undefined}>{Math.abs(change)>=5?(change>0?'Up ':'Down ')+Math.abs(change)+'%, from '+show(was):was||!now?'About the same':'New this week'}</dd></div>;})}</dl>
    <div className="week-pair">
      <section className="ms-card"><header><h3>Day by day</h3><small>{short(data.from)} to {short(data.to)}</small></header><Days days={data.days} onDay={onDay}/></section>
      <section className="ms-card"><header><h3>What stands out</h3></header>
        {!data.findings.length&&<p className="muted">Nothing unusual. Keep going.</p>}
        <div className="week-notes">{data.findings.slice(0,4).map(f=><article key={f.id}><Tile kind={f.action?ABOUT[f.action.kind]||'timer':'bulb'}/>
          <span><strong>{f.title}</strong><small>{f.detail}</small>{f.action&&<button type="button" className="ghost small" onClick={()=>openFinding(f.action,go)}>{f.action.label}</button>}</span></article>)}</div></section>
    </div>
    {!!data.tracks.length&&<section className="week-tracks"><header><h2>Learning tracks</h2><button type="button" className="ghost small" onClick={()=>ask('What am I behind on?')}>What am I behind on?</button></header>
      <div>{data.tracks.map(t=><button type="button" key={t.id} onClick={()=>openFinding({kind:'study',track:t.title},go)}>
        <span><Tile of={[t.title]} other="book"/><strong>{t.title}</strong></span>
        <small>{t.next?t.next.title:'All topics done'}</small>
        <span className="week-dots">{t.planned>0?<><i role="img" aria-label={t.sittings+' of '+t.planned+' sittings'}>{Array.from({length:Math.max(t.planned,t.sittings)},(_,i)=><u key={i} data-on={i<t.sittings||undefined}/>)}</i><small>{t.sittings} of {t.planned} this week</small></>:<small>New this week</small>}
          {t.topics>0&&<small>{t.topicsDone}/{t.topics} topics</small>}</span></button>)}</div></section>}
  </div>;
}

const WAYS=[['timed','Timed focus'],['pc','Work apps'],['fun','Phone fun']];
/** Seven days side by side. A day opens its own page. */
function Days({days,onDay}){
  const top=Math.max(60,...days.flatMap(d=>WAYS.map(([k])=>d[k])));
  return <><div className="week-days">{days.map(d=>{const at=new Date(d.date+'T12:00:00');return <button type="button" key={d.date} onClick={()=>onDay?.(d.date)}
      title={WAYS.map(([k,n])=>n+' '+time(d[k])).join('\n')} aria-label={at.toDateString()+': '+WAYS.map(([k,n])=>n+' '+time(d[k])).join(', ')}>
    <i>{WAYS.map(([k])=><u key={k} data-way={k} style={{height:Math.max(d[k]?3:0,100*d[k]/top)+'%'}}/>)}</i>
    <span>{at.toLocaleDateString([],{weekday:'short'})}</span></button>;})}</div>
    <p className="week-key">{WAYS.map(([k,n])=><span key={k}><u data-way={k}/>{n}</span>)}</p></>;
}
