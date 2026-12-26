import {NotificationSettings} from './Reminders.jsx';
import {SegmentedTabs} from './ui/ProductUI.jsx';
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
  <section hidden={tab!=='settings'} className="settings-panel">
   {prefs&&[['enabled','Enable reminders','Work prompts, focus checks and recaps.'],['workPrompts','Work reminders','For scheduled areas or pinned priorities during reminder hours.'],['checkins','Focus check-ins','During focus, ask if you’re on track or stuck. Choose the interval on the timer.'],['popups','Show prompts inside Apex','A dismissible card appears in the app. Background reminders use Windows notifications.'],['aiReview','Local AI exception review','Review only the context and proof you explicitly provide. Cloud models are excluded.']].map(([key,title,detail])=><label className="preference-row" key={key}><span><strong>{title}</strong><small>{detail}</small></span><input type="checkbox" role="switch" disabled={busy} checked={prefs[key]} onChange={e=>act(()=>api.accountability.savePreferences({[key]:e.target.checked}))}/></label>)}
   <label className="focus-field"><span>Minimum time between work reminders</span><select disabled={busy||!prefs} value={prefs?.interval||30} onChange={e=>act(()=>api.accountability.savePreferences({interval:+e.target.value}))}>{[15,30,45,60].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label>
   <div className="accountability-quiet-actions">{go&&<button className="ghost small" onClick={()=>{openSettings('tracking');}}>Activity &amp; break alerts</button>}<button className="ghost small" disabled={busy} onClick={()=>act(()=>api.accountability.snooze(15),'Prompts snoozed for 15 minutes.')}>Snooze 15 minutes</button>{state?.snoozedUntil&&new Date(state.snoozedUntil)>new Date()&&<><small>Snoozed until {until(state.snoozedUntil)}</small><button className="ghost small" disabled={busy} onClick={()=>act(()=>api.accountability.resume(),'Prompts resumed.')}>Resume prompts</button></>}<button className="ghost small" onClick={()=>{sessionStorage.setItem('apex.schedule.timeOff','1');go?.('plan-schedule');}}>Reminder hours &amp; time off</button></div><p className="accountability-help">Classes, calendar blocks, time off and rest timers pause work prompts.</p>
  </section>
  {tab==='timing'&&prefs&&<>
    <section className="settings-panel coach-settings">
      <h3>Activity reminders</h3>
      <label className="preference-row">
        <span className="fill"><strong>Adapt work reminders</strong><small>Wait up to 45 min for a usual start time. Space prompts further apart after repeated dismissals.</small></span>
        <input role="switch" type="checkbox" aria-label="Adapt work reminders" disabled={busy} checked={prefs.adaptive} onChange={e=>save({adaptive:e.target.checked})}/>
      </label>
      {[
        ['returnAfter','When I return','After no keyboard or mouse input during focus or planned work.',[5,10,15,30,60]],
        ['overrunAfter','After a break or leisure','Count active minutes past the timer. Skip if work resumes.',[3,5,10,15,30]],
        ['browseAfter','Extended browsing','During reminder hours, with a priority waiting. Includes streaming and apps marked distracting.',[15,30,45,60,90,120]]
      ].map(([key,title,hint,choices])=><label key={key} className="preference-row">
        <span className="fill"><strong>{title}</strong><small>{hint}</small></span>
        <select aria-label={title} value={prefs[key]} disabled={busy} onChange={e=>save({[key]:+e.target.value})}>
          <option value={0}>Off</option>{choices.map(n=><option key={n} value={n}>{n} min</option>)}
        </select>
      </label>)}
      <div className="desk-row">
        <small className="subtle fill">{!prefs.enabled?'Reminders are paused.':!state.tracking?'Turn on activity tracking for these reminders.':!prefs.workPrompts?'Browsing reminders need work reminders enabled.':'Break and leisure timers keep these prompts quiet.'}</small>
        {go&&<button className="ghost small" onClick={()=>{openSettings('tracking');}}>Activity settings</button>}
      </div>
    </section>
    <section className="settings-panel coach-settings">
      <h3>Scheduled recaps</h3>
      <div className="preference-row">
        <span className="fill"><strong>Save recaps in Chats</strong><small>Includes recorded totals and a next step from local AI when available.</small></span>
        <input role="switch" type="checkbox" aria-label="Automatic recaps" disabled={busy} checked={prefs.nightly} onChange={e=>save({nightly:e.target.checked})}/>
      </div>
      <div className="desk-row recap-periods">
        <label>
          <input type="checkbox" aria-label="Daily recap" checked={prefs.daily} disabled={busy||!prefs.nightly} onChange={e=>save({daily:e.target.checked})}/>
          Daily
        </label>
        <input type="time" aria-label="Recap time" disabled={busy||!prefs.nightly||!prefs.daily} value={time||prefs.recapAt}
          onChange={e=>setTime(e.target.value)} onBlur={()=>{if(time&&time!==prefs.recapAt)save({recapAt:time}).then(()=>setTime(''));}}
          onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
        {['weekly','monthly'].map(key=><label key={key}>
          <input type="checkbox" checked={prefs[key]} disabled={busy||!prefs.nightly} onChange={e=>save({[key]:e.target.checked})}/>
          {key==='weekly'?'Weekly':'Monthly'}
        </label>)}
        <small className="subtle">{!prefs.nightly?'Paused':!prefs.weekly&&!prefs.monthly?prefs.daily?'Missed recaps run the next morning.':'Select at least one period.':'Weekly and monthly recaps run after the period ends, from 6 AM.'}</small>
      </div>
      {prefs.nightly&&<div className="desk-row">
        <small className="subtle fill">{!state.recapAccess?'Requires workspace access and saved chats.':!state.recapNotify||!prefs.enabled?'Paused. Enable reminders, accountability and evening notifications.':'Activity is included only when sharing is on. Notes and journal entries stay out.'}</small>
        <button className="ghost small" onClick={()=>{if(!state.recapAccess){openSettings('assistant');}else{sessionStorage.setItem('apex.assistantStart',JSON.stringify({mode:'overview'}));go?.('assistant');}}}>{!state.recapAccess?'AI settings':'Open Overview'}</button>
      </div>}
    </section>
  </>}
  <section hidden={tab!=='exceptions'} className="settings-panel"><h3>Pause reminders</h3><form onSubmit={e=>{e.preventDefault();act(()=>api.accountability.grant(form),'Exception started. Prompts resume automatically at its expiry.').then(result=>{if(result){setReview(null);if(proof)api.accountability.discardProof(proof.token);setProof(null);setConsent(false);setForm(current=>({...current,evidence:''}));}});}}>
   <div className="accountability-form-grid"><label className="focus-field"><span>What is this for?</span><select disabled={busy} value={form.kind} onChange={e=>change('kind',e.target.value)}>{KINDS.map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label><label className="focus-field"><span>Duration</span><select disabled={busy} value={form.minutes} onChange={e=>change('minutes',+e.target.value)}>{[5,15,30,45,60,90,120,180].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label></div>
   <label className="focus-field"><span>Short reason</span><input required minLength={3} maxLength={400} disabled={busy} value={form.reason} onChange={e=>change('reason',e.target.value)} placeholder="Exam tomorrow; reviewing lecture recordings"/></label><label className="focus-field"><span>App allowed during a work block (optional)</span><input maxLength={80} disabled={busy} value={form.app} onChange={e=>change('app',e.target.value)} placeholder="e.g. Chrome or Discord"/></label>
   <p className="accountability-help">An exception pauses work prompts and periodic checks. An app allowance also pauses gentle distraction nudges for that app. Locked Shield and folder locks keep their own controls.</p>
   <button className="primary" type="submit" disabled={busy||form.reason.trim().length<3}>Use a manual exception</button>
   <details className="accountability-proof"><summary>Ask local AI to review context or proof</summary><label className="focus-field"><span>Context or pasted proof (optional)</span><textarea rows={4} maxLength={6000} disabled={busy} value={form.evidence} onChange={e=>change('evidence',e.target.value)} placeholder="Paste an exam notice, project requirement, or explain the planned break. For a PDF, paste the relevant text or attach a screenshot."/></label><div className="accountability-proof-actions"><button type="button" className="ghost small" disabled={busy||!prefs?.aiReview} onClick={async()=>{const result=await act(()=>api.accountability.pickProof());if(result){if(proof)await api.accountability.discardProof(proof.token);setProof(result);setReview(null);}}}>Attach screenshot or text</button>{proof&&<><span>{proof.name}</span><button type="button" className="ghost small" disabled={busy} onClick={async()=>{await api.accountability.discardProof(proof.token);setProof(null);setReview(null);}}>Remove proof</button></>}</div>{proof?.preview&&<pre className="accountability-proof-preview">{proof.preview}</pre>}
   <label className="accountability-consent"><input type="checkbox" checked={consent} disabled={busy||!prefs?.aiReview} onChange={e=>{setConsent(e.target.checked);setReview(null);}}/><span>Use this request and selected proof for this local AI review. No journal, automatic screenshots or other files.</span></label>{!prefs?.aiReview&&<p className="accountability-help">Enable local AI exception review above to use this optional check.</p>}<button type="button" className="ghost" disabled={busy||!prefs?.aiReview||!consent||form.reason.trim().length<3} onClick={async()=>{const result=await act(()=>api.accountability.review({...form,proofToken:proof?.token,consent}));if(result)setReview(result);}}>{busy?'Working...':'Review with local AI'}</button>
   {review&&<div className="accountability-ai-result" role="status"><strong>{review.decision==='allow'?`Suggested allowance: ${review.minutes} minutes`:'A little more context is needed'}</strong><p>{review.reason}</p><small>Local model: {review.model} · confidence: {review.confidence}. Relevance review, not document authentication.</small>{review.decision==='allow'&&<button type="button" className="primary" disabled={busy} onClick={async()=>{if(await act(()=>api.accountability.applyReview(review.token),'AI-reviewed exception started.')){setReview(null);setProof(null);setConsent(false);}}}>Apply this allowance</button>}</div>}</details>
  </form></section>
  <section hidden={tab!=='exceptions'} className="settings-panel"><h3>Active exceptions</h3>{state?.exceptions.length?state.exceptions.map(item=><article className="accountability-exception" key={item.id}><div><strong>{KINDS.find(([key])=>key===item.kind)?.[1]||item.kind}</strong><p>{item.reason}</p><small>Until {until(item.expires_at)}{item.app?` · ${item.app} allowed`:''} · {item.origin==='local_ai'?'AI-reviewed':'Manual'}</small></div><button className="ghost small" disabled={busy} onClick={()=>act(()=>api.accountability.endException(item.id),'Exception ended.')}>End now</button></article>):<p className="accountability-help">No active exceptions. Your usual reminder and focus settings apply.</p>}</section>
 </div>;
}
