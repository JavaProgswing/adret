import React from 'react';
import {whole} from '../../lib/fitness.mjs';
import {useTick} from '../../hooks/useWatchStep.js';

const ROUND=2*Math.PI*43;
/** The watch as a drawing: the time, and the steps on their way to the goal. Everything on it is also said beside it. */
export default function WatchFace({steps=0,goal=8000,busy=false,off=false,small=false}){
  useTick(20e3);
  const share=Math.min(1,steps/goal);
  return <svg className="watch-face" viewBox="0 0 132 176" data-busy={busy||undefined} data-off={off||undefined} data-small={small||undefined} aria-hidden="true">
    <path className="watch-strap" d="M36 42 41 6q1-6 7-6h36q6 0 7 6l5 36zM36 134l5 36q1 6 7 6h36q6 0 7-6l5-36z"/>
    <rect className="watch-case" x="10" y="28" width="112" height="120" rx="30"/><rect className="watch-case" x="121" y="74" width="6" height="26" rx="3"/>
    <rect className="watch-glass" x="16" y="34" width="100" height="108" rx="25"/>
    <circle className="watch-way" cx="66" cy="88" r="43"/>
    <circle className="watch-done" cx="66" cy="88" r="43" strokeDasharray={busy?`${ROUND*.24} ${ROUND}`:`${ROUND*(off?0:share)} ${ROUND}`}/>
    {!small&&<text className="watch-time" x="66" y={off?95:90}>{new Date().toTimeString().slice(0,5)}</text>}
    {!off&&!small&&<text className="watch-steps" x="66" y="107">{whole(steps)}</text>}
  </svg>;
}
