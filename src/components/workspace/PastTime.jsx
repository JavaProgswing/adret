import React,{useState} from 'react';

const local=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
const AGO=[[0,'Just now'],[30,'30 min ago'],[60,'1 h ago'],[120,'2 h ago']];

/** When untimed work ended. Quick answers first, an exact time for anything else. */
export default function PastTime({value,onChange}){
  const [pick,setPick]=useState(0);
  return <div className="past-time"><span>Ended</span>
    <div className="block-lengths">{AGO.map(([m,label])=><button type="button" className="ghost small" key={m} aria-pressed={pick===m}
      onClick={()=>{setPick(m);onChange(local(new Date(Date.now()-m*60000)));}}>{label}</button>)}</div>
    <input type="datetime-local" required aria-label="Ended at" max={local(new Date())} value={value} onChange={e=>{setPick(null);onChange(e.target.value);}}/>
  </div>;
}
export {local as localTime};
