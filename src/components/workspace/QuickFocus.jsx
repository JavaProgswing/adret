import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import useFocusState,{focusClock} from '../../hooks/useFocusState.js';
import useAccountability from '../../hooks/useAccountability.js';
import {duration,lastWork,names,resumePayload,timing,useClock} from '../../hooks/useSessionLog.js';
import {SymbolIcon} from './TimeSummary.jsx';
import {DayScene} from '../ui/Art.jsx';
import ShieldLine from '../ShieldLine.jsx';
import {SHIELD_MODES} from '../Shield.jsx';

const modes=[
  {key:'focus',label:'Focus',minutes:25,choices:[15,25,45,60]},
  {key:'rest',label:'Break',minutes:5,choices:[5,10,15,20]},
  {key:'leisure',label:'Leisure',minutes:30,choices:[15,30,45,60]}
];
function remembered(key,fallback) {
  const value=Number(localStorage.getItem('apex.block.'+key) || (key==='focus'&&localStorage.getItem('apex.quickFocus.minutes')));
  return Number.isInteger(value)&&value>=5&&value<=240?value:fallback;
}
function Review({row,act,disabled,go}){
  const [result,setResult]=useState('');
  const save=options=>act(async()=>{
    const response=await api.focus.review({started_at:row.started_at,result,...options});
    if(options.complete)window.dispatchEvent(new Event('apex:tasks-changed'));
    return response;
  },options.complete?'Task completed.':options.skip?'':'Result saved in session history.');
  return <div className="block-review"><div className="block-review-head"><b>Last: {row.title}</b>
      <button type="button" className="ghost small" disabled={disabled} onClick={()=>save({skip:true})}>Dismiss</button>
      {row.task_id&&!row.task_done&&<button type="button" className="ghost small" disabled={disabled} onClick={()=>save({complete:true})}>Mark done</button>}</div>
    <form onSubmit={e=>{e.preventDefault();if(result.trim())save({});}}><input aria-label="Session result" value={result} onChange={e=>setResult(e.target.value)} maxLength={1500} placeholder="What did you finish?"/>
      {result.trim()&&<button type="submit" className="ghost small" disabled={disabled}>Save</button>}</form>
    {go&&<button type="button" className="link-button" disabled={disabled} onClick={()=>{
      sessionStorage.setItem('apex.assistantStart',JSON.stringify({message:'Review my focus goal “'+row.title+'”. I wanted to '+row.outcome+'. '+(row.activity_review?'Activity sample: '+row.activity_review+'. ':'')+'What is a useful next step? Ask about the outcome before assuming it is done.'}));
      go('assistant');
    }}>Ask for next step</button>}
  </div>;
}

export default function QuickFocus({go,tasks=[],areas=[],request,log,pageBusy=false,full=false,preferred}) {
  const {state,load,error:loadError}=useFocusState();
  const {timer,intention,pending}=state;
  const {state:accountability}=useAccountability();
  const [manual,setManual]=useState(false),[goalOpen,setGoalOpen]=useState(false),[end,setEnd]=useState('');
  const localTime=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
  const [mode,setMode]=useState('focus'),[choice,setChoice]=useState(''),[goal,setGoal]=useState('');
  const [titles,setTitles]=useState({rest:localStorage.getItem('apex.block.restLabel')||'',leisure:localStorage.getItem('apex.block.leisureLabel')||''});
  const [lengths,setLengths]=useState(()=>Object.fromEntries(modes.map(m=>[m.key,remembered(m.key,m.minutes)])));
  const [interval,setIntervalMinutes]=useState(()=>Number(localStorage.getItem('apex.block.check')??10));
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [guard,setGuard]=useState('');
  useEffect(()=>{if(full)Promise.resolve(api.shield?.state?.()).then(s=>{if(s?.mode)setGuard(s.mode);}).catch(()=>{});},[full]);
  const touched=useRef(false),panel=useRef(null),saving=useRef(false);
  const now=useClock(timer), current=timing(timer,now), disabled=busy||pageBusy;
  const work=mode==='focus', selected=modes.find(m=>m.key===mode), minutes=lengths[mode];
  const task=tasks.find(t=>'task:'+t.id===choice),area=areas.find(t=>'area:'+t.id===choice);
  const previous=lastWork(log,tasks,areas);
  const checksEnabled=accountability?.checksEnabled;
  const checkEvery=checksEnabled?interval:0;

  function choose(value){setChoice(value);setGoal('');setNotice('');setMode('focus');}
  useEffect(()=>{
    if(request){
      setManual(false);
      touched.current=true;
      if(request.rest){setMode('rest');return;}
      choose(request.task?'task:'+request.task.id:request.area?'area:'+request.area.id:'');
      if(request.title)setGoal(request.title);
      if(request.minutes)setLengths(l=>({...l,focus:request.minutes}));
      if(request.at)requestAnimationFrame(()=>panel.current?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}));
    }
  },[request]);
  useEffect(()=>{
    if(!touched.current&&preferred)choose('task:'+preferred.id);
  },[preferred?.id]);
  useEffect(()=>{
    if(choice&&!task&&!area&&!timer) setChoice('');
  },[choice,task,area,timer,tasks.length,areas.length]);
  useEffect(()=>{if(timer){setMode(timer.category==='rest'?'rest':timer.category==='leisure'?'leisure':'focus');setNotice('');}},[timer?.started_at]);
  async function act(fn,message=''){
    if(saving.current)return;
    saving.current=true;setBusy(true);setError('');setNotice('');
    try{
      const result=await fn();
      if(result?.ok===false)throw Error(result.error);
      await load();
      setNotice(typeof message==='function'?message(result):message);
    }catch(e){setError(e.message);}
    finally{setBusy(false);saving.current=false;}
  }
  function setLength(n){setLengths({...lengths,[mode]:n});if(!manual&&Number.isInteger(+n)&&+n>=5&&+n<=240)localStorage.setItem('apex.block.'+mode,n);}
  const title=work?(task?.title||area?.title||goal.trim()||'Focus'):titles[mode].trim()||selected.label;
  function begin(event){
    event.preventDefault();
    if(choice&&work&&!task&&!area){setError('Select an open task, project or track.');return;}
    if(!manual)localStorage.setItem('apex.block.'+mode,minutes);
    if(!work)localStorage.setItem('apex.block.'+mode+'Label',titles[mode].trim());
    const outcome=work?(goal.trim()||area?.next_step||title):'';
    if(manual){
      act(async()=>{
        const result=await api.focus.manual({mode,title,outcome,task_id:work?task?.id:null,lane_id:work?area?.id:null,
          planned_minutes:Number(minutes),end:new Date(end).toISOString()});
        if(result.ok){window.dispatchEvent(new Event('apex:tasks-changed'));setManual(false);}
        return result;
      },minutes+' min saved in session history.');
      return;
    }
    act(()=>api.focus.start({mode,title,outcome,task_id:work?task?.id:null,lane_id:work?area?.id:null,
      planned_minutes:Number(minutes),checkin_minutes:work?checkEvery:0,...(work&&guard?{shield:guard}:{})}));
  }
  function pauseForBreak(){
    act(async()=>{
      const stopped=await api.timer.stop(timer.started_at);
      if(!stopped?.ok)return stopped;
      return api.focus.start({mode:'rest',title:'Break',planned_minutes:5});
    });
  }
  const last=log?.rows[0];
  const afterRest=last&&['rest','leisure'].includes(last.category);
  const resumeMinutes=remembered('focus',25);
  return <section className="block-panel" ref={panel} aria-label="Session timer" data-kind={timer?.category||(work?'productive':mode)}>
    {timer?<div className="block-running">
      <div className="timer-scene" data-tall={full||undefined}><DayScene now={now?new Date(now):new Date()} points={current.fraction} goal={1} shape={full?'tall':'side'}/>
      <span className="block-kind"><SymbolIcon type={timer.category}/>{names[timer.category]||'Timer'} · ends {new Date(current.end).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
      <h2>{timer.title}</h2>
      {intention?.outcome&&intention.outcome!==timer.title&&<p>{intention.outcome}</p>}
      <strong className="ws-clock">{focusClock(timer,now)}</strong><small>of {duration(current.planned)}</small></div>
      <div className="block-actions"><button className="primary" disabled={disabled} onClick={()=>act(()=>api.timer.stop(timer.started_at),r=>r?.logged?duration(r.logged.seconds)+' saved · '+(names[timer.category]||'Timer'):'Under one second. No time recorded.')}>Finish &amp; save</button>
        <button className="ghost" disabled={disabled} onClick={()=>act(()=>api.timer.extend(5,timer.started_at))}>+5 min</button>
        {timer.category==='productive'&&<button className="ghost" disabled={disabled} onClick={pauseForBreak}>Save &amp; break 5m</button>}</div>
      {full&&<ShieldLine/>}
    </div>:<form onSubmit={begin}>
      <SegmentedTabs items={modes} label="Timer type" value={mode} onChange={key=>{touched.current=true;setMode(key);setNotice('');setError('');}}/>
      <div className="block-pick" data-full={full||undefined}>{full&&<div className="pick-dial" aria-hidden="true"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="53"/><circle cx="60" cy="60" r="53" pathLength="100" strokeDasharray={Math.min(100,(Number(minutes)||0)/(selected.key==='rest'?20:60)*100)+' 100'}/></svg><strong>{minutes||'—'}</strong><small>min</small></div>}
      <div className="block-fields">{work?<><select aria-label="Focus task or area" value={choice} onChange={e=>{touched.current=true;choose(e.target.value);}}>
        <option value="">Choose what to work on</option>
        {tasks.length>0&&<optgroup label="Open tasks">{tasks.map(t=><option key={t.id} value={'task:'+t.id}>{t.title}</option>)}</optgroup>}
        {areas.length>0&&<optgroup label="Projects & tracks">{areas.map(t=><option key={t.id} value={'area:'+t.id}>{t.title}</option>)}</optgroup>}
      </select>{(goalOpen||goal)&&<input aria-label="Focus goal" autoFocus={goalOpen&&!goal} value={goal} maxLength={180} onChange={e=>{touched.current=true;setGoal(e.target.value);}} placeholder={area?.next_step||'Goal for this session'}/>}</>:
        <input aria-label={mode==='rest'?'Break activity':'Leisure activity'} maxLength={180} value={titles[mode]} onChange={e=>setTitles({...titles,[mode]:e.target.value})} placeholder={mode==='rest'?'Walk, stretch, coffee…':'Gaming, music, a film…'}/>}
      <div className="block-lengths">{selected.choices.map(n=><button disabled={disabled} type="button" className="ghost small" aria-pressed={Number(minutes)===n} key={n} onClick={()=>setLength(n)}>{n}m</button>)}
        <label title="Custom length in minutes"><input aria-label="Custom minutes" type="number" min={manual?1:5} max="240" required value={minutes} onChange={e=>setLength(e.target.value)}/> min</label>
      </div></div></div>
      {manual&&<label>Ended at<input type="datetime-local" required value={end} onChange={e=>setEnd(e.target.value)}/></label>}
      {!manual&&full&&work&&guard&&<label>Distractions<select value={guard} onChange={e=>setGuard(e.target.value)}>{SHIELD_MODES.map(m=><option value={m.key} key={m.key}>{{off:'Allow',relaxed:'Remind me',strict:'Block',locked:'Block and lock the timer'}[m.key]}</option>)}</select></label>}
      {!manual&&full&&work&&checksEnabled&&<label>Focus check<select value={interval} onChange={e=>{setIntervalMinutes(+e.target.value);localStorage.setItem('apex.block.check',e.target.value);}}>{[0,5,10,15,20].map(n=><option value={n} key={n}>{n?'Every '+n+' minutes':'Off'}</option>)}</select></label>}
      <button type="submit" className="primary block-start" disabled={disabled}>{manual?'Save':'Start'} {selected.label.toLowerCase()}, {minutes||'—'} min</button>
      {!manual&&afterRest&&previous&&<button type="button" className="ghost block-resume" disabled={disabled} onClick={()=>act(()=>api.focus.start(resumePayload(previous,resumeMinutes,checkEvery)))}>Resume {previous.title} · {resumeMinutes}m</button>}
      <div className="block-links">{work&&!goalOpen&&!goal&&<button type="button" className="link-button" onClick={()=>setGoalOpen(true)}>Add a goal</button>}
        <button type="button" className="link-button" disabled={disabled} onClick={()=>{setManual(!manual);setEnd(localTime());setError('');setNotice('');}}>{manual?'Use the timer':'Log past time'}</button></div>
    </form>}
    {(error||loadError||notice)&&<p role={error||loadError?'alert':'status'}>{error||loadError||notice}</p>}
    {!timer&&pending&&<Review go={full?go:null} key={pending.started_at} row={pending} act={act} disabled={disabled}/>}
  </section>;
}
