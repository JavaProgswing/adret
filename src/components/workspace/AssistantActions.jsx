import React,{useState,useEffect} from 'react';
import api from '../../lib/api.js';
import {Changes} from '../PlanSheet.jsx';
import {PlanCard,PlanReceipt,StepsCard} from './PlanCard.jsx';

export function ReplyTask({text,go}){
  const [title,setTitle]=useState(''),[minutes,setMinutes]=useState(25);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[saved,setSaved]=useState(null),[error,setError]=useState('');
  async function create(e){
    e.preventDefault();if(!title.trim()||busy)return;
    setBusy(true);
    try{
      const task=await api.tasks.create({title:title.trim(),estimated_minutes:Number(minutes),category:'Deep work',kind:'task',source:'assistant'});
      if(!task?.id)throw Error('Could not add the task.');
      setSaved(task);window.dispatchEvent(new Event('adret:tasks-changed'));
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  if(saved)return <div className="block-actions"><small>Added to Planner</small><button className="ghost small" onClick={()=>{sessionStorage.setItem('adret.focusTask',String(saved.id));go('focus');}}>Set timer</button></div>;
  if(!open)return <button className="ghost small" onClick={()=>{
    const line=text.split('\n').find(s=>s.trim())||'';
    setTitle(line.replace(/^[\s#>*\-\d.]+/,'').replaceAll('**','').slice(0,180));setOpen(true);
  }}>Draft task</button>;
  return <form className="reply-task" onSubmit={create}>
    <input aria-label="Task from reply" value={title} maxLength={180} autoFocus onChange={e=>setTitle(e.target.value)}/>
    <label><input aria-label="Estimated minutes" value={minutes} type="number" required min={1} max={480} onChange={e=>setMinutes(e.target.value)}/> min</label>
    <button className="primary small" disabled={busy||!title.trim()}>Add to Planner</button>
    <button type="button" className="ghost small" onClick={()=>setOpen(false)}>Cancel</button>
    {error&&<span role="alert">{error}</span>}
  </form>;
}

const confirmations={event:'Add to schedule',more:'Add time',stop:'Stop',task:'Add to Planner',project:'Create project',reminder:'Save reminder',timer:'Start timer',complete:'Mark done',pin:'Pin to Today'};

export function ActionCard({message,busy,perform,go}){
  const {draft,receipt}=message;
  const [form,set]=useState(draft),[tasks,load]=useState([]),[areas,plan]=useState([]);
  const [error,fail]=useState(''),[notify,notifications]=useState(true);
  const {kind}=draft;
  const selectTask=kind==='pin'||kind==='complete',linkable=kind==='timer'&&draft.mode==='focus';
  const patch=value=>set(f=>({...f,...value}));
  useEffect(()=>{
    if(receipt)return;
    if(selectTask||linkable)api.workspace.list().then(w=>{
      const open=w.tasks.filter(t=>!t.kind||t.kind==='task');
      const lanes=w.lanes.filter(l=>l.status==='active');
      load(open);plan(lanes);
      if(linkable&&!['focus','break','leisure'].includes(draft.title.toLowerCase())){
        const matches=[...open.map(t=>({...t,key:'task:'+t.id})),...lanes.map(t=>({...t,key:'area:'+t.id}))].filter(t=>t.title.toLowerCase()===draft.title.toLowerCase());
        if(matches.length===1)set(f=>f.title===draft.title&&!f.link?{...f,link:matches[0].key,title:matches[0].title}:f);
      }
    }).catch(e=>fail(e.message));
    if(kind==='reminder')api.notifier.inbox().then(data=>notifications(!!data.enabled)).catch(()=>notifications(false));
  },[receipt]);
  function jump(){
    if(['timer','more','stop'].includes(kind))go('focus');
    else if(kind==='steps')go('plan');
    else if(kind==='reminder')window.dispatchEvent(new CustomEvent('adret:open-reminders',{detail:{kind:'personal',id:receipt.id}}));
    else if(kind==='project'){
      sessionStorage.setItem('adret.workspaceTab','Projects');sessionStorage.setItem('adret.projectSearch',receipt.title);go('today');
    }else if(kind==='task'){sessionStorage.setItem('adret.plannerSearch',receipt.title);go('plan');}
    else go(kind==='pin'?'today':'progress');
  }
  if(kind==='edit'&&receipt)return <div role="status" className="action-receipt"><span>{receipt.label}{error&&<small role="alert">{error}</small>}</span>
    {!receipt.dismissed&&!form.undone&&<button className="ghost small" onClick={async()=>{const r=await api.quick.undo();if(r.ok)patch({undone:true});else fail(r.error);}}>Undo</button>}{form.undone&&<small>Undone</small>}</div>;
  if(kind==='edit')return <form className="chat-action" onSubmit={e=>{e.preventDefault();apply();}}>
    <strong>{draft.label}</strong>{draft.note&&<small>{draft.note}</small>}{draft.changes.length>0&&<Changes changes={draft.changes}/>}
    {draft.add?.length>0&&<div className="change-list">{draft.add.map((a,i)=><div key={i}><strong>{a.title}</strong><small>{a.deadline?new Date(a.deadline.length===10?a.deadline+'T12:00:00':a.deadline).toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'}):'New'}</small></div>)}</div>}
    <div className="desk-row"><button className="primary small" type="submit" disabled={busy}>{draft.op==='add'?'Add':'Apply'}</button><button className="ghost small" type="button" disabled={busy} onClick={()=>apply(true)}>Dismiss</button></div>
    {error&&<small role="alert">{error}</small>}</form>;
  if(receipt&&(kind==='plan'||kind==='event')&&!receipt.dismissed)return <PlanReceipt draft={draft} receipt={receipt} go={go}/>;
  if(receipt)return <div role="status" className="action-receipt">
    <span>{receipt.label}{receipt.warning&&<small>{receipt.warning}</small>}</span>
    {!receipt.dismissed&&<button className="ghost small" onClick={jump}>{({more:'Open timer',stop:'Open Time & focus',steps:'Open Planner',timer:'Open timer',project:'View project',task:'Open task',reminder:'View reminders',complete:'View progress',pin:'Open Today'})[kind]}</button>}
  </div>;
  async function apply(dismiss=false){
    fail('');
    try{await perform(message.id,dismiss===true?{dismiss:true}:{...form,...(dismiss||{}),checkin:Number(localStorage.getItem('adret.block.check')??10)});}
    catch(e){fail(e.message.replace(/^.*?Error: /,''));}
  }
  if(kind==='plan')return <>{error&&<small role="alert">{error}</small>}<PlanCard draft={draft} busy={busy} apply={v=>apply(v.dismiss?true:v)}/></>;
  if(kind==='steps')return <StepsCard draft={draft} perform={v=>perform(message.id,v)}/>;
  if(kind==='more'||kind==='stop')return <form className="chat-action" onSubmit={e=>{e.preventDefault();apply();}}>
    <strong>{kind==='more'?'Add '+draft.minutes+' min to '+draft.title:'Stop '+draft.title}</strong>
    <div className="desk-row"><button className="primary small" type="submit" disabled={busy}>{confirmations[kind]}</button><button className="ghost small" type="button" disabled={busy} onClick={()=>apply(true)}>Dismiss</button></div>
    {error&&<small role="alert">{error}</small>}</form>;
  return <form className="chat-action" onSubmit={e=>{e.preventDefault();apply();}}>
    <strong>{({event:'Schedule',pin:'Today’s priorities',complete:'Complete a task',task:'New task',project:'New project',reminder:'Reminder',timer:({rest:'Break',focus:'Focus',leisure:'Leisure'})[draft.mode]+' timer'})[kind]}</strong>
    {selectTask?<label>Open task<select required value={form.task} onChange={e=>patch({task:+e.target.value,title:e.target.selectedOptions[0].text})}>
      <option value="">Choose a task</option>{tasks.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}
    </select></label>:<>
      {linkable&&(tasks.length>0||areas.length>0)&&<label>Track against<select value={form.link||''} onChange={e=>patch({link:e.target.value,title:e.target.value?e.target.selectedOptions[0].text:draft.title})}>
        <option value="">Standalone timer</option>
        {tasks.length>0&&<optgroup label="Open tasks">{tasks.map(t=><option key={t.id} value={'task:'+t.id}>{t.title}</option>)}</optgroup>}
        {areas.length>0&&<optgroup label="Projects & tracks">{areas.map(t=><option key={t.id} value={'area:'+t.id}>{t.title}</option>)}</optgroup>}
      </select></label>}
      {!form.link&&<label>Title<input required maxLength={kind==='reminder'?160:180} value={form.title} onChange={e=>patch({title:e.target.value})}/></label>}
    </>}
    {kind==='event'&&<><label>Day<input required type="date" value={form.date} onChange={e=>patch({date:e.target.value})}/></label>
      <label>From<input required type="time" value={form.start_time} onChange={e=>patch({start_time:e.target.value})}/></label>
      <label>Until<input required type="time" value={form.end_time} onChange={e=>patch({end_time:e.target.value})}/></label>
      {draft.clash&&form.date===draft.date&&form.start_time===draft.start_time&&<small>Overlaps {draft.clash}</small>}</>}
    {kind==='timer'&&<label>Minutes<input required type="number" min="5" max="240" value={form.minutes||''} onChange={e=>patch({minutes:+e.target.value})}/></label>}
    {kind==='project'&&<label>First step<input value={form.next_step||''} maxLength={240} onChange={e=>patch({next_step:e.target.value})}/></label>}
    {(kind==='task'||kind==='project')&&<label>Due (optional)<input type={draft.due.includes('T')?'datetime-local':'date'} value={form.due} onChange={e=>patch({due:e.target.value})}/></label>}
    {kind==='reminder'&&<>
      <label>When<input required type="datetime-local" value={form.starts} onChange={e=>patch({starts:e.target.value})}/></label>
      <label>Repeat<select value={form.cadence} onChange={e=>patch({cadence:e.target.value})}>
        {['once','daily','weekdays','weekly'].map(c=><option value={c} key={c}>{c[0].toUpperCase()+c.slice(1)}</option>)}
      </select></label>
      {!notify&&<small>Desktop alerts are off. You can still see this in Reminders.</small>}
    </>}
    <div className="desk-row"><button className="primary small" type="submit" disabled={busy}>{confirmations[kind]}</button>
      <button className="ghost small" type="button" disabled={busy} onClick={()=>apply(true)}>Dismiss</button>
    </div>{error&&<small role="alert">{error}</small>}
  </form>;
}
