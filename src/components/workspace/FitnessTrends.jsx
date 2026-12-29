import React,{useCallback,useMemo,useState} from 'react';
import {dayName,gap,long,slot,whole} from '../../lib/fitness.mjs';
import {inReach,month,scale} from '../../lib/heat.mjs';
import {trends} from '../../lib/insights.mjs';
import {measure,word} from '../../lib/health.mjs';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {Spot,Tile} from '../ui/Art.jsx';
import {DayHours,DaysHeat,FewDays,HoursHeat,Legend} from './Heat.jsx';
import History from './FitnessHistory.jsx';

const DAYS=['Mondays','Tuesdays','Wednesdays','Thursdays','Fridays','Saturdays','Sundays'];
const bpm=n=>Math.round(n)+' bpm',round=n=>whole(Math.round(n));
// One measure at a time. `more` are its words for up and down, `hours` its name in the week by the hour, `base` where its bars start.
const VIEWS=[
  {key:'steps',name:'Steps',read:d=>d.steps,say:round,more:['more','fewer'],hours:'steps',per:n=>round(n)+' steps',ask:'How active am I lately, and when do I walk the least?'},
  {key:'sleep',name:'Sleep',read:d=>d.sleep?.minutes,say:long,more:['more','less'],ask:'How have I slept lately?'},
  {key:'pulse',name:'Pulse',read:d=>d.hr?.rest||d.hr?.avg,say:bpm,more:['higher','lower'],base:40,hours:'pulse',per:bpm,ask:'How is my pulse in the mornings, and when is it highest?'},
  {key:'stress',name:'Stress',read:d=>d.stress,say:round,more:['higher','lower'],hours:'stress',per:round,ask:'When am I most stressed, and what goes with it?'},
  {key:'work',name:'Work',read:d=>d.work,say:long,more:['more','less'],hours:'work',per:n=>long(n)+' of work',ask:'How does work go with my sleep and stress?'},
];
/** The value under each thing someone does, or under each part of the day. */
function Bars({title,rows,say}){
  const top=Math.max(...rows.map(r=>r.value)),low=Math.min(...rows.map(r=>r.value))*.6;
  return <section className="set-card fit-card"><header><h2>{title}</h2></header><dl className="fit-bars">{rows.map(r=><div key={r.name}><dt>{r.name}</dt><dd><i style={{width:Math.max(4,(r.value-low)/(top-low||1)*100)+'%'}}/><b>{say(r.value)}</b></dd></div>)}</dl></section>;
}
const SAY={stress:round,steps:n=>whole(Math.round(n/100)*100),sleep:long,work:long,rest:bpm},NAME={stress:'Stress',steps:'Steps',sleep:'Sleep',work:'Work',rest:'Resting pulse'},ICON={stress:'wind',steps:'foot',sleep:'moon',work:'laptop',rest:'heart'};
const EFFECT={class:'book',work:'laptop',steps:'foot',short:'moon',weekend:'calendar',morning:'sun',afternoon:'sun',evening:'moon',late:'moon'};
/** What holds up about one measure, the surest first. */
function findings(key,p,slow){
  const name={steps:'Steps',sleep:'Sleep',pulse:'Resting pulse',stress:'Stress'}[key];
  return [...slow.filter(t=>name&&t.value.startsWith(name)).map(t=>({icon:t.icon,value:t.value,text:t.text})),
    ...(p?.[key]?.effects||[]).map(e=>({icon:EFFECT[e.key]||'heart',value:`${e.name}: ${Math.abs(e.value)}${key==='pulse'?' bpm':''} ${e.value>0?'higher':'lower'}`,text:`Than the same hours without, over ${e.days} days`}))].slice(0,4);
}
/** What goes with what, from one measure to another. */
const pairs=p=>(p?.together||[]).map(t=>({icon:ICON[t.b],value:`${NAME[t.b]} ${SAY[t.b](t.high)} ${/^the days/.test(t.more)?'on ':''}${t.more}`,text:`${SAY[t.b](t.low)} ${/^the ones/.test(t.less)?'on ':''}${t.less}, over ${t.days} days`}));
const Finds=({all})=>all.length>0&&<ul className="fit-finds">{all.map(f=><li key={f.value}><Tile kind={f.icon}/><div><b>{f.value}</b><span>{f.text}</span></div></li>)}</ul>;
/** Months of days, the usual week and what goes with it, for one measure at a time. */
export default function Trends({data,patterns:p,date,focus,onFocus,onOpen,onAsk}){
  const {today,goal,work}=data,[key,setKey]=useState('steps'),[at,setAt]=useState(null),[hour,setHour]=useState(null);
  const every=useMemo(()=>{
    const all=new Map([...data.days,...data.past].map(d=>[d.date,{...d,work:work[d.date]}])),first=[...all.keys()].at(-1)||today;
    for(const on of Object.keys(work))if(on>=first&&!all.has(on))all.set(on,{date:on,work:work[on]});
    return all;
  },[data]);
  const list=useMemo(()=>[...every.values()],[every]),views=VIEWS.filter(v=>list.filter(d=>v.read(d)>0).length>1),both=key==='all'&&views.length>1,v=views.find(x=>x.key===key)||views[0];
  const read=useCallback(d=>v&&every.get(d)&&v.read(every.get(d))||0,[every,v]),slow=useMemo(()=>trends(list,today),[list,today]);
  const have=useMemo(()=>v?list.filter(d=>v.read(d)>0).map(d=>d.date).sort():[],[list,v]);
  if(!v)return <Spot name="camp" title="Trends need a few days"/>;
  const pick=k=>{setKey(k);setAt(null);setHour(null);};
  const head=<div className="fit-trends-head"><SegmentedTabs inPlace label="Measure" items={[...views.map(x=>({key:x.key,label:x.name})),...(views.length>1?[{key:'all',label:'Compare'}]:[])]} value={both?'all':v.key} onChange={pick}/>
    {!both&&<button type="button" className="ghost small" onClick={()=>onAsk(v.ask)}>Ask about it</button>}</div>;
  if(both)return <div className="fit-trends">{head}<div className="fit-chosen"><History data={data} date={date} focus={focus} onPick={onOpen} onFocus={k=>{const to=k==='rest'?'pulse':k;if(views.some(x=>x.key===to))pick(to);else onFocus(k);}}/><Finds all={pairs(p)}/></div></div>;
  const mark=v.key==='steps'?goal:v.key==='sleep'?420:0,near=inReach(have.map(read),mark),from=v.key==='sleep'?300:0;
  const first=have[0],few=have.length<40&&have.length<(gap(first,today)+1)*.3,shown=few?have.slice(-40):[],m=few?null:month(list,v.read,today,mark),{low,high}=scale(have.map(read),near,from);
  const odd=at&&['pulse','stress'].includes(v.key)&&p?.odd.find(o=>o.date===at)?.say,unit=v.key==='sleep'?'a night':v.key==='pulse'||v.key==='stress'?'on average':'a day';
  const words=d=>[dayName(d,today),read(d)?v.say(read(d))+(v.key==='steps'?' steps':''):'nothing measured',v.key==='stress'&&read(d)&&word(measure('stress'),read(d)).toLowerCase()].filter(Boolean).join(' · ');
  const change=m?.before?m.avg-m.before:0,same=m?.before&&Math.abs(change)/m.before<.03,cells=v.hours&&p?.week?.[v.hours],day=v.hours&&p?.week?.day?.[v.hours],parts=p?.usual.weekdays.parts||[];
  // A week with empty weekdays says less than one usual day out of all of them.
  const full=cells&&cells.flat().filter(Boolean).length>=20&&(v.key==='work'||cells.every(r=>r.filter(Boolean).length>=6)),some=!full&&day?.filter(Boolean).length>=6;
  const bars=['pulse','stress'].includes(v.key)?(p?.moments||[]).filter(x=>x[v.key]).map(x=>({name:x.name,value:x[v.key]})):v.key==='steps'?parts.filter(x=>x.steps>=50).map(x=>({name:x.name,value:x.steps})):[];
  const said=['pulse','stress'].includes(v.key)&&parts.filter(x=>['morning','afternoon','evening'].includes(x.key)&&x[v.key]).map(x=>`${x.name} ${x[v.key]}`).join(' · ');
  const best=few&&shown.reduce((a,d)=>read(d)>read(a)?d:a),facts=few?[mark>0&&[v.key==='steps'?'Goal reached':'7 hours or more',`${shown.filter(d=>read(d)>=mark).length} of ${shown.length}`],[v.key==='sleep'?'Longest':'Highest',`${v.say(read(best))}, ${dayName(best,today)}`],['Last',dayName(have.at(-1),today)]]
    :m?[m.before>0&&['Month before',same?'About the same':`${v.say(Math.abs(change))} ${v.more[change>0?0:1]} now`],mark>0?[v.key==='steps'?'Goal reached':'7 hours or more',`${m.met} of ${m.days} days`]:['Highest',`${v.say(m.peak.value)}, ${dayName(m.peak.date,today)}`],m.weekday&&[v.key==='sleep'?'Longest on':'Most on',`${DAYS[m.weekday.day]}, ${v.say(m.weekday.value)}`]]:[];
  const title=at?words(at):few?`${v.say(shown.reduce((n,d)=>n+read(d),0)/shown.length)} ${unit}`:m?`${v.say(m.avg)} ${unit}`:v.name,over=few?`${shown.length} ${v.key==='sleep'?'nights':'days'} since ${dayName(shown[0],today)}`:m&&'last 30 days';
  const spot=hour&&`${full?DAYS[hour.day]+' ':''}${slot(hour.hour*60)} · ${hour.value?v.per(hour.value):'nothing'}`,by={cells,hours:day,base:v.base,label:`${v.name} by ${full?'weekday and ':''}hour`,onAt:setHour};
  return <div className="fit-trends" data-measure={v.key}>{head}
    <section className="set-card fit-card"><header><h2 aria-live="off" key={v.key}>{title}{!at&&over&&<small>{over}</small>}{odd&&<small>{odd}</small>}</h2>{!few&&<Legend low={v.say(low)} high={v.say(high)+(near?'+':'')}/>}</header>
      <div className="fit-months">{few?<FewDays days={shown} value={read} goal={mark} from={from} base={v.base} label={words} onAt={setAt} onPick={onOpen}/>
        :<DaysHeat first={first} today={today} value={read} goal={near} from={from} label={words} onAt={setAt} onPick={onOpen}/>}
      <dl className="fit-facts" key={v.key}>{facts.filter(Boolean).map(([name,text])=><div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl></div></section>
    {(full||some)&&<div className={bars.length>1?'fit-week-pair':''}>
      <section className="set-card fit-card"><header><h2>{spot||(full?'Your usual week':'Your usual day')}</h2>{said&&!hour&&<span>{said}</span>}</header>
        {full?<HoursHeat {...by}/>:<DayHours {...by}/>}</section>
      {bars.length>1&&<Bars title={v.key==='steps'?'By time of day':'By what you do'} rows={bars} say={v.say}/>}</div>}
    <Finds key={v.key} all={findings(v.key,p,slow)}/></div>;
}
