import React,{useEffect,useState} from 'react';
import api from '../lib/api.js';
import useFocusState,{focusClock} from '../hooks/useFocusState.js';
import {duration,names,resumePayload,timing,useClock,useSessionLog,currentTotals} from '../hooks/useSessionLog.js';
import {SymbolIcon} from './workspace/TimeSummary.jsx';

export default function Overlay(){
  const {state,load,error}=useFocusState(),{timer,intention}=state;
  const {data:log}=useSessionLog();
  const [presence,setPresence]=useState('focus'),[position,setPosition]=useState('top-right');
  const [hud,setHud]=useState({style:'standard',tone:'auto',opacity:'100'});
  useEffect(()=>{
    const refresh=()=>api.settings.get('ui.timerOverlay').then(v=>{if(v)setHud(JSON.parse(v));}).catch(()=>{});
    refresh();const off=api.ui?.onThemeChanged?.(refresh);return()=>off?.();
  },[]);
  const [open,setOpen]=useState(false),[hover,setHover]=useState(false),[busy,setBusy]=useState(false);
  const inFlight=React.useRef(false);
  const [after,setAfter]=useState(null),[failure,setFailure]=useState(''),[zen,setZen]=useState(null);
  const now=useClock(timer),current=timing(timer,now);
  useEffect(()=>{
    const refresh=async()=>{
      setPresence(await api.settings.get('overlay.presence')||'focus');
      setPosition(await api.settings.get('overlay.position')||'top-right');
      setZen(await api.zen.active());
    };
    refresh();
    const poll=setInterval(refresh,15000);
    const resetHover=()=>{if(document.hidden)leave();};
    document.addEventListener('visibilitychange',resetHover);
    const off=api.overlay.onPosition(setPosition);
    const finished=api.timer.onFinished(setAfter);
    const shield=api.zen.onUpdate(p=>setZen(p.session||null));
    return ()=>{document.removeEventListener('visibilitychange',resetHover);clearInterval(poll);off?.();finished?.();shield?.();api.overlay.setIgnore(true);};
  },[]);
  useEffect(()=>{if(after){const id=setTimeout(()=>setAfter(null),45000);return()=>clearTimeout(id);}},[after]);
  useEffect(()=>{if(timer)setAfter(null);},[timer?.started_at]);
  const visible=!!(timer||after||open||presence!=='focus');
  const last=log?.rows.find(r=>r.category==='productive');
  const previous=last?.task_done?null:last;
  const totals=currentTotals(log,timer,now);
  const category=timer?.category||after?.category||'productive';
  const title=timer?.title||after?.title||'Today';
  const status=timer?(names[category]||'Timer')+(zen?' · Shield':''):after?'Saved '+(names[category]||'session').toLowerCase():'Focus today';
  function leave(){
    setOpen(false);setHover(false);setFailure('');
    api.overlay.setIgnore(true);
  }
  function move(e){
    if(open||!visible)return;
    if(e.ctrlKey){setOpen(true);api.overlay.setIgnore(false);}
    else setHover(true);
  }
  async function act(fn){
    if(inFlight.current)return;
    inFlight.current=true;
    setBusy(true);setFailure('');
    try{const result=await fn();if(result?.ok===false)throw Error(result.error);await load();}
    catch(e){setFailure(e.message);}
    finally{inFlight.current=false;setBusy(false);}
  }
  function takeBreak(){
    return act(async()=>{
      if(timer){
        const saved=await api.timer.stop(timer.started_at);
        if(!saved?.ok)return saved;
      }
      return api.focus.start({mode:'rest',title:'Break',planned_minutes:5});
    });
  }
  const offerPause=!['rest','leisure'].includes(after?.category||log?.rows[0]?.category);
  const leisure=Number(localStorage.getItem('apex.block.leisure'))||30;
  const minutes=Number(localStorage.getItem('apex.block.focus'))||25;
  const detail=intention?.outcome&&intention.outcome!==title?intention.outcome:
    !timer&&previous?'Resume · '+previous.title:timer?'Ends '+new Date(current.end).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+' · '+duration(current.planned):'Start a timer';
  return <div className={'time-hud '+(position.startsWith('bottom')?'from-bottom ':'')+(open?'is-open':'')}
    style={{opacity:!visible?0:hover&&!open?0.24:!open&&!timer&&!after&&presence==='smart'?0.48:open?1:Number(hud.opacity)/100}}
    data-tone={hud.tone} data-style={hud.style} data-corner={position} data-kind={category} onMouseMove={move} onMouseLeave={leave}>
    <div className="hud-head">
      <div className="hud-mark"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18"/><circle cx="20" cy="20" r="18" pathLength="100" strokeDasharray="100" strokeDashoffset={timer?(1-current.fraction)*100:0}/></svg><SymbolIcon type={category}/></div>
      {(open||hud.style!=='clock')&&<div>{status!==title&&(open||hud.style!=='compact')&&<small>{status}</small>}<strong>{title}</strong></div>}
      <time>{timer?focusClock(timer,now):after?duration(after.seconds||log?.rows[0]?.seconds):duration(totals.productive)}</time>
    </div>
    {open&&<div className="hud-detail">
      <p>{failure||error||detail}</p>
      <div className="hud-totals">{['productive','rest','leisure'].map(k=><div key={k}><small>{names[k]} today</small><b>{duration(totals[k])}</b></div>)}</div>
      <div className="hud-buttons">{timer?<><button className="ghost" disabled={busy} onClick={()=>act(()=>api.timer.extend(5,timer.started_at))}>+5 min</button>
        {category==='productive'&&<button className="ghost" disabled={busy} onClick={takeBreak}>Save &amp; break 5m</button>}
        <button className="primary" disabled={busy} onClick={()=>act(()=>api.timer.stop(timer.started_at))}>Finish</button></>:
        <><button className="primary" disabled={busy} onClick={()=>act(()=>api.focus.start(previous?resumePayload(previous,minutes,Number(localStorage.getItem('apex.block.check')??10)):{title:'Focus',outcome:'Focus',planned_minutes:minutes,checkin_minutes:Number(localStorage.getItem('apex.block.check')??10)}))}>{previous?'Resume focus':'Focus'} · {minutes}m</button>
        {offerPause&&<button className="ghost" disabled={busy} onClick={takeBreak}>Break 5m</button>}
        {offerPause&&<button className="ghost" disabled={busy} onClick={()=>act(()=>api.focus.start({mode:'leisure',title:'Leisure',planned_minutes:leisure}))}>Leisure {leisure}m</button>}</>}
      </div>
    </div>}
  </div>;
}
