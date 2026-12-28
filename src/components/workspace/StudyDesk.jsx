import {sure} from '../../lib/ask.js';
import {Spot,Tile} from '../ui/Art.jsx';
import React,{useEffect,useState,useRef} from 'react';
import TrackPlan from './TrackPlan.jsx';
import {Options,Chevron} from '../ui/Options.jsx';
import api from '../../lib/api.js';

const dateLabel=date=>new Date(date+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
// Library groups carry a prefix, so a track of the same name keeps its own list.
const labels={'lib:ML':'ML papers & course','lib:System design':'Design interviews','lib:DSA':'DSA resources','lib:Foundations':'CS foundations'};
// A dated plan is one entry, whatever its project; every other track goes by its name.
const DATED='Dated plan';
const groupOf=row=>row.lane?(row.date?DATED:row.project):'lib:'+row.group;
const size=7;

export default function StudyDesk({order=[],today,go,act,busy,focus,timer,openLink,refresh,lanes=[],edit}){
  const [rows,setRows]=useState([]);
  const [group,setGroup]=useState(()=>sessionStorage.getItem('study.group')||'');
  const [level,setLevel]=useState(''),[query,search]=useState(''),[page,turn]=useState(null);
  const [choice,choose]=useState(()=>localStorage.getItem('study.'+group)||'');
  const drafts=useRef(new Map());
  const [planning,setPlanning]=useState(false);
  const [showDone,setShowDone]=useState(()=>localStorage.getItem('study.showDone')==='1');
  // Library groups taken off the list by hand. Tracks use their own state: active, parked or finished.
  const [hidden,setHidden]=useState([]);
  useEffect(()=>{api.settings.get('study.hidden').then(v=>setHidden(JSON.parse(v||'[]'))).catch(()=>{});},[]);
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
  const current=groups.includes(group)?group:groups.includes('lib:'+group)?'lib:'+group:groups[0]||'lib:ML',base=current.replace('lib:','');
  const all=rows.filter(r=>groupOf(r)===current);
  const count=g=>{const own=rows.filter(r=>groupOf(r)===g);return {done:own.filter(r=>r.done).length,total:own.length};};
  const over=g=>{const n=count(g);return n.done===n.total;};
  // Finished and hidden groups leave the menu; they stay in Manage. The open one is always listed.
  const listed=gs=>gs.filter(g=>g===current||!over(g)&&!hidden.includes(g));
  const picks=[...listed(mine),...paused.filter(g=>g===current)],shelf=listed(library);
  const [browse,setBrowse]=useState(false);
  const filtered=all.filter(r=>(showDone||!r.done||r.key===choice||query.trim())&&(!level||r.type===level||r.group===level)&&
    [r.title,r.goal,r.type,r.question,r.date].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
  const todayRow=filtered.find(r=>r.date===today);
  const item=filtered.find(r=>r.key===choice)||todayRow||filtered.find(r=>!r.done)||filtered[0];
  const position=filtered.indexOf(item);
  const cursor=page??Math.max(0,Math.floor(position/size));
  const visible=filtered.slice(cursor*size,cursor*size+size);
  const complete=all.filter(r=>r.done).length;
  function pick(key){
    choose(key);turn(null);
    if(current!==DATED)localStorage.setItem('study.'+current,key);
  }
  function toggleDone(){localStorage.setItem('study.showDone',showDone?'0':'1');setShowDone(!showDone);turn(null);if(showDone)choose('');}
  function shelve(g,off){
    const next=off?[...new Set([...hidden,g])]:hidden.filter(x=>x!==g);
    setHidden(next);api.settings.set('study.hidden',JSON.stringify(next));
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
    const intro=base==='System design'?'Run a mock design interview. Ask one requirements question first. Wait for my answer before probing trade-offs.':
      'Tutor me on this topic. Ask one diagnostic question at a time and give feedback after I answer.';
    sessionStorage.setItem('adret.assistantStart',JSON.stringify({isolated:true,message:[intro,item.title,item.goal,item.question,item.url].filter(Boolean).join('\n')}));
    go('assistant');
  }
  if(loading)return <p role="status">Loading study plan…</p>;
  if(error)return <p role="alert">{error}</p>;
  const own=item?.lane&&!item.date;
  const types=own?[]:base==='System design'?['Fresher','Experienced']:current===DATED?[...new Set(all.map(r=>r.type).filter(Boolean))]:[];
  return <section className="study-desk" aria-label="Study library">
    <header>
      {planning?<h2>Tracks</h2>:<><Options className="track-menu" title="Study track" align="start" width={320} label={<><Tile of={[labels[current]||current]} other="book"/><strong>{labels[current]||current}</strong></>}>{close=>{
        const line=g=>{const n=count(g);return <button type="button" key={g} aria-pressed={g===current} onClick={()=>{close();if(g!==current)switchGroup(g);}}><Tile of={[labels[g]||g]} other="book"/><span>{labels[g]||g}<i aria-hidden="true"><u style={{width:100*n.done/(n.total||1)+'%'}}/></i></span></button>;};
        return <div className="menu-list">{picks.map(line)}
          {shelf.length>0&&(picks.length?<><button type="button" className="track-shelf-toggle" aria-expanded={browse} onClick={()=>setBrowse(!browse)}><span>Library</span><Chevron open={browse}/></button>{browse&&shelf.map(line)}</>:shelf.map(line))}
          <button type="button" className="track-shelf-toggle" onClick={()=>{close();setPlanning(true);}}><span>Manage tracks</span></button></div>;}}</Options>
      <span className="track-count" title={complete+' of '+all.length+' done'}><progress value={complete} max={all.length||1}/>{complete}/{all.length}</span>
      {(all.length>size||types.length>0||complete>0)&&<Options label="Find" title="Find in this track" width={270} active={!!query||!!level}>{close=><div className="track-find">
        <input type="search" data-first aria-label="Search track" placeholder="Search this track" value={query} onChange={e=>{search(e.target.value);turn(null);}}/>
        {types.length>0&&<div className="menu-list">{['',...types].map(t=><button type="button" key={t} aria-pressed={level===t} onClick={()=>{setLevel(t);turn(null);choose('');close();}}>{t||(current===DATED?'All phases':'All levels')}</button>)}</div>}
        {complete>0&&(showDone||complete<all.length)&&<label className="choice-row"><span>Show finished</span><input type="checkbox" checked={showDone} onChange={toggleDone}/></label>}</div>}</Options>}</>}
      {planning&&<button type="button" className="primary small" onClick={()=>setPlanning(false)}>Done</button>}
    </header>
    {planning?<TrackPlan lanes={lanes} act={act} busy={busy} edit={edit} open={l=>{setPlanning(false);if(groups.includes(l.title))switchGroup(l.title);else edit(l);}} count={count}
      library={library.map(g=>({key:g,title:labels[g],...count(g),off:hidden.includes(g)}))} shelve={shelve} show={g=>{setPlanning(false);switchGroup(g);}}/>:item?<div className="study-layout">
      <aside>
        {visible.map(r=><button key={r.key} type="button" aria-current={r===item?'true':undefined}
          onClick={()=>pick(r.key)}>
          <Tile kind={r.done?'task':undefined} of={[r.title,r.type,base]} other="book"/>
          <small>{r.date?dateLabel(r.date)+(r.date===today?' · Today':''):r.type}{r.done?' · Done':r.taskId?' · In Planner':''}</small>
          <span>{r.title.replace(/^Design · |^[^·]+ · Day \d+ · /,'')}</span>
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
            {item.taskId?<button type="button" className="ghost small" onClick={()=>{sessionStorage.setItem('adret.plannerSearch',item.taskTitle);go('plan');}}>Open in Planner</button>
              :!item.done&&<button type="button" className="ghost small" disabled={busy} onClick={()=>{close();plan(false);}}>Add to Planner</button>}
            {(!item.lane||own)&&<button type="button" className="ghost small" onClick={ask}>{base==='System design'?'Mock interview':'Quiz me'}</button>}
            {base==='DSA'&&<button type="button" className="ghost small" onClick={()=>go('practice')}>Open Practice</button>}
            {own&&<button type="button" className="ghost small danger" disabled={busy} onClick={async()=>{close();if(await sure('Remove “'+item.title+'” from this track?'))act(()=>api.tidy.removeItem(item.key),'Removed');}}>Remove</button>}</>}</Options>
        </div>
        {item.steps&&<section className="study-checks">
          <strong>{item.checks.length} / {item.steps.length} steps{item.done?'':' · '+item.steps.reduce((n,[m],i)=>n+(item.checks.includes(i)?0:m),0)+' min remaining'}</strong>
          {item.steps.map(([mins,text],i)=><label key={i}>
            <input type="checkbox" disabled={busy} checked={item.checks.includes(i)}
              onChange={e=>checkStep(i,e.target.checked)}/>
            <span>{text}</span><small>{mins}m</small>
          </label>)}
        </section>}
        {item.question&&<div className="study-question"><strong>{item.date?'Daily report':base==='System design'?'Follow-up':'Check your understanding'}</strong>
          <p>{item.question}</p></div>}
        <StudyNotes key={item.key} item={item} drafts={drafts.current}/>
      </article>
    </div>:all.length&&complete===all.length&&!query&&!level?<div className="study-over"><Tile kind="task"/><p>Everything in {labels[current]||current} is done.</p>
      <button type="button" className="ghost small" onClick={toggleDone}>Look back</button></div>
      :<Spot name="lens" title="No matches" action={<button className="ghost small" onClick={()=>switchGroup(current)}>Clear filters</button>}/>}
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
