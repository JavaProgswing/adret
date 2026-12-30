import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {sure} from '../../lib/ask.js';
import {prettyAppName} from '../../lib/appName.js';
import AppIcon from '../ui/AppIcon.jsx';
import {duration} from '../../hooks/useSessionLog.js';

const clock=at=>new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
const day=at=>new Date(at).toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'});
export const Verdict=({of})=>of?<b className="recap-verdict" data-off={of==='drifted'||undefined}>{of==='drifted'?'Drifted':'On track'}</b>:null;

const KINDS=[['on','On task'],['off','Off task'],['away','Away']];
const min=ms=>Math.max(1,Math.round(ms/60000))+' min';

/** The time as one line: on the task, off it, away. */
function Strip({log,from,to}){
  const strip=log?.strip||[],total=to-from;
  if(!strip.length||!(total>0))return null;
  const sum=Object.fromEntries(KINDS.map(([k])=>[k,strip.filter(s=>s.kind===k).reduce((n,s)=>n+s.to-s.from,0)]));
  return <div className="recap-strip"><div role="img" aria-label={KINDS.filter(([k])=>sum[k]>=30000).map(([k,l])=>l+' '+min(sum[k])).join(', ')}>
    {strip.map(s=><i key={s.from} data-kind={s.kind} title={clock(s.from)+' to '+clock(s.to)+(s.app?', '+(prettyAppName(s.app)||s.app):'')} style={{left:100*(s.from-from)/total+'%',width:100*(s.to-s.from)/total+'%'}}/>)}</div>
    <p>{KINDS.filter(([k])=>sum[k]>=30000).map(([k,l])=><span key={k} data-kind={k}>{l} <b>{min(sum[k])}</b></span>)}</p></div>;
}
/** The page the block ended on, with the two ways to go back to it. */
function Next({name,task,say}){
  const [added,setAdded]=useState(false),[started,setStarted]=useState(false);
  async function add(){const t=await api.tasks.create({title:'Continue '+name,category:'Work',source:'recall'});if(t?.id){setAdded(true);say('Added to Tasks');window.dispatchEvent(new Event('adret:tasks-changed'));}else say('Could not add the task');}
  async function start(){const r=await api.timer.start({title:task||name,kind:'productive',planned_minutes:25,preserveExisting:true});if(r?.ok===false)say(r.error);else{setStarted(true);say('Timer started');}}
  return <div className="recap-next"><div><small>Go on with</small><strong>{name}</strong></div>
    <button type="button" className="ghost small" disabled={added} onClick={add}>Add to tasks</button><button type="button" className="primary small" disabled={started} onClick={start}>Start 25 min</button></div>;
}
const FEW=5;
/** One recap, opened: how the time went, the words, where to go on, the pages in order and the pictures. */
export default function RecapView({id,onClose,onGone}){
  const box=useRef(null),[r,setR]=useState(null),[at,setAt]=useState(0),[msg,setMsg]=useState(''),[all,setAll]=useState(false),[busy,setBusy]=useState(false);
  const load=()=>Promise.resolve(api.recall.one(id));
  useEffect(()=>{box.current?.showModal();},[]);
  useEffect(()=>{let live=true;load().then(x=>{if(live)x?setR(x):onClose();}).catch(()=>{if(live)onClose();});return()=>{live=false;};},[id]);
  const shots=r?.shots||[],shot=shots[at],apps=r?.log?.apps||[],most=apps[0]?.ms||1,pages=r?.chapters||[];
  const step=n=>setAt(i=>Math.min(shots.length-1,Math.max(0,i+n)));
  const near=when=>shots.reduce((best,s,i)=>Math.abs(Date.parse(s.at)-when)<Math.abs(Date.parse(shots[best].at)-when)?i:best,0);
  async function keep(){
    const n=await api.notes.create({title:`Focus: ${r.focus_task||'recap'} · ${r.started_at.slice(0,10)}`,body:[r.summary,...pages.map(p=>`- ${clock(p.at)} ${p.name}`)].join('\n'),source:'recall',ref_id:String(r.id),tags:['focus']});
    setMsg(n?.id?'Saved to Notes':'Could not save the note');
  }
  async function again(){
    setBusy(true);setMsg('Reading the pictures');
    try{const x=await api.recall.again(r.id);if(x?.ok){setR(await load());setMsg('Written again');}else setMsg(x?.error||'Could not write it again');}
    catch{setMsg('Could not write it again');}
    finally{setBusy(false);}
  }
  async function remove(){if(await sure('Delete this recap? Its pictures go too.')){await api.recall.delete(r.id);onGone?.();onClose();}}
  return <dialog ref={box} className="adret-sheet recap-view" aria-label="Recap" onClose={e=>{if(e.target===box.current)onClose();}} onMouseDown={e=>{if(e.target===box.current)box.current.close();}}
    onKeyDown={e=>{e.stopPropagation();if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1);}}>
    {r&&<div>
      <header><div><h2>{r.focus_task||'Screen recap'}</h2><p>{day(r.started_at)}, {clock(r.started_at)} to {clock(r.ended_at)}<Verdict of={r.verdict}/></p></div>
        <button type="button" className="end-close" aria-label="Close" onClick={()=>box.current.close()}>✕</button></header>
      {r.focus_task&&<Strip log={r.log} from={Date.parse(r.started_at)} to={Date.parse(r.ended_at)}/>}
      <p className="recap-words">{r.summary}</p>
      {r.next_step&&pages.length>0&&<Next name={r.next_step} task={r.focus_task} say={setMsg}/>}
      {pages.length>0?<ol className="recap-pages" aria-label="Pages in order">{(all?pages:pages.slice(0,FEW)).map(p=><li key={p.at}><button type="button" disabled={!shots.length} onClick={()=>setAt(near(Date.parse(p.at)))}>
          <time>{clock(p.at)}</time><AppIcon app={p.app} size={18}/><span><b>{p.name}</b>{p.heads.filter(h=>h!==p.name).length>0&&<small>{p.heads.filter(h=>h!==p.name).join(' · ')}</small>}</span></button></li>)}
          {pages.length>FEW&&!all&&<li><button type="button" className="recap-more" onClick={()=>setAll(true)}>{pages.length-FEW} more</button></li>}</ol>
        :apps.length>0&&<section aria-label="Apps in front">{apps.map(a=><div key={a.app}><AppIcon app={a.app} size={18}/><span>{prettyAppName(a.app)||a.app}</span><i aria-hidden="true"><u style={{width:100*a.ms/most+'%'}}/></i><small>{duration(a.ms/1000)}</small></div>)}</section>}
      {shot&&<figure><img src={shot.src} alt={'Screen at '+clock(shot.at)}/>
        <figcaption>{shots.length>1&&<div role="group" aria-label="Pictures">{shots.map((s,i)=><button type="button" key={s.at+i} aria-pressed={i===at} onClick={()=>setAt(i)}><img src={s.src} alt=""/><span>{clock(s.at)}</span></button>)}</div>}</figcaption></figure>}
      <footer><small role="status">{msg}</small><button type="button" className="ghost small set-danger" onClick={remove}>Delete</button>
        {!r.chapters&&shots.length>0&&<button type="button" className="ghost small" disabled={busy} onClick={again}>Write again</button>}
        <button type="button" className="ghost small" onClick={keep}>Save as a note</button></footer>
    </div>}
  </dialog>;
}
