import React,{useEffect,useRef,useState} from 'react';
import api from '../lib/api.js';
import useFocusState,{focusClock} from '../hooks/useFocusState.js';
import {duration,names,resumePayload,timing,useClock,useSessionLog,currentTotals} from '../hooks/useSessionLog.js';
import {Hud,hudPrefs} from './Hud.jsx';

const saved=(key,fallback)=>Number(localStorage.getItem('apex.block.'+key)??fallback)||fallback;
const checkin=()=>Number(localStorage.getItem('apex.block.check')??10);
const short=(s=0)=>{const m=Math.floor(s/60);return m<60?m+'m':Math.floor(m/60)+'h '+m%60+'m';};
const clock=ms=>new Date(ms).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});

export default function Overlay(){
  const {state,load,error}=useFocusState(),{timer,intention}=state;
  const {data:log}=useSessionLog();
  const [away,setAway]=useState(''); // hidden during this timer, or 'none', until another starts
  const [presence,setPresence]=useState('focus'),[position,setPosition]=useState('top-right'),[prefs,setPrefs]=useState(()=>hudPrefs());
  const [open,setOpen]=useState(false),[over,setOver]=useState(false),[hover,setHover]=useState(false),[busy,setBusy]=useState(false);
  const [after,setAfter]=useState(null),[failure,setFailure]=useState(''),[zen,setZen]=useState(null);
  const inFlight=useRef(false),rest=useRef(0),closing=useRef(0);
  const now=useClock(timer),current=timing(timer,now);
  useEffect(()=>{
    const look=()=>api.settings.get('ui.timerOverlay').then(v=>setPrefs(hudPrefs(v))).catch(()=>{});
    const refresh=async()=>{
      setPresence(await api.settings.get('overlay.presence')||'focus');
      setPosition(await api.settings.get('overlay.position')||'top-right');
      setZen(await api.zen.active());
    };
    look();refresh();
    const poll=setInterval(()=>{if(!document.hidden)refresh();},60000);
    const hidden=()=>{if(document.hidden)leave(true);else refresh();};
    document.addEventListener('visibilitychange',hidden);
    const offs=[api.ui.onThemeChanged(look),api.overlay.onChanged(refresh),api.overlay.onPosition(setPosition),api.overlay.onOver(setOver),
      api.timer.onFinished(setAfter),api.zen.onUpdate(p=>setZen(p.session||null))];
    return ()=>{document.removeEventListener('visibilitychange',hidden);clearInterval(poll);clearTimeout(rest.current);clearTimeout(closing.current);
      offs.forEach(off=>off?.());api.overlay.setIgnore(true);};
  },[]);
  useEffect(()=>{if(after){const id=setTimeout(()=>setAfter(null),45000);return()=>clearTimeout(id);}},[after]);
  useEffect(()=>{if(timer)setAfter(null);},[timer?.started_at]);

  const put=away&&(!timer||timer.started_at===away);
  const visible=!put&&!!(timer||after||open||presence!=='focus');
  useEffect(()=>{if(away&&!put)setAway('');},[put]);
  // With nothing to show, the window goes too: a clear one still costs the apps below.
  // It slides out first.
  useEffect(()=>{
    if(visible){api.overlay.setWanted(true);return;}
    const id=setTimeout(()=>api.overlay.setWanted(false),260);
    return ()=>clearTimeout(id);
  },[visible]);
  const last=log?.rows.find(r=>r.category==='productive');
  const previous=last?.task_done?null:last;
  const totals=currentTotals(log,timer,now);
  const category=timer?.category||after?.category||'productive';
  const kind=names[category]||'Timer';
  const title=timer?.title||(after?kind+' saved':'Focus today');
  const status=timer?(zen?'Shield until ':'Until ')+clock(current.end)
    :after?.title&&after.title!==kind?after.title:'';

  // The window lets clicks through until the pill is opened, so it never gets in the way.
  function show(){clearTimeout(rest.current);rest.current=0;setOpen(true);api.overlay.setIgnore(false);}
  function leave(at_once){
    clearTimeout(rest.current);rest.current=0;setHover(false);
    const close=()=>{setOpen(false);setFailure('');api.overlay.setIgnore(true);};
    clearTimeout(closing.current);
    if(at_once===true)close();else closing.current=setTimeout(close,open?220:0);
  }
  // The main process says when the mouse is on the pill: see overlay-hover.cjs.
  useEffect(()=>{
    if(!over||!visible){leave();return;}
    clearTimeout(closing.current);setHover(true);
    if(open)return;
    if(prefs.open==='click')api.overlay.setIgnore(false);
    if(prefs.open==='ctrl')api.overlay.setIgnore(true,true);
    if(prefs.open==='hover')rest.current=setTimeout(show,350);
    return ()=>clearTimeout(rest.current);
  },[over,visible,prefs.open]);
  useEffect(()=>{
    const el=document.querySelector('.hud');
    const tell=()=>{const {x,y,width,height}=el.getBoundingClientRect();api.overlay.setShape({x,y,width,height});};
    const watch=new ResizeObserver(tell);watch.observe(el);tell();
    el.addEventListener('transitionend',tell);
    return ()=>{watch.disconnect();el.removeEventListener('transitionend',tell);};
  },[position,open,prefs]);
  async function act(fn){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setFailure('');
    try{const result=await fn();if(result?.ok===false)throw Error(result.error);await load();}
    catch(e){setFailure(e.message);}
    finally{inFlight.current=false;setBusy(false);}
  }
  const start=(mode,title,minutes)=>act(async()=>{
    if(timer){const stopped=await api.timer.stop(timer.started_at);if(!stopped?.ok)return stopped;}
    return api.focus.start({mode,title,planned_minutes:minutes});
  });
  const offerPause=!['rest','leisure'].includes(after?.category||log?.rows[0]?.category);
  const minutes=saved('focus',25),pause=saved('rest',5),leisure=saved('leisure',30);
  const focus=()=>act(()=>api.focus.start(previous?resumePayload(previous,minutes,checkin()):{title:'Focus',outcome:'Focus',planned_minutes:minutes,checkin_minutes:checkin()}));
  const detail=intention?.outcome&&intention.outcome!==title?intention.outcome:!timer&&previous?previous.title:prefs.style==='standard'?'':status;
  const seeThrough=Math.min(100,Math.max(30,Number(prefs.opacity)||100))/100;
  const faded=hover&&!open&&['ctrl','never'].includes(prefs.open);
  return <Hud prefs={prefs} corner={position} category={category} title={title} status={status} open={open}
    scene={!!timer} done={!timer&&!!after} shown={visible}
    time={timer?focusClock(timer,now):duration(after?after.seconds||log?.rows[0]?.seconds:totals.productive)} fraction={timer?current.fraction:0}
    opacity={!visible?0:open?1:faded?0.2:!timer&&!after&&presence==='smart'?Math.min(0.48,seeThrough):hover?1:seeThrough}
    onHead={open?()=>api.quick.open({route:'focus'}):undefined}
    onMouseMove={e=>{if(prefs.open==='ctrl'&&e.ctrlKey&&!open&&visible)show();}} onClick={()=>{if(prefs.open==='click'&&!open)show();}}>
    <div className="hud-line"><p role={failure||error?'alert':undefined}>{failure||error||detail||'Today'}</p>
      <button type="button" title={timer?'Hide until the next timer':'Hide until a timer starts'} onClick={()=>{setAway(timer?.started_at||'none');leave(true);}}>Hide</button></div>
    <div className="hud-totals">{['productive','rest','leisure'].map(k=><span key={k} data-kind={k}><b>{short(totals[k])}</b><small><i/>{names[k]}</small></span>)}</div>
    <div className="hud-buttons">{timer?<>
      <button className="ghost" disabled={busy} onClick={()=>act(()=>api.timer.extend(5,timer.started_at))}>+5 min</button>
      {category==='productive'&&<button className="ghost" disabled={busy} onClick={()=>start('rest','Break',pause)}>Break</button>}
      <button className="primary" disabled={busy} onClick={()=>act(()=>api.timer.stop(timer.started_at))}>Finish</button></>:<>
      {offerPause&&<button className="ghost" disabled={busy} onClick={()=>start('rest','Break',pause)}>Break</button>}
      {offerPause&&<button className="ghost" disabled={busy} onClick={()=>start('leisure','Leisure',leisure)}>Leisure</button>}
      <button className="primary" disabled={busy} title={minutes+' min'} onClick={focus}>{previous?'Resume':'Focus'}</button></>}
    </div>
  </Hud>;
}
