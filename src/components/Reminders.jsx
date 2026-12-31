import {sure} from '../lib/ask.js';
import {Spot,Tile} from './ui/Art.jsx';
import React,{useEffect,useRef,useState} from 'react';
import api from '../lib/api.js';
import {SegmentedTabs} from './ui/ProductUI.jsx';
import {usePage} from './ui/Options.jsx';
import {Card,Row,Switch,ToggleRow} from './ui/Rows.jsx';
import {clock} from '../lib/shortTime.mjs';

const repeats={once:'Once',daily:'Daily',weekdays:'Weekdays',weekly:'Weekly'};
const label={followup:'Follow-up',deadline:'Task',project:'Project',practice:'Practice',contest:'Contest',personal:'Reminder'};
const fmt=row=>new Date(row.when).toLocaleString([],{month:'short',day:'numeric',...(!row.allDay?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:{})});
const local=value=>{const d=new Date(value);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
// What can be announced, in the groups people look for it.
const prefGroups=[
 ['Tasks',[['personal','My reminders'],['deadline','Task deadlines'],['project','Project deadlines'],['followup','Network follow-ups']]],
 ['Study',[['class','Classes and time blocks'],['practice','Practice reviews'],['contest','Coding contests']]],
 ['Focus',[['timer','Timers'],['accountability','Work and focus checks'],['limits','Daily app limits']]],
 ['Every day',[['morning','Morning brief'],['evening','Evening review'],['journal','Journal'],['streak','Habit streaks'],['health','Health']]]
];
export function NotificationSettings({onChanged}){
  const [status,set]=useState(null),[busy,wait]=useState(false),[msg,tell]=useState('');
  async function run(action){
    wait(true);tell('');
    try{
      const r=await action();
      if(!r?.ok)throw Error(r?.error||'Notifications are unavailable.');
      set(await api.notifier.status());onChanged?.();
      window.dispatchEvent(new Event('adret:reminder-change'));
      return r;
    }catch(e){tell(e.message);}finally{wait(false);}
  }
  useEffect(()=>{api.notifier.status().then(set).catch(e=>tell(e.message));},[]);
  if(!status)return <p>{msg||'Loading notifications…'}</p>;
  function timing(key){
    const lead=key==='deadline'||key==='class';
    const name=lead?key+'LeadMinutes':key+'Hour';
    const options=lead?key==='deadline'?[5,10,15,30,45,60,90,120,180,240]:[1,5,10,15,20,30,45,60]:Array.from({length:24},(_,i)=>i);
    return <select aria-label={key+' timing'} disabled={busy||!status.enabled||!status.kinds[key]} value={status[name]}
      onChange={e=>{const v=+e.target.value;run(()=>lead?api.notifier.setLeads({[name]:v}):api.notifier.setHour(name,v));}}>
      {[...new Set([...options,status[name]])].sort((a,b)=>a-b).map(v=><option value={v} key={v}>{lead?v+' min before':String(v).padStart(2,'0')+':00'}</option>)}
    </select>;
  }
  const failed=status.lastDelivery&&!status.lastDelivery.ok;
  return <div className="notify-prefs">
    <Card>
      <Row label="Desktop notifications" sub={msg||(failed?status.lastDelivery.error||'The last alert did not show.':undefined)} alert={!msg&&failed}>
        {status.pausedUntil>0&&<button className="ghost small" disabled={busy} onClick={()=>run(()=>api.notifier.pause(0))}>Paused until {clock(status.pausedUntil)}. Resume</button>}
        <button className="ghost small" disabled={busy||!status.enabled} onClick={async()=>{const result=await run(()=>api.notifier.test());if(result)tell(result.channel==='popup'?'Sent as a card.':'Windows took it. If nothing showed, choose the card.');}}>Test</button>
        <Switch label="Desktop notifications" checked={status.enabled} disabled={busy} onChange={v=>run(()=>api.notifier.setEnabled(v))}/></Row>
      <Row label="Shown as" sub={status.windows==='on'?undefined:'Notifications are off in Windows.'+(status.method==='windows'?'':' Cards are used.')}>
        {status.windows!=='on'&&status.method==='windows'&&<button className="ghost small" onClick={()=>api.notifier.openWindows()}>Windows settings</button>}<select aria-label="Shown as" disabled={busy} value={status.method||'auto'} onChange={e=>run(()=>api.notifier.setMethod(e.target.value))}>
        <option value="auto">Automatic</option><option value="popup">Card on screen</option><option value="windows">System notification</option></select></Row>
      <ToggleRow label="Hide what they say" sub={status.private?undefined:'For when others can see your screen.'} checked={!!status.private} disabled={busy} onChange={v=>run(()=>api.notifier.setPrivate(v))}/>
    </Card>
    <div className="card-pair">{prefGroups.map(([title,rows])=><Card title={title} key={title}>{rows.map(([key,name])=><Row label={name} key={key}>
      {['deadline','class','morning','evening'].includes(key)&&status.kinds[key]&&timing(key)}
      {key==='journal'&&status.kinds.journal&&<select aria-label="Journal prompts a day" value={status.journalCount} disabled={busy||!status.enabled} onChange={e=>{const v=+e.target.value;run(()=>api.notifier.setJournalCount(v));}}>{[0,1,2,3].map(v=><option key={v} value={v}>{v} a day</option>)}</select>}
      <Switch label={name} checked={!!status.kinds[key]} disabled={busy||!status.enabled} onChange={v=>run(()=>api.notifier.setKindEnabled(key,v))}/></Row>)}</Card>)}</div>
  </div>;
}

export default function Reminders({request,close,go,updateBadge}){
  const ref=useRef(null),revision=useRef(0);
  const [data,set]=useState(null),[draft,edit]=useState(null),[tab,select]=useState('due'),[busy,wait]=useState(false),[error,fail]=useState('');
  const [options,showOptions]=useState(false);
  useEffect(()=>{
    let alive=true;
    const load=async()=>{
      const n=++revision.current;
      try{const info=await api.notifier.inbox();if(alive&&n===revision.current&&info){set(info);updateBadge(info.items.filter(i=>i.due).length);}}
      catch(e){if(alive)fail(e.message);}
    };
    load();const t=setInterval(load,request?10000:60000);
    const events=['focus','adret:tasks-changed','adret:reminder-change'];
    events.forEach(k=>window.addEventListener(k,load));
    return()=>{alive=false;clearInterval(t);events.forEach(k=>window.removeEventListener(k,load));};
  },[request,updateBadge]);
  useEffect(()=>{
    const box=ref.current;
    if(!request)return;
    if(!box.open){edit(null);showOptions(false);fail('');select('due');box.showModal();}
    if(request.kind&&!draft){select('due');showOptions(false);}
    return()=>box.close();
  },[!!request]);
  const items=data?.items||[];
  const located=useRef(null);
  useEffect(()=>{
    if(!request?.kind||located.current===request)return;
    const target=data?.items?.find(i=>i.kind===request.kind&&i.id===request.id);
    if(target){located.current=request;select(target.due?'due':'upcoming');}
  },[request,data]);
  const rows=items.filter(i=>i.due===(tab==='due'));
  const index=rows.findIndex(i=>i.kind===request?.kind&&i.id===request?.id);
  if(index>0)rows.unshift(...rows.splice(index,1));
  const [page,pager]=usePage(rows,6,tab);
  function create(row){
    fail('');edit({title:row?.title||'',starts:local(row&&row.when>Date.now()?row.when:Date.now()+16*60000),cadence:row?.cadence||'once',id:row?.id,version:row?.version});
  }
  async function change(action,row){
    if(busy)return;
    if(action==='delete'&&!await sure(row.cadence==='once'?'Delete this reminder?':'Delete this repeating reminder and its future alerts?'))return;
    wait(true);fail('');
    try{
      const info=await api.notifier.change({...row,action});
      ++revision.current;set(info);updateBadge(info.items.filter(i=>i.due).length);edit(null);
      if(['add','edit','later'].includes(action))select('upcoming');
    }catch(e){fail(e.message);}finally{wait(false);}
  }
  function open(row){
    close();go(row);
  }
  const count=items.filter(i=>i.due).length;
  return <dialog ref={ref} className="adret-sheet reminder-sheet" aria-label="Reminders" onCancel={e=>{e.preventDefault();close();}}>
    <header className="desk-row"><h2 className="fill">{draft?draft.id?'Edit reminder':'New reminder':options?'Notifications':'Reminders'}</h2>
      {options&&<button className="ghost small" onClick={()=>showOptions(false)}>Back</button>}
      {!draft&&!options&&<button className="primary small" onClick={()=>create()}>New reminder</button>}
      <button className="ghost small" onClick={close} aria-label="Close reminders">✕</button></header>
    {error&&<p role="alert">{error}</p>}
    {data&&!data.enabled&&!options&&<p className="subtle">Personal alerts are off. You can still see due items here.</p>}
    {draft?<form className="new-reminder" onSubmit={e=>{e.preventDefault();change(draft.id?'edit':'add',draft);}}>
      <label>Remind me to<input autoFocus required maxLength={160} placeholder="Submit the assignment" value={draft.title} onChange={e=>edit({...draft,title:e.target.value})}/></label>
      <div className="desk-row"><label className="fill">When<input type="datetime-local" required value={draft.starts} onChange={e=>edit({...draft,starts:e.target.value})}/></label>
        <label className="fill">Repeat<select value={draft.cadence} onChange={e=>edit({...draft,cadence:e.target.value})}>{Object.entries(repeats).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label></div>
      <div className="desk-row">{[15,30,60].map(m=><button type="button" className="ghost small" key={m} onClick={()=>edit({...draft,starts:local(Date.now()+m*60000)})}>In {m} min</button>)}</div>
      <div className="desk-row"><span className="fill"/><button type="button" onClick={()=>{edit(null);fail('');}} className="ghost small">Cancel</button><button className="primary" disabled={!draft.title.trim()||busy}>Save reminder</button></div>
    </form>:options?<NotificationSettings/>:<>
      <SegmentedTabs value={tab} onChange={select} label="Reminder list" items={[{key:'due',label:'Due & soon · '+count},{key:'upcoming',label:'Upcoming · '+(items.length-count)}]}/>
      {!page.length&&(!data?<p className="reminder-empty">Loading reminders…</p>:<Spot name={tab==='due'?'bell':'calendar'} title={tab==='due'?'Nothing due':'Nothing coming up'}/>)}
      {page.map(r=><div className="desk-row reminder-item" key={r.kind+r.id}>
        <Tile of={[r.title]} other={{contest:'calendar',project:'cube',deadline:'task',practice:'dsa',followup:'send'}[r.kind]||'bell'}/><span className="fill"><strong>{r.title}</strong><small>{label[r.kind]} · {fmt(r)}{r.cadence&&r.cadence!=='once'?' · '+repeats[r.cadence]:''}{r.snooze?' · Snoozed':''}</small></span>
        {r.kind==='personal'?<>
          {r.due&&<><button className="ghost small" disabled={busy} onClick={()=>change('later',r)}>Snooze 15m</button><button className="primary small" disabled={busy} onClick={()=>change('done',r)}>Done</button></>}
          <button className="ghost small" onClick={()=>create(r)}>Edit</button><button className="ghost small" disabled={busy} onClick={()=>change('delete',r)}>Delete</button></>:
          r.kind==='contest'?<button className="ghost small" onClick={()=>api.ext.open(r.url)}>Register ↗</button>:
          <button className="ghost small" onClick={()=>open(r)}>{r.kind==='followup'?'Open follow-up':r.kind==='practice'?'Review':r.kind==='project'?'Open project':'Open task'}</button>}
      </div>)}{pager}
      <footer className="desk-row"><span className="fill"/><button className="ghost small" onClick={()=>showOptions(true)}>Notifications</button></footer>
    </>}
  </dialog>;
}
