import {Tile} from '../ui/Art.jsx';
import React,{useEffect,useState,useRef} from 'react';
import TrackPlan from './TrackPlan.jsx';
import {Options,Chevron} from '../ui/Options.jsx';
import api from '../../lib/api.js';

const dateLabel=date=>new Date(date+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
const labels={'ML':'ML papers & course','System design':'System design','DSA':'DSA resources','Foundations':'CS foundations','Internship':'Internship'};
// Dated plans keep the internship checklist; every other track is its own entry, by name.
const groupOf=row=>row.lane?(row.date?'Internship':row.project):row.group;
const size=7;

export default function StudyDesk({order=[],today,go,act,busy,focus,timer,openLink,refresh,lanes=[],edit}){
  const [rows,setRows]=useState([]);
  const [group,setGroup]=useState(()=>sessionStorage.getItem('study.group')||'');
  const [level,setLevel]=useState(''),[query,search]=useState(''),[page,turn]=useState(null);
  const [choice,choose]=useState(()=>localStorage.getItem('study.'+group)||'');
  const drafts=useRef(new Map());
  const [planning,setPlanning]=useState(false);
  const [error,fail]=useState(''),[loading,wait]=useState(true);
  useEffect(()=>{
    let live=true;
    api.study.list().then(data=>{if(live){setRows(data);wait(false);}})
      .catch(e=>{if(live){fail(e.message);wait(false);}});
    return ()=>{live=false;};
  },[refresh]);
  const mine=[...new Set(rows.filter(r=>r.lane&&!r.date&&r.status==='active').map(groupOf))].sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  const paused=[...new Set(rows.filter(r=>r.lane&&!r.date&&r.status!=='active').map(groupOf))];
  const library=Object.keys(labels).filter(g=>rows.some(r=>groupOf(r)===g));
  const groups=[...mine,...library,...paused];
  const current=groups.includes(group)?group:groups[0]||'ML';
  const all=rows.filter(r=>groupOf(r)===current);
  const filtered=all.filter(r=>(!level||r.type===level||r.group===level)&&
    [r.title,r.goal,r.type,r.question,r.date].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
  const todayRow=filtered.find(r=>r.date===today);
  const item=filtered.find(r=>r.key===choice)||todayRow||filtered.find(r=>!r.done)||filtered[0];
  const position=filtered.indexOf(item);
  const cursor=page??Math.max(0,Math.floor(position/size));
  const visible=filtered.slice(cursor*size,cursor*size+size);
  const complete=all.filter(r=>r.done).length;
  function pick(key){
    choose(key);turn(null);
    if(current!=='Internship')localStorage.setItem('study.'+current,key);
  }
  function switchGroup(next){
    sessionStorage.setItem('study.group',next);
    setGroup(next);setLevel('');search('');turn(null);choose(localStorage.getItem('study.'+next)||'');
  }
  async function checkStep(index,checked){
    const checks=checked?[...item.checks,index]:item.checks.filter(n=>n!==index);
    const set=values=>setRows(items=>items.map(r=>r.key===item.key?{...r,checks:values}:r));
    set(checks);
    const ok=await act(()=>api.study.change({key:item.key,action:'check',index,checked}));
    if(!ok)set(item.checks);
  }
  async function plan(start){
    let task={id:item.taskId,title:item.taskTitle};
    if(!task.id && !await act(async()=>task=await api.study.change({key:item.key,action:'plan'})))return;
    if(start)focus(task,Math.min(120,item.steps?.find((s,i)=>!item.checks.includes(i))?.[0]||Math.min(item.minutes,50)));
  }
  function ask(){
    const intro=current==='System design'?'Run a mock design interview. Ask one requirements question first. Wait for my answer before probing trade-offs.':
      'Tutor me on this topic. Ask one diagnostic question at a time and give feedback after I answer.';
    sessionStorage.setItem('apex.assistantStart',JSON.stringify({isolated:true,message:[intro,item.title,item.goal,item.question,item.url].filter(Boolean).join('\n')}));
    go('assistant');
  }
  if(loading)return <p role="status">Loading study plan…</p>;
  if(error)return <p role="alert">{error}</p>;
  const own=item?.lane&&!item.date;
  const types=own?[]:current==='System design'?['Fresher','Experienced']:current==='Internship'?['Build','Rework']:[];
  return <section className="study-desk" aria-label="Study library">
    <header>
      {planning?<h2>Tracks</h2>:<><select aria-label="Study track" value={current} onChange={e=>switchGroup(e.target.value)}>
        {mine.length>0&&<optgroup label="My tracks">{mine.map(g=><option value={g} key={g}>{g}</option>)}</optgroup>}
        <optgroup label="Library">{library.map(g=><option value={g} key={g}>{labels[g]}</option>)}</optgroup>
        {paused.length>0&&<optgroup label="Parked">{paused.map(g=><option value={g} key={g}>{g}</option>)}</optgroup>}
      </select>
      {types.length>0&&<select aria-label="Study level or phase" value={level} onChange={e=>{setLevel(e.target.value);turn(null);choose('');}}>
        <option value="">All {current==='Internship'?'phases':'levels'}</option>
        {types.map(t=><option key={t}>{t}</option>)}
      </select>}
      <input type="search" aria-label="Search track" placeholder="Search this track" value={query} onChange={e=>{search(e.target.value);turn(null);}}/>
      <span><progress value={complete} max={all.length||1}/> {complete} of {all.length} done</span></>}
      <button type="button" className={(planning?'primary':'ghost')+' small'} aria-expanded={planning} onClick={()=>setPlanning(!planning)}>{planning?'Done':'Order and days'}</button>
    </header>
    {planning?<TrackPlan lanes={lanes} act={act} busy={busy} edit={edit} open={l=>{setPlanning(false);if(groups.includes(l.title))switchGroup(l.title);else edit(l);}}/>:item?<div className="study-layout">
      <aside>
        {visible.map(r=><button key={r.key} type="button" aria-current={r===item?'true':undefined}
          onClick={()=>pick(r.key)}>
          <Tile kind={r.done?'task':undefined} of={[r.title,r.type,current]} other="book"/>
          <small>{r.date?dateLabel(r.date)+(r.date===today?' · Today':''):r.type}{r.done?' · Done':r.taskId?' · In Planner':''}</small>
          <span>{r.title.replace(/^Design · |^BraTS · Day \d+ · /,'')}</span>
        </button>)}
        {filtered.length>size&&<nav aria-label="Study pages">
          <button className="ghost small" disabled={!cursor} onClick={()=>turn(cursor-1)}>Previous</button>
          <small>{cursor+1} / {Math.ceil(filtered.length/size)}</small>
          <button className="ghost small" disabled={(cursor+1)*size>=filtered.length} onClick={()=>turn(cursor+1)}>Next</button>
        </nav>}
      </aside>
      <article>
        <div className="study-meta"><span>{item.project||item.type} · {item.date?dateLabel(item.date)+' · '+item.minutes/60+' hours':item.minutes+' min'}</span>
          <span className="study-step">{todayRow&&item!==todayRow&&<button className="ghost small" onClick={()=>pick(todayRow.key)}>Today</button>}
          {filtered.length>1&&<><small>{position+1} of {filtered.length}</small>
            <button type="button" className="ghost small" aria-label="Previous item" disabled={!position} onClick={()=>pick(filtered[position-1].key)}><Turn back/></button>
            <button type="button" className="ghost small" aria-label="Next item" disabled={position===filtered.length-1} onClick={()=>pick(filtered[position+1].key)}><Turn/></button></>}</span>
        </div>
        <h2>{item.title}</h2>
        <p>{item.goal}</p>
        <div className="study-actions">
          {item.url&&<button className="primary small" onClick={()=>openLink(item.url)}>{item.type==='Paper'?'Read paper':'Open resource'} ↗</button>}
          {!item.done&&!timer&&<button className={item.url?'ghost small':'primary small'} disabled={busy} onClick={()=>plan(true)}>Set timer</button>}
          <button type="button" className="ghost small study-done" aria-pressed={!!item.done} disabled={busy} onClick={()=>{pick(item.key);act(()=>api.study.change({key:item.key,action:'done',checked:!item.done}));}}>{item.done?'Done':'Mark done'}</button>
          <Options dots label="More for this item" width={190} align="start">{close=><>
            {item.taskId?<button type="button" className="ghost small" onClick={()=>{sessionStorage.setItem('apex.plannerSearch',item.taskTitle);go('plan');}}>Open in Planner</button>
              :!item.done&&<button type="button" className="ghost small" disabled={busy} onClick={()=>{close();plan(false);}}>Add to Planner</button>}
            {(!item.lane||own)&&<button type="button" className="ghost small" onClick={ask}>{current==='System design'?'Mock interview':'Quiz me'}</button>}
            {current==='DSA'&&<button type="button" className="ghost small" onClick={()=>go('practice')}>Open Practice</button>}</>}</Options>
        </div>
        {item.steps&&<section className="study-checks">
          <strong>{item.checks.length} / {item.steps.length} steps · {item.steps.reduce((n,[m],i)=>n+(item.checks.includes(i)?0:m),0)} min remaining</strong>
          {item.steps.map(([mins,text],i)=><label key={i}>
            <input type="checkbox" disabled={busy} checked={item.checks.includes(i)}
              onChange={e=>checkStep(i,e.target.checked)}/>
            <span>{text}</span><small>{mins}m</small>
          </label>)}
        </section>}
        {item.question&&<div className="study-question"><strong>{item.date?'Daily report':current==='System design'?'Follow-up':'Check your understanding'}</strong>
          <p>{item.question}</p></div>}
        <StudyNotes key={item.key} item={item} drafts={drafts.current}/>
      </article>
    </div>:<p>No matches. <button className="ghost small" onClick={()=>switchGroup(current)}>Clear filters</button></p>}
  </section>;
}

const Turn=({back})=><span className="study-turn" data-back={back||undefined}><Chevron side/></span>;
function StudyNotes({item,drafts}){
  const [note,setNote]=useState(()=>drafts.get(item.key)??item.note),[message,show]=useState('');
  const saved=useRef(item.note);
  const [open,setOpen]=useState(!!note);
  async function save(){
    if(saved.current===note)return;
    try{
      await api.study.change({key:item.key,action:'note',note});
      saved.current=note;show('Saved');
    }catch{show('Could not save. Copy your draft before leaving.');}
  }
  useEffect(()=>{
    if(note===saved.current)return;
    const timeout=setTimeout(save,550);
    return ()=>clearTimeout(timeout);
  },[note]);
  async function copy(){
    const completed=item.steps.filter((_,i)=>item.checks.includes(i)).map(([,s])=>'- '+s);
    try{
      await navigator.clipboard.writeText([item.title,item.date,'Completed',...completed,item.question,note].join('\n'));
      show('Report copied');
    }catch{show('Clipboard unavailable');}
  }
  if(!open)return <button type="button" className="ghost small study-write" onClick={()=>setOpen(true)}>{item.date?'Write the report':item.question?'Write an answer':'Add a note'}</button>;
  return <div className="study-notes">
    <textarea autoFocus={!note} aria-label="Study notes" maxLength={12000} rows={item.date?5:4} value={note} onBlur={save}
      onChange={e=>{drafts.set(item.key,e.target.value);setNote(e.target.value);show('');}}
      placeholder={item.date?'Hours and GPU time, results, evidence, blockers, answers and next steps…':
        item.group==='System design'?'Requirements, load, API, schema, failure cases and trade-offs…':'Your answer, open questions or next experiment…'}/>
    <div><small role="status">{message}</small>
      {item.date&&<button className="ghost small" onClick={copy}>Copy report</button>}</div>
  </div>;
}
