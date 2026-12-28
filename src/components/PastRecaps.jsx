import {sure} from '../lib/ask.js';
import RecapView,{Verdict,recapText as plain} from './workspace/RecapView.jsx';
import React,{useCallback,useEffect,useState} from 'react';
import api from '../lib/api.js';
import {Options} from './ui/Options.jsx';

const STEP=4;
const hours=m=>m<60?`${m} min`:`${Math.floor(m/60)}h${m%60?` ${m%60}m`:''}`;
const day=at=>new Date(at).toLocaleDateString([],{day:'numeric',month:'short'});
const clock=at=>new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
const size=b=>b>1e6?(b/1e6).toFixed(1)+' MB':Math.max(1,Math.round(b/1e3))+' KB';
const REMOVE=[['failed','Remove those that failed',n=>`Remove ${n} recaps that have no text?`],['pictures','Remove screenshots, keep the text',n=>`Remove the screenshots of ${n} recaps? The text stays.`],
  ['quarter','Remove older than 3 months',n=>`Remove ${n} recaps older than 3 months?`],['month','Remove older than 30 days',n=>`Remove ${n} recaps older than 30 days?`],['all','Remove all',n=>`Remove all ${n} recaps, here and on the phone? This can’t be undone.`]];

/** Past screen recaps: what they add up to, the text of each, and clearing them out. */
export default function PastRecaps(){
  const [msg,setMsg]=useState('');
  const [sum,setSum]=useState(null),[rows,setRows]=useState([]),[more,setMore]=useState(0),[open,setOpen]=useState(null);
  const load=useCallback(async()=>{
    const [h,page]=await Promise.all([api.recall.history(),api.recall.page({limit:STEP+more})]);
    setSum(h);setRows(page||[]);
  },[more]);
  useEffect(()=>{load().catch(()=>{});return api.recall.onReview?.(()=>load().catch(()=>{}));},[load]);
  async function clean(what,ask){
    if(!await sure(ask(sum.counts[what])))return;
    try{await api.recall.clean(what);await load();}catch(e){setMsg(e.message);}
  }
  if(!sum?.counts?.all)return null;
  // A few blocks add up to nothing worth a number yet.
  const facts=sum.count<3?[]:[
    sum.judged>0&&[`${sum.onTrack} of ${sum.judged}`,'on track'],
    sum.drift&&[`${sum.drift.off} of ${sum.drift.all}`,'drifted '+(sum.drift.part==='at night'?'at night':'in the '+sum.drift.part)],
    sum.tasks[0]&&[hours(sum.tasks[0].minutes),sum.tasks[0].name],
    sum.count>0&&[hours(sum.minutes),`since ${day(sum.first)}`],
  ].filter(Boolean);
  return <section className="ms-card past-recaps"><header><h3>Recaps</h3>
      <Options dots label="Clean up recaps" width={260}>{close=><div className="menu-list">{REMOVE.filter(([k])=>sum.counts[k]>0).map(([k,label,ask])=>
        <button type="button" className="danger" key={k} onClick={()=>{close();clean(k,ask);}}><span>{label}</span><small>{sum.counts[k]}</small></button>)}<p className="menu-note">{size(sum.bytes)} on this PC</p></div>}</Options></header>
    {facts.length>0&&<div className="recap-facts">{facts.map(([n,l])=><p key={l}><strong>{n}</strong><small>{l}</small></p>)}</div>}
    {sum.failed>0&&<div className="recap-failed"><span>{sum.failed} never got a summary</span><button type="button" className="ghost small" onClick={()=>clean('failed',REMOVE[0][2])}>Remove them</button></div>}
    <div className="recap-cards">{rows.map(r=><button type="button" key={r.id} onClick={()=>setOpen(r.id)}>
      {r.shot?<img src={r.shot} alt="" loading="lazy"/>:<i aria-hidden="true"/>}
      <span><strong>{r.focus_task||'Screen recap'}</strong><small>{day(r.started_at)}, {clock(r.started_at)}<Verdict of={r.verdict}/></small><em>{plain(r.summary)}</em></span></button>)}</div>
    {(msg||rows.length<sum.count)&&<footer className="recap-foot">{msg&&<small role="status">{msg}</small>}{rows.length<sum.count&&<button type="button" className="ghost small" onClick={()=>setMore(more+STEP)}>Show more</button>}</footer>}
    {open&&<RecapView key={open} id={open} onClose={()=>setOpen(null)} onGone={()=>load().catch(()=>{})}/>}
  </section>;
}
