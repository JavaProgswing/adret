import {duration as elapsed} from '../../hooks/useSessionLog.js';
import React, {useEffect, useState} from 'react';
import api from '../../lib/api.js';
import {CheckButton} from './WorkspaceControls.jsx';

export const WEEKDAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const STATES = {not_started:'Not started',in_progress:'In progress',done:'Done',rest:'Intentional rest'};
export const duration = n => n>=60?`${Math.floor(n/60)}h${n%60?` ${n%60}m`:''}`:`${n}m`;

function ProgressRow({row,date,act,busy,slot,paused}) {
  const {lane,progress}=row;
  const [draft,setDraft]=useState(progress);
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>setDraft(progress),[date,progress.status,progress.minutes,progress.note]);
  const dirty=draft.status!==progress.status||String(draft.minutes)!==String(progress.minutes)||draft.note!==progress.note;
  const persist=(value=draft)=>act(()=>api.workspace.saveProgress({...value,date,lane_id:lane.id}),'Progress saved.');
  const target=progress.target_minutes??lane.target_minutes;
  return <article className={`ws-progress-row ${progress.status==='done'?'is-done':''}`}>
    <CheckButton checked={progress.status==='done'} label={`${progress.status==='done'?'Reopen':'Mark done'}: ${lane.title}`} disabled={busy} onClick={()=>persist({...draft,status:progress.status==='done'?'in_progress':'done'})}/>

    <div className="ws-progress-body"><div className="ws-section-head"><div><strong>{lane.title}</strong><small>{paused?'Optional today':`${target}m planned`}{slot?.time?` · around ${slot.time}`:''} · {elapsed(progress.minutes*60+(progress.timer_seconds||0))} recorded{progress.timer_seconds?' · '+elapsed(progress.timer_seconds)+' timed':''}</small></div><span className="ws-state">{STATES[progress.status]}</span></div>
      <p className="ws-help">{lane.next_step}</p>
      <button type="button" className="ghost small ws-log-toggle"  aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Close log':'Log effort'}</button>
      {expanded&&<div className="ws-progress-fields"><label><span>Manual minutes</span><input type="number" min="0" max="1440" aria-label={`Minutes for ${lane.title}`} disabled={busy} value={draft.minutes} onChange={e=>setDraft({...draft,minutes:e.target.value})}/></label><label><span>State</span><select aria-label={`Progress state for ${lane.title}`} disabled={busy} value={draft.status} onChange={e=>{const next={...draft,status:e.target.value};setDraft(next);}}>{Object.entries(STATES).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label><label className="ws-progress-note"><span>What changed, or what blocked you?</span><input maxLength={2000} disabled={busy} aria-label={`Progress note for ${lane.title}`} placeholder="A result, a lesson, or a blocker." value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label></div>}
      {dirty&&<button className="ghost small" type="button" disabled={busy} onClick={()=>persist()}>Save log</button>}
    </div>
  </article>;
}

export function DailyProgress({daily,date,act,busy,areas=[]}) {
  const [extra,setExtra]=useState('');
  return <section className="ws-daily-progress">
    {daily&&<><div className="ws-progress-summary"><strong>{daily.paused?'Time off · optional check-ins':`${daily.done}/${daily.total} areas done`}</strong><span>{elapsed(daily.minutes*60+(daily.timer_seconds||0))} recorded / {duration(daily.target)} planned</span>{daily.rest>0&&<span>{daily.rest} intentional rest</span>}</div><div className="ws-progress-meter" role="progressbar" aria-label="Areas completed" aria-valuemin="0" aria-valuemax={daily.total||1} aria-valuenow={daily.done}><span style={{width:`${daily.total?100*daily.done/daily.total:0}%`}}/></div>
      <p className="ws-help">Timers linked to an area count automatically. Add only time spent outside the timer here.</p>
      {!daily.rows.length?<div className="ws-empty">Nothing scheduled. Set planned days when you edit a project or track.</div>:daily.rows.map(row=><ProgressRow key={`${date}:${row.lane.id}`} row={row} date={date} act={act} busy={busy} slot={daily.slots?.find(s=>s.lane_id===row.lane.id)} paused={!!daily.paused}/>)}
      <div className="ws-extra-area"><select aria-label="Log an unscheduled area" value={extra} onChange={e=>setExtra(e.target.value)}><option value="">Log an unscheduled area…</option>{areas.filter(l=>!daily.rows.some(r=>r.lane.id===l.id)).map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select><button type="button" className="ghost small" disabled={busy||!extra} onClick={async()=>{if(await act(()=>api.workspace.saveProgress({date,lane_id:Number(extra),status:'in_progress'})))setExtra('');}}>Add check-in</button></div>
    </>}
  </section>;
}

export function ProgressHistory({daily}) {
  if(!daily?.history?.rows.length)return null;
  return <section className="ws-history"><div className="ws-history-scroll"><table><thead><tr><th scope="col">Area</th>{daily.history.days.map(d=><th scope="col" key={d}>{new Date(d+'T12:00:00').toLocaleDateString([],{weekday:'short',day:'numeric'})}</th>)}</tr></thead><tbody>{daily.history.rows.map(r=><tr key={r.id}><th scope="row">{r.title}</th>{r.days.map((p,i)=><td key={i}><span className={`ws-history-cell ${p?.status||'unlogged'}`} title={p?`${STATES[p.status]} · ${elapsed(p.minutes*60+(p.timer_seconds||0))}${p.note?` · ${p.note}`:''}`:daily.history.breaks?.includes(daily.history.days[i])?'Time off':'No log'}>{p?.status==='done'?'✓':p?.status==='in_progress'?'Partial':p?.status==='rest'?'Rest':daily.history.breaks?.includes(daily.history.days[i])?'Off':'—'}<small>{p?.minutes||p?.timer_seconds?`${elapsed(p.minutes*60+(p.timer_seconds||0))}`:''}</small></span></td>)}</tr>)}</tbody></table></div></section>;
}
