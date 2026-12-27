import {NotificationSettings} from './Reminders.jsx';
import {SegmentedTabs} from './ui/ProductUI.jsx';
import {Row,Switch,ToggleRow} from './ui/Rows.jsx';
import React,{useEffect,useRef,useState} from 'react';
import api from '../lib/api.js';
import useAccountability from '../hooks/useAccountability.js';
const KINDS=[['exam','Exam / revision'],['project','Project / deadline'],['leisure','Planned leisure'],['recovery','Rest / recovery'],['other','Something else']];
const until=value=>new Date(value).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
export default function AccountabilityPanel({go,onSettingsTab,showRoutine=false,section,notifications}){
 const {state,error:loadError,load}=useAccountability();
 const [form,setForm]=useState({kind:'exam',reason:'',minutes:30,app:'',evidence:''}),[proof,setProof]=useState(null),[review,setReview]=useState(null),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const proofRef=useRef(null);proofRef.current=proof;
 useEffect(()=>()=>{if(proofRef.current)api.accountability.discardProof(proofRef.current.token).catch(()=>{});},[]);
 function change(key,value){setForm(f=>({...f,[key]:value}));setReview(null);setError('');}
 async function act(fn,message=''){setBusy(true);setError('');setNotice('');try{const result=await fn();if(result?.ok===false)throw Error(result.error);await load();setNotice(message);return result;}catch(e){setError(e.message);return null;}finally{setBusy(false);}}
 function openSettings(key){
   if(onSettingsTab)return onSettingsTab(key);
   sessionStorage.setItem('apex.settings.tab',key);go?.('settings');
 }
 const prefs=state?.preferences;
 const [tab,setTab]=useState('settings'),[time,setTime]=useState('');
 useEffect(()=>{
   function open(){const t=sessionStorage.getItem('apex.reminderSection');if(t){setTab(t);sessionStorage.removeItem('apex.reminderSection');}}
   open();window.addEventListener('apex:reminders',open);return()=>window.removeEventListener('apex:reminders',open);
 },[]);
 function save(patch){return act(()=>api.accountability.savePreferences(patch));}
 useEffect(()=>{if(section)setTab(section.tab);},[section]);
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),3200);return ()=>clearTimeout(t);},[notice]);
 return <div className="accountability-panel">{(error||loadError)&&<div className="product-notice error" role="alert">{error||loadError}</div>}{notice&&<div className="product-notice" role="status">{notice}</div>}
  <div className="desk-row"><SegmentedTabs label="Reminder view" value={tab} onChange={setTab} items={[{key:'settings',label:'Focus checks'},{key:'timing',label:'Activity & recap'},{key:'alerts',label:'Notifications'},{key:'exceptions',label:'Exceptions'+(state?.exceptions.length?' ('+state.exceptions.length+')':'')}]}/>
  <button className="ghost small spacer" onClick={()=>window.dispatchEvent(new Event('apex:open-reminders'))}>My reminders</button></div>
  {tab==='alerts'&&<NotificationSettings onChanged={load}/>}
  <section hidden={tab!=='settings'} className="settings-panel set-group">
   {prefs&&[['enabled','Reminders','Work reminders, focus check-ins and recaps.'],['workPrompts','Work reminders','For planned or pinned work during your reminder hours. Quiet during classes, time off and breaks.'],['checkins','Focus check-ins','Asks over whatever app you’re in, and you can answer right there.'],['popups','Show them inside Apex','When Apex is the window you’re using.'],['aiReview','Let local AI check exceptions','It sees only what you attach.']].map(([key,title,detail])=><ToggleRow key={key} label={title} sub={detail} disabled={busy} checked={prefs[key]} onChange={on=>save({[key]:on})}/>)}
   {prefs?.checkins&&<Row label="Check in"><select aria-label="Check in" disabled={busy} value={prefs.checkWhen} onChange={e=>save({checkWhen:e.target.value})}><option value="drift">When I drift off</option><option value="always">At every interval</option></select></Row>}
   <Row label="Time between work reminders"><select aria-label="Time between work reminders" disabled={busy||!prefs} value={prefs?.interval||30} onChange={e=>act(()=>api.accountability.savePreferences({interval:+e.target.value}))}>{[15,30,45,60].map(n=><option key={n} value={n}>{n} min</option>)}</select></Row>
   <Row label="Snooze" sub={state?.snoozedUntil&&new Date(state.snoozedUntil)>new Date()?'Until '+until(state.snoozedUntil):undefined}>{state?.snoozedUntil&&new Date(state.snoozedUntil)>new Date()&&<button className="ghost small" disabled={busy} onClick={()=>act(()=>api.accountability.resume(),'Prompts resumed.')}>Resume</button>}<button className="ghost small" disabled={busy} onClick={()=>act(()=>api.accountability.snooze(15),'Prompts snoozed for 15 minutes.')}>15 min</button></Row>
   {go&&<Row label="Reminder hours and time off"><button className="ghost small" onClick={()=>{sessionStorage.setItem('apex.schedule.timeOff','1');go('plan-schedule');}}>Change</button></Row>}
   {go&&<Row label="Break and distraction alerts"><button className="ghost small" onClick={()=>openSettings('tracking')}>Change</button></Row>}
  </section>
  {tab==='timing'&&prefs&&<>
    <section className="settings-panel set-group">
      <h3>Activity reminders</h3>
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
    </section>
    <section className="settings-panel set-group">
      <h3>Scheduled recaps</h3>
      <ToggleRow label="Save recaps in Chats" sub="Your totals, with a next step from local AI. Notes and journal stay out." disabled={busy} checked={prefs.nightly} onChange={nightly=>save({nightly})}/>
      {prefs.nightly&&<>
        <Row label="Daily" sub="A missed one runs the next morning.">
          {prefs.daily&&<input type="time" aria-label="Recap time" disabled={busy} value={time||prefs.recapAt}
            onChange={e=>setTime(e.target.value)} onBlur={()=>{if(time&&time!==prefs.recapAt)save({recapAt:time}).then(()=>setTime(''));}}
            onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>}
          <Switch label="Daily recap" checked={prefs.daily} disabled={busy} onChange={daily=>save({daily})}/></Row>
        <ToggleRow label="Weekly" checked={prefs.weekly} disabled={busy} onChange={weekly=>save({weekly})}/>
        <ToggleRow label="Monthly" checked={prefs.monthly} disabled={busy} onChange={monthly=>save({monthly})}/>
        {(!state.recapAccess||!state.recapNotify||!prefs.enabled)&&<Row label="Recaps are paused" sub={!state.recapAccess?'They need workspace access and saved chats.':'They need reminders and evening notifications.'}>
          <button className="ghost small" onClick={()=>{if(!state.recapAccess)openSettings('assistant');else if(!prefs.enabled)save({enabled:true});else setTab('alerts');}}>{!state.recapAccess?'AI settings':!prefs.enabled?'Turn on':'Notifications'}</button></Row>}
      </>}
    </section>
  </>}
  <section hidden={tab!=='exceptions'} className="settings-panel"><h3>Pause reminders</h3><form onSubmit={e=>{e.preventDefault();act(()=>api.accountability.grant(form),'Exception started. Prompts resume automatically at its expiry.').then(result=>{if(result){setReview(null);if(proof)api.accountability.discardProof(proof.token);setProof(null);setConsent(false);setForm(current=>({...current,evidence:''}));}});}}>
   <div className="accountability-form-grid"><label className="focus-field"><span>What is this for?</span><select disabled={busy} value={form.kind} onChange={e=>change('kind',e.target.value)}>{KINDS.map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label><label className="focus-field"><span>Duration</span><select disabled={busy} value={form.minutes} onChange={e=>change('minutes',+e.target.value)}>{[5,15,30,45,60,90,120,180].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label></div>
   <label className="focus-field"><span>Short reason</span><input required minLength={3} maxLength={400} disabled={busy} value={form.reason} onChange={e=>change('reason',e.target.value)} placeholder="Exam tomorrow; reviewing lecture recordings"/></label><label className="focus-field"><span>App to allow (optional)</span><input maxLength={80} disabled={busy} value={form.app} onChange={e=>change('app',e.target.value)} placeholder="e.g. Chrome or Discord"/></label>
   <p className="accountability-help">Work reminders and check-ins stop until it ends. A locked Shield and folder lock stay on.</p>
   <button className="primary" type="submit" disabled={busy||form.reason.trim().length<3}>Pause reminders</button>
   <details className="accountability-proof"><summary>Ask local AI to review context or proof</summary><label className="focus-field"><span>Context or pasted proof (optional)</span><textarea rows={4} maxLength={6000} disabled={busy} value={form.evidence} onChange={e=>change('evidence',e.target.value)} placeholder="Paste an exam notice, project requirement, or explain the planned break. For a PDF, paste the relevant text or attach a screenshot."/></label><div className="accountability-proof-actions"><button type="button" className="ghost small" disabled={busy||!prefs?.aiReview} onClick={async()=>{const result=await act(()=>api.accountability.pickProof());if(result){if(proof)await api.accountability.discardProof(proof.token);setProof(result);setReview(null);}}}>Attach screenshot or text</button>{proof&&<><span>{proof.name}</span><button type="button" className="ghost small" disabled={busy} onClick={async()=>{await api.accountability.discardProof(proof.token);setProof(null);setReview(null);}}>Remove proof</button></>}</div>{proof?.preview&&<pre className="accountability-proof-preview">{proof.preview}</pre>}
   <label className="accountability-consent"><input type="checkbox" checked={consent} disabled={busy||!prefs?.aiReview} onChange={e=>{setConsent(e.target.checked);setReview(null);}}/><span>Use this request and selected proof for this local AI review. No journal, automatic screenshots or other files.</span></label>{!prefs?.aiReview&&<p className="accountability-help">Enable local AI exception review above to use this optional check.</p>}<button type="button" className="ghost" disabled={busy||!prefs?.aiReview||!consent||form.reason.trim().length<3} onClick={async()=>{const result=await act(()=>api.accountability.review({...form,proofToken:proof?.token,consent}));if(result)setReview(result);}}>{busy?'Working...':'Review with local AI'}</button>
   {review&&<div className="accountability-ai-result" role="status"><strong>{review.decision==='allow'?`Suggested allowance: ${review.minutes} minutes`:'A little more context is needed'}</strong><p>{review.reason}</p><small>Local model: {review.model} · confidence: {review.confidence}. Relevance review, not document authentication.</small>{review.decision==='allow'&&<button type="button" className="primary" disabled={busy} onClick={async()=>{if(await act(()=>api.accountability.applyReview(review.token),'AI-reviewed exception started.')){setReview(null);setProof(null);setConsent(false);}}}>Apply this allowance</button>}</div>}</details>
  </form></section>
  <section hidden={tab!=='exceptions'} className="settings-panel"><h3>Active exceptions</h3>{state?.exceptions.length?state.exceptions.map(item=><article className="accountability-exception" key={item.id}><div><strong>{KINDS.find(([key])=>key===item.kind)?.[1]||item.kind}</strong><p>{item.reason}</p><small>Until {until(item.expires_at)}{item.app?` · ${item.app} allowed`:''} · {item.origin==='local_ai'?'AI-reviewed':'Manual'}</small></div><button className="ghost small" disabled={busy} onClick={()=>act(()=>api.accountability.endException(item.id),'Exception ended.')}>End now</button></article>):<p className="accountability-help">No active exceptions. Your usual reminder and focus settings apply.</p>}</section>
 </div>;
}
