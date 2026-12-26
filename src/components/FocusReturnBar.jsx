import {names} from '../hooks/useSessionLog.js';
import React,{useEffect,useState} from 'react';
import useFocusState,{focusClock} from '../hooks/useFocusState.js';
export default function FocusReturnBar({go,current}) {
  return ['today','focus','focus-activity'].includes(current)?null:<RunningTimer go={go}/>;
}
function RunningTimer({go}){
  const {state}=useFocusState(),[now,setNow]=useState(Date.now());
  useEffect(()=>{if(!state.timer)return;setNow(Date.now());const id=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(id);},[state.timer?.started_at]);
  if(!state.timer)return null;
  const label=names[state.timer.category]||'Timer';
  return <button type="button" data-kind={state.timer.category} className="running-link" onClick={()=>go('focus')}>
    <i/><strong>{label}</strong>{state.timer.title!==label&&<span>{state.timer.title}</span>}
    <time>{focusClock(state.timer,now)}</time><small>Open timer ↗</small>
  </button>;
}
