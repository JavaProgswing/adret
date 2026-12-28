import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import useFocusState,{focusClock} from '../../hooks/useFocusState.js';
import useAccountability from '../../hooks/useAccountability.js';
import {duration,lastWork,names,resumePayload,timing,useClock} from '../../hooks/useSessionLog.js';
import {SymbolIcon} from './TimeSummary.jsx';
import {DayScene} from '../ui/Scenes.jsx';
import {kindOf} from '../../lib/kinds.mjs';
import ShieldLine from '../ShieldLine.jsx';
import {SHIELD_MODES} from '../Shield.jsx';
import Fold from '../ui/Fold.jsx';
import SessionEnd,{justEnded} from './SessionEnd.jsx';
import PastTime,{localTime} from './PastTime.jsx';

const modes=[
  {key:'focus',label:'Focus',minutes:25,choices:[15,25,45,60]},
  {key:'rest',label:'Break',minutes:5,choices:[5,10,15,20]},
  {key:'leisure',label:'Leisure',minutes:30,choices:[15,30,45,60]}
];
function remembered(key,fallback) {
  const value=Number(localStorage.getItem('adret.block.'+key) || (key==='focus'&&localStorage.getItem('adret.quickFocus.minutes')));
  return Number.isInteger(value)&&value>=5&&value<=240?value:fallback;
}
export default function QuickFocus({go,tasks=[],areas=[],request,log,pageBusy=false,full=false,preferred}) {
  const {state,load,error:loadError}=useFocusState();
  const {timer,intention,pending}=state;
  const {state:accountability}=useAccountability();
  const [manual,setManual]=useState(false),[end,setEnd]=useState('');
  const [mode,setMode]=useState('focus'),[choice,setChoice]=useState(''),[goal,setGoal]=useState('');
  const [titles,setTitles]=useState({rest:localStorage.getItem('adret.block.restLabel')||'',leisure:localStorage.getItem('adret.block.leisureLabel')||''});
  const [lengths,setLengths]=useState(()=>Object.fromEntries(modes.map(m=>[m.key,remembered(m.key,m.minutes)])));
  const [interval,setIntervalMinutes]=useState(()=>Number(localStorage.getItem('adret.block.check')??10));
  const [fresh,setFresh]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [typed,setTyped]=useState('');
  const [guard,setGuard]=useState(''),[record,setRecord]=useState(false),[recap,setRecap]=useState({});
  useEffect(()=>{
    api.settings.get('recall.focus').then(v=>setRecord(v==='1')).catch(()=>{});
    Promise.resolve(api.recall?.status?.()).then(s=>setRecap(s||{})).catch(()=>{});
    return api.recall?.onUpdate?.(s=>setRecap(s||{}));
  },[]);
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
      setManual(false);setFresh(true);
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
  useEffect(()=>{if(timer){setFresh(false);setMode(timer.category==='rest'?'rest':timer.category==='leisure'?'leisure':'focus');setNotice('');}},[timer?.started_at]);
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
  function setLength(n){setLengths({...lengths,[mode]:n});if(!manual&&Number.isInteger(+n)&&+n>=5&&+n<=240)localStorage.setItem('adret.block.'+mode,n);}
  // The presets and the box are one choice: the box only speaks when none of the presets is it.
  const preset=selected.choices.includes(Number(minutes))&&!typed;
  function typeLength(text){setTyped(text);setLength(text===''?selected.minutes:text);}
  const title=work?(task?.title||area?.title||goal.trim()||'Focus'):titles[mode].trim()||selected.label;
  function begin(event){
    event.preventDefault();
    if(choice&&work&&!task&&!area){setError('Select an open task, project or track.');return;}
    if(!manual)localStorage.setItem('adret.block.'+mode,minutes);
    if(!work)localStorage.setItem('adret.block.'+mode+'Label',titles[mode].trim());
    const outcome=work?(goal.trim()||area?.next_step||title):'';
    if(manual){
      act(async()=>{
        const result=await api.focus.manual({mode,title,outcome,task_id:work?task?.id:null,lane_id:work?area?.id:null,
          planned_minutes:Number(minutes),end:new Date(end).toISOString()});
        if(result.ok){window.dispatchEvent(new Event('adret:tasks-changed'));setManual(false);}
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
  const ended=!timer&&justEnded(pending)?pending:null;
  // One card at a time: what just ended comes first, the next session after it.
  const asking=ended&&!fresh;
  // Whatever comes next, the words typed about the last session are kept.
  const settle=async(result,options={})=>{
    const r=await api.focus.review({started_at:ended.started_at,result,...(result?.trim()?{}:{skip:true}),...options});
    if(options.complete)window.dispatchEvent(new Event('adret:tasks-changed'));
    return r;
  };
  const then=payload=>result=>act(async()=>{const r=await settle(result);return r?.ok===false?r:api.focus.start(payload);});
  return <div className="focus-stack">
    {ended&&<SessionEnd key={ended.started_at} row={ended} saved={log?.rows.find(r=>r.started_at===ended.started_at)} disabled={disabled} onNew={asking?()=>setFresh(true):null}
      onSave={({result='',...options})=>act(()=>settle(result,options),options.complete?'Task completed.':'')}
      onAgain={then(resumePayload(ended,remembered('focus',25),checkEvery))} onBreak={then({mode:'rest',title:'Break',planned_minutes:5})}
      onAsk={full&&go?()=>{sessionStorage.setItem('adret.assistantStart',JSON.stringify({message:'Review my focus goal “'+ended.title+'”. I wanted to '+ended.outcome+'. '+(ended.activity_review?'Activity sample: '+ended.activity_review+'. ':'')+'What is a useful next step? Ask about the outcome before assuming it is done.'}));go('assistant');}:null}/>}
  {!asking&&<section className="block-panel" ref={panel} aria-label="Session timer" data-kind={timer?.category||(work?'productive':mode)}>
    {timer?<div className="block-running">
      <div className="timer-scene" data-tall={full||undefined}><DayScene now={now?new Date(now):new Date()} points={current.fraction} goal={1} shape={full?'tall':'side'} turn={2} task={['rest','leisure'].includes(timer.category)?'rest':kindOf(timer.title,intention?.outcome)}/>
      <span className="block-kind"><SymbolIcon type={timer.category}/>{names[timer.category]||'Timer'} · ends {new Date(current.end).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
      <h2>{timer.title}</h2>
      {intention?.outcome&&intention.outcome!==timer.title&&<p>{intention.outcome}</p>}
      <strong className="ws-clock">{focusClock(timer,now)}</strong><small>of {duration(current.planned)}</small>
      <i className="timer-line" aria-hidden="true"><u style={{width:Math.min(100,100*current.fraction)+'%'}}/></i></div>
      <div className="block-actions"><button className="primary" disabled={disabled} onClick={()=>act(()=>api.timer.stop(timer.started_at),r=>!r?.logged?'Under one second. No time recorded.':timer.category==='productive'?'':duration(r.logged.seconds)+' saved · '+(names[timer.category]||'Timer'))}>Finish &amp; save</button>
        <button className="ghost" disabled={disabled} onClick={()=>act(()=>api.timer.extend(5,timer.started_at))}>+5 min</button>
        {timer.category==='productive'&&<button className="ghost" disabled={disabled} onClick={pauseForBreak}>Save &amp; break 5m</button>}</div>
      {full&&<ShieldLine/>}{recap.active&&recap.focusTask&&!recap.summarizing&&<p className="recap-on"><i/>Recording for the recap</p>}
    </div>:<form onSubmit={begin}>
      <SegmentedTabs items={modes} label="Timer type" value={mode} onChange={key=>{touched.current=true;setMode(key);setTyped('');setNotice('');setError('');}}/>
      <div className="block-pick" data-full={full||undefined}>{full&&<div className="pick-dial" aria-hidden="true"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="53"/><circle cx="60" cy="60" r="53" pathLength="100" strokeDasharray={Math.min(100,(Number(minutes)||0)/(selected.key==='rest'?20:60)*100)+' 100'}/></svg><strong>{minutes||'—'}</strong><small>min</small></div>}
      <div className="block-fields">{work?<div className="block-what" data-picked={choice?'':undefined}>
        {!choice&&<input aria-label="Focus goal" value={goal} maxLength={180} onChange={e=>{touched.current=true;setGoal(e.target.value);}} placeholder={manual?'What did you do?':'What to work on'}/>}
        <select aria-label="Focus task or area" value={choice} onChange={e=>{touched.current=true;choose(e.target.value);}}>
        <option value="">{choice?'Something else':'Tasks'}</option>
        {tasks.length>0&&<optgroup label="Open tasks">{tasks.map(t=><option key={t.id} value={'task:'+t.id}>{t.title}</option>)}</optgroup>}
        {areas.length>0&&<optgroup label="Projects & tracks">{areas.map(t=><option key={t.id} value={'area:'+t.id}>{t.title}</option>)}</optgroup>}
        </select>
        {choice&&full&&<input aria-label="Focus goal" value={goal} maxLength={180} onChange={e=>{touched.current=true;setGoal(e.target.value);}} placeholder={area?.next_step||(manual?'What did you do?':'Goal, if you have one')}/>}
      </div>:
        <input aria-label={mode==='rest'?'Break activity':'Leisure activity'} maxLength={180} value={titles[mode]} onChange={e=>setTitles({...titles,[mode]:e.target.value})} placeholder={mode==='rest'?'Walk, stretch, coffee…':'Gaming, music, a film…'}/>}
      <div className="block-lengths">{selected.choices.map(n=><button disabled={disabled} type="button" className="ghost small" aria-pressed={preset&&Number(minutes)===n} key={n} onClick={()=>{setTyped('');setLength(n);}}>{n}m</button>)}
        <input className="block-other" aria-label="Other length in minutes" type="number" min={manual?1:5} max="240" placeholder="Other" data-on={!preset||undefined} value={preset?'':typed||minutes} onChange={e=>typeLength(e.target.value)}/>
      </div></div></div>
      {manual&&<PastTime value={end} onChange={setEnd}/>}
      {!manual&&full&&work&&<Fold name="block-options" title="Options" summary={[record&&'Recap',guard&&guard!=='off'&&{relaxed:'Reminders',strict:'Blocking',locked:'Locked'}[guard],checksEnabled&&interval>0&&'Check every '+interval+' min'].filter(Boolean).join(' · ')}><div className="block-options">
      {guard&&<label>Distractions<select value={guard} onChange={e=>setGuard(e.target.value)}>{SHIELD_MODES.map(m=><option value={m.key} key={m.key}>{{off:'Allow',relaxed:'Remind me',strict:'Block',locked:'Block and lock the timer'}[m.key]}</option>)}</select></label>}
      {checksEnabled&&<label>Focus check<select value={interval} onChange={e=>{setIntervalMinutes(+e.target.value);localStorage.setItem('adret.block.check',e.target.value);}}>{[0,5,10,15,20].map(n=><option value={n} key={n}>{n?'Every '+n+' minutes':'Off'}</option>)}</select></label>}
      <label>Recap<select value={record?'1':'0'} onChange={e=>{setRecord(e.target.value==='1');api.settings.set('recall.focus',e.target.value);}}><option value="0">Off</option><option value="1">Write one when it ends</option></select></label>
      </div></Fold>}
      <div className="block-go"><button type="submit" className="primary block-start" disabled={disabled}>{manual?'Save':'Start'} {selected.label.toLowerCase()}, {minutes||'—'} min</button>
        <div className="block-more">
          {!manual&&!ended&&afterRest&&previous&&<button type="button" className="quiet" disabled={disabled} title={previous.title} onClick={()=>act(()=>api.focus.start(resumePayload(previous,resumeMinutes,checkEvery)))}><span>Resume {previous.title==='Focus'?'last session':previous.title}</span></button>}
          <button type="button" className="quiet" disabled={disabled} onClick={()=>{setManual(!manual);setEnd(localTime(new Date()));setError('');setNotice('');}}>{manual?'Cancel':'Add past time'}</button>
        </div></div>
    </form>}
    {(error||loadError||notice)&&<p role={error||loadError?'alert':'status'}>{error||loadError||notice}</p>}
  </section>}{asking&&(error||loadError||notice)&&<p role={error||loadError?'alert':'status'}>{error||loadError||notice}</p>}</div>;
}
