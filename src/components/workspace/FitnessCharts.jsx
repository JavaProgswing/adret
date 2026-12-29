import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {asleep,clock,dayName,lanes,long,slot,whole} from '../../lib/fitness.mjs';
import {measure,word} from '../../lib/health.mjs';
import {Glyph} from '../ui/Art.jsx';

/** The day's walk as a path up a hill: the flag is the goal, the dot is you. Drawn 780 wide, then stretched sideways only. */
const WAY='M 18 150 C 90 150 112 128 176 132 s 96 22 150 4 74 -52 140 -50 92 22 150 2 78 -46 116 -50';
const FAR='M 0 118 70 74 l 52 34 86 -66 74 58 60 -30 98 52 92 -72 84 60 70 -44 94 58 l 0 82 L 0 180 z';
const HILL='M 0 180 l 0 -34 c 64 -18 116 -26 176 -14 s 96 22 150 4 74 -52 140 -50 92 22 150 2 78 -46 164 -52 L 780 180 z';
const wide=(d,k)=>d.replace(/(-?\d+) (-?\d+)/g,(_,x,y)=>(x*k).toFixed(1)+' '+y);
export function Trail({steps=0,goal}){
  const share=Math.min(1,steps/goal),done=steps>=goal;
  const [[w,h],setSize]=useState([780,188]),[spot,setSpot]=useState(null),k=w/780;
  const box=useRef(null),line=useRef(null);
  useEffect(()=>{const see=new ResizeObserver(([e])=>setSize([Math.round(e.contentRect.width)||780,Math.round(e.contentRect.height)||188]));see.observe(box.current);return()=>see.disconnect();},[]);
  useLayoutEffect(()=>{const p=line.current.getPointAtLength(line.current.getTotalLength()*share);setSpot({x:p.x,y:p.y});},[share,w]);
  return <svg ref={box} className="trail" viewBox={`0 ${180-h} ${w} ${h}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path className="trail-far" d={wide(FAR,k)}/><path className="trail-mid" d={wide(HILL,k)}/>
    {[[64,140],[236,130],[262,136],[398,104],[560,92],[586,96]].map(([x,y])=><path key={x} className="trail-tree" d={`M${x*k} ${y-26}l9 17h-5l7 13h-22l7-13h-5z`}/>)}
    <path className="trail-way" d={wide(WAY,k)}/><path ref={line} className="trail-done" d={wide(WAY,k)} pathLength="1" strokeDasharray={`${share} 1`}/>
    <g className="trail-flag" data-done={done||undefined} transform={`translate(${732*k} 34)`}><path d="M0 0v-26"/><path d="M0-26c8-5 12 4 21-1v13c-9 5-13-4-21 1z"/></g>
    {spot&&<g className="trail-you" transform={`translate(${spot.x} ${spot.y})`}><circle r="12"/><circle r="6"/></g>}
  </svg>;
}

// What the pointer is on is written in the heading, so nothing floats over the chart.
function Chart({title,rest,at,children}){return <><header><h2>{title}</h2><span aria-live="off">{at||rest}</span></header>{children}</>;}

/** Seven days as rings that fill up to the goal. Any day can be opened. */
export function Week({days,goal,date,today,onPick,onEarlier,onLater}){
  return <nav className="fit-week" aria-label="Days">
    <button type="button" className="ghost small" aria-label="Earlier" disabled={!onEarlier} onClick={onEarlier}><Glyph kind="back" size={15}/></button>
    {days.map(d=>{const share=Math.min(1,(d.steps||0)/goal);return <button type="button" key={d.date} className="fit-ring" aria-pressed={d.date===date} data-met={share===1||undefined} data-none={!d.steps||undefined} aria-label={`${dayName(d.date,today)}, ${d.steps?whole(d.steps)+' steps':'nothing measured'}`} onClick={()=>onPick(d.date)}>
      <span>{d.date===today?'Today':new Date(d.date+'T12:00:00').toLocaleDateString([],{weekday:'short'})}</span>
      <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19"/>{share>0&&<circle cx="22" cy="22" r="19" pathLength="1" strokeDasharray={`${share} 1`}/>}<text x="22" y="22.5">{Number(d.date.slice(8))}</text></svg></button>;})}
    <button type="button" className="ghost small" aria-label="Later" disabled={!onLater} onClick={onLater}><Glyph kind="next" size={15}/></button></nav>;
}

/** One measure: the day's value, what is usual, and the two weeks before it. Opens what it means. */
export function Measure({id,icon,name,value,note,old,days,read,date,on,onOpen}){
  const top=Math.max(...days.map(d=>read(d)||0),1);
  return <button type="button" className="fit-measure" data-measure={id} data-old={old||undefined} aria-pressed={on} onClick={onOpen}>
    <span><Glyph kind={icon} size={16}/>{name}</span><b>{value}</b><small>{note}</small>
    <i aria-hidden="true">{days.map(d=><em key={d.date} data-on={d.date===date||undefined} style={{height:read(d)?Math.max(12,read(d)/top*100)+'%':0}}/>)}</i></button>;
}

const inside=(m,spans)=>spans.some(([a,b])=>m>=a&&m<b);
/** The whole day on one line of 24 hours: asleep, in class, at work, on the move, and the pulse and stress through it. */
export function DayLine({day,next,work=[],classes=[],now}){
  const [at,set]=useState(null),zero=+new Date(day.date+'T00:00:00'),mins=t=>Math.min(1440,Math.max(0,(t-zero)/60e3));
  const nights=[day.sleep,next?.sleep].filter(Boolean).map(s=>[mins(s.start),mins(s.end)]).filter(([a,b])=>b>a);
  const moves=(day.workouts||[]).map(w=>[mins(w.at),mins(w.at+w.minutes*60e3),w.name]),hours=day.hours,top=Math.max(...hours||[],1),beats=day.pulse?.length>1?day.pulse:null;
  const low=beats&&Math.min(...beats.map(p=>p[1]))-6,high=beats&&Math.max(...beats.map(p=>p[1]))+6,y=b=>58-(b-low)/(high-low||1)*52;
  // A gap of more than two hours without a reading is a gap in the line too.
  const parts=(beats||[]).reduce((all,p,i)=>{if(!i||p[0]-beats[i-1][0]>120)all.push([]);all.at(-1).push(p);return all;},[]);
  const strain=day.strain?.length>1?day.strain:null;
  const lanes=[nights.length&&['Sleep',nights,'sleep'],classes.length&&['Class',classes,'class'],work.length&&['Work',work,'work'],moves.length&&['Exercise',moves,'move']].filter(Boolean);
  if(!lanes.length&&!hours&&!beats&&!strain)return null;
  const tense=at!==null&&strain?.find(([m])=>at>=m&&at<m+30)?.[1],lesson=classes.find(([a,b])=>at>=a&&at<b)?.[2];
  const beat=at!==null&&beats?.reduce((a,p)=>Math.abs(p[0]+15-at)<Math.abs(a[0]+15-at)?p:a),worked=work.reduce((n,[a,b])=>n+b-a,0);
  const said=at===null?[day.sleep&&long(day.sleep.minutes)+' slept',worked>0&&long(worked)+' of work',beats&&day.hr?.min&&`${day.hr.min} to ${day.hr.max} bpm`]
    :[slot(Math.floor(at/15)*15),inside(at,nights)&&'asleep',lesson,inside(at,work)&&'at work',moves.find(([a,b])=>at>=a&&at<b)?.[2],hours&&whole(hours[Math.min(23,Math.floor(at/60))])+' steps this hour',beat&&Math.abs(beat[0]+15-at)<=45&&beat[1]+' bpm',tense&&`stress ${tense}, ${word(measure('stress'),tense).toLowerCase()}`];
  const text=said.filter(Boolean).join(' · ');
  return <Chart title="Through the day" rest={text} at={text}>
    <div className="fit-day-line" role="img" aria-label={text} onPointerLeave={()=>set(null)} onPointerMove={e=>{const r=e.currentTarget.lastChild.getBoundingClientRect(),m=(e.clientX-r.left)/r.width*1440;set(m>=0&&m<1440?m:null);}}>
      {lanes.map(([name,spans,kind])=><React.Fragment key={kind}><span>{name}</span><div className="fit-day-lane" data-kind={kind}>{spans.map(([a,b],i)=><i key={i} style={{left:a/14.4+'%',width:(b-a)/14.4+'%'}}/>)}</div></React.Fragment>)}
      {hours&&<><span>Steps</span><div className="fit-day-steps">{hours.map((n,h)=><i key={h} data-on={at!==null&&Math.floor(at/60)===h||undefined}><b style={{height:n?Math.max(4,n/top*100)+'%':0}}/></i>)}</div></>}
      {beats&&<><span>Pulse</span><svg className="fit-line" viewBox="0 0 1440 64" preserveAspectRatio="none">{parts.map((p,i)=>p.length===1?<line key={i} className="fit-dot" x1={p[0][0]+15} x2={p[0][0]+15.1} y1={y(p[0][1])} y2={y(p[0][1])}/>:<path key={i} d={'M'+p.map(([m,b])=>m+15+' '+y(b).toFixed(1)).join('L')}/>)}</svg></>}
      {strain&&<><span>Stress</span><div className="fit-day-stress">{strain.map(([m,v])=><i key={m} data-high={v>80||undefined} data-on={at!==null&&at>=m&&at<m+30||undefined} style={{left:m/14.4+'%',height:Math.max(6,v)+'%'}}/>)}</div></>}
      <div className="fit-day-over">{now!==undefined&&<i data-now style={{left:now/14.4+'%'}}/>}{at!==null&&<i style={{left:at/14.4+'%'}}/>}</div>
    </div>
    <div className="fit-axis fit-day-axis" aria-hidden="true"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div></Chart>;
}

const STAGES=[['awake','Awake'],['rem','REM'],['light','Light'],['deep','Deep']];
export function Night({day,before}){
  const {sleep}=day,[on,set]=useState(null),parts=lanes(sleep),pulse=asleep(day,before);
  const high=pulse&&Math.max(...pulse.points.map(p=>p[1]))+3,y=b=>40-(b-pulse.low+3)/(high-pulse.low+3)*36;
  return <Chart title="Sleep" rest={`${clock(sleep.start)} to ${clock(sleep.end)}`} at={on&&`${clock(on.from)} to ${clock(on.to)} · ${STAGES.find(s=>s[0]===on.kind)[1]}`}>
    {parts.length>0&&<div className="fit-night" role="img" aria-label={'Slept '+long(sleep.minutes)} onPointerLeave={()=>set(null)}>
      {STAGES.map(([k],i)=><span key={k} style={{top:i*25+'%'}}/>)}
      {parts.map((p,i)=><i key={i} data-stage={p.kind} data-on={on===p||undefined} onPointerEnter={()=>set(p)} style={{left:p.x*100+'%',width:p.w*100+'%',top:STAGES.findIndex(s=>s[0]===p.kind)*25+'%'}}/>)}</div>}
    {pulse&&<svg className="fit-line fit-night-pulse" viewBox="0 0 1000 44" preserveAspectRatio="none" role="img" aria-label={`Pulse asleep, ${pulse.avg} on average`}><path d={'M'+pulse.points.map(([x,b])=>(x*1000).toFixed(0)+' '+y(b).toFixed(1)).join('L')}/></svg>}
    <dl className="fit-stages"><div><dt>Slept</dt><dd>{long(sleep.minutes)}</dd></div>
      {STAGES.filter(([k])=>sleep[k]>0).reverse().map(([k,name])=><div key={k}><dt data-stage={k}>{name}</dt><dd>{long(sleep[k])}</dd></div>)}
      {pulse&&<><div><dt>Pulse asleep</dt><dd>{pulse.avg} bpm</dd></div><div><dt>Lowest</dt><dd>{pulse.low} bpm</dd></div></>}
      {['hrv','breath'].map(measure).filter(m=>m.read(day)).map(m=><div key={m.key}><dt>{m.name}</dt><dd>{m.say(m.read(day))}</dd></div>)}</dl></Chart>;
}
