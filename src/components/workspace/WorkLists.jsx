import {editTask,lookOf,useTaskLists} from '../../hooks/useTaskLists.js';
import {Tile} from '../ui/Art.jsx';
import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {Options,usePage} from '../ui/Options.jsx';
import {CheckButton} from './WorkspaceControls.jsx';

const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const dayText=days=>!days?.length?'No days set':days.length===7?'Every day'
  :days.length>2&&days.every((n,i)=>!i||n===days[i-1]+1)?DAYS[days[0]]+' to '+DAYS[days.at(-1)]:days.map(n=>DAYS[n]).join(', ');

/** Active learning tracks in priority order, each with the topic it is on. */
export function Tracks({lanes,refresh,openStudy,all}) {
  const [items,setItems]=useState([]);
  useEffect(()=>{
    let live=true;
    api.study.list().then(rows=>{if(live)setItems(rows);}).catch(()=>{});
    return ()=>{live=false;};
  },[refresh]);
  if(!lanes.length)return null;
  const rows=[...lanes].sort((a,b)=>a.plan_order-b.plan_order||a.id-b.id);
  return <section className="work-list" aria-label="Learning tracks">
    <header><h2>Learning tracks</h2><button type="button" className="ghost small" onClick={all}>Open Learning</button></header>
    {rows.map(lane=>{
      const topics=items.filter(r=>r.lane===lane.id),done=topics.filter(r=>r.done).length;
      const next=topics.find(r=>!r.done);
      return <article className="work-row" key={lane.id}>
        <Tile of={[lane.title]} other="book"/>
        <button type="button" className="row-open" onClick={()=>topics.length?openStudy(lane.title):all()}>
          <strong>{lane.title}</strong>
          <small>{next?.title||lane.next_step||(topics.length?'All topics done':'No topics yet')}</small>
        </button>
        <span className="work-side">
          <small>{dayText(lane.weekdays)} · {lane.target_minutes} min</small>
          {topics.length>0&&<span className="work-progress"><progress aria-label={'Topics done in '+lane.title} max={topics.length} value={done}/><small>{done}/{topics.length}</small></span>}
        </span>
      </article>;
    })}
  </section>;
}

/** Open Planner tasks that belong to no project or track. */
export function OtherTasks({tasks,running,act,busy,dueText,go}) {
  const [title,setTitle]=useState('');
  const [rows,pager]=usePage(tasks,8,'other'),lists=useTaskLists();
  async function add(event){
    event.preventDefault();
    if(await act(()=>api.tasks.create({title:title.trim(),category:'Deep work',estimated_minutes:25,source:'workspace'})))setTitle('');
  }
  return <section className="work-list" aria-label="Other tasks">
    <header><h2>Other tasks</h2><button type="button" className="ghost small" onClick={()=>go('plan')}>Open Planner</button></header>
    {rows.map(t=><article className="work-row" key={t.id}>
      <CheckButton label={'Complete '+t.title} disabled={busy} onClick={()=>act(()=>api.tasks.toggle(t.id),'Task completed.')}/>
      <Tile of={[t.title,t.category]} look={lookOf(t,lists)}/>
      <button type="button" className="row-open" onClick={()=>editTask({id:t.id})}>
        <strong>{t.title}</strong>
        <small>{[t.id===running?'Running now':'',t.category||'Task',dueText(t.deadline?.slice(0,10))].filter(Boolean).join(' · ')}</small>
      </button>
      {t.id!==running&&<Options dots label={'Options for '+t.title} width={180}>{close=><>
        <button className="ghost small" onClick={()=>{close();sessionStorage.setItem('adret.focusTask',String(t.id));go('focus');}}>Set timer</button>
        <button className="ghost small" onClick={()=>{close();editTask({id:t.id});}}>Edit</button>
      </>}</Options>}
    </article>)}
    {pager}
    <form className="work-add" onSubmit={add}>
      <input aria-label="New task" placeholder="Add a task…" maxLength={180} value={title} onChange={e=>setTitle(e.target.value)}/>
      {title.trim()&&<button className="primary small" disabled={busy}>Add</button>}
    </form>
  </section>;
}
