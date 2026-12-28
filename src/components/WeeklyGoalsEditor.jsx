import {Spot} from './ui/Art.jsx';
import {sure} from '../lib/ask.js';
import React,{useEffect,useRef,useState} from 'react';
import api from '../lib/api.js';
import {Options} from './ui/Options.jsx';

const IDEAS=[['LeetCode problems',10],['DSA revision hours',6],['Side-project commits',8],['Pages read',60],['Gym sessions',4],['Deep-work hours',12],['Research papers',2]];

export default function WeeklyGoalsEditor(){
  const [goals,setGoals]=useState([]),[draft,setDraft]=useState(null),[error,setError]=useState('');
  const load=async()=>{try{setGoals(await api.goals.list()||[]);}catch(e){setError(e.message);}};
  useEffect(()=>{load();},[]);
  async function run(work){
    setError('');
    try{await work();}catch(e){setError(e.message||'Could not save this goal.');}
    await load();
  }
  const count=(g,n)=>run(()=>api.goals.upsert({...g,progress:Math.max(0,Math.min(g.target*2,n))}));
  // Every goal gets its place again, so old goals that share a number still move.
  const move=(g,by)=>run(async()=>{
    const list=goals.filter(x=>x.id!==g.id);
    list.splice(Math.max(0,goals.indexOf(g)+by),0,g);
    for(const [i,x] of list.entries())if(x.sort!==i)await api.goals.upsert({...x,sort:i});
  });
  const done=goals.filter(g=>g.progress>=g.target).length;
  return <div className="goals">
    {!goals.length&&<Spot name="target" title="No goals this week" action={<button type="button" className="ghost small" onClick={()=>setDraft({title:'',target:1,progress:0,sort:99})}>Add goal</button>}/>}
    {goals.length>0&&<div className="goals-head">
      <span>{done} of {goals.length} done this week</span>
      <button type="button" className="ghost small" onClick={()=>setDraft({title:'',target:1,progress:0,sort:99})}>Add goal</button>
      {goals.length>0&&<Options dots label="Weekly goal options" width={200}>{close=><div className="menu-list">
        <button type="button" onClick={async()=>{close();if(await sure('Set every goal back to 0?',{yes:'Set to 0'}))run(()=>api.goals.resetWeek());}}>Set all to 0</button></div>}</Options>}
    </div>}
    {error&&<p className="error" role="alert">{error}</p>}
    {goals.map((g,i)=>{
      const part=Math.min(100,Math.round((g.progress||0)/(g.target||1)*100));
      return <div className="goal-line" key={g.id} data-done={g.progress>=g.target||undefined}>
        <span className="goal-name">{g.title}</span>
        <span className="goal-bar" role="progressbar" aria-label={g.title} aria-valuenow={part} aria-valuemin={0} aria-valuemax={100}><i style={{width:part+'%'}}/></span>
        <span className="goal-count"><button type="button" aria-label={'One less: '+g.title} disabled={!g.progress} onClick={()=>count(g,g.progress-1)}>−</button>
          <b>{g.progress||0}<small> / {g.target}</small></b>
          <button type="button" aria-label={'One more: '+g.title} onClick={()=>count(g,(g.progress||0)+1)}>+</button></span>
        <Options dots label={'Options for '+g.title} width={180}>{close=><div className="menu-list">
          <button type="button" onClick={()=>{close();setDraft(g);}}>Edit</button>
          {i>0&&<button type="button" onClick={()=>{close();move(g,-1);}}>Move up</button>}
          {i<goals.length-1&&<button type="button" onClick={()=>{close();move(g,1);}}>Move down</button>}
          <button type="button" className="danger" onClick={async()=>{close();if(await sure(`Delete "${g.title}"?`))run(()=>api.goals.delete(g.id));}}>Delete</button>
        </div>}</Options>
      </div>;
    })}
    {draft&&<GoalDialog initial={draft} ideas={IDEAS.filter(([t])=>!goals.some(g=>g.title.trim().toLowerCase()===t.toLowerCase()))}
      onClose={()=>setDraft(null)} onSave={g=>{setDraft(null);run(()=>api.goals.upsert(g));}}/>}
  </div>;
}

function GoalDialog({initial,ideas,onClose,onSave}){
  const box=useRef(null),[g,setG]=useState(initial);
  useEffect(()=>{box.current.showModal();},[]);
  const set=(k,v)=>setG(x=>({...x,[k]:v}));
  const ready=g.title.trim()&&g.target>0;
  return <dialog ref={box} className="adret-sheet goal-sheet" aria-label={g.id?'Edit goal':'New goal'} onClose={onClose} onMouseDown={e=>{if(e.target===box.current)box.current.close();}}>
    <form onSubmit={e=>{e.preventDefault();if(ready)onSave({...g,title:g.title.trim()});}}>
      <h2>{g.id?'Edit goal':'New goal'}</h2>
      {!g.id&&ideas.length>0&&<div className="goal-ideas">{ideas.map(([title,target])=><button type="button" key={title} aria-pressed={g.title===title} onClick={()=>setG(x=>({...x,title,target}))}>{title}</button>)}</div>}
      <label>Goal<input autoFocus value={g.title} placeholder="LeetCode problems" onChange={e=>set('title',e.target.value)}/></label>
      <div className="goal-pair">
        <label>Weekly target<input type="number" min={1} value={g.target} onChange={e=>set('target',+e.target.value)}/></label>
        <label>Done so far<input type="number" min={0} value={g.progress} onChange={e=>set('progress',+e.target.value)}/></label>
      </div>
      <div className="desk-actions"><button type="button" className="ghost" onClick={()=>box.current.close()}>Cancel</button><button className="primary" disabled={!ready}>{g.id?'Save':'Add goal'}</button></div>
    </form>
  </dialog>;
}
