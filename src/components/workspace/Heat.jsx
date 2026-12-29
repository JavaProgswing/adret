import React,{useMemo,useRef,useState} from 'react';
import {LEVELS,scale,weeks} from '../../lib/heat.mjs';

const WEEK=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
/** What weak and strong mean. */
export const Legend=({low,high})=><div className="heat-legend" aria-hidden="true"><span>{low}</span>{Array.from({length:LEVELS},(_,i)=><i key={i} data-level={i+1}/>)}<span>{high}</span></div>;

/** Every day of the last months as one square. `value` reads a date, `onAt` hears which day the pointer or the keys are on. */
export function DaysHeat({first,today,value,goal,from,label,onAt,onPick}){
  const {cols,names}=useMemo(()=>weeks(first,today),[first,today]),all=cols.flat().filter(d=>d<=today),box=useRef(null),[at,setAt]=useState(today);
  const {level}=useMemo(()=>scale(all.map(value),goal,from),[cols,value,goal,from]);
  const point=d=>{if(d)setAt(d);onAt(d);};
  function onKey(e){
    const by={ArrowLeft:-7,ArrowRight:7,ArrowUp:-1,ArrowDown:1}[e.key];if(!by)return;
    e.preventDefault();const to=all[all.indexOf(at)+by];if(to){point(to);box.current.querySelector(`[data-date="${to}"]`)?.focus();}
  }
  return <div className="heat heat-days" style={{'--n':cols.length}} ref={box} onKeyDown={onKey} onPointerLeave={()=>onAt(null)} onBlur={()=>onAt(null)}>
    <div className="heat-names" aria-hidden="true">{names.map(m=><span key={m.at} style={{gridColumn:m.at+1}}>{m.name}</span>)}</div>
    <div className="heat-rows" aria-hidden="true">{WEEK.map((w,i)=><span key={w}>{i%2?'':w}</span>)}</div>
    <div className="heat-cells">{cols.map((c,i)=>c.map(d=>d>today?<i key={d} data-later/>:<button key={d} type="button" style={{'--c':i}} data-date={d} data-level={level(value(d))} data-today={d===today||undefined} tabIndex={d===at?0:-1} aria-label={label(d)} onPointerEnter={()=>point(d)} onFocus={()=>point(d)} onClick={()=>onPick(d)}/>))}</div></div>;
}
/** The days a measure has, side by side, for one that is there too seldom to fill weeks. `mark` is a line to reach. */
export function FewDays({days,value,goal,from,base=0,label,onAt,onPick}){
  const {level}=useMemo(()=>scale(days.map(value),goal,from),[days,value,goal,from]),top=Math.max(...days.map(value),goal)*1.04,y=v=>Math.max(4,(v-base)/(top-base)*100)+'%';
  const names=days.map((d,i)=>!i||d.slice(0,7)!==days[i-1].slice(0,7)?new Date(d+'T12:00:00').toLocaleDateString('en-GB',{month:'short'}):'');
  return <div className="heat-few" style={{'--n':days.length}} onPointerLeave={()=>onAt(null)} onBlur={()=>onAt(null)}>
    <div>{goal>0&&<s style={{bottom:y(goal)}}/>}{days.map((d,i)=><button key={d} type="button" style={{'--c':i}} aria-label={label(d)} onPointerEnter={()=>onAt(d)} onFocus={()=>onAt(d)} onClick={()=>onPick(d)}><i data-level={level(value(d))} style={{height:y(value(d))}}/></button>)}</div>
    <div aria-hidden="true">{names.map((n,i)=><span key={i}>{n}</span>)}</div></div>;
}
/** The hours of a day, for as long as not every weekday has enough of them. */
export function DayHours({hours,base=0,label,onAt}){
  const {level}=useMemo(()=>scale(hours),[hours]),top=Math.max(...hours);
  return <div className="heat-day" onPointerLeave={()=>onAt(null)}>
    <div role="img" aria-label={label}>{hours.map((v,h)=><span key={h} style={{'--c':h}} onPointerEnter={()=>onAt({hour:h,value:v})}><i data-level={level(v)} style={{height:v?Math.max(4,(v-base)/(top-base||1)*100)+'%':0}}/></span>)}</div>
    <div className="heat-axis" aria-hidden="true">{[0,6,12,18].map(h=><span key={h}>{String(h).padStart(2,'0')}:00</span>)}</div></div>;
}
/** The hours of a week, seven rows of 24. `cells` is [weekday][hour]. */
export function HoursHeat({cells,label,onAt}){
  const {level}=useMemo(()=>scale(cells.flat()),[cells]);
  return <div className="heat heat-hours" onPointerLeave={()=>onAt(null)}>
    <div className="heat-rows" aria-hidden="true">{WEEK.map(w=><span key={w}>{w}</span>)}</div>
    <div className="heat-cells" role="img" aria-label={label}>{cells.map((row,d)=>row.map((v,h)=><i key={d+'-'+h} style={{'--c':h}} data-level={level(v)} onPointerEnter={()=>onAt({day:d,hour:h,value:v})}/>))}</div>
    <div className="heat-axis" aria-hidden="true">{[0,6,12,18].map(h=><span key={h}>{String(h).padStart(2,'0')}:00</span>)}</div></div>;
}
