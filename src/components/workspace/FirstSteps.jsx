import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import api from '../../lib/api.js';
import {chooseMode} from '../../lib/theme.js';
import {kindOf,skyAt} from '../../lib/kinds.mjs';
import {FOR_TASK,SCENES,about} from '../../lib/scenes.mjs';
import {useGlide} from '../../hooks/useGlide.js';
import {Glyph,Tile} from '../ui/Art.jsx';
import {Scenery,saveScenes,useScenes} from '../ui/Scenes.jsx';
import PhoneCode,{usePhones} from '../ui/PhoneCode.jsx';
import {stepText,useAiSetup} from '../AiSetup.jsx';

// One question at a time. Each has its own picture and hour, and what is chosen or pointed at changes them.
const STEPS=[['hello','peak',5.9],['view','sea',10],['aims','desk',12],['task','camp',17],['connect','city',18.6],['ready','newyear',21.5]];
const NAME=Object.fromEntries(SCENES.map(s=>[s.key,s.name]));
const VIEWS=['peak','sea','camp','city','island','balloon','cabin'];
const LEFT={name:['pen','Your name','hello'],aims:['cube','What you work on','aims'],task:['task','First task','task'],phone:['phone','Link your phone','connect'],classes:['calendar','Timetable','connect'],assistant:['spark','Assistant','connect']};
const dayFrom=n=>{const d=new Date();d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
function Pick({label,value,items,onChange,onPoint}){
  const glide=useGlide(value);
  return <div {...glide} className="hello-pick" role="radiogroup" aria-label={label} onMouseLeave={()=>onPoint?.(null)}>{items.map(([key,name])=><button type="button" role="radio" key={key} aria-checked={value===key} onMouseEnter={()=>onPoint?.(key)} onClick={()=>onChange(key)}>{name}</button>)}</div>;
}
const phaseOf=(name,at)=>about(name).night?'night':skyAt(at).phase;

/** Both pictures while one fades into the next. */
function Backdrop({name,hour,share}){
  const at=new Date();at.setHours(Math.floor(hour),Math.round(hour%1*60),0,0);
  const [stack,setStack]=useState([{id:0,name,at}]),count=useRef(0),key=name+hour;
  useEffect(()=>{
    if(!count.current++)return undefined;
    setStack(s=>[...s.slice(-1),{id:count.current,name,at}]);
    const t=setTimeout(()=>setStack(s=>s.slice(-1)),1000);return()=>clearTimeout(t);
  },[key]);
  return <div className="hello-back" data-phase={phaseOf(name,at)} aria-hidden="true">{stack.map(s=><div key={s.id}><Scenery name={s.name} now={s.at} share={share} shape="full" shade={false}/></div>)}</div>;
}

/** The first minutes with Adret, over the whole window. Main decides who is new (db.prepareSetup). */
export default function FirstSteps({go,lanes=[],act}){
  const [state,setState]=useState(''),[step,setStep]=useState(0),[error,setError]=useState(''),[leaving,setLeaving]=useState(false);
  const [name,setName]=useState(''),[aim,setAim]=useState(0),[mode,setMode]=useState('dark'),[tracking,setTracking]=useState(true);
  const [classes,setClasses]=useState(0),[title,setTitle]=useState(''),[due,setDue]=useState('today'),[added,setAdded]=useState(null);
  const [other,setOther]=useState(''),[pairing,setPairing]=useState(false);
  const [point,setPoint]=useState(null),[only,setOnly]=useState(''),[left,setLeft]=useState([]);
  const phone=usePhones(setError),prefs=useScenes(),box=useRef(null),key=STEPS[step][0];
  async function look(resume){
    const read=k=>api.settings.get(k);
    const [saved,at,own,theme,preset,aimed,list,track]=await Promise.all([read('setup.state'),read('setup.at'),read('home.name'),read('ui.theme'),read('ui.themePreset'),read('home.focusGoal'),
      api.schedule.list().catch(()=>[]),api.tracker.status().catch(()=>null)]);
    setName(own||'');setAim(Number(aimed)||0);setMode(preset==='system'?'auto':theme==='light'?'light':'dark');
    const count=Array.isArray(list)?list.length:0;setClasses(count);setTracking(track?.running!==false);
    if(saved!=='open'){
      // Finished, maybe with things skipped. What has been done since, anywhere in the app, drops off.
      let rest=[];try{rest=JSON.parse(await read('setup.left')||'[]');}catch{}
      if(!rest.length)return setState('');
      const [tasks,hub,ai]=await Promise.all([rest.includes('task')?api.tasks.list({}).catch(()=>[]):[],rest.includes('phone')?api.lanHub.status().catch(()=>null):null,rest.includes('assistant')?api.ai.state().catch(()=>null):null]);
      const done={name:!!own,task:tasks?.length>0,phone:hub?.devices?.length>0,classes:count>0,assistant:ai?.running&&!!ai.plan?.find(p=>p.task==='chat')?.using};
      rest=rest.filter(k=>LEFT[k]&&!done[k]);setLeft(rest);
      return setState(rest.length?'left':'');
    }
    setOnly('');setStep(Math.min(STEPS.length-1,Number(at)||0));
    setState(resume||sessionStorage.getItem('adret.setup.away')!=='1'?'open':'away');
  }
  useEffect(()=>{
    look().catch(()=>{});
    const again=()=>{sessionStorage.removeItem('adret.setup.away');look(true).catch(()=>{});};
    window.addEventListener('adret:setup',again);
    return()=>window.removeEventListener('adret:setup',again);
  },[]);
  const open=state==='open';
  // The app underneath waits: no clicks, no keyboard focus.
  useEffect(()=>{
    if(!open)return undefined;
    const rest=[...document.querySelectorAll('.app > :not(.hello)')].filter(el=>!el.inert);rest.forEach(el=>{el.inert=true;});
    return()=>rest.forEach(el=>{el.inert=false;});
  },[open]);
  useEffect(()=>{if(open)(box.current?.querySelector('[data-first]')||box.current?.querySelector('h1'))?.focus({preventScroll:true});},[open,step]);
  // Only the model for chats is fetched here; Settings offers the rest.
  const setup=useAiSetup(open&&key==='connect'),ai=setup.ai,chat=ai?.plan.find(p=>p.task==='chat'),smart=ai?.running&&!!chat?.using;
  const wantCode=open&&pairing&&phone.s?.running&&!phone.s.code&&!phone.s.devices?.length;
  useEffect(()=>{if(wantCode)phone.run('code',api.lanHub.newCode);},[wantCode]);

  // The picture answers what is pointed at, after a moment so a passing pointer changes nothing.
  const [shown,setShown]=useState(null);
  useEffect(()=>{const t=setTimeout(()=>setShown(point),point===null?0:140);return()=>clearTimeout(t);},[point]);
  useEffect(()=>setPoint(null),[step]);

  if(!state)return null;
  if(state==='left')return <section className="hello-left" aria-label="Finish setting up"><strong>Finish setting up</strong>
    <div>{left.map(k=>{const [icon,label,at]=LEFT[k];return <button type="button" key={k} onClick={()=>{setOnly(k);setStep(STEPS.findIndex(x=>x[0]===at));setState('open');}}><Tile kind={icon}/>{label}</button>;})}</div>
    <button type="button" className="row-dots" aria-label="Hide" title="Hide" onClick={()=>{api.settings.set('setup.left','[]');setState('');}}>✕</button></section>;
  if(!open)return <section className="hello-resume"><Tile kind="sun"/><strong>Finish setting up</strong><button type="button" className="primary small" onClick={()=>{sessionStorage.removeItem('adret.setup.away');look(true);}}>Continue</button>
    <button type="button" className="ghost small" onClick={()=>{api.settings.set('setup.state','done');setState('');}}>Dismiss</button></section>;

  const move=async n=>{setError('');setStep(n);if(!only)await api.settings.set('setup.at',String(n));};
  const close=after=>{setLeaving(true);setTimeout(()=>{setLeaving(false);setOnly('');setState('');look().catch(()=>{});after?.();},420);};
  const later=()=>{if(only)return close();sessionStorage.setItem('adret.setup.away','1');setState('away');};
  /** Saves the step, then goes on. Opened from Today for one thing, it goes back there. */
  const next=work=>async e=>{e?.preventDefault?.();setError('');try{await work?.();if(only)close();else await move(step+1);}catch(x){setError(x.message||'That could not be saved.');}};
  const skipped=()=>[!name.trim()&&'name',!lanes.some(l=>l.status==='active')&&'aims',!added&&'task',!phone.s?.devices?.length&&'phone',!classes&&'classes',!smart&&'assistant'].filter(Boolean);
  const finish=async after=>{await api.settings.set('setup.left',JSON.stringify(skipped()));await api.settings.set('setup.state','done');await api.settings.set('setup.at','0');close(after);};
  const visit=(tab,find)=>{sessionStorage.setItem('adret.settings.tab',tab);if(find)sessionStorage.setItem('adret.settings.find',find);later();go('settings');};
  const setTrack=async on=>{setTracking(on);try{if(on)await api.tracker.start();else await api.tracker.stop();await api.settings.set('activity.tracking',on?'1':'0');}catch(x){setError(x.message);}};
  const first=name.trim().split(/\s+/)[0],linked=phone.s?.devices?.at(-1);
  const aims=lanes.filter(l=>l.status!=='completed').slice(0,9),aimed=aims.find(l=>l.id===shown)||aims.findLast(l=>l.status==='active');
  const toggleAim=l=>act(()=>api.workspace.saveLane({...l,status:l.status==='active'?'parked':'active'}));
  const addAim=async()=>{if(!other.trim())return;await act(()=>api.workspace.saveLane({title:other.trim(),kind:'learning',status:'active'}));setOther('');};
  const kind=l=>kindOf(l.title,l.outcome)||'cube';
  const chosen=prefs.mode==='one'?prefs.one:STEPS[1][1],dueShown=shown||due;
  const scene={view:VIEWS.includes(shown)?shown:chosen,aims:aimed?FOR_TASK[kind(aimed)]||'balloon':'desk',task:title.trim()?FOR_TASK[kindOf(title)]||'camp':'camp'}[key]||STEPS[step][1];
  const hour={aims:8+(/^f\d/.test(shown)?+String(shown).slice(1):aim)/45,task:{today:17,tomorrow:6.4,none:22}[dueShown]}[key]||STEPS[step][2];
  const Row=({icon,title:t,sub,children})=><div className="hello-row"><Tile kind={icon}/><span><strong>{t}</strong><small>{sub}</small></span>{children}</div>;
  /** Back, on, and leaving it for later always sit side by side in the same place. */
  const nav=({go:label='Next',onGo,skip,off,quiet})=><footer>
    {only?<button type="button" className="hello-quiet" onClick={later}>Cancel</button>:step>0&&<button type="button" className="hello-quiet" onClick={()=>move(step-1)}>Back</button>}
    <button type={onGo?'button':'submit'} className="hello-go" disabled={off} onClick={onGo}>{only&&label==='Next'?'Done':label}</button>
    {skip&&off&&!only&&<button type="button" className="hello-plain" onClick={()=>move(step+1)}>Skip for now</button>}{quiet}</footer>;
  const views={
    hello:()=><form onSubmit={next(async()=>{await api.settings.set('home.name',name.trim());window.dispatchEvent(new CustomEvent('adret:profile',{detail:name.trim()}));})}>
      <section><h1 tabIndex={-1}>What should we call you?</h1><p>Your tasks, classes, focus and practice, in one calm place.</p>
        <input data-first spellCheck={false} className="hello-big" aria-label="Your name" placeholder="Your name" value={name} maxLength={36} onChange={e=>setName(e.target.value)}/></section>
      {nav({skip:true,off:!name.trim()})}</form>,
    view:()=><><section><h1 tabIndex={-1}>{first?`Pick your view, ${first}`:'Pick your view'}</h1><p>It lives on Today and behind your timer, and follows the time of day.</p>
      <div className="hello-views" role="radiogroup" aria-label="View" onMouseLeave={()=>setPoint(null)}><button type="button" role="radio" aria-checked={prefs.mode==='daily'} onClick={()=>saveScenes({mode:'daily'})}><span className="hello-mix"><Glyph kind="spark" size={22}/></span><small>Fits my day</small></button>
        {VIEWS.map(k=><button type="button" role="radio" key={k} aria-checked={prefs.mode==='one'&&prefs.one===k} onMouseEnter={()=>setPoint(k)} onClick={()=>saveScenes({mode:'one',one:k})}><span><Scenery name={k} now={DUSK} share={.6} shape="card" shade={false}/></span><small>{NAME[k]}</small></button>)}</div>
      <Pick label="Theme" value={mode} items={[['dark','Dark'],['light','Light'],['auto','Match Windows']]} onChange={m=>{setMode(m);chooseMode(m);}}/></section>
      {nav({onGo:next()})}</>,
    aims:()=><><section><h1 tabIndex={-1}>What are you working on?</h1>
      <div className="hello-aims" onMouseLeave={()=>setPoint(null)}>{aims.map(l=><button type="button" key={l.id} aria-pressed={l.status==='active'} onMouseEnter={()=>setPoint(l.id)} onFocus={()=>setPoint(l.id)} onClick={()=>toggleAim(l)}>
        <Tile kind={kind(l)}/><span>{l.title}</span><i aria-hidden="true"/></button>)}
        <form onSubmit={e=>{e.preventDefault();addAim();}}><Tile kind="plus"/><input aria-label="Something else" placeholder="Something else" maxLength={80} value={other} onChange={e=>setOther(e.target.value)}/>{other.trim()&&<button>Add</button>}</form></div>
      <h2>Focus a day</h2><Pick label="Focus a day" value={aim} onPoint={k=>setPoint(k===null?null:'f'+k)} items={[[0,'No goal'],[60,'1h'],[120,'2h'],[180,'3h'],[240,'4h'],[360,'6h']]} onChange={setAim}/></section>
      {nav({onGo:next(async()=>{await addAim();await api.settings.set('home.focusGoal',String(aim));})})}</>,
    task:()=><form onSubmit={next(async()=>{if(title.trim()&&title.trim()!==added){await act(()=>api.tasks.create({title:title.trim(),deadline:due==='none'?null:dayFrom(due==='today'?0:1)}));setAdded(title.trim());}})}>
      <section><h1 tabIndex={-1}>One thing you want done</h1>
        <input data-first spellCheck={false} className="hello-big" aria-label="First task" placeholder="Read chapter 4" value={title} maxLength={200} onChange={e=>setTitle(e.target.value)}/>
        <Pick label="Due" value={due} onPoint={setPoint} items={[['today','Today'],['tomorrow','Tomorrow'],['none','No date']]} onChange={setDue}/></section>
      {nav({go:'Add it',skip:true,off:!title.trim()})}</form>,
    connect:()=><><section><h1 tabIndex={-1}>Bring what you use</h1>
      <div className="hello-rows">
        <Row icon="phone" title="Your phone" sub={linked?linked.name+' is linked':'Tasks, focus and alarms on both'}>{!linked&&<button type="button" onClick={()=>{setPairing(!pairing);if(!phone.s?.running)phone.run('on',()=>api.lanHub.setEnabled(true));}}>{pairing?'Close':'Link'}</button>}</Row>
        {pairing&&!linked&&<div className="hello-code"><PhoneCode code={phone.s?.code}/></div>}
        <Row icon="calendar" title="Timetable" sub={classes?classes+' classes added':'Add classes, or read them from a picture'}>{!classes&&<button type="button" onClick={()=>visit('schedule','Class schedule')}>Add</button>}</Row>
        <Row icon="chart" title="Time in apps" sub="Which app is in front. Stays on this PC"><button type="button" role="switch" aria-checked={tracking} aria-label="Time in apps" className="hello-switch" onClick={()=>setTrack(!tracking)}><i/></button></Row>
        <Row icon="spark" title="Assistant" sub={!ai?'Looking at this PC…':ai.job?stepText(ai.job):ai.error||(smart?'Ready, running on this PC':`Free, runs on this PC. ${ai.found?'':'Installs Ollama and '}${ai.found?'Downloads':'downloads'} ${chat.gb} GB`)}>{ai&&!ai.job&&!smart&&<button type="button" onClick={()=>setup.get(chat.using?[]:[chat.name])}>{ai.found&&chat.using?'Start':'Set it up'}</button>}{ai?.job&&<button type="button" onClick={setup.stop}>Stop</button>}{smart&&!ai.job&&<b className="hello-ok" aria-hidden="true">✓</b>}</Row>
      </div></section>
      {nav({onGo:next()})}</>,
    ready:()=><><section><h1 tabIndex={-1}>{first?`You’re set, ${first}.`:'You’re set.'}</h1><p>{added?<>First up: <b>{added}</b></>:skipped().length?'What you skipped waits on Today.':'Your day is ready.'}</p>
      <p className="hello-key"><kbd>Ctrl</kbd><kbd>K</kbd> finds or adds anything.</p></section>
      {nav({go:'Start 25 minutes',onGo:()=>finish(()=>act(()=>api.focus.start({mode:'focus',title:added||'First focus block',outcome:added||'First focus block',planned_minutes:25,checkin_minutes:0}))),quiet:<button type="button" className="hello-plain" onClick={()=>finish()}>Look around</button>})}</>,
  };
  return createPortal(<div className="hello" role="dialog" aria-modal="true" aria-label="Getting started" data-leaving={leaving||undefined} onKeyDown={e=>{if(e.key==='Escape')later();}}>
    <Backdrop name={scene} hour={hour} share={(step+(shown===null?0:.12))/(STEPS.length-1)}/>
    {!only&&step<STEPS.length-1&&<button type="button" className="hello-quiet hello-later" onClick={later}>Finish later</button>}
    <main ref={box} key={key}>{views[key]()}{error&&<p role="alert">{error}</p>}
      {!only&&<ol aria-label={`Step ${step+1} of ${STEPS.length}`}>{STEPS.map(([k],i)=><li key={k} data-done={i<step||undefined} aria-current={i===step?'step':undefined}/>)}</ol>}</main>
  </div>,document.querySelector('.app')||document.body);
}
const DUSK=new Date(2024,5,1,18,20);
