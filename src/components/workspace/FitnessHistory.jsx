import React,{useMemo,useRef,useState} from 'react';
import {dayName,long,whole} from '../../lib/fitness.mjs';
import {columnName,columns,ranges,value} from '../../lib/insights.mjs';
import {measure} from '../../lib/health.mjs';
import {SegmentedTabs} from '../ui/ProductUI.jsx';

const bpm=n=>Math.round(n)+' bpm';
/**
 * Every measure on its own line over the same days, so a short night, a tense day and little movement show up below
 * one another. What the pointer is on is written at the line's name. A click opens that day above.
 */
export default function History({data,date,focus,onFocus,onPick}){
  const {today,goal,days,past=[]}=data,[range,setRange]=useState('30'),[at,setAt]=useState(null),plot=useRef(null);
  const all=useMemo(()=>[...days,...past],[days,past]),first=all.at(-1)?.date,tabs=ranges(first,today);
  const cols=useMemo(()=>columns(all,today,range),[all,today,range]);
  const lanes=useMemo(()=>{
    const worked=d=>data.work[d.date]||0,read=key=>measure(key).read;
    const bars=(key,name,get,say,mark)=>({key,name,say,mark,all:cols.map(c=>value(c,get))});
    return [
      bars('steps','Steps',read('steps'),whole,goal),bars('sleep','Sleep',read('sleep'),long,420),
      {key:'pulse',name:'Pulse',say:bpm,low:cols.map(c=>value(c,d=>d.hr?.min)),high:cols.map(c=>value(c,d=>d.hr?.max)),all:cols.map(c=>value(c,d=>d.hr?.rest||d.hr?.avg))},
      bars('stress','Stress',read('stress'),whole),{...bars('spo2','Oxygen',read('spo2'),n=>Math.round(n)+'%'),from:85,to:100},
      bars('hrv','Variability',read('hrv'),measure('hrv').say),bars('work','Work',worked,long),
    ].filter(l=>l.all.filter(Boolean).length>=Math.min(5,cols.length));
  },[cols,data.work,goal]);
  const n=cols.length,on=at===null?null:cols[at],single=n&&cols[0].date===cols[0].to,mean=v=>{const have=v.filter(Boolean);return have.length?have.reduce((a,b)=>a+b,0)/have.length:0;};
  const spot=e=>{const r=plot.current.getBoundingClientRect(),i=Math.floor((e.clientX-r.left)/r.width*n);return i>=0&&i<n?i:null;};
  const open=i=>{const c=cols[i],d=c?.days.filter(d=>d.steps||d.sleep||d.hr).at(-1);if(d)onPick(d.date);};
  const chosen=cols.findIndex(c=>date>=c.date&&date<=c.to);
  function onKey(e){
    const step={ArrowLeft:-1,ArrowRight:1,Home:-n,End:n}[e.key];
    if(step){e.preventDefault();setAt(Math.min(n-1,Math.max(0,(at??(chosen<0?n-1:chosen))+step)));}
    if((e.key==='Enter'||e.key===' ')&&at!==null){e.preventDefault();open(at);}
  }
  const label=on&&`${columnName(on,today)}, ${lanes.map(l=>l.all[at]?`${l.name} ${l.say(l.all[at])}`:'').filter(Boolean).join(', ')}`;
  return <section className="set-card fit-card fit-history"><header><h2>{on?columnName(on,today):tabs.length>1?'Over time':'Last 30 days'}</h2>
    {tabs.length>1&&<SegmentedTabs label="How far back" items={tabs} value={range} onChange={r=>{setRange(r);setAt(null);}}/>}</header>
    <div className="fit-lanes">
      {lanes.map(l=>{
        const top=l.to||Math.max(...(l.high||l.all),l.mark||0,1)*1.06,low=l.from||(l.low?Math.min(...l.low.filter(Boolean),...l.all.filter(Boolean))*.9:0),y=v=>Math.max(0,(v-low)/(top-low)*100),now=on?l.all[at]:mean(l.all);
        const about=l.key==='pulse'&&all.some(d=>d.hr?.rest)?'rest':l.key,words=<><span>{l.name}</span><b>{now?l.say(now):'–'}</b></>;
        return <React.Fragment key={l.key}>
          {l.key==='work'?<div className="fit-lane-name">{words}</div>:<button type="button" className="fit-lane-name" aria-pressed={focus===about} onClick={()=>onFocus(about)}>{words}</button>}
          <div className="fit-lane" data-lane={l.key} style={{gridTemplateColumns:`repeat(${n},1fr)`}}>
            {l.mark>0&&<s style={{bottom:y(l.mark)+'%'}}/>}
            {l.all.map((v,i)=><i key={i} data-on={i===at||undefined} data-met={l.mark&&v>=l.mark||undefined}>
              {l.low&&l.high[i]>0&&<u style={{bottom:y(l.low[i]||l.high[i])+'%',height:Math.max(3,y(l.high[i])-y(l.low[i]||l.high[i]))+'%'}}/>}
              {v>0&&(l.low||l.from?<em style={{bottom:y(v)+'%'}}/>:<b style={{height:Math.max(3,y(v))+'%'}}/>)}</i>)}
          </div></React.Fragment>;})}
      <div className="fit-lanes-over" ref={plot} style={{gridTemplateColumns:`repeat(${n},1fr)`}} role="slider" tabIndex={0} aria-label="Days" aria-valuemin={0} aria-valuemax={n-1} aria-valuenow={at??Math.max(0,chosen)} aria-valuetext={label||'Arrow keys go through the days'}
        onPointerMove={e=>setAt(spot(e))} onPointerLeave={()=>setAt(null)} onBlur={()=>setAt(null)} onKeyDown={onKey} onClick={e=>{const i=spot(e);if(i!==null)open(i);}}>
        {range==='30'&&cols.map((c,i)=>[0,6].includes(new Date(c.date+'T12:00:00').getDay())&&<i key={c.date} data-weekend style={{gridColumn:i+1}}/>)}
        {chosen>=0&&<i data-chosen style={{gridColumn:chosen+1}}/>}{at!==null&&<i data-at style={{gridColumn:at+1}}/>}</div>
      <div className="fit-axis" aria-hidden="true"><span>{n&&(single?dayName(cols[0].date,today):columnName(cols[0],today))}</span><span>{n&&(single?dayName(cols.at(-1).date,today):columnName(cols.at(-1),today))}</span></div>
    </div></section>;
}
