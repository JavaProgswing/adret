import {sure} from '../lib/ask.js';
import React,{useState,useEffect} from 'react';
import api from '../lib/api.js';
import {Row,ToggleRow,Card} from './ui/Rows.jsx';
import {Models} from './AiSetup.jsx';
import PowerSaver from './PowerSaver.jsx';
/** How replies should read. Saved when you leave the field. */
export function LocalGuidance(){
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
  return <label className="about-field wide"><span>How it should reply</span>
    <textarea value={text} maxLength={600} rows={3} disabled={busy&&!text} placeholder="Start with a worked example, then give me one exercise."
      onChange={e=>setText(e.target.value)} onBlur={()=>{if(text.trim()!==saved)store(text.trim());}}/>
    {error&&<small role="alert">{error}</small>}</label>;
}
export default function AssistantPreferences({onNotice,about,children}) {
  const [prefs,setPrefs]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [available,setAvailable]=useState(null),[history,setHistory]=useState(null),[loading,setLoading]=useState(false);
  async function refresh(){
    setLoading(true);setError('');
    try{setAvailable(await api.assistant.models());}catch{setAvailable({names:[]});}
    finally{setLoading(false);}
  }
  useEffect(()=>{
    refresh();
    window.addEventListener('adret:ollama',refresh);
    api.assistant.preferences().then(setPrefs).catch(e=>setError(e.message));
    api.assistant.history().then(setHistory).catch(e=>setError(e.message));
    return()=>window.removeEventListener('adret:ollama',refresh);
  },[]);
  async function save(patch){
    setBusy(true);setError('');
    try{
      setPrefs(await api.assistant.savePreferences(patch));
      setHistory(await api.assistant.history());
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const rows=[['workspace','Plan, tasks and progress'],['health','Fitness','Only for the model on this PC.'],['notes','Notes','Only the ones you pick in a chat.'],['diary','Diary','Only the day you pick. Needs the journal lock.'],['cloud','Ollama cloud models','For work chats. Your diary never leaves this PC.']];
  const own=prefs?.model&&!available?.names.includes(prefs.model);
  return <div className="assistant-preferences">
    <Card title="Local AI">
      {children}
      <Row label="Model for chats"><select aria-label="Local AI model" value={prefs?.model||''} disabled={!prefs||busy||loading} onChange={e=>save({model:e.target.value})}>
        <option value="">{loading?'Looking for models…':'Automatic'+(available?.recommended?' ('+available.recommended+')':'')}</option>
        {own&&<option value={prefs.model}>{prefs.model} (unavailable)</option>}
        {available?.names.map(name=><option key={name} value={name}>{name}</option>)}
      </select></Row>
      <PowerSaver/>
      {error&&<p role="alert">{error}</p>}
    </Card>
    <Models/>
    <Card title="What the assistant can use">
      {prefs&&rows.map(([key,title,detail])=><ToggleRow key={key} label={title} sub={detail} checked={prefs[key]} disabled={busy||(key==='diary'&&!prefs.journalLock)} onChange={on=>save({[key]:on})}/>)}
    </Card>
    {about}
    <Card title="Chats">
      {history&&<ToggleRow label="Save work chats on this PC" sub="Chats about your diary or notes are never saved." checked={history.enabled} disabled={busy} onChange={on=>save({history:on})}/>}
      <Row label="Saved chats" sub={(history?.chats.length||0)+' on this PC'}><button type="button" className="ghost small set-danger" disabled={busy||!history?.chats.length} onClick={async()=>{
        if(await sure('Delete all saved work conversations from this computer?')){
          try{setHistory(await api.assistant.forget('all'));}catch(e){setError(e.message);}
        }
      }}>Delete all</button></Row>
    </Card>
    <JournalLockSettings onChange={async()=>setPrefs(await api.assistant.preferences())} onNotice={onNotice}/>
  </div>;
}

function JournalLockSettings({onChange,onNotice}) {
  const [state,setState]=useState(null),[mode,setMode]=useState(''),[current,setCurrent]=useState(''),[next,setNext]=useState(''),[issued,setIssued]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [clean,setClean]=useState(true);
  useEffect(()=>{
    api.dayNotes.isUnlocked().then(setState).catch(e=>setError(e.message));
    api.settings.get('journal.audio.enhance').then(v=>setClean(v!=='0')).catch(()=>{});
  },[]);
  const open=next=>{setMode(mode===next?'':next);setError('');setCurrent('');setNext('');};
  async function change(event){
    event.preventDefault();setBusy(true);setError('');
    const remove=mode==='remove';
    try{
      let result;
      if(remove)result=await api.dayNotes.clearPasscode(current);
      else if(mode==='recovery')result=await api.dayNotes.resetWithRecovery(current,next);
      else {if(state?.passcode){const access=await api.dayNotes.unlock(current);if(!access?.ok)throw Error(access?.error||'Current passcode did not match.');}result=await api.dayNotes.setPasscode(next);}
      if(!result?.ok)throw Error(result?.error||'Could not update the journal lock.');
      setIssued(result.recoveryCode||'');setCurrent('');setNext('');setMode('');setState(await api.dayNotes.isUnlocked());await onChange();
      onNotice?.(remove?'Journal lock removed.':'Journal passcode saved.');
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const on=state?.passcode,button=(key,label,cls='ghost small')=><button type="button" className={cls} aria-pressed={mode===key} onClick={()=>open(key)}>{label}</button>;
  return <Card title="Journal" className="journal-lock-settings">
    {state&&<Row label="Journal lock" sub={on?'On. Hides the journal on screen, it does not encrypt the file.':'Off'}>
      {on?<>{button('change','Change')}{button('recovery','Forgot it')}{button('remove','Remove','ghost small set-danger')}</>:button('set','Set a passcode','primary small')}</Row>}
    {mode&&<form className="lock-form" onSubmit={change}>
      {mode!=='set'&&<input autoFocus type="password" required autoComplete={mode==='recovery'?'off':'current-password'} aria-label={mode==='recovery'?'Recovery code':'Current passcode'} placeholder={mode==='recovery'?'Recovery code':'Current passcode'} value={current} onChange={e=>setCurrent(e.target.value)}/>}
      {mode!=='remove'&&<input autoFocus={mode==='set'} type="password" required minLength={4} autoComplete="new-password" aria-label="New passcode" placeholder="New passcode, 4 or more" value={next} onChange={e=>setNext(e.target.value)}/>}
      <button className="primary small" disabled={busy||(mode!=='set'&&!current)||(mode!=='remove'&&next.length<4)}>{mode==='remove'?'Remove lock':'Save'}</button>
      <button type="button" className="ghost small" onClick={()=>open('')}>Cancel</button></form>}
    {error&&<p role="alert" className="error">{error}</p>}
    {issued&&<div className="journal-recovery"><strong>Save this recovery code</strong><code>{issued}</code><p>The only way back in if you forget the passcode. It is shown once and replaces the old one.</p><button type="button" className="ghost small" onClick={()=>setIssued('')}>I saved it</button></div>}
    <ToggleRow label="Clean up voice notes" sub="Evens out volume and cuts background noise. The original is kept." checked={clean} onChange={v=>{setClean(v);api.settings.set('journal.audio.enhance',v?'1':'0');}}/>
  </Card>;
}
