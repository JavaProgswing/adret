import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {keepSky,onScene,realSky} from '../../lib/scene-prefs.js';
import {Options} from './Options.jsx';
import {Row} from './Rows.jsx';
import {Glyph} from './Art.jsx';
import {clock as timeAt} from '../../lib/shortTime.mjs';

export function useWeather(){
  const [w,set]=useState(realSky);
  useEffect(()=>onScene(()=>set(realSky())),[]);
  return w;
}
const CLOUD='M7 18.500a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17.2 9.6 4.4 4.4 0 0 1 17 18.500z';
const small='translate(24 0) scale(-1 1) translate(1.5 -2.5) scale(.62)';
const LOOKS={
  clear:night=>night?<path d="M19 14.500A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.500z" fill="#c9d4ff"/>:<><circle cx="12" cy="12" r="4.7" fill="#ffc14d"/><path d="M12 2.500v2.600M12 18.900v2.600M2.5 12h2.600M18.9 12h2.600M5.3 5.300l1.8 1.800M16.9 16.900l1.8 1.800M5.3 18.700l1.8-1.800M16.9 7.100l1.8-1.8" stroke="#ffc14d" strokeWidth="1.9" strokeLinecap="round"/></>,
  partly:night=><><g transform={small}>{LOOKS.clear(night)}</g><path d={CLOUD} fill="#aebcd6"/></>,
  clouds:()=><><path d={CLOUD} transform="translate(5.5 -3.5) scale(.8)" fill="#7f8fae"/><path d={CLOUD} fill="#aebcd6"/></>,
  fog:()=><path d="M4 8h13M7 12h13M4 16h12" stroke="#aebcd6" strokeWidth="2.2" strokeLinecap="round"/>,
  rain:()=><><path d={CLOUD} transform="translate(0 -3.5)" fill="#8fa0c0"/><path d="M8.5 17.500l-1 3.300M12.5 17.500l-1 3.300M16.5 17.500l-1 3.3" stroke="#5aa2f5" strokeWidth="1.9" strokeLinecap="round"/></>,
  snow:()=><><path d={CLOUD} transform="translate(0 -3.5)" fill="#aebcd6"/><g fill="#9ccbff"><circle cx="8" cy="18.5" r="1.3"/><circle cx="12" cy="20.5" r="1.3"/><circle cx="16" cy="18.5" r="1.3"/></g></>,
  thunder:()=><><path d={CLOUD} transform="translate(0 -3.5)" fill="#7f8fae"/><path d="m12.8 13-3.6 5.200h2.900l-1 4 4-5.600h-2.900l1.4-3.600z" fill="#ffc14d"/></>,
};
export const SkyIcon=({sky,night=false,size=18})=><svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">{(LOOKS[sky]||LOOKS.clouds)(night)}</svg>;

// By time zone: English (United States) is the language of many computers elsewhere.
const inF=/^(America\/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Indiana|Kentucky|Menominee|North_Dakota)|Pacific\/Honolulu)/.test(Intl.DateTimeFormat().resolvedOptions().timeZone||'');
export const degrees=c=>Math.round(inF?c*1.8+32:c)+'°';
const AIR=[[50,'Good'],[100,'Fair'],[150,'Poor for some'],[200,'Unhealthy'],[300,'Very unhealthy'],[Infinity,'Hazardous']];
const airWord=n=>AIR.find(([to])=>n<=to)[1];
/** The one thing worth knowing about the next hours: rain on the way, or when it stops. */
export function soon(now){
  // Between the two, neither is promised.
  const falls=sky=>['rain','thunder','snow'].includes(sky),raining=falls(now.sky);
  const next=now.hours.slice(1).find(h=>raining?h.rain<40&&!falls(h.sky):h.rain>=50&&falls(h.sky));
  if(!next)return raining?'Lasts the next few hours':'';
  return (raining?'Drier from ':'Rain likely from ')+timeAt(next.at,now.offset);
}
/** Where the weather is for: small buttons that open under the pointer. A city is looked up as you type. */
export function PlacePick({onDone,off}){
  const [city,setCity]=useState(''),[found,setFound]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[shown,setShown]=useState('here'),turn=useRef(0);
  useEffect(()=>{
    const mine=++turn.current;
    if(city.trim().length<3){setFound([]);return;}
    const id=setTimeout(()=>api.weather.find(city).then(r=>{if(mine===turn.current)setFound(r||[]);}).catch(()=>{if(mine===turn.current)setError('No connection');}),350);
    return()=>clearTimeout(id);
  },[city]);
  async function choose(choice){
    setBusy(true);setError('');
    try{const r=await api.weather.set(choice);keepSky(r);if(r.error){setError(r.error);if(choice.mode==='here')setShown('city');}else onDone?.();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  // The last one pointed at stays open, so nothing jumps between two of them. A city being typed keeps its place.
  const opens=key=>({'data-open':shown===key||undefined,onPointerEnter:()=>{if(!city&&!busy)setShown(key);},onFocus:()=>{if(!busy)setShown(key);}});
  return <div className="place-pick">
    <div className="place-bar">
      <button type="button" className="place-here" disabled={busy} {...opens('here')} onClick={()=>choose({mode:'here'})}><Glyph kind="pin"/><span>{busy?'Looking…':'My location'}</span></button>
      <label {...opens('city')}><Glyph kind="search"/><input type="text" aria-label="City" placeholder="Type a city" value={city} disabled={busy} onChange={e=>{setCity(e.target.value);setError('');}}/></label>
      {off&&<button type="button" disabled={busy} {...opens('off')} onClick={()=>choose({mode:'off'})}><Glyph kind="close"/><span>{off}</span></button>}
    </div>
    {found.map(p=><button type="button" className="place-row" key={p.lat+','+p.lon} disabled={busy} onClick={()=>choose({mode:'city',city:p})}><b>{p.name}</b><small>{p.area}</small></button>)}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
/** On the Today picture: the sky now, with the next hours behind it. */
export function WeatherChip(){
  const w=useWeather(),now=w?.now;
  if(!w||w.mode==='off')return null;
  // Without an answer the button stays: it is the way to try again.
  if(!now)return <Options label={<><SkyIcon sky="partly" size={16}/>Weather</>} title="Weather" width={236} className="weather-menu">
    {w.mode&&<p className="weather-soon">{w.error?'No connection to the weather':'No weather yet'} <button type="button" className="link-button" onClick={()=>api.weather.get(true).then(keepSky)}>Try again</button></p>}
    <PlacePick off={w.mode?'Turn off':'No thanks'}/></Options>;
  // The place's own clock, which can be hours away from this one.
  const clock=at=>timeAt(at,now.offset);
  const facts=[['Sunrise',clock(now.rise)],['Sunset',clock(now.set)],now.air!=null&&['Air',airWord(now.air)+', '+Math.round(now.air)],['Humidity',Math.round(now.humidity)+'%'],['Wind',Math.round(now.wind)+' km/h'],['UV',Math.round(now.uv)]].filter(Boolean);
  return <Options label={<><SkyIcon sky={now.sky} night={now.night} size={17}/>{degrees(now.temp)} {now.text}</>} title="Weather" width={316} className="weather-menu">
    <header><SkyIcon sky={now.sky} night={now.night} size={38}/><div><strong>{degrees(now.temp)}</strong><span>{now.text}</span></div>
      <p>{now.place&&<b>{now.place}</b>}Feels {degrees(now.feels)}<br/>{degrees(now.low)} to {degrees(now.high)}</p></header>
    <ol>{now.hours.slice(0,6).map((h,i)=><li key={h.at}><span>{i?clock(h.at):'Now'}</span><SkyIcon sky={h.sky} night={h.at<now.rise||h.at>now.set} size={22}/><b>{degrees(h.temp)}</b><small>{h.rain>=20?h.rain+'%':''}</small></li>)}</ol>
    {soon(now)&&<p className="weather-soon">{soon(now)}</p>}
    <dl>{facts.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <a href="https://open-meteo.com/" onClick={e=>{e.preventDefault();api.ext.open('https://open-meteo.com/');}}>Weather data by Open-Meteo.com</a>
  </Options>;
}
/** Settings, General. */
export function WeatherRow(){
  const w=useWeather(),on=w?.mode==='here'||w?.mode==='city',where=w?.mode==='city'?w.city:'Where this PC is';
  return <Row label="Weather" sub={on?w.error&&!w.now?w.error:[where,w.now&&degrees(w.now.temp)+' '+w.now.text].filter(Boolean).join(' · '):'Off'}>
    <Options label={on?'Change':'Turn on'} title="Weather" width={236} className="weather-menu">{close=><PlacePick onDone={close} off={on?'Turn off':undefined}/>}</Options></Row>;
}
