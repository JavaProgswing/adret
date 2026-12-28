import React,{useEffect,useRef,useState} from 'react';
import api from '../lib/api.js';
import useDialogFocus from '../hooks/useDialogFocus.js';
import {loadLists,lookOf,useTaskLists} from '../hooks/useTaskLists.js';
import {WEEK,readRule,writeRule} from '../lib/repeat.mjs';
import {Options} from './ui/Options.jsx';
import {Glyph,Tile} from './ui/Art.jsx';
import {duration} from '../hooks/useSessionLog.js';
import {showUndo} from '../lib/celebrate.js';

const ICONS=['task','book','dsa','research','server','net','window','pen','pad','cube','send','chat','heart','flame','sun','moon','bulb','chart','calendar','timer','phone','laptop','medal','video','bell','link','lock','play'];
const HUES=[212,174,142,46,24,352,322,262];
const pad=n=>String(n).padStart(2,'0');
const localInput=v=>{if(!v)return ['',''];if(v.length===10)return [v,''];const d=new Date(v);return Number.isFinite(+d)?[d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()),pad(d.getHours())+':'+pad(d.getMinutes())]:['',''];};
const Field=({label,children,wide})=><label className={'te-field'+(wide?' wide':'')}><span>{label}</span>{children}</label>;
const Swatches=({value,onPick,none})=><div className="swatches" role="group" aria-label="Colour">{none&&<button type="button" aria-label="Automatic colour" aria-pressed={value==null} className="auto" onClick={()=>onPick(null)}/>}
  {HUES.map(h=><button key={h} type="button" aria-label={'Colour '+h} aria-pressed={value===h} style={{'--h':h}} onClick={()=>onPick(h)}/>)}</div>;

/** Lists: rename, colour, reorder, add, remove. Tasks follow a rename. */
export function ListEditor({onClose}){
  const saved=useTaskLists(),root=useRef(null);
  const [rows,setRows]=useState(null),[error,setError]=useState('');
  useDialogFocus(true,root,onClose);
  useEffect(()=>{if(!rows&&saved.length)setRows(saved.map((l,i)=>({...l,was:l.name,key:i})));},[saved]);
  const patch=(key,value)=>setRows(list=>list.map(r=>r.key===key?{...r,...value}:r));
  const move=(i,by)=>setRows(list=>{const next=[...list];const [r]=next.splice(i,1);next.splice(i+by,0,r);return next;});
  async function save(){
    const r=await api.tasks.saveLists(rows.map(({name,hue,was})=>({name,hue,was})));
    if(!r?.ok){setError(r?.error||'The lists could not be saved.');return;}
    await loadLists();window.dispatchEvent(new Event('adret:tasks-changed'));onClose();
  }
  const gone=saved.filter(l=>rows&&!rows.some(r=>r.was===l.name)).map(l=>l.name);
  return <div className="modal-scrim te-scrim" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="modal task-editor lists" role="dialog" aria-modal="true" aria-label="Lists" ref={root}>
    <h3>Lists</h3>
    <div className="list-rows">{(rows||[]).map((l,i)=><div key={l.key}>
      <Options dots={false} label={<i className="list-dot" data-auto={l.hue==null||undefined} style={{'--h':l.hue}}/>} title={'Colour for '+l.name} width={216} align="start"><Swatches none value={l.hue??null} onPick={h=>patch(l.key,{hue:h??undefined})}/></Options>
      <input aria-label={'List '+(i+1)} value={l.name} maxLength={40} autoFocus={l.fresh} onChange={e=>patch(l.key,{name:e.target.value})}/>
      <button type="button" className="ghost small" aria-label={'Move '+l.name+' up'} disabled={!i} onClick={()=>move(i,-1)}>↑</button>
      <button type="button" className="ghost small" aria-label={'Move '+l.name+' down'} disabled={i===rows.length-1} onClick={()=>move(i,1)}>↓</button>
      <button type="button" className="ghost small" aria-label={'Remove '+l.name} disabled={rows.length<2} onClick={()=>setRows(list=>list.filter(r=>r.key!==l.key))}>×</button>
    </div>)}</div>
    <button type="button" className="ghost small" onClick={()=>setRows(list=>[...list,{name:'',key:Date.now(),fresh:true}])}>Add a list</button>
    {gone.length>0&&<p className="plan-note">Tasks in {gone.join(' and ')} move to {rows[0]?.name}.</p>}
    {error&&<p role="alert">{error}</p>}
    <footer><span/><button type="button" className="ghost" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={!rows||rows.some(r=>!r.name.trim())} onClick={save}>Save</button></footer>
  </div></div>;
}

function Steps({steps,set,title,taskId,note}){
  const [fresh,setFresh]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const list=useRef(null);
  const add=text=>{const t=text.split(/\n/).map(s=>s.replace(/^[\s\-*•\d.)]+/,'').trim()).filter(Boolean);if(t.length)set([...steps,...t.map(t=>({t}))].slice(0,30));setFresh('');};
  async function suggest(){
    setBusy(true);setError('');
    const r=await api.quick.steps({task_id:taskId,title,note}).catch(e=>({ok:false,error:e.message}));
    setBusy(false);
    if(!r.ok){setError(r.error);return;}
    set([...steps,...r.steps.map(s=>({t:s.t}))].slice(0,30));
  }
  const focus=i=>setTimeout(()=>list.current?.querySelectorAll('input[type=text]')[i]?.focus(),0);
  return <section className="te-steps" aria-label="Steps" ref={list}>
    <header><h4>Steps</h4>{steps.length>0&&<small>{steps.filter(s=>s.d).length} of {steps.length}</small>}
      <button type="button" className="ghost small" disabled={busy||!title.trim()} onClick={suggest}>{busy?'Thinking…':'Suggest steps'}</button></header>
    {steps.map((s,i)=><div key={i} className="te-step" data-done={s.d||undefined}>
      <input type="checkbox" aria-label={'Done: '+s.t} checked={!!s.d} onChange={e=>set(steps.map((x,n)=>n===i?{t:x.t,...(e.target.checked?{d:1}:{})}:x))}/>
      <input type="text" aria-label={'Step '+(i+1)} value={s.t} maxLength={160} onChange={e=>set(steps.map((x,n)=>n===i?{...x,t:e.target.value}:x))}
        onKeyDown={e=>{
          if(e.key==='Enter'){e.preventDefault();set([...steps.slice(0,i+1),{t:''},...steps.slice(i+1)]);focus(i+1);}
          if(e.key==='Backspace'&&!s.t){e.preventDefault();set(steps.filter((_,n)=>n!==i));focus(Math.max(0,i-1));}
          if(e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')){const to=i+(e.key==='ArrowUp'?-1:1);if(to<0||to>=steps.length)return;e.preventDefault();const next=[...steps];next.splice(to,0,next.splice(i,1)[0]);set(next);focus(to);}
        }}/>
      <button type="button" className="ghost small" aria-label={'Remove step '+(i+1)} onClick={()=>set(steps.filter((_,n)=>n!==i))}>×</button>
    </div>)}
    <input type="text" className="te-new" aria-label="New step" placeholder="Add a step" value={fresh} maxLength={160} onChange={e=>setFresh(e.target.value)} onBlur={()=>fresh.trim()&&add(fresh)}
      onPaste={e=>{const t=e.clipboardData.getData('text');if(t.includes('\n')){e.preventDefault();add(t);}}}
      onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();add(fresh);}}}/>
    {error&&<p role="alert">{error}</p>}
  </section>;
}

/** One editor for every task, habit and interest, opened from any page with editTask(). */
export default function TaskEditor({request,onClose}){
  const root=useRef(null),lists=useTaskLists();
  const [task,setTask]=useState(request.id?null:{}),[form,setForm]=useState(null),[managing,setManaging]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[typical,setTypical]=useState(null);
  useDialogFocus(!managing,root,onClose);
  useEffect(()=>{
    let on=true;
    (async()=>{
      const t=request.id?await api.tasks.get(request.id):{kind:'task',...request.defaults};
      if(!on)return;
      if(!t){onClose();return;}
      const [date,time]=localInput(t.deadline);
      setTask(t);
      setForm({title:t.title||'',description:t.description||'',kind:t.kind||'task',date,time,priority:t.priority||3,category:t.category||({interest:'Project',habit:'Personal'}[t.kind]||'Deep work'),
        minutes:t.estimated_minutes||'',steps:t.steps||[],look:t.look||null,remind:t.remind_minutes==null?'':String(t.remind_minutes),repeat:readRule(t.recurrence_rule||(t.kind==='habit'?'daily':'')),
        course_code:t.course_code||'',status:t.status||'idea',progress:t.progress??0});
    })();
    return()=>{on=false;};
  },[]);
  useEffect(()=>{if(form?.category)api.tasks.typical(form.category).then(setTypical).catch(()=>setTypical(null));},[form?.category]);
  if(!form)return null;
  if(managing)return <ListEditor onClose={()=>setManaging(false)}/>;
  const set=patch=>setForm(f=>({...f,...patch})),setRepeat=patch=>setForm(f=>({...f,repeat:{...f.repeat,...patch}}));
  const interest=form.kind==='interest',habit=form.kind==='habit',r=form.repeat;
  const toggle=(list,v)=>list.includes(v)?list.filter(x=>x!==v):[...list,v];
  const look=lookOf({look:form.look,category:form.category},lists);
  async function save(){
    if(!form.title.trim()||busy)return;
    setBusy(true);setError('');
    const rule=writeRule(r);
    const deadline=!form.date||interest?null:form.time?new Date(form.date+'T'+form.time).toISOString():form.date;
    const payload={title:form.title.trim(),description:form.description,kind:form.kind,priority:+form.priority,category:form.category,deadline,
      estimated_minutes:form.minutes===''?null:Math.max(1,+form.minutes),steps:form.steps,look:form.look,remind_minutes:form.remind===''?null:+form.remind,recurrence_rule:rule,
      course_code:form.course_code.trim()||null,status:form.status,progress:+form.progress};
    try{
      const row=task.id?await api.tasks.update(task.id,payload):await api.tasks.create({...payload,tags:[],links:[],source:'task-editor'});
      if(!row)throw Error('The task could not be saved.');
      window.dispatchEvent(new Event('adret:tasks-changed'));onClose();
    }catch(e){setError(e.message);setBusy(false);}
  }
  async function remove(){
    setBusy(true);
    const label='Deleted “'+task.title+'”',done=await api.quick.edit({label,changes:[{id:task.id,title:task.title,patch:{delete:true}}]});
    if(!done.ok){setError(done.error);setBusy(false);return;}
    window.dispatchEvent(new Event('adret:tasks-changed'));onClose();showUndo(label);
  }
  return <div className="modal-scrim te-scrim" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div className="modal task-editor" role="dialog" aria-modal="true" aria-label={(task.id?'Edit ':'New ')+form.kind} ref={root} onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();save();}}}>
      <div className="te-top">
        <Options label={<Tile of={[form.title,habit?'':form.category]} other={interest?'bulb':habit?'flame':'task'} look={look}/>} title="Icon and colour" width={284} align="start" className="te-look">
          <Swatches none value={form.look?.hue??null} onPick={hue=>set({look:hue==null&&!form.look?.icon?null:{...form.look,hue:hue??undefined}})}/>
          <div className="icon-grid" role="group" aria-label="Icon">{ICONS.map(k=><button key={k} type="button" aria-label={k} aria-pressed={form.look?.icon===k} onClick={()=>set({look:form.look?.icon===k?(form.look.hue==null?null:{hue:form.look.hue}):{...form.look,icon:k}})}><Glyph kind={k} size={19}/></button>)}</div>
        </Options>
        <input className="te-title" aria-label="Title" placeholder={'Name this '+form.kind} value={form.title} maxLength={180} autoFocus={!task.id} onChange={e=>set({title:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'&&!e.ctrlKey){e.preventDefault();save();}}}/>
      </div>
      <div className="te-grid">
        {!interest&&!habit&&<><Field label="Due"><input type="date" value={form.date} onChange={e=>set({date:e.target.value})}/></Field>
          <Field label="Time"><input type="time" value={form.time} disabled={!form.date} onChange={e=>set({time:e.target.value})}/></Field></>}
        <Field label="List"><select value={form.category} onChange={e=>e.target.value==='\u0000'?setManaging(true):set({category:e.target.value})}>
          {!lists.some(l=>l.name===form.category)&&<option>{form.category}</option>}{lists.map(l=><option key={l.name}>{l.name}</option>)}<option value={'\u0000'}>Edit lists…</option></select></Field>
        <Field label="Priority"><select value={form.priority} onChange={e=>set({priority:+e.target.value})}>{['Urgent','High','Normal','Low','Someday'].map((l,i)=><option key={l} value={i+1}>{l}</option>)}</select></Field>
        {!interest&&<Field label={typical&&form.minutes===''?'Minutes, usually '+typical:'Minutes'}><input type="number" min={5} max={1440} step={5} value={form.minutes} placeholder={typical||''} onChange={e=>set({minutes:e.target.value})}/></Field>}
        {!interest&&<Field label="Repeat"><select value={r.mode} onChange={e=>setRepeat({mode:e.target.value,days:r.days.length?r.days:[WEEK[(new Date().getDay()+6)%7][0]],order:r.order.length?r.order:[1]})}>
          {!habit&&<option value="">Never</option>}<option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="days">Certain days</option><option value="alternate">Every other week</option><option value="every">Every few days</option><option value="monthly">Every month</option><option value="order">Day orders</option></select></Field>}
        {(r.mode==='days'||r.mode==='alternate')&&<div className="te-chips wide" role="group" aria-label="Days">{WEEK.map(([d,name])=><button key={d} type="button" aria-pressed={r.days.includes(d)} onClick={()=>setRepeat({days:toggle(r.days,d)})}>{name}</button>)}</div>}
        {r.mode==='order'&&<div className="te-chips wide" role="group" aria-label="Day orders">{[1,2,3,4,5].map(n=><button key={n} type="button" aria-pressed={r.order.includes(n)} onClick={()=>setRepeat({order:toggle(r.order,n)})}>{n}</button>)}</div>}
        {r.mode==='every'&&<Field label="Days between"><input type="number" min={1} max={365} value={r.every} onChange={e=>setRepeat({every:e.target.value})}/></Field>}
        {r.mode==='monthly'&&<Field label="Day of the month"><input type="number" min={1} max={31} value={r.date} onChange={e=>setRepeat({date:e.target.value})}/></Field>}
        {!interest&&!habit&&form.date&&form.time&&<Field label="Reminder"><select value={form.remind} onChange={e=>set({remind:e.target.value})}><option value="">Usual</option>{[0,10,30,60,120,1440].map(n=><option key={n} value={n}>{n===0?'When it is due':duration(n*60)+' before'}</option>)}
          {form.remind!==''&&!['-1','0','10','30','60','120','1440'].includes(form.remind)&&<option value={form.remind}>{form.remind} min before</option>}<option value="-1">None</option></select></Field>}
        {form.category==='Academics'&&<Field label="Course code"><input value={form.course_code} maxLength={20} onChange={e=>set({course_code:e.target.value})}/></Field>}
        {interest&&<><Field label="Stage"><select value={form.status} onChange={e=>set({status:e.target.value})}>{['idea','exploring','building','shipped','paused'].map(s=><option key={s} value={s}>{s[0].toUpperCase()+s.slice(1)}</option>)}</select></Field>
          <Field label="Progress, %"><input type="number" min={0} max={100} step={5} value={form.progress} onChange={e=>set({progress:e.target.value})}/></Field></>}
        <Field label="Type"><select value={form.kind} onChange={e=>{set({kind:e.target.value});if(e.target.value==='habit'&&!r.mode)setRepeat({mode:'daily'});}}><option value="task">Task</option><option value="habit">Habit</option><option value="interest">Interest</option></select></Field>
      </div>
      <Steps steps={form.steps} set={steps=>set({steps})} title={form.title} taskId={task.id} note=""/>
      <textarea aria-label="Notes" placeholder="Notes" rows={2} value={form.description} onChange={e=>set({description:e.target.value})}/>
      {error&&<p role="alert">{error}</p>}
      <footer>{task.id?<button type="button" className="ghost danger" disabled={busy} onClick={remove}>Delete</button>:<span/>}
        <button type="button" className="ghost" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={busy||!form.title.trim()} onClick={save}>{task.id?'Save':'Add'}</button></footer>
    </div>
  </div>;
}
