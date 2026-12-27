import React,{useCallback,useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {Tile} from '../ui/Art.jsx';
import {Chevron,Options} from '../ui/Options.jsx';

const plain=t=>t.replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]|\[([^\]]+)\]\([^)]*\)/g,'$1$2').replace(/[*`]/g,'').replace(/:$/,'');
const SOME=8;

/** Checklists kept inside notes. Ticks and edits are written to the note itself. */
export default function NoteLists({onOpen,onError}){
  const [data,setData]=useState(null),[open,setOpen]=useState(''),[undo,setUndo]=useState('');
  const load=useCallback(()=>api.notes.lists().then(d=>d&&!d.error&&setData(d)).catch(()=>{}),[]);
  useEffect(()=>{load();window.addEventListener('focus',load);return()=>window.removeEventListener('focus',load);},[load]);
  async function act(call,said=''){
    const d=await call.catch(e=>({error:e.message}));
    if(d?.error){onError(d.error);return false;}
    onError(d.changed?'This note changed in Obsidian. Here is the latest version.':'');
    setData(d);setUndo(d.changed?'':said);
    return true;
  }
  async function create(title){
    const made=await api.notes.listNew(title);
    if(made?.error)return onError(made.error);
    await load();setOpen(made.id);
  }
  if(!data)return null;
  return <section className="work-list note-lists"><header><h2>Checklists</h2>
      {undo&&<span role="status">{undo} <button type="button" className="link-button" onClick={()=>act(api.notes.listUndo())}>Undo</button></span>}
      <Choose data={data} act={act} create={create}/></header>
    {data.lists.map(l=><List key={l.id} list={l} open={open===l.id} toggle={()=>setOpen(open===l.id?'':l.id)} act={act} onOpen={onOpen}/>)}
    {!data.lists.length&&<p className="subtle">No lists on this page.</p>}
  </section>;
}

function Choose({data,act,create}){
  const [title,setTitle]=useState('');
  const all=[...data.lists.map(l=>({...l,on:true})),...data.others];
  return <Options label="Choose lists" width={300}>{close=><div className="list-choice">
    <form onSubmit={e=>{e.preventDefault();if(!title.trim())return;close();create(title.trim());setTitle('');}}>
      <input aria-label="New list name" placeholder="New list" maxLength={80} value={title} onChange={e=>setTitle(e.target.value)}/>{title.trim()&&<button className="ghost small">Create</button>}</form>
    {all.map(l=><label key={l.id}><input type="checkbox" checked={!!l.on} onChange={e=>act(api.notes.listShow({id:l.id,on:e.target.checked}))}/><span>{l.title}</span><small>{l.done}/{l.total}</small></label>)}
  </div>}</Options>;
}

function List({list,open,toggle,act,onOpen}){
  const [all,setAll]=useState(false),[done,setDone]=useState(false),[text,setText]=useState('');
  const left=list.items.filter(i=>!i.done),shown=done?list.items:left,next=left[0];
  const rows=all?shown:shown.slice(0,SOME);
  const edit=(item,change,said)=>act(api.notes.listEdit({id:list.id,line:item.line,raw:item.raw,...change}),said);
  async function add(e){
    e.preventDefault();
    if(text.trim()&&await act(api.notes.listEdit({id:list.id,action:'add',text}))){setText('');setAll(true);}
  }
  return <article className="note-list" data-open={open||undefined}>
    <div className="work-row"><Tile of={[list.title,list.folder]} other="task"/>
      <button type="button" className="row-open" aria-expanded={open} onClick={toggle}><strong>{list.title}</strong>{!open&&<small>{next?'Next: '+plain(next.text):list.total?'All done':'Empty'}</small>}</button>
      <span className="work-side"><span className="work-progress"><progress max={list.total||1} value={list.done} aria-label={'Done in '+list.title}/><small>{list.done}/{list.total}</small></span>
        <Options dots label={'Options for '+list.title} width={190}>{close=><>
          <button type="button" className="ghost small" onClick={()=>onOpen(list.id)}>Open the note</button>
          {list.done>0&&<button type="button" className="ghost small" onClick={()=>{close();setDone(!done);if(!open)toggle();}}>{done?'Hide finished':'Show finished'}</button>}
          <button type="button" className="ghost small" onClick={()=>{close();act(api.notes.listShow({id:list.id,on:false}));}}>Take off this page</button>
        </>}</Options><button type="button" className="row-dots ghost" tabIndex={-1} aria-hidden="true" onClick={toggle}><Chevron open={open}/></button></span></div>
    {open&&<div className="note-items">
      {rows.map(i=><Item key={i.line+i.raw} item={i} edit={edit}/>)}
      {shown.length>SOME&&<button type="button" className="link-button" onClick={()=>setAll(!all)}>{all?'Show fewer':'Show all '+shown.length}</button>}
      <form onSubmit={add}><input aria-label={'Add to '+list.title} placeholder="Add an item" maxLength={400} value={text} onChange={e=>setText(e.target.value)}/>{text.trim()&&<button className="ghost small">Add</button>}</form>
    </div>}
  </article>;
}

function Item({item,edit}){
  const [draft,setDraft]=useState(null),closing=useRef(false);
  function save(){
    if(closing.current)return;
    closing.current=true;
    const text=draft.trim();setDraft(null);
    if(text&&text!==item.text)edit(item,{action:'rename',text},'Changed.');
  }
  return <div className="note-item" data-done={item.done||undefined} style={{'--depth':item.depth}}>
    <input type="checkbox" checked={item.done} aria-label={plain(item.text)} onChange={()=>edit(item,{action:'tick'},item.done?'Reopened.':'Done.')}/>
    {draft==null?<button type="button" className="note-text" title="Edit" onClick={()=>{closing.current=false;setDraft(item.text);}}>{plain(item.text)}</button>:
      <input autoFocus aria-label="Edit item" maxLength={400} value={draft} onChange={e=>setDraft(e.target.value)} onBlur={save}
        onKeyDown={e=>{if(e.key==='Enter')save();if(e.key==='Escape'){closing.current=true;setDraft(null);}}}/>}
    <button type="button" className="note-drop" aria-label={'Remove '+plain(item.text)} onClick={()=>edit(item,{action:'remove'},'Removed.')}>×</button>
  </div>;
}
