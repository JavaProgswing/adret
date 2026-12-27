import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {chooseMode} from '../../lib/theme.js';
import {Tile} from '../ui/Art.jsx';
import {SegPick} from './OverlaySettings.jsx';
import PhoneCode,{usePhones} from '../ui/PhoneCode.jsx';

const ALL=[['you','You','sun'],['task','First task','task'],['phone','Your phone','phone'],['tracks','What you are working on','cube'],['classes','Timetable','calendar'],['apps','Time in apps','chart'],['ai','Assistant','spark'],['link','Notes','book']];
// Somebody who only uses this PC is not asked about a phone.
const stepsFor=where=>ALL.filter(([key])=>key!=='phone'||where==='both');

const dayFrom=n=>{const d=new Date();d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};

/** Shown on Today until it is finished or hidden. Main decides who is new (db.prepareSetup). */
export default function FirstSteps({go,lanes=[],act}){
  const [show,setShow]=useState(false),[done,setDone]=useState([]),[open,setOpen]=useState('');
  const [name,setName]=useState(''),[mode,setMode]=useState('dark'),[tracking,setTracking]=useState(true);
  const [classes,setClasses]=useState(0),[models,setModels]=useState(null),[error,setError]=useState('');
  const [where,setWhere]=useState('pc'),[title,setTitle]=useState(''),[due,setDue]=useState('today');
  const phone=usePhones(setError),STEPS=stepsFor(where);
  async function look(){
    const read=key=>api.settings.get(key);
    const [state,steps,own,theme,preset,place,list,track]=await Promise.all([read('setup.state'),read('setup.steps'),read('home.name'),read('ui.theme'),read('ui.themePreset'),read('setup.where'),
      api.schedule.list().catch(()=>[]),api.tracker.status().catch(()=>null)]);
    if(state!=='open')return setShow(false);
    let saved=[];try{saved=JSON.parse(steps||'[]');}catch{/* start over */}
    setDone(saved);setName(own||'');setMode(preset==='system'?'auto':theme==='light'?'light':'dark');
    setClasses(Array.isArray(list)?list.length:0);setTracking(track?.running!==false);
    setWhere(place==='both'?'both':'pc');
    setOpen(stepsFor(place).find(([key])=>!saved.includes(key))?.[0]||'');setShow(true);
  }
  const checkAi=()=>api.ollama.listModels().then(r=>setModels(r?.ok?r.models||[]:[])).catch(()=>setModels([]));
  useEffect(()=>{
    look().catch(()=>{});
    const again=()=>look().catch(()=>{});
    window.addEventListener('apex:setup',again);
    return()=>window.removeEventListener('apex:setup',again);
  },[]);
  useEffect(()=>{if(show&&open==='ai'&&models===null)checkAi();},[show,open]);
  // The phone step opens with its code already there.
  const wantCode=show&&open==='phone'&&phone.s?.running&&!phone.s.code&&!phone.s.devices?.length;
  useEffect(()=>{if(wantCode)phone.run('code',api.lanHub.newCode);},[wantCode]);
  if(!show)return null;

  async function hide(){await api.settings.set('setup.state','done');setShow(false);}
  async function next(key,work){
    setError('');
    try{await work?.();}catch(e){return setError(e.message||'That could not be saved.');}
    const steps=[...new Set([...done,key])];
    await api.settings.set('setup.steps',JSON.stringify(steps));
    const left=STEPS.find(([k])=>!steps.includes(k));
    if(!left)return hide();
    setDone(steps);setOpen(left[0]);
  }
  const track=on=>async()=>{if(on)await api.tracker.start();else await api.tracker.stop();await api.settings.set('activity.tracking',on?'1':'0');};
  const visit=(tab,find='')=>{sessionStorage.setItem('apex.settings.tab',tab);if(find)sessionStorage.setItem('apex.settings.find',find);go('settings');};
  const Next=({id,work,children='Next'})=><button type="button" className="primary small" onClick={()=>next(id,work)}>{children}</button>;
  const body={
    you:()=><form className="setup-line" onSubmit={e=>{e.preventDefault();next('you',async()=>{await api.settings.set('home.name',name.trim());window.dispatchEvent(new CustomEvent('apex:profile',{detail:name.trim()}));});}}>
      <input aria-label="Your name" placeholder="Your name" value={name} maxLength={36} onChange={e=>setName(e.target.value)}/>
      <SegPick label="Theme" value={mode} items={[['dark','Dark'],['light','Light'],['auto','Match Windows']]} onChange={m=>{setMode(m);chooseMode(m);}}/>
      <SegPick label="Where you use Apex" value={where} items={[['pc','This PC'],['both','PC and phone']]} onChange={v=>{setWhere(v);api.settings.set('setup.where',v);}}/>
      <button className="primary small">Next</button></form>,
    task:()=><form className="setup-line" onSubmit={e=>{e.preventDefault();next('task',async()=>{if(title.trim())await act(()=>api.tasks.create({title:title.trim(),deadline:due==='none'?null:dayFrom(due==='today'?0:1)}));});}}>
      <input aria-label="First task" placeholder="Finish the lab report" value={title} maxLength={200} onChange={e=>setTitle(e.target.value)}/>
      <SegPick label="Due" value={due} items={[['today','Today'],['tomorrow','Tomorrow'],['none','No date']]} onChange={setDue}/>
      <button className="primary small">{title.trim()?'Add':'Skip'}</button></form>,
    phone:()=><>{phone.s?.devices?.length?<div className="setup-line"><span>{phone.s.devices.at(-1).name} is linked.</span><Next id="phone"/></div>
      :<><PhoneCode code={phone.s?.code}/><div className="setup-line">{phone.s&&!phone.s.running&&<button type="button" className="ghost small" onClick={()=>phone.run('on',()=>api.lanHub.setEnabled(true))}>Turn on the phone link</button>}<Next id="phone">Later</Next></div></>}</>,
    tracks:()=><><div className="setup-chips">{lanes.filter(l=>l.status!=='completed').map(l=><button type="button" key={l.id} className="ghost small" aria-pressed={l.status==='active'}
      onClick={()=>act(()=>api.workspace.saveLane({...l,status:l.status==='active'?'parked':'active'}))}>{l.title}</button>)}</div>
      <div className="setup-line"><Next id="tracks"/></div></>,
    classes:()=><div className="setup-line">{classes>0?<span>{classes} classes added</span>:<><button type="button" className="ghost small" onClick={()=>go('plan-schedule')}>Add classes</button>
      <button type="button" className="ghost small" onClick={()=>visit('schedule','Class schedule')}>From a picture</button></>}<Next id="classes">{classes>0?'Next':'No classes'}</Next></div>,
    apps:()=><div className="setup-line"><span>Logs which app is in front. Saved on this PC.</span><Next id="apps" work={track(true)}>{tracking?'Keep on':'Turn on'}</Next>
      <button type="button" className="ghost small" onClick={()=>next('apps',track(false))}>{tracking?'Turn off':'Leave off'}</button></div>,
    ai:()=>models===null?<div className="setup-line"><span>Looking for Ollama…</span></div>:models.length?<div className="setup-line"><span>Ollama is ready with {models.length} {models.length===1?'model':'models'}.</span><Next id="ai"/></div>
      :<div className="setup-line"><span>Runs on your PC with Ollama.</span><button type="button" className="ghost small" onClick={()=>api.ext.open('https://ollama.com/download')}>Get Ollama ↗</button>
        <button type="button" className="ghost small" onClick={()=>{setModels(null);checkAi();}}>Check again</button><Next id="ai">Later</Next></div>,
    link:()=><div className="setup-line"><button type="button" className="ghost small" onClick={()=>visit('integrations','Daily notes & reviews')}>Link Obsidian</button><Next id="link">Finish</Next></div>,
  };
  const finished=STEPS.filter(([key])=>done.includes(key)).length;
  return <section className="setup" aria-label="Set up Apex">
    <header><h2>Set up Apex</h2><small>{finished} of {STEPS.length}</small><button type="button" className="ghost small" onClick={hide}>Hide</button></header>
    <progress max={STEPS.length} value={finished} aria-label="Setup progress"/>
    <div className="setup-steps">{STEPS.map(([key,name,tile])=>{const ok=done.includes(key);return <button type="button" key={key} aria-pressed={open===key} aria-label={ok?`${name}, done`:name} title={name}
      onClick={()=>{setError('');setOpen(key);}}><Tile kind={ok?'task':tile} quiet={ok}/></button>;})}</div>
    {body[open]&&<div className="setup-body" key={open}><strong>{STEPS.find(([key])=>key===open)[1]}</strong>{body[open]()}{error&&<p role="alert">{error}</p>}</div>}
  </section>;
}
