import {Spot,Tile} from '../ui/Art.jsx';
import StudyDesk from '../workspace/StudyDesk.jsx';
import Projects from '../workspace/Projects.jsx';
import {usePage} from '../ui/Options.jsx';
import FocusReturnBar from '../FocusReturnBar.jsx';
import Fold from '../ui/Fold.jsx';
import FirstSteps from '../workspace/FirstSteps.jsx';
import DayHeader from '../workspace/DayHeader.jsx';
import {TimeSummary} from '../workspace/TimeSummary.jsx';
import {FitnessLine} from '../workspace/FitnessLine.jsx';
import {useSessionLog,duration} from '../../hooks/useSessionLog.js';
import React, { useEffect, useRef, useState } from 'react';
import api from '../../lib/api.js';
import Suggestion from '../workspace/Suggestion.jsx';
import {StepsButton,StepList} from '../workspace/StepList.jsx';
import useListMotion from '../../hooks/useListMotion.js';
import {editTask,lookOf,useTaskLists} from '../../hooks/useTaskLists.js';
import QuickFocus from '../workspace/QuickFocus.jsx';
import ProjectTask from '../workspace/ProjectTask.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {Tracks,OtherTasks} from '../workspace/WorkLists.jsx';
import {Options} from '../ui/Options.jsx';
import {CheckButton} from '../workspace/WorkspaceControls.jsx';
const WEEKDAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const TABS = ['Today', 'Projects', 'Learning'];
const isProject = lane => ['project', 'hackathon'].includes(lane.kind);
const TYPES = ['academics', 'learning', 'project', 'hackathon', 'practice', 'research', 'life'];
const label = s => s.charAt(0).toUpperCase() + s.slice(1);
const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const EMPTY = {
  lanes: [],
  tasks: [],
  picks: [], recaps: [], projects: []
};
const blankLane = {
  title: '',
  kind: 'learning',
  status: 'active',
  outcome: '',
  next_step: '',
  due: '',
  primary_track: 0, reminder_time:'', target_minutes:25, weekdays:[1,2,3,4,5,6], plan_order:10
};
// The page is a size container, which would trap a fixed overlay inside it. The
// top layer keeps the editor centred on the window however long the page is.
const showOnTop = box => { if (box && !box.matches(':popover-open')) box.showPopover(); };
function Field({
  title,
  children
}) {
  return <label className="ws-field"><span>{title}</span>{children}</label>;
}
function Empty({
  children
}) {
  return <div className="ws-empty">{children}</div>;
}
export default function Workspace({
  go
}) {
  const [data, setData] = useState(EMPTY);
  const [tab, setTab] = useState(() => {try {const saved=sessionStorage.getItem('adret.workspaceTab');sessionStorage.removeItem('adret.workspaceTab');return TABS.includes(saved)?saved:'Today';} catch {return 'Today';}});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded,setExpanded]=useState(false);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState(null);
  const [form, setForm] = useState({});
  const [taskTitle, setTaskTitle] = useState('');
  const [adding,setAdding]=useState(false),[openSteps,setOpenSteps]=useState(null);
  const lists=useTaskLists(),queueRef=useListMotion();
  const [search, setSearch] = useState('');
  const [timer, setTimer] = useState(null);
  const [focusRequest,setFocusRequest]=useState(null);
  const {data:log,error:logError}=useSessionLog({withTasks:true});
  const [goal,setGoal]=useState(0);
  const [today,setToday]=useState(localDay);
  useEffect(()=>{
    const id=setInterval(()=>{const day=localDay();if(day!==today){setToday(day);load();}},15000);
    return ()=>clearInterval(id);
  },[today]);
  const [daily,setDaily]=useState(null);
  const dialogRef = useRef(null);
  const openerRef = useRef(null);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const ready = !!api?.workspace;
  async function load() {
    if (!ready) {
      setError('This view needs the updated desktop app. Restart it after installing this build.');
      setLoading(false);
      return;
    }
    try {
      setData(await api.workspace.list());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(()=>{
    const show=e=>{if(tab!=='Projects')sessionStorage.setItem('adret.projectSearch',e.detail);setTab('Projects');};
    window.addEventListener('adret:projects',show);
    return()=>window.removeEventListener('adret:projects',show);
  },[tab]);
  useEffect(()=>{const show=()=>{setTab('Today');setTimeout(()=>setTab('Learning'));};window.addEventListener('adret:learning',show);return()=>window.removeEventListener('adret:learning',show);},[]);
  useEffect(()=>{const home=()=>{setTab('Today');setSearch('');};window.addEventListener('adret:home',home);return()=>window.removeEventListener('adret:home',home);},[]);
  useEffect(() => {
    load();
    api?.timer?.active?.().then(setTimer).catch(() => {});
    const off = api?.timer?.onUpdate?.(t=>{setTimer(t);if(!t)load();});
    const refresh = () => { load(); api?.timer?.active?.().then(setTimer).catch(() => {}); };
    window.addEventListener('focus', refresh);
    window.addEventListener('adret:tasks-changed', refresh);

    return () => {
      off?.();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('adret:tasks-changed', refresh);

    };
  }, []);
  useEffect(()=>{if(ready){let current=true;api.workspace.daily(today).then(v=>{if(current)setDaily(v);}).catch(e=>{if(current)setError(e.message);});return ()=>{current=false;};}},[data,today]);
  useEffect(() => {
    if (!editor) return;
    const key = e => {
      if (e.key === 'Escape' && !busyRef.current) {
        e.stopPropagation();
        setEditor(null);
      }
      if (e.key === 'Tab') {
        const items = [...dialogRef.current.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')];
        const first = items[0],
          last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      openerRef.current?.focus();
    };
  }, [editor]);
  async function act(fn, message = '') {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await fn();
      if (result?.ok === false) throw Error(result.error || 'Could not finish that action');
      if (result?.lanes) setData(result);else await load();
      if(result?.completed!==undefined || result?.id&&result?.title)window.dispatchEvent(new Event('adret:tasks-changed'));
      if (message) setNotice(message);
      return true;
    } catch (e) {
      setError(e.message || 'Could not save. Please try again.');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  useEffect(()=>{if(notice){const id=setTimeout(()=>setNotice(''),3000);return()=>clearTimeout(id);}},[notice]);
  useEffect(()=>{
    if(tab!=='Projects'||!data)return;
    const raw=sessionStorage.getItem('adret.newProject');
    if(!raw)return;
    sessionStorage.removeItem('adret.newProject');
    try{
      const {title,outcome,next_step}=JSON.parse(raw);
      edit('lane',{...blankLane,kind:'project',title,outcome,next_step});
    }catch{setError('Could not load the repository.');}
  },[tab,!!data]);
  function edit(type, value) {
    openerRef.current = document.activeElement;
    setError('');
    setEditor(type);
    setForm({
      ...value
    });
  }
  function change(key, value) {
    setForm(f => ({
      ...f,
      [key]: value
    }));
  }
  async function save(e) {
    e.preventDefault();
    if (await act(() => api.workspace.saveLane(form), 'Saved.')) setEditor(null);
  }
  async function addTask(e) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    if (await act(() => api.tasks.create({
      title: taskTitle.trim(),
      category: 'Deep work',
      estimated_minutes: 25,
      source: 'workspace'
    }))) {setTaskTitle('');setSearch('');setAdding(false);}
  }
  function start(task,minutes){setFocusRequest({task,minutes,at:Date.now()});}
  async function openLink(url) {
    if (!url) return;
    await act(() => api.ext.open(url));
  }
  const picks = data.picks.map(id => data.tasks.find(t => t.id === id)).filter(Boolean);

  const active = data.lanes.filter(l => l.status === 'active');
  const cards = data.lanes.filter(l => tab === 'Learning' ? !isProject(l) : isProject(l));
  if (tab === 'Learning') cards.sort((a,b)=>a.plan_order-b.plan_order||a.id-b.id);
  const openTasks = data.tasks.filter(t => t.kind !== 'class-template' && t.title.toLowerCase().includes(search.toLowerCase()));
  // Projects sit in the same list as tasks. A step that is already a task is shown once, as its project.
  const projectRows=(data.projects||[]).filter(r=>(r.title+' '+r.project).toLowerCase().includes(search.toLowerCase())).map(row=>({row,id:row.task_id,key:'project-'+row.lane_id}));
  const steps=new Set((data.projects||[]).map(r=>r.task_id));
  const rows=[...projectRows,...openTasks.filter(t=>!steps.has(t.id)).map(task=>({task,id:task.id,key:task.id}))];
  // The running task leads, then pins, then the three most pressing things. Anything due more than two weeks out waits below undated work.
  const later=new Date(today+'T12:00:00');later.setDate(later.getDate()+14);
  const farOff=later.toLocaleDateString('en-CA');
  const dueOn=item=>item.row?item.row.due:item.task.deadline?.slice(0,10);
  const pressing=rows.filter(i=>dueOn(i)&&dueOn(i)<=today&&!data.picks.includes(i.id)).sort((a,b)=>(a.task?.priority||3)-(b.task?.priority||3)||dueOn(a).localeCompare(dueOn(b))).slice(0,3);
  const place=item=>{
    if(timer?.task_id&&timer.task_id===item.id)return -1;
    const at=data.picks.indexOf(item.id);
    if(at>=0)return at;
    const urgent=pressing.indexOf(item);
    return urgent>=0?10+urgent:item.task?.deadline?.slice(0,10)>farOff?21:20;
  };
  const queue=rows.sort((a,b)=>place(a)-place(b));
  const [queueRows,queuePager]=usePage(queue,8,search+'-'+expanded);
  const tomorrow=new Date(today+'T12:00:00');tomorrow.setDate(tomorrow.getDate()+1);
  const dueText=date=>!date?'':date===today?'Due today':date===tomorrow.toLocaleDateString('en-CA')?'Due tomorrow':
    (date<today?'Overdue · ':'Due ')+new Date(date+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
  function openStudy(group){
    sessionStorage.setItem('study.group',group||'Dated plan');setTab('Learning');
  }
  const projects=<Projects key={tab} studyLanes={data.studyLanes||[]} openStudy={openStudy} cards={cards} linked={data.linkedTasks||[]}
      busy={busy} timer={timer} act={act} edit={lane=>edit('lane',lane||{...blankLane,kind:'project'})}
      focus={(area,linked)=>{const task=linked&&!linked.completed?data.tasks.find(t=>t.id===linked.id):null;
        setFocusRequest({area,task,minutes:Math.min(240,Math.max(5,area.target_minutes||25)),at:Date.now()});setTab('Today');}} go={go}/>;
  return <div className="ws-page home-workspace">
    <DayHeader openSchedule={()=>go('plan-schedule')} tab={tab} setGoal={setGoal}>
      <SegmentedTabs label="Workspace views" value={tab} onChange={next=>{setTab(next);setSearch('');}}
        items={TABS.map(key=>({key,label:key}))}/>
    </DayHeader>
    {tab!=='Today'&&timer&&<FocusReturnBar go={()=>{setSearch('');setTab('Today');}}/>}
    {error && <div className="ws-notice ws-error" role="alert">{error}<button type="button" className="ghost small" onClick={load}>Retry</button></div>}
    {notice && <div className="ws-notice" role="status">{notice}</div>}
    {loading ? <Empty>Opening your workspace…</Empty> : <>
    {tab === 'Today' && <>
      {logError&&<p role="alert">{logError}</p>}
      <FirstSteps go={go} lanes={data.lanes} act={act}/>
      <TimeSummary compact log={log} timer={timer} goal={goal}><FitnessLine go={go}/></TimeSummary>
      {daily?.paused&&<div className="ws-notice">Time off · {daily.breaks[0].title}<button className="ghost small" onClick={()=>{sessionStorage.setItem('adret.schedule.timeOff','1');go('plan-schedule');}}>Manage</button></div>}
      <Suggestion refresh={data} busy={busy||!!timer} start={start}/>
      <div className="day-layout">
        <div className="day-queue">
          <Fold name="today.queue" title="Up next" initial summary={queue.length+' open'}>
          <div className="block-between queue-tools">
          {(queue.length>6||expanded)&&<button className="ghost small" aria-expanded={expanded} onClick={()=>{setExpanded(!expanded);setSearch('');}}>{expanded?'Show less':'All tasks'}</button>}
            <button className="ghost small" aria-expanded={adding} onClick={()=>setAdding(!adding)}>{adding?'Cancel':'+ Task'}</button>
            <button className="ghost small" onClick={()=>edit('lane',{...blankLane,kind:'project'})}>+ Project</button>
            <button className="ghost small" onClick={()=>go('plan')}>Planner →</button></div>
          {adding&&<form className="add-line" onSubmit={addTask}><input autoFocus aria-label="New task" value={taskTitle} onChange={e=>setTaskTitle(e.target.value)} placeholder="Task title" maxLength={180}/>
            <button className="ghost" type="submit" disabled={busy||!taskTitle.trim()}>Add</button></form>}
          {expanded&&<input aria-label="Search tasks" value={search} placeholder="Find a task…" onChange={e=>setSearch(e.target.value)}/>}
          {!queue.length&&(search?<p>No matches.</p>:<Spot name="summit">Nothing open. Add a task or a project.</Spot>)}
          <div className="list-motion" ref={queueRef}>{(expanded?queueRows:queue.slice(0,6)).map(({row,task:t,id,key})=>{
            const pinned=data.picks.includes(id),seconds=log?.taskSeconds?.[id]||0;
            const due=dueText(row?row.due:t.deadline?.slice(0,10));
            if(row)return <div data-row={key} key={key}><ProjectTask row={row} lane={data.lanes.find(l=>l.id===row.lane_id)} busy={busy} timer={timer} pinned={pinned} canPin={picks.length<3} act={act} start={start}
              detail={[due,row.track?row.minutes+' min':'',row.track?row.left:'',seconds?duration(seconds)+' spent':''].filter(Boolean).join(' · ')}
              open={()=>{if(row.daily||row.track){openStudy(row.track?row.project:'');return;}sessionStorage.setItem('adret.projectSearch',row.project);setTab('Projects');}}/></div>;
            const running=timer?.task_id===t.id;
            const steps=t.steps||[],next=steps.find(s=>!s.d);
            return <article className="queue-item" key={t.id} data-row={t.id}>
              <CheckButton label={'Complete '+t.title} disabled={busy} onClick={()=>act(()=>api.tasks.toggle(t.id),'Task completed.')}/>
              <Tile of={[t.title,t.category]} look={lookOf(t,lists)}/>
              <button type="button" className="row-open" onClick={()=>editTask({id:t.id})}>
                <strong>{t.title}</strong><small>{[running?'Running now':'',next?'Next: '+next.t:t.category||'Task',due,seconds?duration(seconds)+' spent':'',t.estimated_minutes?duration(t.estimated_minutes*60)+' planned':''].filter(Boolean).join(' · ')}</small>
                {seconds>0&&t.estimated_minutes>0&&<progress aria-label={'Time against estimate for '+t.title} max={t.estimated_minutes*60} value={seconds}/>}</button>
              {steps.length>0?<StepsButton steps={steps} title={t.title} open={openSteps===t.id} onClick={()=>setOpenSteps(openSteps===t.id?null:t.id)}/>
                :!timer&&<button type="button" className="ghost small row-start" disabled={busy} aria-label={'Start '+t.title} onClick={()=>start(t)}>Start</button>}
              <Options dots label={'Options for '+t.title} width={190}>{close=><>
                <button className="ghost small" disabled={busy||!!timer} onClick={()=>{close();start(t);}}>Set timer</button>
                <button className="ghost small" disabled={busy||!pinned&&picks.length>=3} onClick={()=>{close();act(()=>api.workspace.pick(t.id,!pinned));}}>{pinned?'Unpin':'Pin to top'}</button>
                <button className="ghost small" onClick={()=>{close();editTask({id:t.id});}}>Edit</button>
              </>}</Options>
              {openSteps===t.id&&steps.length>0&&<StepList steps={steps} save={next=>act(()=>api.tasks.update(t.id,{steps:next}))}/>}
            </article>;
          })}</div>
          {expanded&&queuePager}
          </Fold>
        </div>
        <QuickFocus tasks={data.tasks.filter(t=>t.kind!=='class-template')} areas={active} request={focusRequest} pageBusy={busy} preferred={picks[0]} log={log}/>
      </div>
    </>}
    {tab==='Learning'&&<>
      <StudyDesk order={cards.map(l=>l.title)} today={today} go={go} act={act} busy={busy} timer={timer} refresh={data} openLink={openLink}
        lanes={cards} edit={lane=>edit('lane',lane||{...blankLane,kind:'learning'})}
        focus={(task,minutes)=>{setFocusRequest({task,minutes,at:Date.now()});setTab('Today');}}/>
    </>}
    {tab==='Projects'&&<>
      {projects}
      <Tracks lanes={active.filter(l=>!isProject(l))} refresh={data} openStudy={openStudy} all={()=>setTab('Learning')}/>
      <OtherTasks tasks={data.tasks.filter(t=>t.kind!=='class-template'&&!steps.has(t.id)&&!(data.linkedTasks||[]).some(l=>l.id===t.id))} running={timer?.task_id} act={act} busy={busy} dueText={dueText} go={go}/>
    </>}
    </>}
    {editor && <div className="ws-scrim ws-top-layer" popover="manual" ref={showOnTop} onClick={e => {
      if (e.target === e.currentTarget && !busy) setEditor(null);
    }}><form ref={dialogRef} className="ws-dialog" onSubmit={save} role="dialog" aria-modal="true" aria-labelledby="ws-edit-title"><div className="ws-section-head"><h2 id="ws-edit-title">{form.id ? 'Edit' : 'New'} {editor === 'lane' ? (isProject(form)?'project':'track') : editor}</h2><button type="button" className="ghost" aria-label="Close editor" disabled={busy} onClick={() => setEditor(null)}>×</button></div>
      <section className="form-card">
        <Field title="Title"><input autoFocus required maxLength={180} value={form.title || ''} onChange={e => change('title',e.target.value)} /></Field>
        <div className="form-pair"><Field title="Type"><select value={form.kind} onChange={e => change('kind', e.target.value)}>{TYPES.map(t => <option key={t} value={t}>{label(t)}</option>)}</select></Field>
          {editor === 'lane' && <Field title="State"><select value={form.status} onChange={e => change('status', e.target.value)}>{['active', 'parked', 'completed'].map(t => <option key={t} value={t}>{label(t)}</option>)}</select></Field>}</div>
      </section>
      {editor === 'lane' && <><section className="form-card">
        <Field title={form.outcome?.startsWith("https://github.com/")?"Repository URL":"Goal"}><textarea rows={1} placeholder="What done looks like" value={form.outcome} onChange={e => change('outcome', e.target.value)} /></Field>
        <Field title="Next step"><textarea rows={1} value={form.next_step} onChange={e => change('next_step', e.target.value)} /></Field>
        <Field title="Deadline"><input type="date" value={form.due} onChange={e => change('due', e.target.value)} /></Field>
        {form.kind === 'learning' && <label className="ws-inline"><input type="checkbox" checked={!!form.primary_track} onChange={e => change('primary_track', e.target.checked ? 1 : 0)} />Main course</label>}
      </section>
      <section className="form-card">
        <div className="ws-field"><span>Days you work on it</span><div className="track-days form-days" role="group" aria-label="Days you work on it">{[1,2,3,4,5,6,0].map(i=>{const on=(form.weekdays||[]).includes(i);return <button type="button" key={i} aria-label={WEEKDAYS[i]} aria-pressed={on} onClick={()=>change('weekdays',on?form.weekdays.filter(n=>n!==i):[...(form.weekdays||[]),i])}>{WEEKDAYS[i][0]}</button>;})}</div></div>
        <div className="form-pair"><Field title="Minutes each time"><input type="number" min="0" max="720" value={form.target_minutes} onChange={e=>change('target_minutes',Number(e.target.value))}/></Field>
          <Field title="Remind me at"><input type="time" value={form.reminder_time||''} onChange={e=>change('reminder_time',e.target.value)}/></Field></div>
      </section></>}
      {error && <p role="alert" className="ws-error">{error}</p>}<div className="ws-card-actions"><button type="button" className="ghost" disabled={busy} onClick={() => setEditor(null)}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div></form></div>}
  </div>;
}
