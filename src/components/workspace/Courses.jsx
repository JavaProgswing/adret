import {sure} from '../../lib/ask.js';
import React,{useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import api from '../../lib/api.js';
import {Card} from '../ui/Rows.jsx';
import {Chevron,Options} from '../ui/Options.jsx';

const day=d=>new Date(d+'T12:00:00').toLocaleDateString(undefined,{day:'numeric',month:'short',year:new Date().getFullYear()===+d.slice(0,4)?undefined:'numeric'});
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
export const until=date=>{const n=Math.round((new Date(date+'T12:00:00')-new Date(today()+'T12:00:00'))/864e5);return n===0?'today':n===1?'tomorrow':'in '+n+' days';};

export function useCourses(){
  const [courses,setCourses]=useState(null);
  const load=()=>api.courses.list().then(setCourses).catch(()=>setCourses([]));
  useEffect(()=>{load();return api.courses.onChanged(load);},[]);
  return courses;
}

export function useCourseFolder(){
  const [folder,setFolder]=useState(null);
  useEffect(()=>{const load=()=>api.courses.folder().then(setFolder).catch(()=>{});load();return api.courses.onChanged(load);},[]);
  return folder;
}

/** Choose a folder or files, or drop them, see what was found, then add it. */
export function AddCourses({drop=false,children}){
  const folder=useCourseFolder();
  const [got,setGot]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[over,setOver]=useState(false),[now,setNow]=useState(null);
  useEffect(()=>api.courses.onReading(setNow),[]);
  async function load(read){
    setBusy(true);setError('');
    const r=await read().catch(e=>({ok:false,error:e.message}));
    setBusy(false);setNow(null);
    if(!r.ok)setError(r.error);else if(r.files.length)setGot(r);
  }
  const pickFolder=()=>load(()=>api.courses.pickFolder()),pickFiles=()=>load(()=>api.courses.pick());
  const buttons=busy?<div className="course-reading" role="status"><span>{now?now.name:'Opening…'}</span>{now&&<><progress max={now.total} value={now.done} aria-label="Files read"/><small>{now.done+1} of {now.total}</small></>}
      <button type="button" className="ghost small" onClick={()=>api.courses.stopReading()}>Stop</button></div>
    :drop?<div className="desk-row"><button type="button" className="primary" onClick={pickFolder}>Choose folder</button><button type="button" className="ghost" onClick={pickFiles}>Choose files</button></div>
    :<div className="course-folder">{folder&&<span><strong>{folder.name}</strong><small>{folder.missing?'Folder not found':folder.fresh?folder.fresh+' new of '+folder.total+' files':folder.total+' files, all read'}</small></span>}
      {folder?.fresh>0&&<button type="button" className="primary small" onClick={()=>load(()=>api.courses.refresh())}>Read new files</button>}
      {!folder&&<button type="button" className="ghost small" onClick={pickFolder}>Choose folder</button>}
      <Options dots label="Course files" width={190}>{close=><div className="menu-list">
        <button type="button" onClick={()=>{close();pickFiles();}}>Add files</button>
        <button type="button" onClick={()=>{close();pickFolder();}}>{folder?'Change folder':'Choose folder'}</button>
        {folder&&<button type="button" onClick={()=>{close();api.courses.forgetFolder();}}>Forget this folder</button>}</div>}</Options></div>;
  const body=<>{buttons}{error&&<small role="alert">{error}</small>}</>;
  return <>
    {drop?<div className="course-drop" data-over={over||undefined} onDragOver={e=>{e.preventDefault();setOver(true);}} onDragLeave={()=>setOver(false)}
      onDrop={e=>{e.preventDefault();setOver(false);const dropped=[...e.dataTransfer.files];if(dropped.length)load(()=>api.courses.drop(dropped));}}>{children}{body}</div>:body}
    {got&&createPortal(<Review files={got.files} left={got.left} onClose={()=>setGot(null)}/>,document.querySelector('.app')||document.body)}
  </>;
}

function Review({files,left=0,onClose}){
  const now=today();
  const found=new Map();
  for(const f of files)for(const c of f.courses){const k=c.code||c.name,old=found.get(k);if(!old||old.units.length<c.units.length)found.set(k,{...c,mine:c.mine!==false||old&&old.mine!==false});else if(c.mine!==false)old.mine=true;}
  const yours=[...found].filter(([,c])=>c.mine!==false),others=[...found].filter(([,c])=>c.mine===false);
  const [known,setKnown]=useState([]),[skip,setSkip]=useState(()=>new Set(others.map(([k])=>k))),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const dates=files.flatMap((f,i)=>f.dates.map((d,j)=>({...d,key:i+'-'+j,code:f.code}))).filter(d=>d.code&&d.date>=now);
  const past=files.reduce((n,f)=>n+f.dates.filter(d=>d.date<now).length,0);
  const [titles,setTitles]=useState({}),[noteFor,setNoteFor]=useState({});
  useEffect(()=>{api.courses.list().then(setKnown);},[]);
  const all=[...found.values(),...known.filter(k=>!found.has(k.code))];
  const nameOf=code=>all.find(c=>c.code===code)?.name||code;
  const failed=files.filter(f=>f.error);
  const loose=files.map((f,i)=>({...f,i})).filter(f=>!f.error&&!f.courses.length&&!f.dates.length);
  const flip=key=>setSkip(old=>{const n=new Set(old);n.has(key)?n.delete(key):n.add(key);return n;});
  const chosen=[...found].filter(([k])=>!skip.has(k)),days=dates.filter(d=>!skip.has(d.key)),notes=loose.filter(f=>noteFor[f.i]??f.code);
  // A plan with dates but no units still names its course.
  const bare=files.filter(f=>f.code&&!f.courses.length&&days.some(d=>d.code===f.code)&&!all.some(c=>c.code===f.code)).map(f=>({code:f.code,name:f.title,units:[]}));
  // A file about one course is kept whole, so the Assistant can look things up in it.
  const plans=files.filter(f=>!f.error&&f.code&&(f.courses.length||f.dates.length)).map(f=>({kind:'unit_plan',code:f.code,course:f.title,title:f.name,ref:f.ref}));
  async function add(){
    setBusy(true);
    const r=await api.courses.save({courses:[...chosen.flatMap(([k])=>files.flatMap(f=>f.courses.filter(c=>(c.code||c.name)===k))),...bare],
      dates:days.map(d=>({code:d.code,title:titles[d.key]??d.title,date:d.date,units:d.units})),
      notes:notes.map(f=>({code:noteFor[f.i]??f.code,course:nameOf(noteFor[f.i]??f.code),title:f.name,ref:f.ref})).concat(plans)});
    setBusy(false);
    if(r.ok)onClose();else setError(r.error);
  }
  const row=([k,c])=><label key={k} className="course-pick"><input type="checkbox" checked={!skip.has(k)} onChange={()=>flip(k)}/><span>{c.name||c.code}</span><small>{c.units.length} units</small></label>;
  return <div className="modal-scrim" onClick={e=>e.target===e.currentTarget&&onClose()} onKeyDown={e=>{if(e.key==='Escape')onClose();}}>
    <div className="modal course-review" role="dialog" aria-modal="true" aria-label="Found in your files">
      <h3>Found in your files</h3>
      <div className="course-found">
        {found.size>0&&<section><h4>Courses</h4>{yours.map(row)}{others.length>0&&<details className="course-failed" open={!yours.length}><summary>{others.length} more in a department syllabus</summary>{others.map(row)}</details>}</section>}
        {dates.length>0&&<section><h4>Dates to add as tasks</h4>{dates.map(d=><div key={d.key} className="course-pick"><input type="checkbox" aria-label={'Add '+d.title} checked={!skip.has(d.key)} onChange={()=>flip(d.key)}/>
          <input className="course-date-name" aria-label="Name" value={titles[d.key]??d.title} onChange={e=>setTitles({...titles,[d.key]:e.target.value})}/><small title={d.line}>{nameOf(d.code)}</small><b>{day(d.date)}</b></div>)}</section>}
        {loose.length>0&&<section><h4>Notes</h4>{loose.map(f=><div key={f.i} className="course-pick"><span>{f.name}</span><select aria-label={'Course for '+f.name} value={noteFor[f.i]??f.code} onChange={e=>setNoteFor({...noteFor,[f.i]:e.target.value})}><option value="">Leave out</option>{all.map(c=><option key={c.code} value={c.code}>{c.name||c.code}</option>)}</select></div>)}</section>}
        {past>0&&<small>{past===1?'1 date has':past+' dates have'} already passed.</small>}
        {failed.length>0&&<details className="course-failed"><summary>{failed.length===1?'1 file could':failed.length+' files could'} not be read</summary>{failed.map(f=><p key={f.name}><b>{f.name}</b> {f.error}</p>)}</details>}
        {left>0&&<small>{left} more files are left for the next read.</small>}
      </div>
      {error&&<p role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" autoFocus disabled={busy||!(chosen.length+days.length+notes.length+plans.length)} onClick={add}>Add</button></div>
    </div>
  </div>;
}

/** Settings: each course with its units, and the files button. */
export function CourseList(){
  const courses=useCourses(),[open,setOpen]=useState('');
  if(!courses)return null;
  return <Card title="Courses" action={courses.length>0&&<AddCourses/>}>
    {!courses.length&&<AddCourses drop><p>Your syllabus, course plans and notes</p></AddCourses>}
    {courses.map(c=><div key={c.code} className="course-row">
      <div className="set-row"><button type="button" className="course-head" aria-expanded={open===c.code} onClick={()=>setOpen(open===c.code?'':c.code)}>
        <span className="set-text"><span className="set-name">{c.name||c.code}</span><small>{[c.code,c.units.length&&c.units.length+' units',c.next&&c.next.title+' '+until(c.next.date)].filter(Boolean).join(' · ')}</small></span><Chevron open={open===c.code}/></button>
        <Options dots label={'Options for '+(c.name||c.code)} width={170}>{close=><div className="menu-list"><button type="button" className="danger" onClick={async()=>{close();if(await sure(`Remove ${c.name||c.code} and its quiz questions? Tasks stay.`))api.courses.remove(c.code);}}>Remove</button></div>}</Options></div>
      {open===c.code&&<ol className="course-units">{c.units.map(u=><li key={u.n} value={u.n}><b>{u.title}</b><small>{u.topics.join(', ')}</small></li>)}
        {c.dates.filter(d=>d.date>=today()).map(d=><li key={'d'+d.id} className="course-day"><b>{d.title}</b><small>{day(d.date)}{d.units.length?(d.units.length>1?' · Units ':' · Unit ')+d.units.join(', '):''}</small></li>)}</ol>}
    </div>)}
  </Card>;
}
