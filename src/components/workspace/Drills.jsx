import React,{useEffect,useRef,useState} from 'react';
import FlashSums from './FlashSums.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {SECONDS,BASE_NAMES,sprintQuestion,baseQuestion,sameAnswer,spanNumber,spanAnswer,spanTime,gridRound,make24,solve24,whole,combine,showFraction,bigORound} from '../../lib/drills.mjs';

const KEY='apex.drills';
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{};}catch{return {};}};
const save=value=>{try{localStorage.setItem(KEY,JSON.stringify(value));}catch{/* storage full */}};
const GAMES=[
  ['flash','Flash sums',212,'M4 15h3l3-9 4 13 3-7h3'],
  ['sprint','Sprint',28,'M12 7v5l3 2M9 2h6M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16'],
  ['make','Make 24',268,'M4 8h7M7.500 4.500v7M14 8h6M5 15l5 5m0-5-5 5M14 15h6m-6 4h6'],
  ['span','Number span',160,'M4 8h2v8M10 8h4l-4 8h4M18 8h2v8h-2'],
  ['grid','Grid recall',328,'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
  ['bases','Binary and hex',190,'M8 5v14M6 7l2-2M14 9a2 4 0 0 1 4 0v6a2 4 0 0 1-4 0z'],
  ['cost','Big O',4,'M4 20V4M4 20h16M6 18c6 0 9-4 12-12']
];
const Picture=({d})=><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d}/></svg>;

export default function Drills(){
  const [game,setGame]=useState(()=>GAMES.some(g=>g[0]===read().last)?read().last:'flash'),[best,setBest]=useState(read),[busy,setBusy]=useState(false);
  const flash=()=>{try{return Number(localStorage.getItem('apex.flash.best'))||0;}catch{return 0;}};
  function choose(id){const next={...read(),last:id};save(next);setGame(id);setBusy(false);}
  /** Keeps the best result for one drill and level; answers whether this one is new. */
  function finish(id,score){
    const now=read(),record=score>(now[id]||0);
    if(record){const next={...now,[id]:score};save(next);setBest(next);}
    return record&&score>0;
  }
  const top=id=>id==='flash'?flash():Math.max(0,...Object.entries(best).filter(([k])=>k===id||k.startsWith(id+':')).map(([,v])=>Number(v)||0));
  const Game={sprint:Sprint,make:Make24,span:Span,grid:Grid,bases:Bases,cost:BigO}[game];
  return <div className="drills">
    <div className="drill-tiles" role="tablist" aria-label="Drills" data-busy={busy||undefined}>
      {GAMES.map(([id,name,hue,d])=><button type="button" role="tab" key={id} aria-selected={game===id} style={{'--h':hue}} onClick={()=>choose(id)}>
        <i><Picture d={d}/></i><span><strong>{name}</strong>{top(id)>0&&<small>Best {top(id)}</small>}</span></button>)}
    </div>
    {game==='flash'?<FlashSums onBusy={setBusy}/>:<Game key={game} best={best} finish={finish} onBusy={setBusy}/>}
  </div>;
}

const Ready=({children,levels,level,setLevel,best,start,label='Start'})=><div className="drill-ready">
  {children}
  {levels&&<SegmentedTabs label="Level" value={level} onChange={setLevel} items={levels.map((l,i)=>({key:i+1,label:l}))}/>}
  <button type="button" className="primary" autoFocus onClick={start}>{label}</button>
  {best>0&&<small>Best {best}</small>}
</div>;
const Over=({score,unit,record,again,children})=><div className="drill-over" role="status">
  <strong>{score}</strong><span>{unit}{record?' · new best':''}</span>{children}
  <button type="button" className="primary" autoFocus onClick={again}>Play again</button>
</div>;

/** A minute of typed answers. A right answer moves on by itself. */
function Timed({id,levels,make,best,finish,onBusy,prompt,upper}){
  const [phase,setPhase]=useState('ready'),[level,setLevel]=useState(1),[q,setQ]=useState(null),[value,setValue]=useState(''),[score,setScore]=useState(0),[missed,setMissed]=useState([]),[record,setRecord]=useState(false),[shake,setShake]=useState(0);
  const input=useRef(null),points=useRef(0),key=id+':'+level;
  useEffect(()=>{onBusy(phase==='run');if(phase==='run')input.current?.focus();},[phase,q]);
  useEffect(()=>{
    if(phase!=='run')return;
    const end=setTimeout(()=>{setRecord(finish(key,points.current));setPhase('over');},SECONDS*1000);
    return()=>clearTimeout(end);
  },[phase]);
  function start(){points.current=0;setScore(0);setMissed([]);setValue('');setQ(make(level));setPhase('run');}
  const next=()=>{setValue('');setQ(old=>{let n=make(level);while(n.text===old.text)n=make(level);return n;});};
  function type(v){
    setValue(v);
    // Binary answers share beginnings, so only a full-length match counts.
    if(sameAnswer(v,q.answer)){points.current++;setScore(points.current);next();}
  }
  if(phase==='ready')return <Ready levels={levels} level={level} setLevel={setLevel} best={best[key]} start={start}><h2>{prompt}</h2></Ready>;
  if(phase==='over')return <Over score={score} unit={'right in '+SECONDS+' seconds'} record={record} again={()=>setPhase('ready')}>
    {missed.length>0&&<ul className="drill-missed">{missed.slice(-5).map((m,i)=><li key={i}><span>{m.text}</span><b>{m.answer}</b></li>)}</ul>}</Over>;
  return <div className="drill-run">
    <div className="drill-clock"><i style={{animationDuration:SECONDS+'s'}}/></div>
    <b className="drill-count">{score}</b>
    <output className="drill-ask">{q.text}</output>
    {q.to&&<p>{BASE_NAMES[q.from]} to <b>{BASE_NAMES[q.to]}</b></p>}
    <form onSubmit={e=>{e.preventDefault();if(value)setShake(n=>n+1);}}>
      <input key={shake} ref={el=>{input.current=el;if(el&&shake)el.focus();}} data-shake={shake>0||undefined} aria-label="Your answer" autoComplete="off" spellCheck="false" inputMode={upper?'text':'numeric'} value={value} onChange={e=>type(e.target.value)}/>
    </form>
    <button type="button" className="ghost small" onClick={()=>{setMissed(m=>[...m,q]);next();}}>Skip</button>
  </div>;
}
const Sprint=props=><Timed {...props} id="sprint" prompt="How many sums in a minute?" levels={['Easy','Medium','Hard']} make={l=>sprintQuestion(l)}/>;
const Bases=props=><Timed {...props} id="bases" upper prompt="Convert as many as you can" levels={['4 bits','8 bits','With hex']} make={l=>baseQuestion(l)}/>;

function Span({best,finish,onBusy}){
  const [phase,setPhase]=useState('ready'),[mode,setMode]=useState(1),[number,setNumber]=useState(''),[value,setValue]=useState(''),[lives,setLives]=useState(2),[record,setRecord]=useState(false);
  const reached=useRef(0),key='span:'+mode,right=spanAnswer(number,mode===2);
  useEffect(()=>{onBusy(phase==='show'||phase==='type');if(phase!=='show')return;const t=setTimeout(()=>setPhase('type'),spanTime(number.length));return()=>clearTimeout(t);},[phase,number]);
  const show=length=>{setValue('');setNumber(spanNumber(length));setPhase('show');};
  function check(e){
    e.preventDefault();
    if(!value)return;
    if(value===right){reached.current=Math.max(reached.current,number.length);show(number.length+1);return;}
    if(lives>1){setLives(lives-1);setPhase('miss');return;}
    setRecord(finish(key,reached.current));setPhase('over');
  }
  if(phase==='ready')return <Ready levels={['Forwards','Backwards']} level={mode} setLevel={setMode} best={best[key]} start={()=>{reached.current=0;setLives(2);show(4);}}><h2>Remember the number, then type it</h2></Ready>;
  if(phase==='over')return <Over score={reached.current} unit="digits" record={record} again={()=>setPhase('ready')}><p>It was <b>{right}</b></p></Over>;
  return <div className="drill-run">
    <b className="drill-count">{number.length} digits</b>
    {phase==='show'?<><output className="drill-ask">{number}</output><div className="drill-clock"><i key={number} style={{animationDuration:spanTime(number.length)+'ms'}}/></div></>:
     phase==='miss'?<><output className="drill-ask" data-wrong>{right}</output><p>You typed {value}. One try left.</p><button type="button" className="primary" autoFocus onClick={()=>show(number.length)}>Try another</button></>:
     <form onSubmit={check}><input autoFocus aria-label={mode===2?'The number backwards':'The number'} placeholder={mode===2?'Backwards':''} autoComplete="off" inputMode="numeric" value={value} onChange={e=>setValue(e.target.value.replace(/\D/g,''))}/><button type="submit" className="primary" disabled={!value}>Check</button></form>}
  </div>;
}

function Grid({best,finish,onBusy}){
  const [phase,setPhase]=useState('ready'),[level,setLevel]=useState(1),[round,setRound]=useState(null),[picked,setPicked]=useState([]),[lives,setLives]=useState(3),[record,setRecord]=useState(false);
  useEffect(()=>{onBusy(['show','pick','done'].includes(phase));if(phase!=='show')return;const t=setTimeout(()=>setPhase('pick'),round.ms);return()=>clearTimeout(t);},[phase,round]);
  const show=n=>{setLevel(n);setPicked([]);setRound(gridRound(n));setPhase('show');};
  function tap(i){
    if(phase!=='pick'||picked.includes(i))return;
    const now=[...picked,i];setPicked(now);
    if(!round.cells.includes(i)){
      if(lives>1)setLives(lives-1);
      else{setLives(0);setRecord(finish('grid',level-1));setPhase('done');setTimeout(()=>setPhase('over'),1300);}
      return;
    }
    if(round.cells.every(c=>now.includes(c))){setPhase('done');setTimeout(()=>show(level+1),650);}
  }
  if(phase==='ready')return <Ready best={best.grid} start={()=>{setLives(3);show(1);}}><h2>Remember which squares light up</h2></Ready>;
  if(phase==='over')return <Over score={level-1} unit={level===2?'round':'rounds'} record={record} again={()=>setPhase('ready')}/>;
  return <div className="drill-run">
    <b className="drill-count">Round {level}<span className="drill-lives" aria-label={lives+' misses left'}>{[1,2,3].map(n=><i key={n} data-gone={n>lives||undefined}/>)}</span></b>
    <div className="drill-grid" style={{'--n':round.size}}>{Array.from({length:round.size**2},(_,i)=>{
      const lit=round.cells.includes(i),state=phase==='show'?(lit?'lit':''):picked.includes(i)?(lit?'right':'wrong'):phase==='done'&&lit?'lit':'';
      return <button type="button" key={i} aria-label={'Square '+(i+1)} data-state={state||undefined} disabled={phase!=='pick'} onClick={()=>tap(i)}/>;})}</div>
  </div>;
}

function Make24({best,finish}){
  const fresh=()=>make24().map((n,i)=>({id:i,value:whole(n)}));
  const [numbers,setNumbers]=useState(fresh),[start,setStart]=useState(numbers),[first,setFirst]=useState(null),[op,setOp]=useState(null),[past,setPast]=useState([]),[shown,setShown]=useState(''),[streak,setStreak]=useState(0),[record,setRecord]=useState(false);
  const won=numbers.length===1&&numbers[0].value.n===24&&numbers[0].value.d===1,stuck=numbers.length===1&&!won;
  function deal(keep){const n=fresh();setNumbers(n);setStart(n);setFirst(null);setOp(null);setPast([]);setShown('');setRecord(false);if(!keep)setStreak(0);}
  function reset(){setNumbers(start);setFirst(null);setOp(null);setPast([]);}
  function tap(item){
    if(won)return;
    if(first===null||!op||first===item.id){setFirst(first===item.id?null:item.id);if(first===item.id)setOp(null);return;}
    const a=numbers.find(n=>n.id===first),value=combine(a.value,item.value,op);
    if(!value)return;
    const next=numbers.filter(n=>n.id!==first).map(n=>n.id===item.id?{id:Math.max(...numbers.map(x=>x.id))+1,value}:n);
    setPast([...past,numbers]);setNumbers(next);setOp(null);setFirst(next.length>1?next.find(n=>n.value===value).id:null);
    if(next.length===1&&value.n===24&&value.d===1&&!shown){const run=streak+1;setStreak(run);setRecord(finish('make',run));}
  }
  return <div className="drill-run">
    <h2>{won?(shown?'That makes 24':record?'24! New best run: '+streak:'24! '+streak+' in a row'):'Use all four numbers to make 24'}</h2>
    <div className="drill-numbers">{numbers.map(n=><button type="button" key={n.id} aria-pressed={first===n.id} data-won={won||undefined} data-wrong={stuck||undefined} onClick={()=>tap(n)}>{showFraction(n.value)}</button>)}</div>
    {!won&&<div className="drill-ops">{['+','−','×','÷'].map(o=><button type="button" key={o} aria-pressed={op===o} disabled={first===null} onClick={()=>setOp(op===o?null:o)}>{o}</button>)}</div>}
    {shown&&<p>{shown} = 24</p>}
    <div className="desk-row">
      {won?<button type="button" className="primary" autoFocus onClick={()=>deal(!shown)}>Next four</button>:<>
        <button type="button" className="ghost small" disabled={!past.length} onClick={()=>{setNumbers(past.at(-1));setPast(past.slice(0,-1));setFirst(null);setOp(null);}}>Undo</button>
        <button type="button" className="ghost small" disabled={!past.length} onClick={reset}>Start over</button>
        {!shown&&<button type="button" className="ghost small" onClick={()=>{setShown(solve24(start.map(s=>s.value.n)));setStreak(0);reset();}}>Show how</button>}
        <button type="button" className="ghost small" onClick={()=>deal(false)}>New numbers</button></>}
    </div>
    {!won&&best.make>0&&<small>Best run {best.make}</small>}
  </div>;
}

function BigO({best,finish,onBusy}){
  const [list,setList]=useState(null),[at,setAt]=useState(0),[given,setGiven]=useState(null),[score,setScore]=useState(0),[record,setRecord]=useState(false),[over,setOver]=useState(false);
  useEffect(()=>{onBusy(!!list&&!over);},[list,over]);
  const start=()=>{setList(bigORound());setAt(0);setGiven(null);setScore(0);setOver(false);};
  if(!list)return <Ready best={best.cost} start={start}><h2>Ten questions on running time</h2></Ready>;
  if(over)return <Over score={score+' / '+list.length} unit="right" record={record} again={start}/>;
  const q=list[at];
  function next(){if(at+1<list.length){setAt(at+1);setGiven(null);}else{setRecord(finish('cost',score));setOver(true);}}
  return <div className="drill-run">
    <b className="drill-count">{at+1} of {list.length}</b>
    <pre className="drill-code">{q.text}</pre>
    <div className="drill-choices">{q.choices.map(c=><button type="button" key={c} disabled={given!==null} data-state={given===null?undefined:c===q.answer?'right':c===given?'wrong':undefined} onClick={()=>{setGiven(c);if(c===q.answer)setScore(score+1);}}>{c}</button>)}</div>
    {given!==null&&<><p role="status">{q.why}</p><button type="button" className="primary" autoFocus onClick={next}>{at+1<list.length?'Next':'See score'}</button></>}
  </div>;
}
