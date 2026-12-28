import React,{useEffect,useRef,useState} from 'react';
import FlashSums from './FlashSums.jsx';
import CourseQuiz from './CourseQuiz.jsx';
import {until,useCourses} from './Courses.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {SECONDS,BASE_NAMES,sprintQuestion,baseQuestion,encodingQuestion,sameAnswer} from '../../lib/drills.mjs';

const KEY='adret.drills',KEPT=12;
const read=(key=KEY)=>{try{return JSON.parse(localStorage.getItem(key))||{};}catch{return {};}};
const save=value=>{try{localStorage.setItem(KEY,JSON.stringify(value));}catch{/* storage full */}};
// `art` is what the card shows instead of an icon.
const GAMES=[
  {key:'flash',label:'Flash sums',art:'+37',hue:212},
  {key:'sprint',label:'Quick maths',art:'7×8',hue:36,prompt:'How many sums in a minute?',levels:['Easy','Medium','Hard'],make:sprintQuestion},
  {key:'bases',label:'Binary',art:'1011',hue:155,prompt:'Convert as many as you can',levels:['4 bits','8 bits','With hex'],make:baseQuestion},
  {key:'encoding',label:'Encoding',art:'%2F',hue:262,prompt:'Characters, bytes and codes',levels:['ASCII and UTF-8','Hex and signed','Base64, XOR, URL'],make:encodingQuestion},
  {key:'course',label:'My courses',art:'A B C',hue:340},
];
const topOf=(all,id)=>Math.max(0,...[1,2,3].map(l=>all[id+':'+l]||0));

export default function Drills(){
  const [game,setGame]=useState(''),[scores,setScores]=useState(read),[busy,setBusy]=useState(false);
  const courses=useCourses(),current=GAMES.find(g=>g.key===game);
  /** Keeps the score and the best one; answers whether this is a new best. */
  function finish(id,score){
    const now=read(),record=score>(now[id]||0),past={...now.past,[id]:[...(now.past?.[id]||[]),score].slice(-KEPT)};
    const next={...now,past,...(record&&{[id]:score})};
    save(next);setScores(next);
    return record;
  }
  function about(g){
    if(g.key==='course'){
      const next=(courses||[]).map(c=>c.next&&{...c.next,name:c.name}).filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date))[0];
      return next?next.name+' '+until(next.date):courses?.length?courses.length+(courses.length===1?' course':' courses'):'From your syllabus';
    }
    const best=g.key==='flash'?Number(localStorage.getItem('adret.flash.best'))||0:topOf(scores,g.key);
    return best>0?'Best '+best:'New';
  }
  if(!current)return <div className="drill-cards">{GAMES.map(g=><button type="button" key={g.key} style={{'--h':g.hue}} onClick={()=>setGame(g.key)}>
    <i aria-hidden="true">{g.art}</i><span><strong>{g.label}</strong><small>{about(g)}</small></span></button>)}</div>;
  return <section className="drills" style={{'--h':current.hue}} aria-label={current.label}>
    <header data-busy={busy||undefined}><button type="button" className="ghost small" onClick={()=>{setGame('');setBusy(false);}}>← Drills</button><h2>{current.label}</h2></header>
    {game==='flash'?<FlashSums onBusy={setBusy}/>:game==='course'?<CourseQuiz onBusy={setBusy}/>:<Timed key={game} id={game} game={current} scores={scores} finish={finish} onBusy={setBusy}/>}
  </section>;
}

/** The last rounds as bars, the newest on the right. */
function Past({rows}){
  if(!rows||rows.length<2)return null;
  const most=Math.max(1,...rows);
  return <div className="drill-past" role="img" aria-label={'Last rounds: '+rows.join(', ')}>{rows.map((n,i)=><i key={i} title={String(n)} style={{height:Math.max(6,100*n/most)+'%'}}/>)}</div>;
}

/** A minute of typed answers. A right answer moves on by itself, a skipped one comes back later. */
function Timed({id,game,scores,finish,onBusy}){
  const [phase,setPhase]=useState('ready'),[level,setLevel]=useState(()=>scores.level?.[id]||1),[q,setQ]=useState(null),[value,setValue]=useState(''),[score,setScore]=useState(0),[missed,setMissed]=useState([]),[record,setRecord]=useState(false),[shake,setShake]=useState(0);
  const input=useRef(null),points=useRef(0),asked=useRef(0),later=useRef([]),key=id+':'+level;
  useEffect(()=>{onBusy(phase==='run');if(phase==='run')input.current?.focus();},[phase,q]);
  useEffect(()=>{
    if(phase!=='run')return;
    const end=setTimeout(()=>{setRecord(finish(key,points.current));setPhase('over');},SECONDS*1000);
    return()=>clearTimeout(end);
  },[phase]);
  function pick(l){const now=read();save({...now,level:{...now.level,[id]:l}});setLevel(l);}
  function start(){points.current=0;asked.current=0;later.current=[];setScore(0);setMissed([]);setValue('');setQ(game.make(level));setPhase('run');}
  function next(){
    setValue('');asked.current++;
    const back=later.current[0]&&later.current[0].at<=asked.current&&later.current.shift().q;
    setQ(old=>{let n=back||game.make(level);while(n.text===old.text)n=game.make(level);return n;});
  }
  function type(v){
    setValue(v);
    // Binary answers share beginnings, so only a full-length match counts.
    if(sameAnswer(v,q.answer,q.exact)){points.current++;setScore(points.current);next();}
  }
  function skip(){
    setMissed(m=>m.some(x=>x.text===q.text)?m:[...m,q]);
    later.current.push({q,at:asked.current+4});next();
  }
  if(phase==='ready')return <div className="drill-ready"><h3>{game.prompt}</h3>
    <SegmentedTabs label="Level" value={level} onChange={pick} items={game.levels.map((l,i)=>({key:i+1,label:l}))}/>
    <button type="button" className="primary" autoFocus onClick={start}>Start</button>
    <Past rows={scores.past?.[key]}/>{scores[key]>0&&<small>Best {scores[key]}</small>}
  </div>;
  if(phase==='over')return <div className="drill-over" role="status">
    <strong>{score}</strong><span>right in {SECONDS} seconds{record?', a new best':scores[key]>0?', best '+scores[key]:''}</span>
    <Past rows={scores.past?.[key]}/>
    {missed.length>0&&<ul className="drill-missed">{missed.slice(-5).map((m,i)=><li key={i}><span>{m.text}{m.hint&&<small> {m.hint}</small>}</span><b>{m.answer}</b></li>)}</ul>}
    <div className="desk-row"><button type="button" className="primary" autoFocus onClick={start}>Play again</button><button type="button" className="ghost" onClick={()=>setPhase('ready')}>Change level</button></div>
  </div>;
  return <div className="drill-run">
    <div className="drill-clock"><i style={{animationDuration:SECONDS+'s'}}/></div>
    <b className="drill-count">{score}</b>
    <output className="drill-ask">{q.text}</output>
    {q.hint&&<p>{q.hint}</p>}{q.to&&<p>{BASE_NAMES[q.from]} to <b>{BASE_NAMES[q.to]}</b></p>}
    <form onSubmit={e=>{e.preventDefault();if(value)setShake(n=>n+1);}}>
      <input key={shake} ref={el=>{input.current=el;if(el&&shake)el.focus();}} data-shake={shake>0||undefined} aria-label="Your answer" autoComplete="off" spellCheck="false" value={value} onChange={e=>type(e.target.value)}/>
    </form>
    <button type="button" className="ghost small" onClick={skip}>Skip</button>
  </div>;
}
