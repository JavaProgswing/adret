import React,{useEffect,useMemo,useState} from 'react';
import api from '../../lib/api.js';
import {qr} from '../../lib/qr.mjs';

/** A QR code as one path, dark on white in both themes so any camera reads it. */
export function Qr({text,label}){
  const rows=useMemo(()=>{try{return qr(text);}catch{return null;}},[text]);
  if(!rows)return null;
  const n=rows.length+8,path=rows.flatMap((row,y)=>row.map((on,x)=>on?`M${x+4} ${y+4}h1v1h-1z`:'')).join('');
  return <svg className="qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label} shapeRendering="crispEdges"><path fill="#fff" d={`M0 0h${n}v${n}H0z`}/><path fill="#111" d={path}/></svg>;
}

/** The state of the Wi-Fi link: phones, the current code, and what can be done. */
export function usePhones(onError){
  const [s,setS]=useState(null),[busy,setBusy]=useState('');
  useEffect(()=>{api.lanHub.status().then(setS).catch(()=>{});return api.lanHub.onChange(setS);},[]);
  // A code ends on its own; ask again so it disappears on time.
  useEffect(()=>{
    if(!s?.code)return undefined;
    const t=setTimeout(()=>api.lanHub.status().then(setS).catch(()=>{}),Date.parse(s.code.expiresAt)-Date.now()+500);
    return()=>clearTimeout(t);
  },[s?.code?.expiresAt]);
  async function run(key,work){setBusy(key);try{setS(await work());}catch(e){onError?.(e.message);}finally{setBusy('');}}
  return {s,busy,run};
}

export default function PhoneCode({code}){
  if(!code)return null;
  return <div className="phone-code">{code.link&&<Qr text={code.link} label={`Code ${code.code} for your phone`}/>}
    <div><span>In the phone app, choose With my PC, or Settings, Desktop.</span><strong>{code.code}</strong>
      <small>Works once, until {new Date(code.expiresAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}. {code.server?'Typing it needs both on one network.':'Both need the same Wi-Fi.'}</small></div></div>;
}
