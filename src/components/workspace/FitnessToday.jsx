import React,{useState} from 'react';
import {Tile} from '../ui/Art.jsx';

const minute=()=>new Date().getHours()*60+new Date().getMinutes();
/** What is left of today: how the night was, and what fits where. `onStart` gets the item to begin: a walk at any time, focus when it is its turn. */
export function Plan({plan,onStart}){
  const [busy,setBusy]=useState('');
  if(!plan||!plan.items.length&&!plan.why)return null;
  const start=async item=>{setBusy(item.key);try{await onStart(item);}finally{setBusy('');}};
  return <section className="set-card fit-card fit-plan"><header><h2>{plan.title}</h2>{plan.why&&<span>{plan.why}</span>}</header>
    {plan.items.length>0&&<ol>{plan.items.map(i=><li key={i.key}><Tile kind={i.icon}/><div><b title={i.name}>{i.name}</b><span>{i.text}</span>
      {i.minutes&&(i.key==='walk'||i.at<=minute()+15)&&<button type="button" className="ghost small" disabled={busy===i.key} onClick={()=>start(i)}>Start</button>}</div></li>)}</ol>}</section>;
}
