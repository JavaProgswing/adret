import React,{useState} from 'react';
import api from '../../lib/api.js';
import {Tile} from '../ui/Art.jsx';
import PlanSheet from '../PlanSheet.jsx';

const plain=e=>String(e?.message||e).replace(/^.*?Error: /,'');
const length=m=>m<60?m+' min':Math.floor(m/60)+' h'+(m%60?' '+m%60+' min':'');
const cap=s=>s[0].toUpperCase()+s.slice(1);
const KIND={class:'book',event:'calendar',contest:'medal'};
const nextDay=date=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+1);return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');};

/** A proposed day. Each block can be left out before the rest goes into the schedule. */
export function PlanCard({draft,busy,apply}){
  const [out,setOut]=useState([]),[moved,setMoved]=useState(''),[error,setError]=useState('');
  const rows=draft.rows.filter(r=>r.fixed||!out.includes(r.from)),blocks=rows.filter(r=>!r.fixed),total=blocks.reduce((n,r)=>n+r.end-r.start,0);
  const spare=draft.left.filter(l=>l.task_id&&l.due&&l.due<=draft.date),names=draft.left.map(l=>l.title);
  async function later(){
    setError('');
    try{
      const r=await api.quick.edit({label:'Moved '+spare.length+' to the next day',changes:spare.map(l=>({id:l.task_id,title:l.title,patch:{deadline:nextDay(draft.date)}}))});
      if(!r.ok)throw Error(r.error);
      setMoved('Moved to the next day');window.dispatchEvent(new Event('adret:tasks-changed'));
    }catch(e){setError(plain(e));}
  }
  return <form className="plan-card" onSubmit={e=>{e.preventDefault();apply({out});}}>
    <header><strong>{cap(draft.day.replace(/^on /,''))}</strong><small>{blocks.length?length(total)+' of work':'Nothing left to add'}</small></header>
    <ol>{rows.map((r,i)=><li key={r.from+r.title} data-fixed={r.fixed||undefined} style={{'--i':i}}>
      <time>{r.from}<small>{r.to}</small></time>
      <Tile of={[r.title]} other={KIND[r.kind]||'task'}/>
      <span><strong>{r.title}</strong><small>{r.detail}</small></span>
      {!r.fixed&&<button type="button" className="ghost small" aria-label={'Leave out '+r.title} title="Leave out" disabled={busy} onClick={()=>setOut([...out,r.from])}>×</button>}
    </li>)}</ol>
    {names.length>0&&<div className="plan-left"><span>No room for {names.slice(0,2).join(', ')}{names.length>2?' and '+(names.length-2)+' more':''}</span>
      {moved?<small>{moved}</small>:spare.length>0&&<button type="button" className="ghost small" onClick={later}>Move to the next day</button>}</div>}
    {error&&<small role="alert">{error}</small>}
    <div className="desk-row"><button className="primary small" type="submit" disabled={busy||!blocks.length}>Add to schedule</button>
      <button className="ghost small" type="button" disabled={busy} onClick={()=>apply({dismiss:true})}>Dismiss</button></div>
  </form>;
}
/** What a saved plan or event leaves behind: where it went, and a way back. */
export function PlanReceipt({draft,receipt,go}){
  const [undone,setUndone]=useState(false),[error,setError]=useState('');
  const first=draft.kind==='plan'&&draft.day==='today'&&draft.rows.find(r=>!r.fixed);
  async function undo(){
    try{for(const id of receipt.ids||[])await api.schedule.removeEvent(id);setUndone(true);window.dispatchEvent(new Event('adret:tasks-changed'));}
    catch(e){setError(plain(e));}
  }
  async function start(){
    try{
      const r=await api.focus.start({title:first.title,outcome:first.title,task_id:first.task_id||null,planned_minutes:Math.max(5,first.end-first.start),checkin_minutes:Number(localStorage.getItem('adret.block.check')??10)});
      if(!r||r.ok===false)throw Error(r?.error||'The timer could not start.');
      go('focus');
    }catch(e){setError(plain(e));}
  }
  return <div role="status" className="action-receipt"><span>{undone?'Taken out of the schedule':receipt.label}{error&&<small role="alert">{error}</small>}</span>
    {!undone&&!receipt.dismissed&&<div className="desk-row">{first&&<button className="ghost small" onClick={start}>Start the first</button>}
      <button className="ghost small" onClick={()=>go('plan-schedule')}>Open schedule</button><button className="ghost small" onClick={undo}>Undo</button></div>}</div>;
}
/** Small steps for a saved task, written and edited in the chat. */
export function StepsCard({draft,perform}){
  async function start({title,minutes,task_id}){
    const r=await api.focus.start({title,outcome:title,task_id,planned_minutes:minutes,checkin_minutes:Number(localStorage.getItem('adret.block.check')??10)});
    if(!r||r.ok===false)throw Error(r?.error||'The timer could not start.');
    perform({label:'Focus started'});
  }
  return <div className="steps-card"><PlanSheet request={draft} start={start} finish={label=>perform({label})}/></div>;
}
