import React, {useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {Card,Row,ToggleRow} from '../ui/Rows.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {localDay} from './WorkspaceControls.jsx';

const KINDS=[['holiday','Holiday'],['break','Personal break'],['leave','Leave'],['semester_break','Semester break']];
const day=d=>new Date(d+'T12:00').toLocaleDateString([],{day:'numeric',month:'short',year:d.slice(0,4)===localDay().slice(0,4)?undefined:'numeric'});

/** When work may be suggested, and the days off. Hours save themselves as soon as they make sense. */
export default function ScheduleSettings({schedule,act,busy}) {
  const [prefs,setPrefs]=useState(schedule?.settings||{}),[adding,setAdding]=useState(false);
  useEffect(()=>setPrefs(schedule?.settings||{}),[JSON.stringify(schedule?.settings)]);
  if(!schedule)return null;
  const fits=(p,key)=>!!p[key+'_start']&&p[key+'_start']<p[key+'_end'];
  const save=next=>{setPrefs(next);if(fits(next,'weekday')&&fits(next,'weekend')&&JSON.stringify(next)!==JSON.stringify(schedule.settings))act(()=>api.workspace.saveSettings(next));};
  const clock=(key,name)=><input type="time" className="set-time" aria-label={name} value={prefs[key]||''} onChange={e=>setPrefs({...prefs,[key]:e.target.value})} onBlur={()=>save(prefs)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>;
  const days=schedule.breaks.filter(b=>b.end_date>=localDay()).sort((a,b)=>a.start_date.localeCompare(b.start_date));
  return <div className="card-pair schedule-prefs">
    <Card title="Work hours">
      <ToggleRow label="Remind me to start" checked={!!prefs.enabled} disabled={busy} onChange={enabled=>save({...prefs,enabled})}/>
      {prefs.enabled&&[['weekday','Weekdays'],['weekend','Weekends']].map(([key,name])=><Row key={key} label={name} sub={fits(prefs,key)?undefined:'Ends before it starts.'} alert={!fits(prefs,key)}>
        {clock(key+'_start',name+' from')}<span className="set-to">to</span>{clock(key+'_end',name+' until')}</Row>)}
    </Card>
    <Card title="Time off" action={<button type="button" className="ghost small" onClick={()=>setAdding(true)}>Add</button>}>
      {days.length?days.map(b=><Row key={b.id} label={b.title} sub={[b.start_date===b.end_date?day(b.start_date):day(b.start_date)+' to '+day(b.end_date),b.scope==='classes'&&'classes only'].filter(Boolean).join(' · ')}>
        <button className="ghost small" type="button" disabled={busy} aria-label={`Remove ${b.title} starting ${b.start_date}`} onClick={()=>act(()=>api.workspace.removeBreak(b.id))}>Remove</button></Row>)
        :<p className="schedule-none">No days off planned</p>}
    </Card>
    {adding&&<TimeOff act={act} busy={busy} close={()=>setAdding(false)}/>}
  </div>;
}

function TimeOff({act,busy,close}){
  const box=useRef(null),[off,setOff]=useState({title:'',kind:'holiday',scope:'all',start_date:localDay(),end_date:localDay()});
  useEffect(()=>{const el=box.current;el.showModal();return()=>el.close();},[]);
  const set=v=>setOff(o=>({...o,...v}));
  return <dialog className="adret-sheet" ref={box} onCancel={close} aria-label="Add time off">
    <form className="sheet-form" onSubmit={async e=>{e.preventDefault();if(await act(()=>api.workspace.saveBreak(off)))close();}}>
      <h2>Add time off</h2>
      <label>Kind<select value={off.kind} onChange={e=>set({kind:e.target.value,scope:['leave','semester_break'].includes(e.target.value)?'classes':'all'})}>{KINDS.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label>Name<input maxLength={120} value={off.title} placeholder={KINDS.find(k=>k[0]===off.kind)[1]} onChange={e=>set({title:e.target.value})}/></label>
      <label>First day<input type="date" required value={off.start_date} onChange={e=>set({start_date:e.target.value,end_date:off.end_date<e.target.value?e.target.value:off.end_date})}/></label>
      <label>Last day<input type="date" required min={off.start_date} value={off.end_date} onChange={e=>set({end_date:e.target.value})}/></label>
      <SegmentedTabs label="What pauses" value={off.scope} onChange={scope=>set({scope})} items={[{key:'all',label:'Pause everything'},{key:'classes',label:'Classes only'}]}/>
      <footer><button type="button" className="ghost" onClick={close}>Cancel</button><button className="primary" disabled={busy}>Add</button></footer>
    </form>
  </dialog>;
}
