import React,{useEffect,useMemo,useRef,useState} from 'react';
import api from '../lib/api.js';
import useDialogFocus from '../hooks/useDialogFocus.js';
import {chooseMode} from '../lib/theme.js';
import {rows as rowsFor,intent,mark,LABELS} from '../lib/quick-bar.mjs';
import {Glyph,Tile,Face} from './ui/Art.jsx';
import PlanSheet from './PlanSheet.jsx';
import ReplyProgress from './workspace/ReplyProgress.jsx';
import {MarkdownBlock} from '../lib/markdown.jsx';
import {localDay} from './workspace/WorkspaceControls.jsx';

const plain=e=>String(e?.message||e).replace(/^.*?Error: /,'');
const tileFor=r=>r.tile||({project:'cube',track:'',topic:'',note:'pen',class:'book'})[r.type];

const NEW=[['task','Task','task'],['note','Note','pen'],['journal','Journal','book'],['focus','Focus','timer']];

/** The running timer, with what you can do to it. */
function Running({timer,busy,run}){
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id);},[]);
  const left=Math.round((new Date(timer.started_at).getTime()-now)/1000)+(timer.planned_minutes+(timer.extended_minutes||0))*60,s=Math.abs(left);
  return <div className="quick-timer"><Tile kind="timer"/><span><strong>{timer.title}</strong><small>{Math.floor(s/60)}:{String(s%60).padStart(2,'0')} {left<0?'over':'left'}</small></span>
    <button type="button" className="ghost small" disabled={busy} onClick={()=>run('extend')}>+5 min</button>
    <button type="button" className="primary small" disabled={busy} onClick={()=>run('finish')}>Finish</button></div>;
}

/** Search, ask and add in one line. Runs inside Adret and as a popup over other apps. */
export default function QuickBar({open,request=null,onClose,onOpen,popup=false}){
  const [text,setText]=useState(''),[found,setFound]=useState({}),[at,setAt]=useState(0);
  const [timer,setTimer]=useState(null),[daily,setDaily]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState('');
  const [answer,setAnswer]=useState(null),[sheet,setSheet]=useState(null),[undoing,setUndoing]=useState(null);
  const closing=useRef(0);
  const input=useRef(null),root=useRef(null),list=useRef(null),asked=useRef(''),latest=useRef({text:null,job:null}),last=useRef(null);
  last.current=answer;
  const escape=()=>{if(sheet)setSheet(null);else if(last.current)clearAnswer();else onClose();};
  useDialogFocus(open,root,escape);

  function look(value){
    if(latest.current.text===value)return latest.current.job;
    const job=api.quick.find(value).then(r=>{if(latest.current.job===job)setFound({...r,text:value});return r;}).catch(e=>{setError(plain(e));return {};});
    latest.current={text:value,job};
    return job;
  }
  function begin(wanted){
    clearTimeout(closing.current);setSheet(null);setUndoing(null);
    // A reply that is still being written, or was just read, is there again when the popup comes back.
    if(!last.current||Date.now()-last.current.at>600000)clearAnswer();
    setText('');setAt(0);setError('');setDone('');setBusy(false);
    latest.current={text:null,job:null};look('');
    api.timer.active().then(t=>setTimer(t||null)).catch(()=>{});
    api.obsidian.status().then(s=>setDaily(!!s?.ready)).catch(()=>{});
    if(wanted?.stuck)setSheet({kind:'steps',stuck:true,...wanted.stuck});
    else if(wanted?.guide)setSheet({kind:'steps',...wanted.guide});
    else if(wanted?.edit)setSheet({kind:'edit',...wanted.edit});
    else if(wanted?.text){setText(wanted.text);}
  }
  useEffect(()=>{if(open)begin(request);},[open]);
  useEffect(()=>popup?api.capture.onOpen(o=>{begin(o);hold();}):undefined,[]);
  // The line keeps the cursor: something else on the page, or Windows handing the window over
  // late, could take it, and then typing went nowhere.
  function hold(){
    const el=input.current;
    if(el&&!root.current?.querySelector('.plan-sheet')&&!(root.current.contains(document.activeElement)&&document.activeElement!==document.body))el.focus();
  }
  useEffect(()=>{
    if(!open)return undefined;
    hold();
    const later=[30,120,350,800].map(ms=>setTimeout(hold,ms));
    const typed=e=>{if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!root.current?.contains(e.target))hold();};
    window.addEventListener('focus',hold);window.addEventListener('keydown',typed,true);
    return()=>{later.forEach(clearTimeout);window.removeEventListener('focus',hold);window.removeEventListener('keydown',typed,true);};
  },[open]);
  useEffect(()=>api.assistant.onPartial?.(p=>{if(p.request===asked.current)setAnswer(a=>a&&{...a,text:p.text});}),[]);
  useEffect(()=>{
    if(!open)return;
    const id=setTimeout(()=>look(text.trim()),text.trim()?90:0);
    return()=>clearTimeout(id);
  },[text,open]);
  const rows=useMemo(()=>{
    const typed=text.trim();
    // While the next results load, only what still fits the longer text stays up.
    const known=found.text===typed?found:{rows:found.text&&typed.startsWith(found.text)?found.rows:[]};
    return rowsFor({text,found:known,timer,daily});
  },[text,found,timer,daily]);
  useEffect(()=>{setAt(0);},[text]);
  useEffect(()=>{list.current?.querySelectorAll('[role=option]')[at]?.scrollIntoView({block:'nearest'});},[at]);
  if(!open)return null;

  function clearAnswer(){
    if(last.current?.busy&&last.current.thread)api.assistant.cancel(last.current.thread).catch(()=>{});
    asked.current='';setAnswer(null);
    setTimeout(()=>input.current?.focus(),0);
  }
  /** Says what happened. `undo` is what takes it back, if anything does. */
  function finish(label,undo=null){
    setDone(label);setText('');setSheet(null);setUndoing(()=>undo);
    api.quick.changed();
    // Long enough to reach Undo, otherwise out of the way at once.
    closing.current=setTimeout(()=>{setDone('');onClose();},undo?3200:750);
  }
  async function change(plan){
    const r=await api.quick.edit({label:plan.label,changes:plan.changes,add:plan.add||[]});
    if(!r.ok)throw Error(r.error);
    finish(plan.label,()=>api.quick.undo());
  }
  async function undo(){
    clearTimeout(closing.current);
    const r=await (undoing||(()=>api.quick.undo()))();
    if(r?.ok===false){setDone('');setError(r.error);return;}
    finish(r?.label||'Undone');
  }
  async function start({title,minutes,task_id=null}){
    const r=await api.focus.start({title,outcome:title,task_id,planned_minutes:minutes,checkin_minutes:Number(localStorage.getItem('adret.block.check')??10)});
    if(!r||r.ok===false)throw Error(r?.error||'The timer could not start.');
    finish('Focus started');
  }
  /** The two things a found task is usually opened for. */
  async function quick(row,what){
    if(busy||done)return;
    setBusy(true);setError('');
    try{
      if(what==='focus')await start({title:row.title,minutes:Number(localStorage.getItem('adret.block.focus'))||25,task_id:row.task});
      else{await api.tasks.toggle(row.task);finish('Done: '+row.title,()=>api.tasks.toggle(row.task));}
    }catch(e){setError(plain(e));}finally{setBusy(false);}
  }
  async function clock(id){
    setBusy(true);setError('');
    try{await command(id);}catch(e){setError(plain(e));}finally{setBusy(false);}
  }
  const go=target=>{onOpen(target);onClose();};
  async function ask(question){
    const id=crypto.randomUUID(),thread=answer?.thread||null;
    asked.current=id;setText('');setError('');
    setAnswer({q:question,text:'',busy:true,thread,at:Date.now()});
    try{
      const prefs=await api.assistant.preferences();
      const r=await api.assistant.chat({mode:'work',provider:'local',date:localDay(),period:'day',workspace:!!prefs.workspace,noteIds:[],request:id,threadId:thread,message:question});
      if(asked.current!==id)return;
      if(!r.ok)throw Error(r.error);
      setAnswer({q:question,text:r.content,busy:false,thread:r.threadId,saved:r.saved,draft:r.draft,at:Date.now()});
    }catch(e){if(asked.current===id)setAnswer({q:question,text:'',busy:false,error:plain(e),at:Date.now()});}
  }
  async function add(kind){
    const {body}=intent(text);
    if(kind==='task'){
      const {task}=await look(text.trim());
      const row=await api.tasks.create({title:task?.title||body,description:'',category:task?.category||'Personal',priority:task?.priority||3,deadline:task?.due||null,estimated_minutes:task?.minutes||null,kind:task?.kind||'task',tags:['quick'],links:[]});
      if(!row)throw Error('The task could not be saved.');
      return 'Task added';
    }
    if(kind==='note'){if(!(await api.notes.create({body,source:'capture',tags:['quick']}))?.id)throw Error('The note could not be saved.');return 'Note saved';}
    const f=kind==='focus'?(await look(text.trim())).focus||{minutes:25,title:body}:null;
    const r=kind==='journal'?await api.dayNotes.appendMoment(body):kind==='daily'?await api.obsidian.capture(body)
      :await api.focus.start({title:f.title||'Focus',outcome:f.title||'Focus',planned_minutes:f.minutes,checkin_minutes:Number(localStorage.getItem('adret.block.check')??10)});
    if(!r||r.ok===false||r.error)throw Error(r?.error||'This could not be saved.');
    return kind==='journal'?'Added to the journal':kind==='daily'?'Added to Obsidian':'Focus started';
  }
  async function command(id){
    if(id==='reminders')return go({reminders:true});
    if(id==='saver'){const p=await api.power.toggle();return finish(p.mode==='on'?'Power saver is on':'Power saver is automatic');}
    if(id==='setup'){await api.settings.set('setup.steps','[]');await api.settings.set('setup.state','open');return go({setup:true});}
    if(id.startsWith('theme-')){
      await chooseMode(id==='theme-light'?'light':'dark');return onClose();
    }
    if(id==='new-note'){
      const note=await api.notes.create({title:'Untitled',body:''});if(!note?.id)throw Error('The note could not be created.');
      if((await api.notes.vaultStatus())?.enabled){await api.notes.openInObsidian(note.id);return onClose();}
      return go({open:{kind:'note',id:note.id}});
    }
    const r=id==='finish'?await api.timer.stop(timer.started_at):id==='extend'?await api.timer.extend(5,timer.started_at)
      :await api.focus.start({title:'Focus',outcome:'Focus',planned_minutes:Number(localStorage.getItem('adret.block.focus'))||25,checkin_minutes:Number(localStorage.getItem('adret.block.check')??10)});
    if(r?.ok===false)throw Error(r.error);
    finish({finish:'Session saved',extend:'5 minutes added'}[id]||'Focus started');
  }
  async function run(row){
    if(busy||done||!row)return;
    if(row.ask!==undefined)return ask(row.ask);
    if(row.open)return go(row.open);
    if(row.plan&&!row.now)return setSheet({kind:'edit',...row.plan,text:text.trim()});
    if(row.rearrange)return setSheet({kind:'arrange',text:row.rearrange});
    if(row.guide)return setSheet({kind:'steps',...row.guide});
    if(row.tip?.guide)return setSheet({kind:'steps',...row.tip.guide});
    if(row.tip?.edit&&row.tip.edit.changes.length>1)return setSheet({kind:'edit',...row.tip.edit});
    setBusy(true);setError('');
    try{
      if(row.command)await command(row.command);
      else if(row.plan)await change(row.plan);
      else if(row.undo)await undo();
      else if(row.tip)await(row.tip.start?start(row.tip.start):change(row.tip.edit));
      else if(row.draft){
        const r=await api.quick.apply({text:text.trim(),checkin:Number(localStorage.getItem('adret.block.check')??10)});
        if(!r.ok)throw Error(r.error);
        window.dispatchEvent(new Event('adret:reminder-change'));finish(r.label);
      }else finish(await add(row.add));
    }catch(e){setError(plain(e));setTimeout(()=>input.current?.focus(),0);}
    finally{setBusy(false);}
  }
  async function enter(){
    const value=text.trim();
    if(sheet)return;
    if(answer){if(value&&!answer.busy)ask(value);return;}
    if(!value)return run(rows[at]);
    // Typed fast: wait for this text's results, so Enter runs the row that belongs to it.
    const chosen=rows[at];
    if(found.text===value)return run(chosen);
    const fresh=await look(value);
    run(at?chosen:rowsFor({text:value,found:fresh,timer,daily})[0]);
  }
  function key(e){
    if(e.nativeEvent.isComposing)return;
    if(e.key==='Enter'){e.preventDefault();enter();}
    else if(!answer&&(e.key==='ArrowDown'||e.key==='ArrowUp')&&rows.length){
      e.preventDefault();setAt(i=>(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length);
    }
  }
  async function more(){
    if(!answer.saved)return go({open:{kind:'ask',message:answer.q}});
    // The popup is its own window: let go of the chat so the main one can open it.
    await api.assistant.cancel(answer.thread).catch(()=>{});
    go({open:{kind:'chat',id:answer.thread}});
  }
  return <div ref={root} className={'quick-scrim'+(popup?' is-popup':'')} onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div className="quick-bar" role="dialog" aria-modal="true" aria-label="Quick bar">
      <div className="quick-line" onMouseDown={e=>{if(e.target.tagName!=='INPUT'&&e.target.tagName!=='BUTTON'){e.preventDefault();input.current?.focus();}}}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.500 4.500"/></svg>
        <input ref={input} value={text} onChange={e=>setText(e.target.value)} onKeyDown={key} spellCheck={false} maxLength={300} autoFocus
          aria-label="Search, ask or add" placeholder={answer?'Ask a follow-up':'Search, ask or add anything'} role="combobox" aria-expanded={!answer} aria-controls="quick-rows"
          aria-activedescendant={!answer&&rows.length?'quick-row-'+at:undefined}/>
        {(answer||sheet)&&!done&&<button type="button" className="ghost small" onClick={()=>sheet?setSheet(null):clearAnswer()}>Back</button>}
      </div>
      {error&&<p className="quick-note" role="alert">{error}</p>}
      {done?<p className="quick-note" role="status"><Glyph kind="task" size={18}/><span>{done}</span>{undoing&&<button type="button" className="ghost small" onClick={undo}>Undo</button>}</p>
      :sheet?<PlanSheet key={JSON.stringify([sheet.kind,sheet.text,sheet.task_id,sheet.label])} request={sheet} change={change} start={start} finish={finish} ask={q=>{setSheet(null);ask(q);}}/>
      :answer?<div className="quick-answer">
        <h2><span>{answer.q}</span></h2>
        {answer.busy?<ReplyProgress text={answer.text}/>:answer.error?<p role="alert">{answer.error}</p>:answer.draft?<p>This needs a quick check before it is saved.</p>:<div className="quick-said"><MarkdownBlock text={answer.text}/></div>}
      </div>
      :<>
      {!text.trim()&&<div className="quick-new">{NEW.map(([kind,label,tile])=><button type="button" key={kind} onClick={()=>{setText(kind+': ');input.current?.focus();}}><Tile kind={tile}/>{label}</button>)}</div>}
      {timer&&!text.trim()&&<Running timer={timer} busy={busy} run={clock}/>}
      <ul id="quick-rows" ref={list} role="listbox" aria-label="Results">{rows.map((r,i)=>{const tile=tileFor(r);return <React.Fragment key={r.key}>{r.head&&<li role="presentation" className="quick-head">{r.head}</li>}<li id={'quick-row-'+i} role="option" aria-selected={i===at} data-done={r.done||undefined}
          onMouseMove={()=>{if(i!==at)setAt(i);}} onClick={()=>run(r)}>
          {r.type==='person'?<Face src={r.picture} name={r.title} size={32}/>:<Tile kind={tile} of={tile?[]:[r.title,r.open?.open?.track]} look={r.look} other={r.type==='track'||r.type==='topic'?'book':'task'} quiet={r.done}/>}
          <span><strong>{r.type==='add'||r.type==='ask'||!text.trim()?r.title:mark(r.title,text).map(([part,hit],n)=>hit?<mark key={n}>{part}</mark>:part)}</strong>{r.detail&&<small>{r.detail}</small>}</span>
          {r.action&&<em className="quick-do">{r.action}</em>}
          {r.task&&i===at?<span className="quick-acts"><button type="button" className="ghost small" tabIndex={-1} onClick={e=>{e.stopPropagation();quick(r,'done');}}>Done</button><button type="button" className="ghost small" tabIndex={-1} onClick={e=>{e.stopPropagation();quick(r,'focus');}}>Focus</button></span>
            :!['add','ask','do','command','tip'].includes(r.type)&&r.group===undefined&&<em>{LABELS[r.type]}</em>}
        </li></React.Fragment>;})}</ul>
      </>}
      {answer&&!sheet&&!done&&!answer.busy&&<div className="quick-after">{answer.error?<>
            <button type="button" className="ghost small" onClick={()=>ask(answer.q)}>Try again</button>
            <button type="button" className="ghost small" onClick={()=>go({open:{kind:'setting',tab:'assistant',find:'Local AI model'}})}>AI settings</button></>:<>
            <button type="button" className="ghost small" onClick={more}>Open in Assistant</button>
            {!answer.draft&&<button type="button" className="ghost small" onClick={()=>{navigator.clipboard.writeText(answer.text);setAnswer(a=>({...a,copied:true}));}}>{answer.copied?'Copied':'Copy'}</button>}</>}</div>}
    </div>
  </div>;
}
