import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {localDay} from './WorkspaceControls.jsx';
import {usePage} from '../ui/Options.jsx';
import Fold from '../ui/Fold.jsx';

function nextWeek(){
  const d=new Date();
  d.setDate(d.getDate()+7);
  return localDay(d);
}
const fresh=()=>({name:'',context:'',next_step:'',follow_up:localDay(),last_contact:'',skills:'',plan:false});
export default function FollowUps({contactId,clearContact,profile,go,onSaved,onConsumed}){
  const [rows,setRows]=useState(null),[filter,setFilter]=useState('all'),[q,setQ]=useState('');
  const [draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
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
      window.dispatchEvent(new Event('apex:tasks-changed'));
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <section className="contact-work">
    <div className="block-between">
      <h2>{people.length?people.filter(due).length+' due':'Follow-ups'}{people.length>0&&<span className="subtle"> · {people.filter(p=>p.follow_up>localDay()).length} upcoming</span>}</h2>
      {!draft&&<button className="primary" onClick={()=>{setDraft(fresh());setNotice('');}}>New follow-up</button>}
    </div>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {draft?<form className="contact-form" onSubmit={e=>{e.preventDefault();save(draft,'Follow-up saved.');}}>
      <label>Name<input autoFocus required maxLength={100} value={draft.name} onChange={update('name')}/></label>
      <label>Follow up on<input required type="date" value={draft.follow_up} onChange={update('follow_up')}/></label>
      <label className="wide">What to discuss<input maxLength={500} placeholder="Ask about the API demo" value={draft.next_step} onChange={update('next_step')}/></label>
      <Fold name="network.details" className="wide" title="Contact details" summary={draft.skills||draft.last_contact}>
        <label>Context<textarea maxLength={2000} value={draft.context} onChange={update('context')}/></label>
        <label>Skills and interests<input maxLength={300} value={draft.skills} onChange={update('skills')}/></label>
        <label>Last contact<input type="date" max={localDay()} value={draft.last_contact} onChange={update('last_contact')}/></label>
      </Fold>
      {!draft.open_task&&!draft.plan&&<small className="wide">Reminder at 9 am on the selected day.</small>}
      {draft.open_task?<small className="wide">Changing the date also moves the linked Planner deadline.</small>:<label className="wide contact-check"><input type="checkbox" checked={!!draft.plan} onChange={e=>setDraft({...draft,plan:e.target.checked})}/>Use a Planner task due at 6 pm instead</label>}
      <div className="block-actions wide"><button className="primary" disabled={busy||!draft.name.trim()}>Save follow-up</button>
        <button type="button" className="ghost" disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancel</button></div>
    </form>:<>
      {people.length>0&&<div className="contact-search"><input type="search" aria-label="Find contacts" placeholder="Find a name, skill or next step" value={q} onChange={e=>setQ(e.target.value)}/>
        <select aria-label="Filter follow-ups" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All contacts</option><option value="due">Due now</option><option value="later">Upcoming</option></select></div>}
      {!rows&&!error?<p>Loading contacts…</p>:!visible.length?<p className="subtle">{people.length?'No matches.':'Nobody to get back to yet.'}</p>:null}
      {page.map(p=><article className="follow-row" key={p.id}>
        <div><strong>{p.name}</strong><small>{[due(p)?p.follow_up===localDay()?'Today':'Overdue · '+p.follow_up:p.follow_up,p.last_contact?'Last contact '+p.last_contact:'',p.open_task?'In Planner':''].filter(Boolean).join(' · ')}</small>
          <p>{p.next_step||p.context||p.skills}</p></div>
        <div className="block-actions">
          <button className="ghost small" onClick={()=>{setDraft(p);setNotice('');}}>Edit</button>
          {due(p)&&<button className="ghost small" disabled={busy} onClick={()=>save({...p,follow_up:nextWeek()},'Moved to next week.')}>+7 days</button>}
          {p.open_task&&<button className="ghost small" onClick={()=>{sessionStorage.setItem('apex.plannerSearch','Follow up with '+p.name);go('plan');}}>Planner</button>}
          {p.follow_up&&<button className="ghost small" disabled={busy} onClick={()=>save({...p,follow_up:'',last_contact:localDay(),connected:true},'Contact logged.')}>{p.open_task?'Done & finish task':'Mark contacted'}</button>}
        </div>
      </article>)}{pager}
    </>}
  </section>;
}
