import React,{useRef} from 'react';
import {Chevron} from './Options.jsx';
import {localDay} from '../workspace/WorkspaceControls.jsx';

const at=day=>new Date(day+'T12:00:00');
export const shiftDay=(day,by)=>{const d=at(day);d.setDate(d.getDate()+by);return localDay(d);};
function label(day,days){
  const today=localDay(),short=(d,year)=>at(d).toLocaleDateString([],{day:'numeric',month:'short',...(year?{year:'numeric'}:{})});
  const old=at(day).getFullYear()!==new Date().getFullYear();
  if(days===1)return day===today?'Today':day===shiftDay(today,-1)?'Yesterday':at(day).toLocaleDateString([],{weekday:'short',day:'numeric',month:'short',...(old?{year:'numeric'}:{})});
  const from=shiftDay(day,1-days),spans=from.slice(0,4)!==day.slice(0,4);
  return short(from,spans)+' to '+short(day,old||spans);
}
/** Steps through saved days. `value` is the last day shown and `days` how many it covers. */
export default function DayStep({value,days=1,first,onChange}){
  const input=useRef(null),today=localDay();
  const go=day=>onChange(day>today?today:day);
  return <div className="day-step" role="group" aria-label="Day shown">
    <button type="button" className="ghost small" aria-label="Earlier" disabled={!!first&&shiftDay(value,-days)<first&&shiftDay(value,1-days)<=first} onClick={()=>go(shiftDay(value,-days))}><Chevron turn={90}/></button>
    <button type="button" className="ghost small day-name" onClick={()=>input.current?.showPicker?.()}>{label(value,days)}
      <input ref={input} type="date" tabIndex={-1} aria-label="Choose a day" min={first||undefined} max={today} value={value} onClick={e=>e.stopPropagation()} onChange={e=>{if(e.target.value)go(e.target.value);}}/></button>
    <button type="button" className="ghost small" aria-label="Later" disabled={value>=today} onClick={()=>go(shiftDay(value,days))}><Chevron turn={-90}/></button>
  </div>;
}
