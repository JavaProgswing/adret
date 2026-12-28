import React,{useState} from 'react';
import {Tile} from '../ui/Art.jsx';
import {duration} from '../../hooks/useSessionLog.js';
import BlockRecap,{useBlockRecaps} from './BlockRecap.jsx';

const RECENT=12*3600e3;
const clock=at=>new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
/** Only a session that just ended is worth asking about. */
export const justEnded=(row,now=Date.now())=>!!row&&now-Date.parse(row.started_at)<RECENT;

/** Its own card, next to the timer: what the last session was, and what to do about it. */
export default function SessionEnd({row,saved,disabled,onSave,onAgain,onBreak,onAsk,onNew}){
  const [result,setResult]=useState(''),recaps=useBlockRecaps([{started_at:row.started_at,ended_at:saved?.ended_at}]);
  return <section className="end-card" aria-label="Finished session" data-kind="productive">
    <header><Tile kind="task"/><div><strong>{row.title}</strong>
      <small>{saved?duration(saved.seconds)+' · '+clock(row.started_at)+' to '+clock(saved.ended_at):'Finished'}</small></div>
      <button type="button" className="end-close" aria-label="Dismiss" title="Dismiss" disabled={disabled} onClick={()=>onSave({skip:true})}>✕</button></header>
    <BlockRecap recap={recaps.found[row.started_at]} writing={recaps.writing===row.started_at}/>
    <form onSubmit={e=>{e.preventDefault();if(result.trim())onSave({result});}}>
      <input aria-label="What did you finish?" value={result} maxLength={1500} placeholder="What did you finish?" onChange={e=>setResult(e.target.value)}/>
      {result.trim()&&<button type="submit" className="primary small" disabled={disabled}>Save</button>}</form>
    <footer>
      {row.task_id&&!row.task_done&&<button type="button" className="ghost small" disabled={disabled} onClick={()=>onSave({result,complete:true})}>Task done</button>}
      <button type="button" className="ghost small" disabled={disabled} onClick={()=>onAgain(result)}>Again</button>
      <button type="button" className="ghost small" disabled={disabled} onClick={()=>onBreak(result)}>5 min break</button>
      {onNew&&<button type="button" className="ghost small" disabled={disabled} onClick={onNew}>Something else</button>}
      {onAsk&&<button type="button" className="ghost small" disabled={disabled} onClick={onAsk}>What next?</button>}</footer>
  </section>;
}
