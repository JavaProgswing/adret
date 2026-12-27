import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {Tile} from '../ui/Art.jsx';

/** Solved problems per topic. Press one to practise it. */
export function TopicMap({topics,active,onPick}){
  return <section className="topic-map"><h3>Solved by topic</h3><div>
    {topics.map(t=><button key={t.topic} type="button" aria-pressed={active.includes(t.topic)} onClick={()=>onPick(t.topic)}>
      <span><strong>{t.label||t.topic}</strong>{t.waiting>0&&<em>{t.waiting} to retry</em>}<small>{t.total?t.done+'/'+t.total:t.done}</small></span>
      <progress max={1} value={t.share} aria-label={(t.label||t.topic)+', '+t.done+' solved'}/></button>)}
  </div></section>;
}

const WEEKS=18;
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
/** Submissions per day for the last months. `days` maps a date to a count. */
export function SolveWeeks({days,today,totals}){
  const end=new Date(today+'T12:00:00'),start=new Date(end);
  start.setDate(end.getDate()-(end.getDay()+6)%7-7*(WEEKS-1));
  const cells=Array.from({length:WEEKS*7},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);return iso(d);}).filter(d=>d<=today);
  const active=cells.filter(d=>days.get(d)).length;
  return <section className="solve-weeks"><header><h3>So far</h3><small>{active} active {active===1?'day':'days'} in {WEEKS} weeks</small></header>
    <div className="solve-grid" role="img" aria-label={active+' days with submissions in the last '+WEEKS+' weeks'}>
      {cells.map(d=>{const n=days.get(d)||0;return <i key={d} data-n={n>5?3:n>2?2:n?1:0} title={new Date(d+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'})+': '+(n?n+(n===1?' submission':' submissions'):'nothing')}/>;})}</div>
    {totals.length>0&&<p>{totals.map(t=><span key={t.name}><b>{t.solved}</b> on {t.name}{t.rating?', rated '+t.rating:''}</span>)}</p>}</section>;
}

export function NextContests(){
  const [rows,setRows]=useState([]);
  useEffect(()=>{api.practice.contests?.().then(r=>setRows(r||[])).catch(()=>{});},[]);
  if(!rows.length)return null;
  return <section className="next-contests"><h3>Next contests</h3>
    {rows.map(c=>{const at=new Date(c.start);return <button key={c.id} type="button" onClick={()=>api.ext.open(c.url)}><Tile kind={c.id.startsWith('cf-')?'codeforces':'leetcode'}/>
      <span><strong>{c.name}</strong><small>{at.toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'})}, {at.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})} · {c.minutes} min</small></span></button>;})}
  </section>;
}
