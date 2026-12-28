import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {Tile} from '../ui/Art.jsx';
import {kindOf} from '../../lib/kinds.mjs';
import {lookOf,useTaskLists} from '../../hooks/useTaskLists.js';
import {showUndo} from '../../lib/celebrate.js';

/** One thing worth changing about the plan, with the change ready to apply. */
export default function Suggestion({refresh,start,busy}){
  const lists=useTaskLists(),[tips,setTips]=useState([]),[leaving,setLeaving]=useState(false),[error,setError]=useState('');
  useEffect(()=>{let on=true;api.suggest?.list().then(r=>{if(on)setTips(r||[]);}).catch(()=>{});return()=>{on=false;};},[refresh]);
  const tip=tips[0];
  if(!tip)return null;
  function away(){setLeaving(true);setTimeout(()=>{setLeaving(false);setTips(t=>t.slice(1));},170);}
  async function apply(){
    setError('');
    if(tip.start){start({id:tip.start.task_id,title:tip.start.title},tip.start.minutes);return;}
    if(tip.guide||tip.edit?.changes.length>1){window.dispatchEvent(new CustomEvent('adret:quick',{detail:tip.guide?{guide:{...tip.guide,title:tip.title.match(/“(.+)”/)?.[1]||''}}:{edit:tip.edit}}));return;}
    const r=await api.quick.edit(tip.edit);
    if(!r.ok){setError(r.error);return;}
    window.dispatchEvent(new Event('adret:tasks-changed'));away();showUndo(tip.edit.label);
  }
  // About one task: its subject gives the icon and colour. About the day: the suggestion's own.
  const about=tip.about,look=about&&lookOf(about,lists),kind=look?.icon||kindOf(about?.title,about?.category)||tip.tile;
  return <section className={'suggestion'+(leaving?' leaving':'')} key={tip.id} data-kind={kind} style={look?.hue!=null?{'--h':look.hue}:undefined} aria-label="Suggestion">
    <Tile kind={kind}/><div><strong>{tip.title}</strong>{(error||tip.detail)&&<small role={error?'alert':undefined}>{error||tip.detail}</small>}</div>
    <button type="button" className="primary small" disabled={busy} onClick={apply}>{tip.action}</button>
    <button type="button" className="ghost small" onClick={()=>{api.suggest.hide(tip.id);away();}}>Not now</button>
  </section>;
}
