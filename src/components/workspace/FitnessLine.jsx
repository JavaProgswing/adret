import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {long,whole} from '../../lib/fitness.mjs';
import {Glyph} from '../ui/Art.jsx';

/** On Today: steps so far, and the way to the page. Not there until something was measured. */
export function FitnessLine({go}){
  const [d,setD]=useState(null);
  useEffect(()=>{const load=()=>api.fitness.day().then(setD).catch(()=>{});load();return api.fitness.onChanged(m=>{if(!m||!('live' in m))load();});},[]);
  const day=d;
  if(!day||!day.steps&&!day.sleep)return null;
  return <button type="button" className="today-fit" onClick={()=>go('fitness')}><Glyph kind="foot" size={15}/>{day.steps>0&&<><b>{whole(day.steps)}</b> steps</>}{day.sleep&&<><b>{long(day.sleep.minutes)}</b> slept</>}</button>;
}
