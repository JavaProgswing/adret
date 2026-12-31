import {NotificationSettings} from './Reminders.jsx';
import {SegmentedTabs} from './ui/ProductUI.jsx';
import {Card,Row,Switch,ToggleRow} from './ui/Rows.jsx';
import React,{useEffect,useState} from 'react';
import api from '../lib/api.js';
import {Held} from './ui/Held.jsx';
import useAccountability from '../hooks/useAccountability.js';
const LENGTHS=[[15,'15 min'],[30,'30 min'],[60,'1 hour'],[120,'2 hours'],[180,'3 hours']];
const until=value=>new Date(value).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export default function AccountabilityPanel({go,onSettingsTab,showRoutine=false,section,notifications}){
 const {state,error:loadError,load}=useAccountability();
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 async function act(fn,message=''){setBusy(true);setError('');setNotice('');try{const result=await fn();if(result?.ok===false)throw Error(result.error);await load();setNotice(message);return result;}catch(e){setError(e.message);return null;}finally{setBusy(false);}}
 function openSettings(key){
   if(onSettingsTab)return onSettingsTab(key);
   sessionStorage.setItem('adret.settings.tab',key);go?.('settings');
 }
 const prefs=state?.preferences;
 const [tab,setTab]=useState('settings'),[time,setTime]=useState('');
 useEffect(()=>{
   function open(){const t=sessionStorage.getItem('adret.reminderSection');if(t){setTab(t);sessionStorage.removeItem('adret.reminderSection');}}
   open();window.addEventListener('adret:reminders',open);return()=>window.removeEventListener('adret:reminders',open);
 },[]);
 // Paused by hand or snoozed from a reminder: one line, one way back.
 const pausedUntil=[state?.snoozedUntil,...(state?.exceptions||[]).map(x=>x.expires_at)].filter(x=>x&&new Date(x)>new Date()).sort().at(-1);
 function save(patch){return act(()=>api.accountability.savePreferences(patch));}
 useEffect(()=>{if(section)setTab(section.tab);},[section]);
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),3200);return ()=>clearTimeout(t);},[notice]);
 return <div className="accountability-panel">{(error||loadError)&&<div className="product-notice error" role="alert">{error||loadError}</div>}{notice&&<div className="product-notice" role="status">{notice}</div>}
  <div className="desk-row"><SegmentedTabs label="Reminder view" value={tab} onChange={setTab} items={[{key:'settings',label:'Focus checks'},{key:'timing',label:'Activity & recap'},{key:'alerts',label:'Notifications'}]}/>
  <button className="ghost small spacer" onClick={()=>window.dispatchEvent(new Event('adret:open-reminders'))}>My reminders</button></div>
  {tab==='alerts'&&<NotificationSettings onChanged={load}/>}
  {tab==='settings'&&<Held><div className="card-pair">
   <Card title="Check-ins">
    {prefs&&<><ToggleRow label="Reminders" sub="Turns everything here on or off." disabled={busy} checked={prefs.enabled} onChange={on=>save({enabled:on})}/>
    <ToggleRow label="Work reminders" sub="For planned work. Quiet in classes, breaks and time off." disabled={busy||!prefs.enabled} checked={prefs.workPrompts} onChange={on=>save({workPrompts:on})}/>
    {prefs.workPrompts&&<Row label="At most every"><select aria-label="Time between work reminders" disabled={busy||!prefs.enabled} value={prefs.interval||30} onChange={e=>save({interval:+e.target.value})}>{[15,30,45,60].map(n=><option key={n} value={n}>{n} min</option>)}</select></Row>}
    <ToggleRow label="Focus check-ins" sub="Asks if you are still on task during a timer." disabled={busy||!prefs.enabled} checked={prefs.checkins} onChange={on=>save({checkins:on})}/>
    {prefs.checkins&&<Row label="Check in"><select aria-label="Check in" disabled={busy||!prefs.enabled} value={prefs.checkWhen} onChange={e=>save({checkWhen:e.target.value})}><option value="drift">When I drift off</option><option value="always">At every interval</option></select></Row>}</>}
   </Card>
   <Card title="Where and when">
    {prefs&&<ToggleRow label="Show them inside the app" sub="While this window is in front." disabled={busy||!prefs.enabled} checked={prefs.popups} onChange={on=>save({popups:on})}/>}
    <Row label="Pause reminders" sub={pausedUntil?'Until '+until(pausedUntil):undefined}>{pausedUntil?<button className="ghost small" disabled={busy} onClick={()=>act(()=>api.accountability.resume(),'Reminders are back on.')}>Resume</button>:
      <select aria-label="Pause reminders" disabled={busy||!prefs?.enabled} value="" onChange={e=>act(()=>api.accountability.grant({kind:'other',reason:'Paused',minutes:+e.target.value}),'Paused. Reminders come back by themselves.')}><option value="" disabled>Not paused</option>{LENGTHS.map(([m,l])=><option key={m} value={m}>For {l}</option>)}</select>}</Row>
    {go&&<Row label="Reminder hours and time off"><button className="ghost small" onClick={()=>{sessionStorage.setItem('adret.schedule.timeOff','1');go('plan-schedule');}}>Change</button></Row>}
    {go&&<Row label="Break and distraction alerts"><button className="ghost small" onClick={()=>openSettings('tracking')}>Change</button></Row>}
   </Card>
  </div></Held>}
  {tab==='timing'&&prefs&&<div className="card-pair">
    <Card title="From your activity">
      <ToggleRow label="Adapt to my habits" sub="Waits for your usual start time and spaces out after you dismiss a few." disabled={busy} checked={prefs.adaptive} onChange={adaptive=>save({adaptive})}/>
      {[
        ['returnAfter','When I come back','After no keyboard or mouse use during focus or planned work.',[5,10,15,30,60]],
        ['overrunAfter','When a break runs over','Stops once you are back at work.',[3,5,10,15,30]],
        ['browseAfter','Long browsing','With a priority waiting. Counts streaming and distracting apps.',[15,30,45,60,90,120]]
      ].map(([key,title,hint,choices])=><Row key={key} label={title} sub={hint}>
        <select aria-label={title} value={prefs[key]} disabled={busy} onChange={e=>save({[key]:+e.target.value})}>
          <option value={0}>Off</option>{choices.map(n=><option key={n} value={n}>{n} min</option>)}
        </select></Row>)}
      {(!prefs.enabled||!state.tracking||!prefs.workPrompts)&&<Row label={!prefs.enabled?'Reminders are off':!state.tracking?'These need activity tracking':'Browsing reminders need work reminders'}>
        <button className="ghost small" onClick={()=>{if(prefs.enabled&&!state.tracking)openSettings('tracking');else save(!prefs.enabled?{enabled:true}:{workPrompts:true});}}>{prefs.enabled&&!state.tracking?'Activity settings':'Turn on'}</button></Row>}
    </Card>
    <Card title="Recaps">
      <ToggleRow label="Tell me when a recap is ready" sub="Only when work went without a timer or tasks are still open." disabled={busy} checked={prefs.nightly} onChange={nightly=>save({nightly})}/>
      {prefs.nightly&&<>
        <Row label="Every evening">
          {prefs.daily&&<input type="time" aria-label="Recap time" disabled={busy} value={time||prefs.recapAt}
            onChange={e=>setTime(e.target.value)} onBlur={()=>{if(time&&time!==prefs.recapAt)save({recapAt:time}).then(()=>setTime(''));}}
            onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>}
          <Switch label="Daily recap" checked={prefs.daily} disabled={busy} onChange={daily=>save({daily})}/></Row>
        <ToggleRow label="Every week" checked={prefs.weekly} disabled={busy} onChange={weekly=>save({weekly})}/>
        <ToggleRow label="Every month" checked={prefs.monthly} disabled={busy} onChange={monthly=>save({monthly})}/>
        {(!state.recapNotify||!prefs.enabled)&&<Row label="Recaps are paused" sub="They need reminders and evening notifications.">
          <button className="ghost small" onClick={()=>{if(!prefs.enabled)save({enabled:true});else setTab('alerts');}}>{!prefs.enabled?'Turn on':'Notifications'}</button></Row>}
      </>}
    </Card>
  </div>}
 </div>;
}
