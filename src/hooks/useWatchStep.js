import {useEffect,useState} from 'react';
import api from '../lib/api.js';

/** The last thing the watch did for one purpose: `connect`, `sync` or `set`. Has `step`, `since` and `took`. */
export function useWatchStep(by){
  const [at,setAt]=useState(null);
  useEffect(()=>api.fitness.onChanged(m=>{if(m?.step&&m.by===by)setAt(m);}),[by]);
  return at;
}
/** Draws again every so often, for a text like "7 min ago". */
export function useTick(ms){
  const [,tick]=useState(0);
  useEffect(()=>{const t=setInterval(()=>tick(n=>n+1),ms);return()=>clearInterval(t);},[ms]);
}
