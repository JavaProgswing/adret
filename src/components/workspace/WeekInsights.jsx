import {Tile} from '../ui/Art.jsx';
import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';

const time=m=>{m=Math.round(m);return m<60?m+'m':Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':'');};
const short=date=>new Date(date+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
const TOTALS=[['timed','Timed focus',time,'timer'],['pc','Work apps on PC',time,'laptop'],['fun','Social, video, games on phone',time,'phone'],['tasks','Tasks done',n=>n,'task']];
const ABOUT={limits:'phone',study:'book',task:'calendar'};

export function openFinding(action,go) {
  if(action.kind==='study'){
    sessionStorage.setItem('apex.workspaceTab','Learning');sessionStorage.setItem('study.group',action.track);go('today');
  }else if(action.kind==='task'){
    sessionStorage.setItem('apex.plannerSearch',action.title);go('plan');
  }else go(action.kind==='limits'?'focus-shield':'focus');
}
/** The last seven full days: what stands out, and where each track is. */
export default function WeekInsights({go}) {
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    const load=()=>api.insights.report().then(r=>{if(live){setData(r);setError('');}}).catch(e=>{if(live)setError(e.message);});
    load();
    window.addEventListener('apex:tasks-changed',load);
    return ()=>{live=false;window.removeEventListener('apex:tasks-changed',load);};
  },[]);
  if(error)return <p role="alert">{error}</p>;
  if(!data)return <p className="muted">Reading your last seven days…</p>;
  function ask(message){
    sessionStorage.setItem('apex.assistantStart',JSON.stringify({message}));go('assistant');
  }
  return <div className="week-insights">
    <dl className="insight-totals">{TOTALS.map(([key,name,show,icon])=><div key={key}><Tile kind={icon}/>
      <dt>{name}</dt><dd>{show(data.totals[key])}</dd><dd className="insight-before">{show(data.before[key])} the week before</dd>
    </div>)}</dl>
    <section className="work-list">
      <header><h2>What stands out</h2><small>{short(data.from)} to {short(data.to)}</small></header>
      {!data.findings.length&&<p>Nothing unusual. Keep going.</p>}
      {data.findings.map(f=><article className="work-row" key={f.id}>
        <Tile kind={f.action?ABOUT[f.action.kind]||'timer':'bulb'}/>
        <div className="row-text"><strong>{f.title}</strong><small>{f.detail}</small></div>
        {f.action&&<button type="button" className="ghost small" onClick={()=>openFinding(f.action,go)}>{f.action.label}</button>}
      </article>)}
    </section>
    {!!data.tracks.length&&<section className="work-list">
      <header><h2>Learning tracks</h2><button type="button" className="ghost small" onClick={()=>ask('What am I behind on?')}>Ask Assistant</button></header>
      {data.tracks.map(t=><article className="work-row" key={t.id}><Tile of={[t.title]} other="book"/>
        <button type="button" className="row-open" onClick={()=>openFinding({kind:'study',track:t.title},go)}>
          <strong>{t.title}</strong><small>{t.next?'Next: '+t.next.title:'All topics done'}</small>
        </button>
        <span className="work-side"><small>{t.planned?t.sittings+' of '+t.planned+' sittings':'New this week'}</small>
          {t.topics>0&&<span className="work-progress"><progress aria-label={'Topics done in '+t.title} max={t.topics} value={t.topicsDone}/><small>{t.topicsDone}/{t.topics}</small></span>}
        </span>
      </article>)}
    </section>}
  </div>;
}
