import {sure} from '../../lib/ask.js';
import {Spot,Tile} from '../ui/Art.jsx';
import {Options,usePage} from '../ui/Options.jsx';
import React,{useState,useEffect} from 'react';
import api from '../../lib/api.js';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {duration} from '../../hooks/useSessionLog.js';
import {CheckButton,localDay} from './WorkspaceControls.jsx';

const spent=seconds=>seconds>=60?duration(seconds):'';
/** Notes about a project, without the lines Adret keeps for itself. */
const about=text=>String(text||'').split('\n').filter(line=>!/^\s*(Path|Inventory status):/i.test(line)).join('\n').trim();
const pathOf=text=>text?.match(/(?:^|\n)Path: ([A-Za-z]:\\[^\n]+)/)?.[1]?.trim();

function Steps({lane,rows,task,act,busy,reload}){
  const [title,setTitle]=useState(''),[all,setAll]=useState(false);
  const active=lane.status==='active',open=rows.filter(r=>!r.completed),done=rows.filter(r=>r.completed);
  const loose=active&&lane.next_step&&!task?lane.next_step:'';
  const tick=(row,value)=>act(async()=>{
    if(!row)await api.workspace.nextTask(lane.id);
    const id=row?.id??(await api.workspace.milestones()).find(t=>t.lane_id===lane.id&&t.current)?.id;
    return api.workspace.stepStatus({lane:lane.id,task:id,done:value});
  },value?'Step finished':'Step reopened');
  const line=(row,text)=><div className="step-item" key={row?.id||'next'}>
    <CheckButton checked={!!row?.completed} label={(row?.completed?'Reopen ':'Finish ')+text} disabled={busy||!active} onClick={()=>tick(row,!row?.completed)}/>
    <span className={row?.completed?'done':''}>{text}</span>
    {row&&!row.completed&&!row.current&&active&&<button type="button" className="ghost small" disabled={busy}
      onClick={()=>act(()=>api.workspace.nextTask({id:lane.id,previous:lane.next_step,step:row.step}),'Next step updated')}>Do next</button>}
    <small>{spent(row?.seconds)}</small>
    {row&&<button type="button" className="step-remove" aria-label={'Remove '+text} title="Remove" disabled={busy} onClick={()=>act(async()=>{await api.tidy.removeStep({lane:lane.id,task:row.id});reload();},'Step removed')}>✕</button>}
  </div>;
  async function add(e){
    e.preventDefault();
    if(await act(()=>api.workspace.nextTask({id:lane.id,previous:lane.next_step,step:title.trim()}),'Step added')){setTitle('');window.dispatchEvent(new Event('adret:tasks-changed'));reload();}
  }
  return <div className="step-items">
    {loose&&line(null,loose)}{open.map(r=>line(r,r.title))}
    {active&&<form className="step-item" onSubmit={add}><input aria-label="New project step" placeholder="Add the next step…" maxLength={180} value={title} onChange={e=>setTitle(e.target.value)}/>
      {title.trim()&&<button className="primary small" disabled={busy}>Add</button>}</form>}
    {done.length>0&&<button type="button" className="ghost small step-more" aria-expanded={all} onClick={()=>setAll(!all)}>{all?'Hide finished':done.length+' finished'}</button>}
    {all&&done.map(r=>line(r,r.title))}
  </div>;
}

export default function Projects({studyLanes=[],openStudy,cards,linked,busy,timer,act,edit,focus,go}){
  const [filter,setFilter]=useState('active'),[search,setSearch]=useState(()=>sessionStorage.getItem('adret.projectSearch')||'');
  useEffect(()=>{
    sessionStorage.removeItem('adret.projectSearch');
    const find=e=>{setFilter('active');setSearch(e.detail);};
    window.addEventListener('adret:projects',find);
    return()=>window.removeEventListener('adret:projects',find);
  },[]);
  const [version,reload]=useState(0);
  const [history,setHistory]=useState([]),[steps,setSteps]=useState([]),[failed,fail]=useState(false);
  const [openId,setOpenId]=useState(null);
  const statuses=['active','parked','completed'];
  useEffect(()=>{
    let alive=true;
    api.workspace.milestones().then(list=>{if(alive){setSteps(list);fail(false);}}).catch(()=>{if(alive)fail(true);});
    api.workspace.daily(localDay()).then(r=>{if(alive)setHistory(r.history?.rows||[]);}).catch(()=>{if(alive)setHistory([]);});
    return ()=>{alive=false;};
  },[timer?.started_at,cards,version]);
  const query=search.trim().toLowerCase();
  const show=cards.filter(l=>l.status===filter&&(
    [l.title,l.outcome,l.next_step].some(value=>value?.toLowerCase().includes(query))||
    steps.some(t=>t.lane_id===l.id&&t.title.toLowerCase().includes(query))
  ));
  show.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||b.id-a.id);
  const [visible,pages]=usePage(show,12,filter+search);
  const save=(l,changes)=>act(()=>api.workspace.saveLane({id:l.id,...changes}));
  async function remove(l){
    if(await sure('Delete “'+l.title+'” and its open steps? Finished steps and time stay in your history.'))act(()=>api.tidy.removeLane(l.id),'Project deleted');
  }
  async function clearDone(){
    const n=show.length;
    if(await sure('Delete '+n+(n===1?' finished project':' finished projects')+'? Time spent stays in your history.'))act(()=>api.tidy.clearLanes('projects'),'Finished projects deleted');
  }
  function ask(l){
    sessionStorage.setItem('adret.assistantStart',JSON.stringify({isolated:true,message:[
      'Suggest three steps for '+l.title+'.',l.outcome&&'Goal: '+l.outcome,l.next_step&&'Current step: '+l.next_step,l.due&&'Due: '+l.due
    ].filter(Boolean).join('\n').slice(0,2500)}));
    go('assistant');
  }
  return <section className="projects-board work-list" aria-label="Projects">
    <div className="project-toolbar">
      <SegmentedTabs label="Status" value={filter} onChange={setFilter} items={statuses.map(key=>({key,label:key[0].toUpperCase()+key.slice(1)+' '+cards.filter(l=>l.status===key).length}))}/>
      {(show.length>5||search)&&<input type="search" aria-label="Search projects and steps" placeholder="Search" value={search} onChange={e=>setSearch(e.target.value)}/>}
      {filter==='completed'&&show.length>0&&!search&&<button className="ghost small danger" disabled={busy} onClick={clearDone}>Delete all</button>}
      <button className="ghost small" onClick={()=>edit()}>+ Project</button>
    </div>
    {failed&&<p role="alert">Could not load linked steps.</p>}
    {!show.length&&<Spot name={search?'lens':'blocks'} title={search?'No matches':'No '+filter+' projects'}/>}
    {visible.map(l=>{
      const rows=steps.filter(t=>t.lane_id===l.id);
      const task=linked.find(t=>t.lane_id===l.id);
      const seconds=history.find(h=>h.id===l.id)?.days.reduce((n,p)=>n+(p?.minutes||0)*60+(p?.timer_seconds||0),0);
      const active=l.status==='active';
      const done=rows.filter(r=>r.completed).length;
      const repo=l.outcome?.match(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/)?.[0];
      const folder=pathOf(l.outcome),notes=repo?'':about(l.outcome);
      const activeStep=l.next_step&&!task?.completed;
      const total=rows.length+(l.next_step&&!task?1:0);
      const allDone=rows.length>0&&done===rows.length&&!activeStep;
      const open=openId===l.id||(openId===null&&!!query&&show.length===1);
      const next=allDone?'All steps done':activeStep?task?.title||l.next_step:rows.find(r=>!r.completed)?.title||'No step yet';
      return <article className="project-item" key={l.id}>
        <div className="work-row">
          <Tile of={[l.title,l.outcome]} other="cube"/>
          <button type="button" className="row-open" aria-expanded={open} onClick={()=>setOpenId(open?0:l.id)}>
            <strong>{l.title}</strong><small>{next}</small></button>
          <span className="work-side">
            {l.due&&<small className={active&&l.due<localDay()?'late':''}>{l.due===localDay()?'Due today':(active&&l.due<localDay()?'Overdue · ':'Due ')+new Date(l.due+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'})}</small>}
            {rows.length>0&&<span className="work-progress"><progress aria-label={'Steps done in '+l.title} max={total} value={done}/><small>{done}/{total}</small></span>}
            <Options dots label={'Options for '+l.title} width={205}>{close=><>
              {active&&activeStep&&<button className="ghost small" disabled={busy||!!timer} onClick={()=>{close();focus(l,task);}}>Set timer</button>}
              {active&&<button className="ghost small" onClick={()=>{close();ask(l);}}>Suggest steps</button>}
              <button className="ghost small" onClick={()=>{close();edit(l);}}>Edit</button>
              {active&&l.kind==='learning'&&!l.primary_track&&<button className="ghost small" disabled={busy} onClick={()=>{close();save(l,{primary_track:1});}}>Make main</button>}
              {active&&<button className="ghost small" disabled={busy} onClick={()=>{close();save(l,{status:'parked'});}}>Park</button>}
              <button className="ghost small" disabled={busy} onClick={()=>{close();save(l,{status:active?'completed':'active'});}}>{active?'Finish':filter==='parked'?'Resume':'Reopen'}</button>
              <button className="ghost small danger" disabled={busy} onClick={()=>{close();remove(l);}}>Delete</button>
            </>}</Options>
          </span>
        </div>
        {open&&<div className="project-open">
          {notes&&<p>{notes}</p>}
          <Steps lane={l} rows={rows} task={task} act={act} busy={busy} reload={()=>reload(n=>n+1)}/>
          <div className="project-links">
            {studyLanes.includes(l.id)&&<button className="ghost small" onClick={()=>openStudy('')}>Daily checklist</button>}
            {allDone&&active&&<button className="ghost small" disabled={busy} onClick={()=>save(l,{status:'completed'})}>Finish project</button>}
            {folder&&<button className="ghost small" onClick={()=>api.sentinel.openFolder(folder)}>Open folder</button>}
            {repo&&<button className="ghost small" onClick={()=>api.ext.open(repo)}>GitHub ↗</button>}
            {spent(seconds)&&<small>{spent(seconds)} in the last 7 days</small>}
          </div>
        </div>}
      </article>;
    })}{pages}
  </section>;
}
