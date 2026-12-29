import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {ago,whole} from '../../lib/fitness.mjs';
import {listen} from '../../lib/pulse-sensor.js';
import {DOING} from '../../lib/watches.mjs';
import {useTick,useWatchStep} from '../../hooks/useWatchStep.js';
import {Tile} from '../ui/Art.jsx';
import HealthAlerts,{BODY,DAY} from './HealthAlerts.jsx';
import OlderDays from './OlderDays.jsx';
import WatchDevice from './WatchDevice.jsx';
import WatchFace from './WatchFace.jsx';
import WatchSetup from './WatchSetup.jsx';

const said=e=>String(e?.message||e).replace(/^.*?Error: /,'');
/** A chest strap, or a watch that shares its pulse. It goes on while another device is looked at. */
function useSensor(){
  const [on,setOn]=useState(null),[bpm,setBpm]=useState(0),[found,setFound]=useState(null),[error,setError]=useState('');
  useEffect(()=>api.fitness.onFound(list=>setFound(f=>f&&list)),[]);
  useEffect(()=>()=>on?.stop(),[on]);
  async function start(){
    setError('');setFound([]);
    try{setOn(await listen({onBeat:setBpm,onEnd:()=>{setOn(null);setBpm(0);}}));}
    catch(e){if(!/cancel/i.test(said(e)))setError(/adapter|turned off/i.test(said(e))?'Bluetooth is off on this PC.':'The sensor did not answer.');}
    finally{setFound(null);}
  }
  return {on,bpm,found,error,start,stop:()=>on.stop()};
}
function Sensor({sensor:{on,bpm,found,error,start,stop}}){
  return <section className="set-card fit-panel fit-sensor"><div><h2>{on?bpm?bpm+' bpm':on.name||'Connected':'Heart rate sensor'}</h2>
      <p role={error?'alert':undefined}>{error||(on?on.name||'Connected':'A chest strap, or a watch that shares its pulse')}</p></div>
    <button type="button" className={on||found?'ghost':'primary'} onClick={()=>on?stop():found?api.fitness.pick(''):start()}>{on?'Disconnect':found?'Cancel':'Connect'}</button>
    {found&&<div className="fit-pick">{found.length?found.map(d=><button type="button" className="ghost small" key={d.id} onClick={()=>api.fitness.pick(d.id)}>{d.name}</button>):<span>Looking for sensors nearby</span>}</div>}</section>;
}
function Battery({level}){
  return <span className="fit-charge" title="Battery of the watch"><i className="fit-battery" data-low={level<=15||undefined}><i style={{width:level+'%'}}/></i>{level}%</span>;
}
/** Everything days come from, to choose from in one row. Below it is only what belongs to the chosen one. */
export default function FitnessDevices({data,onChange,onRead,news,go}){
  const {watch,today,from,goal}=data,{ready,busy,error,away}=watch||{},phone=from.phone,step=useWatchStep('sync')?.step,sensor=useSensor();
  const [open,setOpen]=useState(ready||!phone?'watch':'phone'),[linked,setLinked]=useState(false);useTick(30e3);
  useEffect(()=>{api.lanHub.status().then(s=>setLinked(!!s?.devices?.length)).catch(()=>{});},[]);
  const steps=data.days.find(d=>d.date===today)?.steps||0,setup=route=><WatchSetup key={route} data={data} route={route} linked={linked||!!phone} onChange={onChange} onDone={()=>setOpen('watch')} go={go}/>;
  const all=[
    {key:'watch',name:watch?.name||'Your watch',icon:<WatchFace small steps={steps} goal={goal} busy={busy} off={!ready}/>,bad:!!error&&!busy,extra:ready&&watch.battery!=null&&<Battery level={watch.battery}/>,
      status:!ready?'Not set up':busy?DOING[step]||'Reading…':error?'Did not answer':news||(away?'Disconnected':watch.at?`Read ${ago(watch.at)}`:'Not read yet')},
    {key:'phone',name:'Your phone',icon:<Tile kind="phone" quiet={!phone}/>,status:phone?`Sent ${ago(phone.at)}`:linked?'Sends no days yet':'Not set up'},
    ...(navigator.bluetooth?[{key:'sensor',name:'Heart rate sensor',icon:<Tile kind="heart" quiet={!sensor.on}/>,status:sensor.on?sensor.bpm?sensor.bpm+' bpm':'Connected':sensor.found?'Looking…':'Not connected'}]:[]),
    {key:'file',name:'Imported days',icon:<Tile kind="calendar" quiet={!from.file}/>,status:from.file?whole(from.file.days)+' days':'None yet'},
  ];
  return <div className="fit-devices">
    <div className="fit-pick-device" role="tablist" aria-label="Devices">{all.map(d=><button key={d.key} type="button" role="tab" className="fit-device" aria-selected={open===d.key} data-bad={d.bad||undefined} onClick={()=>setOpen(d.key)}>
      {d.icon}<span><b>{d.name}</b><small>{d.status}</small></span>{d.extra}</button>)}</div>
    <div className="fit-chosen" key={open} role="tabpanel">
      {open==='watch'&&(ready?<WatchDevice data={data} onChange={onChange} onRead={onRead} setup={setup('pc')}/>:<section className="set-card fit-panel">{setup('')}</section>)}
      {open==='phone'&&<>{!phone&&<section className="set-card fit-panel">{setup('phone')}</section>}
        <HealthAlerts data={data} onChange={onChange} only={ready?DAY:[...DAY,...BODY]}/></>}
      {open==='sensor'&&<Sensor sensor={sensor}/>}
      {open==='file'&&<OlderDays onDone={async()=>onChange(await api.fitness.overview())}/>}
    </div></div>;
}
