import React,{useEffect,useRef,useState} from 'react';
import api from '../lib/api.js';
import useFocusState,{focusClock} from '../hooks/useFocusState.js';
import {duration,names,resumePayload,timing,useClock,useSessionLog,currentTotals} from '../hooks/useSessionLog.js';
import {Hud,hudPrefs} from './Hud.jsx';

const saved=(key,fallback)=>Number(localStorage.getItem('adret.block.'+key)??fallback)||fallback;
const checkin=()=>Number(localStorage.getItem('adret.block.check')??10);
const short=(s=0)=>{const m=Math.floor(s/60);return m<60?m+'m':Math.floor(m/60)+'h '+m%60+'m';};
const clock=ms=>new Date(ms).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});

/** Two soft notes, made on the spot so there is no sound file to load. */
function chime(){
  try{
    const audio=new AudioContext();
    [[659.25,0],[880,.16]].forEach(([hz,at])=>{
      const tone=audio.createOscillator(),level=audio.createGain(),t=audio.currentTime+at;
      tone.frequency.value=hz;level.gain.setValueAtTime(0,t);level.gain.linearRampToValueAtTime(.12,t+.02);level.gain.exponentialRampToValueAtTime(.0001,t+.9);
      tone.connect(level).connect(audio.destination);tone.start(t);tone.stop(t+1);
    });
    setTimeout(()=>audio.close(),1600);
  }catch{/* no sound device */}
}
export default function Overlay(){
  const {state,load,error}=useFocusState(),{timer,intention}=state;
  const {data:log}=useSessionLog();
  const [away,setAway]=useState(''); // hidden during this timer, or 'none', until another starts
  const [presence,setPresence]=useState('focus'),[position,setPosition]=useState('top-right'),[prefs,setPrefs]=useState(()=>hudPrefs());
  const [open,setOpen]=useState(false),[over,setOver]=useState(false),[hover,setHover]=useState(false),[busy,setBusy]=useState(false);
  const [after,setAfter]=useState(null),[asking,setAsking]=useState(false),[failure,setFailure]=useState(''),[zen,setZen]=useState(null);
  const look=useRef(prefs);look.current=prefs;
  const inFlight=useRef(false),rest=useRef(0),closing=useRef(0);
  const now=useClock(timer),current=timing(timer,now);
  useEffect(()=>{
    const restyle=()=>api.settings.get('ui.timerOverlay').then(v=>setPrefs(hudPrefs(v))).catch(()=>{});
    const refresh=async()=>{
      setPresence(await api.settings.get('overlay.presence')||'focus');
      setPosition(await api.settings.get('overlay.position')||'top-right');
      setZen(await api.zen.active());
    };
    restyle();refresh();
    const poll=setInterval(()=>{if(!document.hidden)refresh();},60000);
    const hidden=()=>{if(document.hidden)leave(true);else refresh();};
    document.addEventListener('visibilitychange',hidden);
    const offs=[api.ui.onThemeChanged(restyle),api.overlay.onChanged(refresh),api.overlay.onPosition(setPosition),api.overlay.onOver(setOver),
      api.timer.onFinished(setAfter),api.zen.onUpdate(p=>setZen(p.session||null))];
    return ()=>{document.removeEventListener('visibilitychange',hidden);clearInterval(poll);clearTimeout(rest.current);clearTimeout(closing.current);
      offs.forEach(off=>off?.());api.overlay.setIgnore(true);};
  },[]);
  // A timer that ran out opens the panel with what to do next. The time stays for ten minutes.
  useEffect(()=>{
    if(!after)return;
    const ran=['completed','expired'].includes(after.reason);
    setAsking(ran);
    if(ran&&look.current.sound!=='off'&&!document.hidden)chime();
    const ids=[setTimeout(()=>setAsking(false),120000),setTimeout(()=>setAfter(null),ran?600000:45000)];
    return()=>{ids.forEach(clearTimeout);setAsking(false);};
  },[after]);
  useEffect(()=>{if(timer)setAfter(null);},[timer?.started_at]);

  const put=away&&!after&&(!timer||timer.started_at===away);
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
  const ran=['completed','expired'].includes(after?.reason);
  const title=timer?.title||(after&&!ran?kind+' saved':'Focus today');
  const status=timer?(zen?'Shield until ':'Until ')+clock(current.end)
    :after&&!ran&&after.title!==kind?after.title||'':'';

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
    // It is open already, with buttons to press.
    if(asking){api.overlay.setIgnore(false);return;}
    if(open)return;
    if(prefs.open==='click')api.overlay.setIgnore(false);
    if(prefs.open==='ctrl')api.overlay.setIgnore(true,true);
    if(prefs.open==='hover')rest.current=setTimeout(show,350);
    return ()=>clearTimeout(rest.current);
  },[over,visible,prefs.open,asking]);
  useEffect(()=>{
    const el=document.querySelector('.hud-dock');
    const tell=()=>{const {x,y,width,height}=el.getBoundingClientRect();api.overlay.setShape({x,y,width,height});};
    const watch=new ResizeObserver(tell);watch.observe(el);tell();
    el.addEventListener('transitionend',tell);
    return ()=>{watch.disconnect();el.removeEventListener('transitionend',tell);};
  },[position,prefs]);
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
  const faded=hover&&!open&&['ctrl','never'].includes(prefs.open);
  const again=ran&&after.category==='productive'?after.planned||minutes:minutes;
  const next=()=>act(()=>api.focus.start(previous?resumePayload(previous,again,checkin()):{title:'Focus',outcome:'Focus',planned_minutes:again,checkin_minutes:checkin()}));
  const done=asking&&!timer&&ran,was=done&&(after.category==='productive'?'Focus done':kind+' over');
  const dismiss=()=>{setAsking(false);setAfter(null);leave(true);};
  return <div className="hud-dock" data-corner={position}><Hud prefs={prefs} corner={position} category={category} title={was||title} open={open||done} done={done} hover={hover}
    status={done?(after.title!==kind&&after.title)||short(totals.productive)+' today':status} scene={!!timer} soon={!!timer&&current.end-now<=60000} shown={visible}
    time={done?short(after.seconds):timer?focusClock(timer,now):duration(after&&!ran?after.seconds||log?.rows[0]?.seconds:totals.productive)} fraction={timer?current.fraction:0}
    opacity={!visible?0:open||done||hover&&!faded?1:faded?0.2:!timer&&!after&&presence==='smart'?0.55:1}
    onHead={open&&!done?()=>api.quick.open({route:'focus'}):undefined}
    onMouseMove={e=>{if(prefs.open==='ctrl'&&e.ctrlKey&&!open&&visible)show();}} onClick={()=>{if(prefs.open==='click'&&!open&&!done)show();}}>
    {done?<>
      {failure&&<div className="hud-line"><p role="alert">{failure}</p></div>}
      <div className="hud-buttons"><button type="button" className="ghost" onClick={dismiss}>Dismiss</button>
        {after.category==='productive'&&<button type="button" className="ghost" title={pause+' min'} disabled={busy} onClick={()=>start('rest','Break',pause)}>Break</button>}
        <button type="button" className="primary" title={again+' min'} disabled={busy} onClick={next}>{after.category==='productive'?'Repeat':'Back to focus'}</button></div>
    </>:<>
    <div className="hud-line"><p role={failure||error?'alert':undefined}>{failure||error||detail||'Today'}</p>
      <button type="button" title={timer?'Hide until the next timer':'Hide until a timer starts'} onClick={()=>{setAfter(null);setAway(timer?.started_at||'none');leave(true);}}>Hide</button></div>
    <div className="hud-totals">{['productive','rest','leisure'].map(k=><span key={k} data-kind={k}><b>{short(totals[k])}</b><small><i/>{names[k]}</small></span>)}</div>
    <div className="hud-buttons">{timer?<>
      <button className="ghost" disabled={busy} onClick={()=>act(()=>api.timer.extend(5,timer.started_at))}>+5 min</button>
      {category==='productive'&&<button className="ghost" disabled={busy} onClick={()=>start('rest','Break',pause)}>Break</button>}
      <button className="primary" disabled={busy} onClick={()=>act(()=>api.timer.stop(timer.started_at))}>Finish</button></>:<>
      {offerPause&&<button className="ghost" disabled={busy} onClick={()=>start('rest','Break',pause)}>Break</button>}
      {offerPause&&<button className="ghost" disabled={busy} onClick={()=>start('leisure','Leisure',leisure)}>Leisure</button>}
      <button className="primary" disabled={busy} title={minutes+' min'} onClick={focus}>{previous?'Resume':'Focus'}</button></>}
    </div>
    </>}
  </Hud></div>;
}
