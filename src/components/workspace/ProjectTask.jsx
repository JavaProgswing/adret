import {Tile} from '../ui/Art.jsx';
import React,{useState} from 'react';
import api from '../../lib/api.js';
import {Options} from '../ui/Options.jsx';
import {CheckButton} from './WorkspaceControls.jsx';

// A project on Today is worked like any other task: tick it, time it, or say what comes next.
export default function ProjectTask({row,lane,detail,busy,timer,pinned,canPin,act,start,open}) {
  const [step,setStep]=useState(null);
  const payload={lane:row.lane_id,title:row.title};
  const minutes=row.track?row.minutes:undefined;
  async function withTask(use){
    let task=row.task_id&&{id:row.task_id,title:row.title};
    if(!task&&!await act(async()=>task=await api.workspace.projectStep(payload)))return;
    use(task);
  }
  async function save(event){
    event.preventDefault();
    if(await act(()=>api.workspace.nextTask({id:row.lane_id,previous:lane.next_step,step:step.trim()}))){
      setStep(null);window.dispatchEvent(new Event('adret:tasks-changed'));
    }
  }
  if(step!==null)return <form className="add-line queue-step" onSubmit={save}>
    <input autoFocus aria-label={'Next step for '+row.project} placeholder={'Next step for '+row.project} maxLength={180} value={step} onChange={e=>setStep(e.target.value)}
      onKeyDown={e=>{if(e.key==='Escape')setStep(null);}}/>
    <button className="ghost" type="submit" disabled={busy||!step.trim()}>Save</button>
    <button className="ghost" type="button" onClick={()=>setStep(null)}>Cancel</button>
  </form>;
  return <article className="queue-item">
    <CheckButton label={row.track?'Finish this sitting: '+row.step:row.title?'Complete '+row.title:'No step to complete for '+row.project} disabled={busy||!row.title}
      onClick={()=>act(()=>api.workspace.projectStep({...payload,done:true}),row.track?'Done for today.':'Step done.')}/>
    <Tile of={[row.project,row.title]} other="cube"/>
    <button type="button" className="row-open" onClick={open}>
      <strong>{row.title||(row.started||row.daily?'What’s next?':'What’s the first step?')}</strong>
      <small>{row.project}{detail&&' · '+detail}</small>
      {row.step&&<small>{row.step}</small>}</button>
    {!row.title?<button className="ghost small" disabled={busy} onClick={()=>setStep('')}>Add step</button>:
      <Options dots label={'Options for '+row.project} width={190}>{close=><>
        <button className="ghost small" disabled={busy||!!timer} onClick={()=>{close();withTask(task=>start(task,minutes));}}>Set timer</button>
        <button className="ghost small" disabled={busy||!pinned&&!canPin} onClick={()=>{close();withTask(task=>act(()=>api.workspace.pick(task.id,!pinned)));}}>{pinned?'Unpin':'Pin to top'}</button>
        <button className="ghost small" onClick={()=>{close();open();}}>{row.track?'Open checklist':row.daily?'Daily checklist':'Open project'}</button>
        <button className="ghost small" disabled={busy} onClick={()=>{close();act(()=>api.workspace.saveLane({id:row.lane_id,status:'parked'}),row.project+' parked. Resume it from '+(row.track?'Learning.':'Projects.'));}}>Park {row.track?'track':'project'}</button>
      </>}</Options>}
  </article>;
}
