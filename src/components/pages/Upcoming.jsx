import {Tile} from '../ui/Art.jsx';
import {Options} from '../ui/Options.jsx';
import React, { useEffect, useMemo, useState } from "react";
import api from "../../lib/api.js";
import { toggleTaskWithCheer } from "../../lib/celebrate.js";
import {SchedulePlugins} from '../Plugins.jsx';
import ScheduleSettings from '../workspace/ScheduleSettings.jsx';
import {ImageImportModal} from '../ScheduleEditor.jsx';
import { SegmentedTabs } from "../ui/ProductUI.jsx";

// Schedule = the next 7 days of classes and task deadlines.
// Week: a timetable grid (classes placed by time, one colour per subject,
// a now-line, deadlines on top of each day). Agenda: the same days as a list.
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const VIEWS = [
  { key: "week", label: "Week" },
  { key: "agenda", label: "Agenda" },
];
const PX_PER_MIN = 1.05;

// Stable hue per subject so PQT / AI / DAA / DBMS are always the same colour.
function subjectHue(subject = "") {
  let h = 0;
  for (const ch of String(subject).toUpperCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (h * 47) % 360;
}

// "08:00" → 480 (minutes since midnight). Returns -1 if unparsable.
function toMin(hhmm) {
  if (!hhmm) return -1;
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm));
  if (!m) return -1;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}
function fmtMin(m) {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// Local calendar date (toISOString() is UTC, which is "yesterday" here until 05:30).
function localIso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function todayIso() {
  return localIso();
}

function nowMin() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

export default function Upcoming({go}) {
  const [weekDate,setWeekDate]=useState(todayIso());
  const [days,setDays]=useState([]),[workspace,setWorkspace]=useState(null),[error,setError]=useState('');
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [view,setView]=useState(()=>{try{return localStorage.getItem('adret.schedule.view')||'agenda';}catch{return 'agenda';}});
  const [importing,setImporting]=useState(false),[account,setAccount]=useState(false),[timeOff,setTimeOff]=useState(()=>{const open=sessionStorage.getItem('adret.schedule.timeOff')==='1';sessionStorage.removeItem('adret.schedule.timeOff');return open;}),[adding,setAdding]=useState(false);
  const [event,setEvent]=useState({title:'',date:todayIso(),start_time:'18:00',end_time:'18:30',note:''});
  const [quickTitle,setQuickTitle]=useState(''),[quickDue,setQuickDue]=useState('');
  async function reload(){setLoading(true);try{const [schedule,state]=await Promise.all([api.schedule.upcoming(7,weekDate),api.workspace.list()]);setDays(schedule||[]);setWorkspace(state);setError('');}catch(e){setError(e.message);}finally{setLoading(false);}}
  useEffect(()=>{reload();const changed=()=>reload();window.addEventListener('adret:tasks-changed',changed);const off=api.plugins.onChanged(changed);return()=>{off?.();window.removeEventListener('adret:tasks-changed',changed);};},[weekDate]);
  async function act(fn,notice=''){if(busy)return false;setBusy(true);setError('');try{const r=await fn();if(r?.ok===false)throw Error(r.error);await reload();setMessage(notice);return true;}catch(e){setError(e.message);return false;}finally{setBusy(false);}}
  // The timer runs to the end of the block, or for its whole length when it starts early.
  async function start(item){
    const now=new Date(),clock=now.getHours()*60+now.getMinutes(),from=toMin(item.start_time),to=toMin(item.end_time);
    const ok=await act(()=>api.focus.start({title:item.title,outcome:item.title,task_id:item.task_id,planned_minutes:Math.max(5,to-(clock>from&&clock<to-4?clock:from)),checkin_minutes:Number(localStorage.getItem('adret.block.check')??10)}));
    if(ok)go('focus');
  }
  const span=useMemo(()=>{let lo=8*60,hi=18*60;for(const day of days)for(const item of [...(day.classes||[]),...(day.events||[]),...(day.plan||[]).filter(x=>x.time).map(x=>({start_time:x.time,end_time:fmtMin(Math.min(1439,toMin(x.time)+x.minutes))}))]){lo=Math.min(lo,toMin(item.start_time));hi=Math.max(hi,toMin(item.end_time));}return {lo:Math.max(0,Math.floor(lo/60)*60),hi:Math.min(1440,Math.ceil(hi/60)*60)};},[days]);
  const enriched=days.map(d=>({...d,due:d.deadlines||[]}));
  const toggle=(id,anchor,task)=>act(()=>toggleTaskWithCheer(task||{id,completed:false},anchor));
  return <div className="schedule-v3"><div className="schedule-bar">
      <SegmentedTabs items={VIEWS} value={view} onChange={v=>{setView(v);localStorage.setItem('adret.schedule.view',v);}} label="Schedule view"/>
      <input type="date" aria-label="First day shown" value={weekDate} onChange={e=>{if(e.target.value)setWeekDate(e.target.value);}}/>
      {weekDate!==todayIso()&&<button type="button" className="ghost" onClick={()=>setWeekDate(todayIso())}>Today</button>}
      <button type="button" className="primary" onClick={()=>setAdding(adding?false:'block')} aria-expanded={!!adding}>Add</button>
      <Options dots label="Schedule options" width={210}>{close=><div className="menu-list">
        <button type="button" className="ghost small" onClick={()=>{close();setTimeOff(!timeOff);}}>{timeOff?'Hide hours and time off':'Hours and time off'}</button>
        <button type="button" className="ghost small" onClick={()=>{close();setAccount(!account);}}>{account?'Hide college account':'College account'}</button>
        <button type="button" className="ghost small" onClick={()=>{close();setImporting(true);}}>Import from a picture</button>
      </div>}</Options>
    </div>
    {error&&<div className="product-notice error" role="alert">{error}<button type="button" className="ghost small" onClick={reload}>Retry</button></div>}{message&&<div className="product-notice" role="status">{message}</div>}
    <SchedulePlugins quiet={!account} onChanged={reload} go={()=>{sessionStorage.setItem('adret.settings.tab','integrations');go('settings');}}/>
    {timeOff&&<ScheduleSettings schedule={workspace?.schedule} act={act} busy={busy}/>}
    {adding&&<section className="schedule-add">
      <SegmentedTabs label="What to add" items={[{key:'block',label:'Time block'},{key:'deadline',label:'Deadline'}]} value={adding} onChange={setAdding}/>
      {adding==='block'?<form onSubmit={async e=>{e.preventDefault();if(await act(()=>api.schedule.saveEvent(event),'Time block saved.')){setAdding(false);setEvent({...event,title:'',note:''});}}}>
        <label className="wide">What<input autoFocus required maxLength={180} value={event.title} onChange={e=>setEvent({...event,title:e.target.value})}/></label>
        <label>Day<input required type="date" value={event.date} onChange={e=>setEvent({...event,date:e.target.value})}/></label>
        <label>From<input required type="time" value={event.start_time} onChange={e=>setEvent({...event,start_time:e.target.value})}/></label>
        <label>Until<input required type="time" value={event.end_time} onChange={e=>setEvent({...event,end_time:e.target.value})}/></label>
        <label className="wide">Note<input maxLength={1000} value={event.note} onChange={e=>setEvent({...event,note:e.target.value})}/></label>
        <div className="wide"><button type="submit" className="primary" disabled={busy}>Save</button><button type="button" className="ghost" onClick={()=>setAdding(false)}>Cancel</button></div>
      </form>:<form onSubmit={async e=>{e.preventDefault();if(await act(()=>api.tasks.create({title:quickTitle.trim(),deadline:new Date(quickDue).toISOString(),category:'Personal',kind:'task',priority:3}),'Deadline added.')){setAdding(false);setQuickTitle('');setQuickDue('');}}}>
        <label className="wide">What<input autoFocus required value={quickTitle} maxLength={180} onChange={e=>setQuickTitle(e.target.value)}/></label>
        <label className="wide">Due<input type="datetime-local" required value={quickDue} onChange={e=>setQuickDue(e.target.value)}/></label>
        <div className="wide"><button type="submit" className="primary" disabled={busy||!quickTitle.trim()||!quickDue}>Save</button><button type="button" className="ghost" onClick={()=>setAdding(false)}>Cancel</button></div>
      </form>}
    </section>}
    {loading?<p className="muted">Loading your week…</p>:view==='week'?<div className="schedule-week-scroll"><WeekGrid days={enriched} span={span} today={todayIso()} onToggle={toggle}/></div>:<div className="schedule-agenda">{enriched.map(d=><section className={`schedule-day ${d.date===todayIso()?'is-today':''}`} key={d.date}><header><div><strong>{dayLabels(d.date,todayIso()).rel||dayLabels(d.date,todayIso()).dow}</strong><span>{new Date(d.date+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric'})}</span></div>{d.dayOrder&&<small>Day order {d.dayOrder}</small>}</header><div className="schedule-day-body">{d.breaks?.map(b=><div className="schedule-time-off-note" key={b.id}><strong>{b.title}</strong><span>{b.scope==='classes'?'Classes paused':'Routine paused'}</span></div>)}
    {[...(d.classes||[]).map(c=>({...c,type:'class',title:c.subject})),...(d.events||[]).map(e=>({...e,type:'event'})),...(d.plan||[]).filter(p=>p.time).map(p=>({...p,type:'plan',start_time:p.time,end_time:fmtMin(Math.min(1439,toMin(p.time)+p.minutes))}))].sort((a,b)=>a.start_time.localeCompare(b.start_time)).map((item,i)=><article data-done={item.task_done||undefined} className={`schedule-agenda-item type-${item.type}`} key={item.type+':'+(item.id||item.lane_id||i)}><time>{item.start_time}<small>{item.end_time}</small></time><Tile of={[item.title]} other={item.type==='class'?'book':item.type==='plan'?'cube':'calendar'}/><div><strong>{item.title}</strong><span>{item.type==='class'?([item.note!==item.title&&item.note,item.room].filter(Boolean).join(' · ')||'Class'):item.type==='plan'?`${item.minutes} min${item.status==='not_started'?'':' · '+item.status.replaceAll('_',' ')}`:item.task_done?'Done':item.note||(item.contest?'Contest':item.task_id?'Planned':'')}</span></div>{item.contest&&<button className="ghost small" type="button" onClick={()=>api.ext.open(item.url)}>Register ↗</button>}{item.type==='event'&&item.task_id&&!item.task_done&&d.date===todayIso()&&<button className="small" type="button" disabled={busy} onClick={()=>start(item)}>Start</button>}{item.type==='event'&&!item.contest&&<button className="ghost small" type="button" disabled={busy} aria-label={`Remove ${item.title}`} onClick={()=>act(()=>api.schedule.removeEvent(item.id),'Time block removed.')} title="Remove">×</button>}</article>)}
    {d.due.map(t=><label className="schedule-agenda-deadline" key={t.id}><input type="checkbox" disabled={busy} checked={false} onChange={e=>toggle(t.id,e.currentTarget,t)}/><span><strong>{t.title}</strong><small>Due {new Date(t.deadline).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</small></span></label>)}
    {!d.breaks?.length&&!d.plan?.some(p=>p.time)&&!d.classes?.length&&!d.events?.length&&!d.due.length&&<p className="schedule-free-day">No events</p>}</div></section>)}</div>}
    {importing&&<ImageImportModal onClose={()=>setImporting(false)} onImported={n=>{setImporting(false);setMessage(n);reload();}}/>}
  </div>;
}

function dayLabels(iso, today) {
  const dateObj = new Date(iso + "T00:00:00");
  const offset = Math.round((dateObj - new Date(today + "T00:00:00")) / 86400000);
  return {
    dow: DOW[dateObj.getDay()],
    day: dateObj.getDate(),
    rel: offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : null,
    long: dateObj.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }),
  };
}

function WeekGrid({ days, span, today, onToggle }) {
  const height = (span.hi - span.lo) * PX_PER_MIN;
  const hours = [];
  for (let m = span.lo; m <= span.hi; m += 60) hours.push(m);
  const now = nowMin();
  return (
    <div className="week-grid card" style={{ "--cols": days.length }}>
      <div className="week-head">
        <div />
        {days.map((d) => {
          const l = dayLabels(d.date, today);
          return (
            <div key={d.date} className={"week-day-head" + (d.date === today ? " today" : "") + (!d.dayOrder ? " off" : "")}>
              <span className="week-dow">{l.rel || l.dow}</span>
              <span className="week-date">{l.day}</span>
              <span className="week-order">{d.breaks?.length?d.breaks[0].title:d.dayOrder ? `Day ${d.dayOrder}` : ""}</span>
            </div>
          );
        })}
      </div>

      <div className="week-due-row">
        <div className="week-axis-label">Due</div>
        {days.map((d) => (
          <div key={d.date} className="week-due-cell">
            {d.due.slice(0, 3).map((t) => (
              <label key={t.id} className={"week-due" + (t.priority <= 2 ? " urgent" : "")} title={`${t.title} · P${t.priority}`}>
                <input type="checkbox" checked={!!t.completed} onChange={(e) => onToggle(t.id, e.currentTarget, t)} />
                <span>{t.title}</span>
              </label>
            ))}
            {d.due.length > 3 && <small className="muted">+{d.due.length - 3} more</small>}
          </div>
        ))}
      </div>

      <div className="week-body" style={{ height: height + 12 }}>
        <div className="week-axis">
          {hours.map((m) => (
            <span key={m} style={{ top: (m - span.lo) * PX_PER_MIN }}>{fmtMin(m)}</span>
          ))}
        </div>
        {days.map((d) => {
          const isToday = d.date === today;
          return (
            <div key={d.date} className={"week-col" + (isToday ? " today" : "")}>
              {hours.map((m) => <i key={m} className="week-hline" style={{ top: (m - span.lo) * PX_PER_MIN }} />)}
              {(d.classes || []).map((c) => {
                const s = toMin(c.start_time), e = toMin(c.end_time);
                if (s < 0 || e <= s) return null;
                const past = isToday && e <= now;
                const current = isToday && s <= now && now < e;
                return (
                  <div
                    key={c.id}
                    className={"week-class" + (past ? " past" : "") + (current ? " now" : "") + (c.override_status ? " changed" : "")}
                    style={{ top: (s - span.lo) * PX_PER_MIN, height: Math.max(22, (e - s) * PX_PER_MIN - 3), "--h": subjectHue(c.subject) }}
                    title={[c.subject, `${c.start_time}–${c.end_time}`, c.code, c.room, c.faculty].filter(Boolean).join(" · ")}
                  >
                    <strong>{c.subject}</strong>
                    <span>{c.start_time}–{c.end_time}{c.room ? ` · ${c.room}` : ""}</span>
                    {c.kind === "lab" && <em>lab</em>}
                    {c.kind === "tutorial" && <em>tut</em>}
                  </div>
                );
              })}
              {[...(d.events||[]).map(e=>({...e,key:'event-'+e.id,time:e.start_time,minutes:toMin(e.end_time)-toMin(e.start_time)})),...(d.plan||[]).filter(p=>p.time).map(p=>({...p,key:'plan-'+p.lane_id}))].map(item=><div key={item.key} className="week-class personal-block" style={{top:(toMin(item.time)-span.lo)*PX_PER_MIN,height:Math.max(25,item.minutes*PX_PER_MIN-3),'--h':250}} title={`${item.title} · ${item.time}`}><strong>{item.title}</strong><span>{item.time} · {item.minutes}m</span></div>)}
              {isToday && now >= span.lo && now <= span.hi && (
                <i className="week-now" style={{ top: (now - span.lo) * PX_PER_MIN }} />
              )}
              {!(d.classes || []).length && <div className="week-free">{d.dayOrder ? "Free" : ""}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
