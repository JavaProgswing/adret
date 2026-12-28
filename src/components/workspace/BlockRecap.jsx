import React,{useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import api from '../../lib/api.js';
import RecapView,{Verdict,recapText} from './RecapView.jsx';

/** The recaps of these focus blocks, by when each began. `rows` need started_at or block_start. */
export function useBlockRecaps(rows){
  const [found,setFound]=useState({}),[status,setStatus]=useState({});
  const list=rows.filter(r=>r.category==null||r.category==='productive').map(r=>({start:r.block_start||r.started_at,end:r.block_end||r.ended_at})),key=JSON.stringify(list);
  useEffect(()=>{
    let gone=false;
    const load=()=>{if(list.length)Promise.resolve(api.recall?.blocks?.(list)).then(r=>{if(!gone)setFound(r||{});}).catch(()=>{});};
    load();
    Promise.resolve(api.recall?.status?.()).then(s=>{if(!gone)setStatus(s||{});}).catch(()=>{});
    const offs=[api.recall?.onReview?.(load),api.recall?.onUpdate?.(s=>{setStatus(s||{});if(!s?.active)load();})];
    return ()=>{gone=true;offs.forEach(off=>off?.());};
  },[key]);
  return {found,writing:status.summarizing?status.block:null};
}
/** The recap of one block, short. A click opens all of it. */
export default function BlockRecap({recap,writing,small}){
  const [open,setOpen]=useState(false),[gone,setGone]=useState(false);
  if(!recap||gone)return writing?<p className="block-recap" data-busy role="status">Writing the recap<i aria-hidden="true"/></p>:null;
  return <><button type="button" className="block-recap" onClick={()=>setOpen(true)}><Verdict of={recap.verdict}/>{!small&&<span>{recapText(recap.summary)}</span>}<small>Open recap</small></button>
    {open&&createPortal(<RecapView id={recap.id} onClose={()=>setOpen(false)} onGone={()=>setGone(true)}/>,document.querySelector('.app')||document.body)}</>;
}
