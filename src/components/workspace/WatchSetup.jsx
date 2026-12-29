import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {openSettings} from '../../lib/modules.mjs';
import {BRANDS,brandOf,cleanKey,readsHere} from '../../lib/watches.mjs';
import {Glyph} from '../ui/Art.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {Counting} from './ReadWatch.jsx';

const said=e=>String(e?.message||e).replace(/^.*?Error: /,'');
const GUIDE='https://gadgetbridge.org/basics/pairing/huami-xiaomi-server/',USB='https://developer.android.com/studio/debug/dev-options';

/** What is left to do, in order. A step is `done`, `now` (being worked on), `bad` (with why), or still open. */
function Steps({items}){
  return <ol className="fit-steps">{items.map((s,i)=><li key={i} data-state={s.state||undefined} aria-current={s.state==='now'?'step':undefined}>
    <i aria-hidden="true">{s.state==='done'?<Glyph kind="check" size={15}/>:s.state==='now'?null:i+1}</i>
    <div>{s.body}{s.state==='bad'&&<p role="alert">{s.why}</p>}</div>{s.time&&<small aria-hidden="true">{s.time}</small>}</li>)}</ol>;
}
/** Through the watch's own app and Health Connect. Works for every brand that writes there. */
function PhoneRoute({brand,linked,sends,go}){
  const {app,where}=BRANDS.find(b=>b.key===brand),done=sends?'done':'';
  return <Steps items={[
    {state:linked||sends?'done':'',body:linked||sends?'Phone linked':<button type="button" className="ghost small" onClick={()=>openSettings(go,'mobile')}>Link your phone</button>},
    {state:done,body:<>In {app}{where?<>, open <b>{where}</b> and</>:','} turn on <b>Health Connect</b></>},
    {state:done,body:<>In Adret on the phone, open <b>Fitness</b> and tap <b>Connect</b></>},
  ]}/>;
}
/** Straight from the watch to this PC. Its key is read from the phone, or pasted. */
function PcRoute({watch,near,looking,look,onChange,onDone}){
  const [pick,setPick]=useState(watch?.address||''),[paste,setPaste]=useState(false),[key,setKey]=useState(''),[at,setAt]=useState(''),[why,setWhy]=useState(''),[pause,setPause]=useState(watch?.pause!==false),[clock,setClock]=useState({});
  const known=[...(watch&&!near.some(d=>d.address===watch.address)?[watch]:[]),...near],chosen=pick||(known.length===1?known[0].address:'');
  const busy=!!at&&!why,clean=cleanKey(key),saved=!paste&&!!watch?.ready&&chosen===watch.address;
  useEffect(()=>api.fitness.onChanged(m=>{if(m?.step&&m.by==='connect'){setAt(m.step);setClock(m);}}),[]);
  async function connect(e){
    e.preventDefault();setWhy('');setClock({});setAt(paste||saved?'watch':'phone');
    try{onChange(await api.fitness.connect({address:chosen,name:known.find(d=>d.address===chosen)?.name,key:paste?clean:'',pause}));onDone();}
    catch(x){setWhy(said(x));onChange(await api.fitness.overview());}
  }
  const reading=at==='phone'||at==='key',trying=at==='watch'||at==='ask'||at==='hand',keyState=reading?why?'bad':'now':at||saved||paste&&clean.length===32?'done':'';
  // The step at work counts, a finished one shows its time, and before that how long it took the last time.
  const seconds=ms=>Math.max(1,Math.round(ms/1000))+' s';
  const time=(part,working)=>working&&!why&&clock.since?<Counting since={clock.since}/>:clock.took?.[part]?seconds(clock.took[part]):!at&&watch?.took?.[part]?seconds(watch.took[part])+' last time':'';
  return <form onSubmit={connect}>
    <Steps items={[
      {state:chosen?'done':looking?'now':'',body:<div className="fit-pick" role="radiogroup" aria-label="Watch">
        {known.map(d=><label key={d.address}><input type="radio" name="watch" checked={chosen===d.address} onChange={()=>setPick(d.address)}/><span>{d.name}</span></label>)}
        {!known.length&&<span>{looking?'Looking for your watch':'Not found. If the phone is using it, turn Bluetooth off there.'}</span>}
        {!looking&&<button type="button" className="link-button" onClick={look}>Look again</button>}</div>},
      {state:keyState,why,time:time('key',reading),body:paste
        ?<label className="fit-key"><span>Paste the watch’s key. <button type="button" className="link-button" onClick={()=>api.ext.open(GUIDE)}>Where to find it</button></span>
          <input type="password" autoFocus autoComplete="off" spellCheck="false" value={key} placeholder="32 letters and numbers" onChange={e=>{setKey(e.target.value);setAt('');setWhy('');}}/>
          {clean.length>0&&clean.length<32&&<small>{clean.length} of 32</small>}</label>
        :saved&&!reading?'Its key is saved':at==='key'&&!why?'Reading the watch’s key from Mi Fitness':at&&!reading?'Key found'
          :<>Plug in the phone that has Mi Fitness, with <button type="button" className="link-button" onClick={()=>api.ext.open(USB)}>USB debugging</button> on. The watch’s key is read there.</>},
      {state:trying?why?'bad':'now':at==='read'||at==='done'?'done':'',why,time:time('watch',trying),body:<>{at==='ask'&&!why?<b>Turn Bluetooth off on the phone. It is asking you now.</b>:at==='hand'&&!why?<b>Turn Bluetooth off on your phone for a moment.</b>:'The watch answers this PC'}
        <label className="fit-pause"><input type="checkbox" checked={pause} disabled={busy} onChange={e=>setPause(e.target.checked)}/><span>Pause Bluetooth on the phone meanwhile, earphones included</span></label></>},
      {state:at==='read'?'now':at==='done'?'done':'',time:time('read',at==='read'),body:'Its days are read'},
    ]}/>
    <div className="block-actions"><button className="primary" disabled={busy||!chosen||paste&&clean.length!==32}>{busy?'Connecting…':'Connect'}</button>
      <button type="button" className="ghost" disabled={busy} onClick={()=>{setPaste(!paste);setKey('');setAt('');setWhy('');}}>{paste?'Read it from the phone':'Paste the key instead'}</button>
      {watch&&<button type="button" className="ghost" disabled={busy} onClick={async()=>{onChange(await api.fitness.forget());setPick('');setAt('');setWhy('');}}>Remove</button>}</div>
  </form>;
}
/** Which watch it is decides the way. One that is near is recognised by its name. `route` is where to start, when that is known. */
export default function WatchSetup({data,route:first,linked,onChange,onDone,go}){
  const {watch,windows}=data,sends=!!data.from.phone;
  const [devices,setDevices]=useState([]),[looking,setLooking]=useState(false),[brand,setBrand]=useState(''),[route,setRoute]=useState(first);
  // Bluetooth may be off here. Every way through the phone still works then.
  async function look(){setLooking(true);try{setDevices(await api.fitness.devices(true)||[]);}catch{setDevices([]);}finally{setLooking(false);}}
  // What Windows knows already is there at once. Listening for others takes ten seconds, so only when there is no watch yet.
  async function known(){
    const all=await api.fitness.devices(false).catch(()=>[])||[];setDevices(all);
    if(!watch&&!all.some(d=>brandOf(d.name)))look();
  }
  useEffect(()=>{if(windows)known();},[]);
  const seen=devices.find(d=>brandOf(d.name)),kind=brand||(watch?'xiaomi':brandOf(seen?.name)),near=devices.filter(d=>brandOf(d.name)==='xiaomi');
  const way=windows&&kind==='xiaomi'?route||(watch||near.some(d=>readsHere(d.name))?'pc':'phone'):'phone';
  return <>
    <header><h2>{kind?'What you wear':looking?'Looking nearby…':'What do you wear?'}</h2></header>
    <div className="fit-pick fit-brands" role="radiogroup" aria-label="Brand">{BRANDS.map(b=><label key={b.key}><input type="radio" name="brand" checked={kind===b.key} onChange={()=>setBrand(b.key)}/><span>{b.name}</span></label>)}</div>
    {kind==='xiaomi'&&windows&&<SegmentedTabs label="How" value={way} onChange={setRoute} items={[{key:'phone',label:'Through the phone'},{key:'pc',label:'Straight to this PC'}]}/>}
    {kind&&(way==='pc'?<PcRoute watch={watch} near={near} looking={looking} look={look} onChange={onChange} onDone={onDone}/>:<PhoneRoute key={kind} brand={kind} linked={linked} sends={sends} go={go}/>)}
  </>;
}
