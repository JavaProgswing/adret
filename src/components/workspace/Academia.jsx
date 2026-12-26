import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {Options} from '../ui/Options.jsx';
import {Tile} from '../ui/Art.jsx';

const day=iso=>new Date(iso+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
function ago(iso){
  const when=new Date(iso),today=when.toDateString()===new Date().toDateString();
  return today?when.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):when.toLocaleDateString([],{day:'numeric',month:'short'});
}

/** Academia account row. `quiet` hides it while everything is in order. */
export default function Academia({quiet=false,onChanged}) {
  const [info,setInfo]=useState(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
  useEffect(()=>{let alive=true;const load=()=>api.srm.state().then(r=>{if(alive)setInfo(r);}).catch(()=>{});load();const off=api.srm.onChanged(load);return()=>{alive=false;off?.();};},[]);
  async function run(name,fn){
    setBusy(name);setError('');
    try{const r=await fn();if(r?.ok===false&&!r.closed)setError(r.error);setInfo(await api.srm.state());if(r?.ok!==false)onChanged?.();}
    catch(e){setError(e.message);}finally{setBusy('');}
  }
  if(!info||(quiet&&info.connected&&!info.needsLogin&&!busy&&!error))return null;
  const ready=info.connected&&!info.needsLogin;
  const detail=busy==='signin'?'Finish signing in in the Academia window':busy?'Reading your timetable…'
    :!info.connected?'Sign in to bring in your classes and day orders'
    :info.needsLogin?'Signed out. Sign in again to keep classes current'
    :info.ended?'Semester'+(info.semester?' '+info.semester:'')+' is over · new classes load once Academia has them'
    :[info.courses+' courses',info.semester&&'semester '+info.semester,info.plannerUntil?'day orders until '+day(info.plannerUntil):'no day orders yet','updated '+ago(info.syncedAt)].filter(Boolean).join(' · ');
  return <section className="desk-row academia-row" aria-label="SRM Academia">
    <Tile kind="book"/>
    <span className="fill"><strong>SRM Academia</strong><small role="status">{detail}</small>{error&&<small className="error" role="alert">{error}</small>}</span>
    {ready?<button type="button" className="ghost small" disabled={!!busy} onClick={()=>run('sync',api.srm.sync)}>Update</button>
      :<button type="button" className="primary small" disabled={busy==='sync'} onClick={()=>run('signin',api.srm.signIn)}>{busy==='signin'?'Show window':'Sign in'}</button>}
    {info.connected&&<Options dots label="Academia options" width={210}>{close=><div className="menu-list">
      {[1,2].map(n=><button type="button" className="ghost small" key={n} aria-pressed={info.batch===n} onClick={()=>{close();run('batch',()=>api.srm.setBatch(n));}}>Batch {n}{info.batch===n?' ✓':''}</button>)}
      <button type="button" className="ghost small" onClick={()=>{close();run('out',api.srm.signOut);}}>Sign out</button>
    </div>}</Options>}
  </section>;
}
