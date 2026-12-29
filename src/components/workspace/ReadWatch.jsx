import React from 'react';
import {ago} from '../../lib/fitness.mjs';
import {DOING} from '../../lib/watches.mjs';
import {useTick,useWatchStep} from '../../hooks/useWatchStep.js';
import {Glyph} from '../ui/Art.jsx';

/** Seconds since a moment, counting. */
export function Counting({since}){
  useTick(1000);
  return <>{Math.max(0,Math.round((Date.now()-since)/1000))} s</>;
}
/** How old the watch's days are, as a small button that reads it again and says what is going on and what came of it. */
export default function ReadWatch({watch,news,onRead}){
  const at=useWatchStep('sync');useTick(30e3);
  const {busy,error}=watch,state=busy?'busy':news?'done':error?'bad':'';
  const old=watch.at?ago(watch.at):'Not read yet';
  return <button type="button" className="ghost small fit-read" data-state={state||undefined} disabled={busy} aria-live="polite" title={busy?undefined:'Read watch'} aria-label={state?undefined:'Read watch, '+old} onClick={onRead}>
    <i aria-hidden="true"><Glyph kind={state==='done'?'check':'refresh'} size={15}/></i>
    <span>{busy?DOING[at?.step]||'Reading…':news||(error?'No answer':old)}{busy&&at?.since>0&&<> <Counting since={at.since}/></>}</span></button>;
}
