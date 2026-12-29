// The scenery the user chose and what is known about today, kept on this device
// so the first paint already has the right picture and colours.
import api from './api.js';
import {cleanPrefs} from './scenes.mjs';

export const KEY='adret.scenes';
const DAY='adret.scenes.day',SKY='adret.weather',OLD='adret.scene',EVERY=10*60e3,STALE=3*3600e3;
const read=key=>{try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}};
const changed=()=>window.dispatchEvent(new Event('adret:scene'));

/** The last weather answer, {mode,city,now,error}, without a sky that is hours old. */
export function realSky(){
  const w=read(SKY);
  return w?.now&&Date.now()-w.now.at>STALE?{...w,now:null}:w;
}
export function keepSky(answer){localStorage.setItem(SKY,JSON.stringify(answer||null));changed();return answer;}
export function scenePrefs(){
  let saved=read(KEY);
  if(!saved){let one='';try{one=localStorage.getItem(OLD);}catch{}saved=one?{mode:'one',one}:null;}
  return {...cleanPrefs(saved),day:read(DAY),sky:realSky()?.now||null};
}
export function saveScenes(patch){
  const next=cleanPrefs({...scenePrefs(),...patch});delete next.day;delete next.sky;
  localStorage.setItem(KEY,JSON.stringify(next));changed();return next;
}
/** Calls back when the picture may have changed, in any window. */
export function onScene(look){
  const stored=e=>{if([KEY,DAY,SKY].includes(e.key))look();};
  window.addEventListener('adret:scene',look);window.addEventListener('storage',stored);
  return()=>{window.removeEventListener('adret:scene',look);window.removeEventListener('storage',stored);};
}
/** Keeps what is known about today fresh. The main window runs this. */
export function followDay(){
  let alive=true;
  const load=async()=>{
    const day=await api.scenery?.day?.().catch(()=>null),text=JSON.stringify(day||null);
    if(alive&&day&&text!==localStorage.getItem(DAY)){localStorage.setItem(DAY,text);changed();}
    const sky=await api.weather?.get?.().catch(()=>null);
    if(alive&&sky&&JSON.stringify(sky)!==localStorage.getItem(SKY))keepSky(sky);
  };
  load();const timer=setInterval(load,EVERY);window.addEventListener('adret:tasks-changed',load);
  return()=>{alive=false;clearInterval(timer);window.removeEventListener('adret:tasks-changed',load);};
}
