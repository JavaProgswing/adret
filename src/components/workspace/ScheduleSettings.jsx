import Fold from '../ui/Fold.jsx';
import React, {useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {localDay} from './WorkspaceControls.jsx';

export default function ScheduleSettings({schedule,act,busy}) {
  const [prefs,setPrefs] = useState(schedule?.settings || {});
  const [holiday,setHoliday] = useState({title:'',kind:'holiday',scope:'all',start_date:localDay(),end_date:localDay()});
  useEffect(()=>setPrefs(schedule?.settings||{}),[JSON.stringify(schedule?.settings)]);
  if (!schedule) return null;
  const dirty=JSON.stringify(prefs)!==JSON.stringify(schedule.settings);
  const days=schedule.breaks.filter(b=>b.end_date>=localDay()).sort((a,b)=>a.start_date.localeCompare(b.start_date));
  return <section className="ws-schedule-settings">
    <Fold name="schedule.hours" title="Hours & reminders" summary={dirty?'Unsaved changes':prefs.enabled?'Weekdays '+prefs.weekday_start+'–'+prefs.weekday_end+' · Weekends '+prefs.weekend_start+'–'+prefs.weekend_end:'Reminders off'}>
    <form onSubmit={e=>{e.preventDefault();act(()=>api.workspace.saveSettings(prefs),'Your reminder schedule is saved.');}}>
      <label className="ws-context-toggle"><input type="checkbox" disabled={busy} checked={!!prefs.enabled} onChange={e=>setPrefs({...prefs,enabled:e.target.checked})}/>Remind me to start scheduled areas</label>
      <div className="ws-window-grid">{[['weekday','Weekdays'],['weekend','Weekends']].map(([key,title])=><fieldset key={key}><legend>{title}</legend><label><span>From</span><input type="time" required disabled={busy} value={prefs[key+'_start']||''} onChange={e=>setPrefs({...prefs,[key+'_start']:e.target.value})}/></label><label><span>Until</span><input type="time" required disabled={busy} value={prefs[key+'_end']||''} onChange={e=>setPrefs({...prefs,[key+'_end']:e.target.value})}/></label></fieldset>)}</div>
      {dirty&&<button type="submit" disabled={busy}>Save reminder hours</button>}
    </form>
    <p className="ws-help">Local time. Reminders wait for classes and timers to end. They need this app running with notifications on.</p>
    </Fold>
    <Fold name="schedule.breaks" title="Holidays, leave & semester breaks" summary={days.length?days[0].title+' · '+days[0].start_date+' – '+days[0].end_date:'No upcoming time off'}>
      <form onSubmit={async e=>{e.preventDefault();if(await act(()=>api.workspace.saveBreak(holiday),'Time off saved. Your routine will resume after the last day.'))setHoliday({...holiday,title:''});}}>
        <div className="ws-two-fields"><label className="ws-field"><span>Time off</span><select disabled={busy} value={holiday.kind} onChange={e=>setHoliday({...holiday,kind:e.target.value,scope:['leave','semester_break'].includes(e.target.value)?'classes':'all'})}><option value="holiday">Holiday</option><option value="break">Personal break</option><option value="leave">Leave</option><option value="semester_break">Semester break</option></select></label><label className="ws-field"><span>Label (optional)</span><input maxLength={120} disabled={busy} value={holiday.title} placeholder="Travel, rest, family time…" onChange={e=>setHoliday({...holiday,title:e.target.value})}/></label></div>
        <div className="ws-two-fields"><label className="ws-field"><span>First day</span><input type="date" required disabled={busy} value={holiday.start_date} onChange={e=>setHoliday({...holiday,start_date:e.target.value,end_date:holiday.end_date<e.target.value?e.target.value:holiday.end_date})}/></label><label className="ws-field"><span>Last day, included</span><input type="date" required min={holiday.start_date} disabled={busy} value={holiday.end_date} onChange={e=>setHoliday({...holiday,end_date:e.target.value})}/></label></div>
        <label className="ws-field"><span>What pauses?</span><select disabled={busy} value={holiday.scope} onChange={e=>setHoliday({...holiday,scope:e.target.value})}><option value="all">My full routine and classes</option><option value="classes">Classes only</option></select></label><button type="submit" disabled={busy} className="ghost">Add time off</button>
      </form>
      <div className="ws-break-list">{schedule.breaks.map(b=><div key={b.id}><div><strong>{b.title}</strong><small>{b.scope==='classes'?'Classes paused':'Full routine paused'} · </small><small>{b.start_date===b.end_date?b.start_date:`${b.start_date} to ${b.end_date}`}</small></div><button className="ghost small" type="button" disabled={busy} aria-label={`Remove ${b.title} starting ${b.start_date}`} onClick={()=>act(()=>api.workspace.removeBreak(b.id),'Time off removed. The usual plan applies again.')}>Remove</button></div>)}</div>
    </Fold>
  </section>;
}
