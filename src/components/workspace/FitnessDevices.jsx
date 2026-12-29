import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {ago,since} from '../../lib/fitness.mjs';
import {listen} from '../../lib/pulse-sensor.js';
import {DOING} from '../../lib/watches.mjs';
import {useTick,useWatchStep} from '../../hooks/useWatchStep.js';
import {ToggleRow} from '../ui/Rows.jsx';
import OlderDays from './OlderDays.jsx';
import WatchFace from './WatchFace.jsx';
import WatchSettings from './WatchSettings.jsx';
import WatchSetup from './WatchSetup.jsx';
import Way from './Way.jsx';

const said=e=>String(e?.message||e).replace(/^.*?Error: /,'');
/** The watch: how it stands and the two things to do with it. What it counted is on the overview. */
function Worn({data,open,onOpen,onRead,news}){
  const {watch,goal}=data,at=useWatchStep('sync'),day=data.days.find(d=>d.date===data.today)||{},{ready,busy,error,battery}=watch||{};useTick(30e3);
  const status=!ready?'Steps, pulse and sleep, straight from what you wear':busy?DOING[at?.step]||'Reading…':error||news||(watch.at?`Read ${ago(watch.at)}`:'Not read yet');
  return <section className="set-card fit-way fit-watch"><WatchFace steps={day.steps||0} goal={goal} busy={busy} off={!ready}/>
    <div><h2>{watch?.name||'Your watch'}</h2><p role={error&&!busy?'alert':'status'}>{status}</p></div>
    {ready&&battery!=null&&<span className="fit-charge" title="Battery of the watch"><i className="fit-battery" data-low={battery<=15||undefined}><i style={{width:battery+'%'}}/></i>{battery}%</span>}
    {ready?<><button type="button" className="ghost small" disabled={busy} onClick={onRead}>{busy?'Reading…':error?'Try again':'Read now'}</button>
      <button type="button" className="ghost small" aria-expanded={open} disabled={busy} onClick={onOpen}>{open?'Close':'Connection'}</button></>
      :<button type="button" className={open?'ghost small':'primary small'} aria-expanded={open} onClick={onOpen}>{open?'Close':'Set up'}</button>}</section>;
}
/** A watch that is connected needs no steps any more, only what may change about it. */
function Linked({watch,onChange,onAgain}){
  return <><header><h2>Connection</h2></header>
    <ToggleRow label="Pause Bluetooth on the phone" sub="Only while the watch is read here. Earphones pause too." checked={watch.pause} onChange={async on=>onChange(await api.fitness.pause(on))}/>
    <div className="block-actions"><button type="button" className="ghost small" onClick={onAgain}>Set up again</button><button type="button" className="ghost small" onClick={async()=>onChange(await api.fitness.forget())}>Remove watch</button></div></>;
}
/** A chest strap, or a watch that shares its pulse. */
function Sensor(){
  const [on,setOn]=useState(null),[bpm,setBpm]=useState(0),[found,setFound]=useState(null),[error,setError]=useState('');
  useEffect(()=>api.fitness.onFound(list=>setFound(f=>f&&list)),[]);
  useEffect(()=>()=>on?.stop(),[on]);
  async function start(){
    setError('');setFound([]);
    try{setOn(await listen({onBeat:setBpm,onEnd:()=>{setOn(null);setBpm(0);}}));}
    catch(e){if(!/cancel/i.test(said(e)))setError(/adapter|turned off/i.test(said(e))?'Bluetooth is off on this PC.':'The sensor did not answer.');}
    finally{setFound(null);}
  }
  return <Way icon="heart" name={on?.name||'Heart rate sensor'} alert={error} status={error||(on?bpm?bpm+' bpm':'Connected':'A chest strap, or a watch that shares its pulse')}
    action={<button type="button" className="ghost small" onClick={()=>on?on.stop():found?api.fitness.pick(''):start()}>{on?'Stop':found?'Cancel':'Connect'}</button>}>
    {found&&<div className="fit-pick">{found.length?found.map(d=><button type="button" className="ghost small" key={d.id} onClick={()=>api.fitness.pick(d.id)}>{d.name}</button>):<span>Looking for sensors nearby</span>}</div>}</Way>;
}
/** Everything days come from, one row each, the watch first. What a row opens is a card of its own below it. */
export default function FitnessDevices({data,onChange,onRead,news,go}){
  const {watch,today}=data,phone=data.from.phone,[open,setOpen]=useState(watch?.ready||phone?'':'watch'),[again,setAgain]=useState(false),[linked,setLinked]=useState(false);
  useEffect(()=>{api.lanHub.status().then(s=>setLinked(!!s?.devices?.length)).catch(()=>{});},[]);
  const show=key=>{setAgain(false);setOpen(open===key?'':key);},setup=route=><WatchSetup key={route} data={data} route={route} linked={linked||!!phone} onChange={onChange} onDone={()=>setOpen('')} go={go}/>;
  return <div className="fit-devices">
    <Worn data={data} open={open==='watch'} onOpen={()=>show('watch')} onRead={onRead} news={news}/>
    {open==='watch'&&<section className="set-card fit-panel">{watch?.ready&&!again?<Linked watch={watch} onChange={onChange} onAgain={()=>setAgain(true)}/>:setup('')}</section>}
    {watch?.ready&&watch.set&&<WatchSettings set={watch.set} onChange={onChange}/>}
    <Way icon="phone" name="Your phone" status={phone?`${since(phone,today)}, sent ${ago(phone.at)}`:linked?'Linked, but sends no days yet':'Passes on what your watch’s app saves'}
      action={!phone&&<button type="button" className="ghost small" aria-expanded={open==='phone'} onClick={()=>show('phone')}>{open==='phone'?'Close':'Set up'}</button>}>{open==='phone'&&setup('phone')}</Way>
    <OlderDays from={data.from.file} today={today} onDone={async()=>onChange(await api.fitness.overview())}/>
    {navigator.bluetooth&&<Sensor/>}</div>;
}
