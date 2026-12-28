import {Spot,Face} from '../ui/Art.jsx';
import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {localDay} from './WorkspaceControls.jsx';
import {Options,usePage} from '../ui/Options.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';

function nextWeek(){
  const d=new Date();
  d.setDate(d.getDate()+7);
  return localDay(d);
}
const fresh=()=>({name:'',context:'',next_step:'',follow_up:localDay(),last_contact:'',skills:'',plan:false});
export default function FollowUps({contactId,clearContact,profile,go,onSaved,onConsumed}){
  const [rows,setRows]=useState(null),[filter,setFilter]=useState('all'),[q,setQ]=useState('');
  const [draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
  const [more,setMore]=useState(false),[profiles,setProfiles]=useState([]);
  useEffect(()=>{api.people.list({}).then(r=>setProfiles(r||[])).catch(()=>{});},[]);
  useEffect(()=>{
    let alive=true;
    api.workspace.list().then(data=>{if(alive)setRows(data.people);}).catch(e=>setError(e.message));
    return ()=>{alive=false;};
  },[]);
  useEffect(()=>{
    if(!profile||!rows)return;
    const person=rows.find(p=>p.profile_id===profile.id);
    setDraft(person?{...person,archived:0,follow_up:person.follow_up||localDay()}:{...fresh(),name:profile.name||profile.github_username||'',profile_id:profile.id,next_step:profile.topic?'Discuss '+profile.topic:''});
    onConsumed?.();
  },[profile,rows]);
  useEffect(()=>{
    if(contactId&&rows){
      const row=rows.find(p=>p.id===contactId&&!p.archived);
      if(row)setDraft(row);
      else setError('This follow-up is no longer available.');
      clearContact?.();
    }
  },[contactId,rows]);
  const people=(rows||[]).filter(p=>!p.archived);
  const due=p=>p.follow_up&&p.follow_up<=localDay();
  const visible=people.filter(p=>(filter==='all'||(filter==='due'?due(p):p.follow_up>localDay()))&&[p.name,p.context,p.next_step,p.skills].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  visible.sort((a,b)=>(a.follow_up||'9999').localeCompare(b.follow_up||'9999')||a.name.localeCompare(b.name));
  const [page,pager]=usePage(visible,8,filter+'|'+q);
  const update=key=>e=>setDraft({...draft,[key]:e.target.value});
  async function save(value,feedback){
    if(busy)return;
    setBusy(true);setNotice('');setError('');
    try{
      const data=await api.workspace.savePerson(value);
      setRows(data.people);setNotice(feedback);setDraft(null);onSaved?.();
      window.dispatchEvent(new Event('adret:tasks-changed'));
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const when=p=>!p.follow_up?'':p.follow_up===localDay()?'Today':new Date(p.follow_up+'T12:00:00').toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'});
  const groupOf=p=>!p.follow_up?'No date set':p.follow_up<localDay()?'Overdue':due(p)?'Today':'Coming up';
  const edit=p=>{setDraft(p);setMore(!!(p?.context||p?.skills||p?.last_contact));setNotice('');};
  const face=p=>{const known=profiles.find(x=>x.id===p.profile_id);return <Face src={known?.avatar_url} name={p.name} size={38}/>;};
  if(draft)return <section className="contact-work"><form className="follow-form" onSubmit={e=>{e.preventDefault();save(draft,'Follow-up saved.');}}>
    <header><Face src={profiles.find(x=>x.id===draft.profile_id)?.avatar_url} name={draft.name||'?'} size={42}/><h2>{draft.id?draft.name:'New follow-up'}</h2></header>
    <div className="follow-fields">
      <label>Who<input autoFocus={!draft.name} required maxLength={100} placeholder="Name" value={draft.name} onChange={update('name')}/></label>
      <label>When<input required type="date" value={draft.follow_up} onChange={update('follow_up')}/></label>
      <label className="wide">What about<input autoFocus={!!draft.name} maxLength={500} placeholder="Ask about the API demo" value={draft.next_step} onChange={update('next_step')}/></label>
      {!draft.open_task&&<div className="wide follow-how"><span>Remind me with</span>
        <SegmentedTabs label="How to remind me" items={[{key:'no',label:'A notification at 9 am'},{key:'yes',label:'A task due at 6 pm'}]} value={draft.plan?'yes':'no'} onChange={v=>setDraft({...draft,plan:v==='yes'})}/></div>}
      {more?<><label className="wide">Notes<textarea rows={2} maxLength={2000} placeholder="Where you met, what they work on" value={draft.context} onChange={update('context')}/></label>
        <label>Skills<input maxLength={300} value={draft.skills} onChange={update('skills')}/></label>
        <label>Last spoke<input type="date" max={localDay()} value={draft.last_contact} onChange={update('last_contact')}/></label></>
        :<button type="button" className="ghost small wide follow-more" onClick={()=>setMore(true)}>Add notes</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
    <footer><button type="button" className="ghost" disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancel</button><button className="primary" disabled={busy||!draft.name.trim()}>Save</button></footer>
  </form></section>;
  let head='';
  return <section className="contact-work">
    <div className="desk-row follow-top">
      {people.length>0&&<><SegmentedTabs label="Filter follow-ups" items={[{key:'all',label:'All'},{key:'due',label:'Due'+(people.some(due)?' ('+people.filter(due).length+')':'')},{key:'later',label:'Coming up'}]} value={filter} onChange={setFilter}/>
        {people.length>6&&<input type="search" aria-label="Find contacts" placeholder="Find a name or topic" value={q} onChange={e=>setQ(e.target.value)}/>}</>}
      {people.length>0&&<button type="button" className="primary small spacer" onClick={()=>edit(fresh())}>New follow-up</button>}
    </div>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {!rows&&!error?<p role="status">Loading…</p>:rows&&!visible.length?<Spot name={people.length?'lens':'people'} title={people.length?'Nobody here':'Nobody to get back to yet'}
      action={!people.length&&<button type="button" className="primary small" onClick={()=>edit(fresh())}>New follow-up</button>}/>:null}
    <div className="follow-list">{page.map(p=>{
      const g=groupOf(p),first=g!==head;head=g;
      return <React.Fragment key={p.id}>{first&&<h3>{g}</h3>}<article className="follow-card" data-due={due(p)||undefined}>
        {face(p)}
        <div><strong>{p.name}</strong><p>{p.next_step||p.context||p.skills||'Say hello'}</p></div>
        <span className="follow-when">{when(p)}{p.open_task&&<small>In Planner</small>}</span>
        {p.follow_up&&<button type="button" className={(due(p)?'primary':'ghost')+' small'} disabled={busy} onClick={()=>save({...p,follow_up:'',last_contact:localDay(),connected:true},p.name+' is done.')}>Done</button>}
        <Options dots label={'Options for '+p.name} width={190}>{close=><div className="menu-list">
          <button type="button" onClick={()=>{close();edit(p);}}>Edit</button>
          {p.follow_up&&<button type="button" disabled={busy} onClick={()=>{close();save({...p,follow_up:nextWeek()},'Moved to next week.');}}>Move to next week</button>}
          {p.open_task&&<button type="button" onClick={()=>{sessionStorage.setItem('adret.plannerSearch','Follow up with '+p.name);go('plan');}}>Open in Planner</button>}</div>}</Options>
      </article></React.Fragment>;})}</div>{pager}
  </section>;
}
