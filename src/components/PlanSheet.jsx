import React,{useEffect,useRef,useState} from 'react';
import api from '../lib/api.js';

const plain=e=>String(e?.message||e).replace(/^.*?Error: /,'');
const Wait=()=><div className="rs-wait" role="status" aria-label="Working on it"><i/><i/><i/></div>;
const day=d=>new Date(d+'T12:00:00').toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'});

/** What will change, line by line. With onDrop, a line can be left out. */
export function Changes({changes,onDrop}){
  const [all,setAll]=useState(false),rows=all?changes:changes.slice(0,7);
  return <div className="change-list">{rows.map((c,i)=><div key={c.id+c.key} style={{'--i':i}}>
      <strong>{c.title}</strong><small>{c.from&&<><s>{c.from}</s><b aria-label="to">→</b></>}{c.to}</small>
      {onDrop&&changes.length>1&&<button type="button" className="ghost small" aria-label={'Leave out '+c.title} title="Leave out" onClick={()=>onDrop(c)}>×</button>}
    </div>)}
    {changes.length>rows.length&&<button type="button" className="ghost small" onClick={()=>setAll(true)}>{changes.length-rows.length} more</button>}
  </div>;
}

/** Changes and steps to look over before they are saved. Lives inside the search bar. */
export default function PlanSheet({request,change,start,finish,ask}){
  const {kind}=request;
  const [plan,setPlan]=useState(kind==='edit'?request:null),[steps,setSteps]=useState([]),[tip,setTip]=useState('');
  const [busy,setBusy]=useState(kind!=='edit'),[error,setError]=useState(''),[note,setNote]=useState('');
  const alive=useRef(true),primary=useRef(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  async function load(){
    setBusy(true);setError('');
    try{
      const r=kind==='arrange'?await api.quick.rearrange(request.text):await api.quick.steps({task_id:request.task_id,title:request.title,stuck:!!request.stuck,note});
      if(!alive.current)return;
      if(!r.ok)throw Error(r.error);
      if(kind==='arrange')setPlan(r);else{setSteps(r.steps);setTip(r.tip||'');}
    }catch(e){if(alive.current)setError(plain(e));}
    finally{if(alive.current)setBusy(false);}
  }
  useEffect(()=>{if(kind!=='edit')load();},[]);
  useEffect(()=>{if(!busy)primary.current?.focus();},[busy]);
  async function run(fn){
    setBusy(true);setError('');
    try{await fn();}catch(e){if(alive.current){setError(plain(e));setBusy(false);}}
  }
  const drop=c=>setPlan(p=>({...p,changes:p.changes.filter(x=>x!==c)}));
  async function save(){
    if(request.task_id){const r=await api.quick.saveSteps({task_id:request.task_id,steps});if(!r.ok)throw Error(r.error);finish('Steps saved',true);return;}
    const r=await api.quick.edit({label:'Added “'+request.title+'”',changes:[],add:[{title:request.title,steps:steps.map(s=>({t:s.t}))}]});
    if(!r.ok)throw Error(r.error);
    finish('Task added',true);
  }
  if(kind==='steps')return <div className="plan-sheet">
    <h2>{request.stuck?'Next small step':'Steps'}<small>{request.title}</small></h2>
    {busy&&!steps.length?<Wait/>:<ol className="step-draft">{steps.map((s,i)=><li key={i} style={{'--i':i}}>
      <input aria-label={'Step '+(i+1)} value={s.t} maxLength={160} onChange={e=>setSteps(list=>list.map((x,n)=>n===i?{...x,t:e.target.value}:x))}/>
      {s.m>0&&<small>{s.m} min</small>}
      <button type="button" className="ghost small" aria-label={'Remove step '+(i+1)} onClick={()=>setSteps(list=>list.filter((_,n)=>n!==i))}>×</button></li>)}</ol>}
    {tip&&<p className="plan-note">{tip}</p>}
    {error&&<p role="alert">{error}</p>}
    {request.stuck&&!(busy&&!steps.length)&&<form className="plan-ask" onSubmit={e=>{e.preventDefault();load();}}>
      <input aria-label="What is in the way?" placeholder="What is in the way?" value={note} maxLength={300} onChange={e=>setNote(e.target.value)}/>
      <button className="ghost small" disabled={busy||!note.trim()}>Try again</button></form>}
    <div className="quick-after">
      {!steps.length&&error&&<button type="button" className="ghost small" onClick={load}>Try again</button>}
      {steps.length>0&&<>
        {request.stuck?<button ref={primary} type="button" className="primary small" disabled={busy} onClick={()=>run(()=>start({title:steps[0].t,minutes:Math.max(5,Math.min(25,steps[0].m||10)),task_id:request.task_id||null}))}>Start {Math.max(5,Math.min(25,steps[0].m||10))} min on the first</button>:null}
        <button ref={request.stuck?null:primary} type="button" className={(request.stuck?'ghost':'primary')+' small'} disabled={busy||!steps.some(s=>s.t.trim())} onClick={()=>run(save)}>{request.task_id?'Save steps':'Add as a task'}</button>
        {!request.stuck&&<button type="button" className="ghost small" disabled={busy} onClick={load}>Suggest others</button>}</>}
    </div>
  </div>;
  const count=(plan?.changes.length||0)+(plan?.add?.length||0);
  return <div className="plan-sheet">
    <h2>{kind==='arrange'?'New plan':plan.label}</h2>
    {busy&&!plan?<Wait/>:<>
      {plan?.note&&count>0&&<p className="plan-note">{plan.note}</p>}
      {plan?.changes.length>0&&<Changes changes={plan.changes} onDrop={drop}/>}
      {plan?.add?.length>0&&<div className="change-list">{plan.add.map((a,i)=><div key={i}><strong>{a.title}</strong><small>New{a.deadline?' · '+day(a.deadline):''}</small>
        <button type="button" className="ghost small" aria-label={'Leave out '+a.title} onClick={()=>setPlan(p=>({...p,add:p.add.filter(x=>x!==a)}))}>×</button></div>)}</div>}
      {plan&&!count&&<p className="plan-note">Nothing needs to move.</p>}
    </>}
    {error&&<p role="alert">{error}</p>}
    <div className="quick-after">
      {count>0&&<button ref={primary} type="button" className="primary small" disabled={busy} onClick={()=>run(()=>change(plan))}>{plan.op==='delete'?'Delete':'Apply'}</button>}
      {kind==='arrange'&&!busy&&<><button type="button" className="ghost small" onClick={load}>Try again</button><button type="button" className="ghost small" onClick={()=>ask(request.text)}>Just answer</button></>}
    </div>
  </div>;
}
