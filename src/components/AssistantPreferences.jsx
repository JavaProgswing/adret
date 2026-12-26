import React,{useState,useEffect} from 'react';
import api from '../lib/api.js';
export function LocalGuidance({enabled,expanded=false}){
  const [saved,setSaved]=useState(''),[text,setText]=useState(''),[busy,setBusy]=useState(true),[error,fail]=useState('');
  useEffect(()=>{
    let live=true;
    api.assistant.guidance().then(value=>{if(live){setSaved(value||'');setText(value||'');}})
      .catch(e=>fail(e.message)).finally(()=>{if(live)setBusy(false);});
    return()=>{live=false;};
  },[]);
  async function store(value){
    setBusy(true);fail('');
    try{
      const saved=await api.assistant.guidance(value);
      setSaved(saved);setText(saved);
    }catch(e){fail(e.message);}finally{setBusy(false);}
  }
  return <details open={expanded||undefined} className="settings-panel assistant-guidance">
    <summary>How the assistant should reply</summary>
    <textarea value={text} aria-label="Personal context" maxLength={600} rows={3} disabled={busy}
      placeholder="I’m preparing for Java interviews. Start with a worked example and give me one exercise."
      onChange={e=>setText(e.target.value)}/>
    <div className="desk-row">
      <small className="fill subtle">{text.length} / 600</small>
      {saved&&<button className="ghost small" disabled={busy} onClick={()=>store('')}>Forget context</button>}
      <button className="primary small" disabled={busy||text.trim()===saved} onClick={()=>store(text)}>Save context</button>
    </div>
    {error&&<small role="alert">{error}</small>}
  </details>;
}
export default function AssistantPreferences({go,onNotice,children}) {
  const [prefs,setPrefs]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [available,setAvailable]=useState(null),[history,setHistory]=useState(null),[loading,setLoading]=useState(false);
  async function refresh(){
    setLoading(true);setError('');
    try{setAvailable(await api.assistant.models());}catch{setError('Start Ollama, then refresh the model list.');}
    finally{setLoading(false);}
  }
  useEffect(()=>{
    refresh();
    api.assistant.preferences().then(setPrefs).catch(e=>setError(e.message));
    api.assistant.history().then(setHistory).catch(e=>setError(e.message));
  },[]);
  async function save(patch){
    setBusy(true);setError('');
    try{
      setPrefs(await api.assistant.savePreferences(patch));
      setHistory(await api.assistant.history());
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const rows=[['workspace','Workspace context','Allow your plan, tasks and recorded progress when selected.'],['notes','Selected notes','Only notes you explicitly select are included.'],['diary','Selected diary entries','Requires your journal lock and explicit consent for the chosen day.'],['cloud','Cloud requests','Make Ollama cloud available for work conversations. Diary mode stays local.']];
  return <div className="assistant-preferences setting-choices">
    <section className="settings-panel">
      <h3>Assistant model</h3>
      <div className="desk-row">
        <select className="fill" aria-label="Local AI model" value={prefs?.model||''} disabled={!prefs||busy||loading} onChange={e=>save({model:e.target.value})}>
          <option value="">{loading?'Looking for models…':'Automatic'+(available?.recommended?' · '+available.recommended:'')}</option>
          {prefs?.model&&!available?.names.includes(prefs.model)&&<option value={prefs.model}>{prefs.model} (unavailable)</option>}
          {available?.names.map(name=><option key={name} value={name}>{name}</option>)}
        </select>
        <button className="ghost small" disabled={loading||busy} onClick={refresh}>Refresh</button>
      </div>
      {error&&<p role="alert">{error}</p>}
      {available&&!available.names.length&&<p>No models found. Start Ollama below.</p>}
    </section>
    <section className="settings-panel"><h3>What the assistant can use</h3>
      {prefs&&rows.map(([key,title,detail])=><label className="preference-row" key={key}>
        <span><strong>{title}</strong><small>{detail}</small></span>
        <input type="checkbox" role="switch" checked={prefs[key]} disabled={busy||(key==='diary'&&!prefs.journalLock)} onChange={e=>save({[key]:e.target.checked})}/>
      </label>)}
    </section>
    {children}
    <LocalGuidance enabled={prefs?.workspace}/>
    <section className="settings-panel"><h3>Conversation privacy</h3>
      {history&&<label className="preference-row"><span><strong>Save work chats on this computer</strong>
        <small>Diary and attached-note chats stay temporary. Turning this off keeps earlier chats.</small></span>
        <input type="checkbox" role="switch" checked={history.enabled} disabled={busy} onChange={e=>save({history:e.target.checked})}/></label>}
      <button type="button" className="ghost small" disabled={busy||!history?.chats.length} onClick={async()=>{
        if(confirm('Delete all saved work conversations from this computer?')){
          try{setHistory(await api.assistant.forget('all'));}catch(e){setError(e.message);}
        }
      }}>Delete saved chats ({history?.chats.length||0})</button>
    </section>
    <JournalLockSettings onChange={async()=>setPrefs(await api.assistant.preferences())} onNotice={onNotice}/>
  </div>;
}

function JournalLockSettings({onChange,onNotice}) {
  const [state,setState]=useState(null),[mode,setMode]=useState('passcode'),[current,setCurrent]=useState(''),[next,setNext]=useState(''),[recovery,setRecovery]=useState(''),[issued,setIssued]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{api.dayNotes.isUnlocked().then(setState).catch(e=>setError(e.message));},[]);
  async function change(event,remove=false){
    event?.preventDefault();setBusy(true);setError('');
    try{
      let result;
      if(remove)result=await api.dayNotes.clearPasscode(current);
      else if(mode==='recovery')result=await api.dayNotes.resetWithRecovery(recovery,next);
      else {if(state?.passcode){const access=await api.dayNotes.unlock(current);if(!access?.ok)throw Error(access?.error||'Current passcode did not match.');}result=await api.dayNotes.setPasscode(next);}
      if(!result?.ok)throw Error(result?.error||'Could not update the journal lock.');
      setIssued(result.recoveryCode||'');setCurrent('');setNext('');setRecovery('');setState(await api.dayNotes.isUnlocked());await onChange();onNotice?.(remove?'Journal lock removed. Private diary conversations are unavailable.':'Journal passcode updated. Keep the new recovery code safe.');
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <section className="settings-panel journal-lock-settings"><h3>Journal lock</h3><p>Hides the journal inside Apex. It does not encrypt the files.</p>{state&&<><div className="row"><span className="muted fill">{state.passcode?'On':'Off'}</span>{state.passcode&&<button className="link-button" type="button" onClick={()=>{setMode(mode==='recovery'?'passcode':'recovery');setError('');setCurrent('');setNext('');setRecovery('');}}>{mode==='recovery'?'Use current passcode':'Use recovery code'}</button>}</div><form onSubmit={change}>{mode==='recovery'?<label className="focus-field"><span>Recovery code</span><input type="password" autoComplete="off" value={recovery} onChange={e=>setRecovery(e.target.value)} required/></label>:state.passcode&&<label className="focus-field"><span>Current passcode</span><input type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)} required/></label>}<label className="focus-field"><span>New passcode</span><input type="password" autoComplete="new-password" minLength={4} value={next} onChange={e=>setNext(e.target.value)} required/></label><div className="row" style={{flexWrap:'wrap'}}><button className="primary" type="submit" disabled={busy||next.length<4}>{state.passcode?'Update passcode':'Enable journal lock'}</button>{state.passcode&&mode==='passcode'&&<button className="ghost" type="button" disabled={busy||!current} onClick={e=>change(e,true)}>Remove lock</button>}</div></form></>}{error&&<p role="alert" className="error">{error}</p>}{issued&&<div className="journal-recovery"><strong>Save this new recovery code</strong><code>{issued}</code><p>This replaces your old recovery code and is shown only once.</p><button type="button" className="ghost small" onClick={()=>setIssued('')}>I've stored it safely</button></div>}</section>;
}
