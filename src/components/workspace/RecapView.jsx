import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {sure} from '../../lib/ask.js';
import {prettyAppName} from '../../lib/appName.js';
import AppIcon from '../ui/AppIcon.jsx';
import {duration} from '../../hooks/useSessionLog.js';

/** A recap without the line that was only for the app. */
export const recapText=s=>{
  const text=String(s||'').replace(/\n?\s*VERDICT:[\s\S]*$/i,'').replace(/[*_#`]+/g,'').trim();
  // Older recaps speak of "the user". It is your screen.
  if(!/\bthe user\b/i.test(text)||/\bthe user (?!is\b|was\b|has\b)\w+s\b/i.test(text))return text;
  return text.replace(/\bThe user's\b/g,'Your').replace(/\bthe user's\b/g,'your').replace(/\bThe user is\b/g,'You are').replace(/\bThe user was\b/g,'You were').replace(/\bThe user has\b/g,'You have').replace(/\bThe user\b/g,'You').replace(/\bthe user\b/g,'you')
    .replace(/\bThey\b/g,'You').replace(/\bthey\b/g,'you').replace(/\bTheir\b/g,'Your').replace(/\btheir\b/g,'your');
};
const clock=at=>new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
const day=at=>new Date(at).toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'});
export const Verdict=({of})=>of?<b className="recap-verdict" data-off={of==='drifted'||undefined}>{of==='drifted'?'Drifted':'On track'}</b>:null;

/** One recap, opened: its pictures in order, what was in front, the whole text and what to do next. */
export default function RecapView({id,onClose,onGone}){
  const box=useRef(null),[r,setR]=useState(null),[at,setAt]=useState(0),[msg,setMsg]=useState('');
  useEffect(()=>{box.current?.showModal();},[]);
  useEffect(()=>{let live=true;Promise.resolve(api.recall.one(id)).then(x=>{if(live)x?setR(x):onClose();}).catch(()=>{if(live)onClose();});return()=>{live=false;};},[id]);
  const shots=r?.shots||[],shot=shots[at],apps=r?.log?.apps||[],most=apps[0]?.ms||1;
  const step=n=>setAt(i=>Math.min(shots.length-1,Math.max(0,i+n)));
  async function keep(){
    const n=await api.notes.create({title:`Focus: ${r.focus_task||'recap'} · ${r.started_at.slice(0,10)}`,body:recapText(r.summary),source:'recall',ref_id:String(r.id),tags:['focus']});
    setMsg(n?.id?'Saved to Notes':'Could not save the note');
  }
  async function remove(){if(await sure('Delete this recap? Its pictures go too.')){await api.recall.delete(r.id);onGone?.();onClose();}}
  return <dialog ref={box} className="adret-sheet recap-view" aria-label="Recap" onClose={e=>{if(e.target===box.current)onClose();}} onMouseDown={e=>{if(e.target===box.current)box.current.close();}}
    onKeyDown={e=>{e.stopPropagation();if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1);}}>
    {r&&<div>
      <header><div><h2>{r.focus_task||'Screen recap'}</h2><p>{day(r.started_at)}, {clock(r.started_at)} to {clock(r.ended_at)}<Verdict of={r.verdict}/></p></div>
        <button type="button" className="end-close" aria-label="Close" onClick={()=>box.current.close()}>✕</button></header>
      {shot&&<figure><img src={shot.src} alt={'Screen at '+clock(shot.at)}/>
        <figcaption>{shots.length>1&&<div role="group" aria-label="Pictures">{shots.map((s,i)=><button type="button" key={s.at+i} aria-pressed={i===at} onClick={()=>setAt(i)}><img src={s.src} alt=""/><span>{clock(s.at)}</span></button>)}</div>}</figcaption></figure>}
      <p className="recap-words">{recapText(r.summary)}</p>
      {r.next_step&&<p className="recap-next"><strong>Next</strong>{r.next_step.charAt(0).toUpperCase()+r.next_step.slice(1)}</p>}
      {apps.length>0&&<section aria-label="Apps in front">{apps.map(a=><div key={a.app}><AppIcon app={a.app} size={18}/><span>{prettyAppName(a.app)||a.app}</span><i aria-hidden="true"><u style={{width:100*a.ms/most+'%'}}/></i><small>{duration(a.ms/1000)}</small></div>)}
        {(r.log.away>=60000||r.log.off>=60000)&&<small>{[r.log.away>=60000&&duration(r.log.away/1000)+' away',r.log.off>=60000&&duration(r.log.off/1000)+' off task'].filter(Boolean).join(' · ')}</small>}</section>}
      <footer><small role="status">{msg}</small><button type="button" className="ghost small set-danger" onClick={remove}>Delete</button><button type="button" className="ghost small" onClick={keep}>Save as a note</button></footer>
    </div>}
  </dialog>;
}
