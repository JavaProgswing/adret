import React,{useEffect,useState} from 'react';
import api from '../lib/api.js';
import useAccountability from '../hooks/useAccountability.js';
import {Options} from './ui/Options.jsx';

const titles={
  return_prompt:'Welcome back', overrun_prompt:'Ready to switch back?',
  browse_prompt:'Keep going or switch tasks?', drift_prompt:'Part of your task?',
  rest_prompt:'Time for a break?', focus_check:'How’s this block going?',
  work_prompt:'Ready for a work block?'
};
export default function AccountabilityPrompt({go}){
  const {state,load}=useAccountability();
  const [prompt,setPrompt]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>api.accountability.onPrompt?.(setPrompt),[]);
  useEffect(()=>{
    setPrompt(old=>{
      if(state?.pending)return state.pending;
      if(old?.fromNotification&&state?.preferences.enabled&&state.recent?.some(e=>e.id===old.id&&!e.handled_at)&&
        Date.now()-Date.parse(old.at)<15*60000&&(old.type!=='focus_check'||state.checksEnabled))return old;
      return null;
    });
  },[state]);
  useEffect(()=>{setError('');},[prompt?.id]);
  if(!prompt||!state?.preferences.enabled||(!state.preferences.popups&&!prompt.fromNotification)||(prompt.type==='focus_check'&&!state.preferences.checkins))return null;
  const {id,type,data}=prompt;
  const running=!!data.started_at;
  async function act(action,run){
    setBusy(true);setError('');
    try{
      if(run)await run();
      await api.accountability.respond({id,action});
      setPrompt(null);await load();
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  function resume(){
    act('open',()=>{
      if(!running){
        if(data.minutes&&type==='work_prompt')sessionStorage.setItem('apex.focusPreset',JSON.stringify({minutes:data.minutes}));
        if(data.task_id)sessionStorage.setItem('apex.focusTask',String(data.task_id));
        else if(data.lane_id)sessionStorage.setItem('apex.focusArea',String(data.lane_id));
        else if(data.title)sessionStorage.setItem('apex.focusTitle',data.title);
      }
      window.dispatchEvent(new Event('apex:show-timer'));
      go('focus');
    });
  }
  function pause(mode,minutes){
    act('open',async()=>{
      if(running){
        const stopped=await api.timer.stop(data.started_at);
        if(!stopped?.ok)throw Error(stopped?.error||'Check your current timer.');
      }
      const result=await api.focus.start({mode,title:mode==='rest'?'Break':'Leisure',planned_minutes:minutes});
      if(!result?.ok)throw Error(result?.error||'Could not start a timer.');
    });
  }
  const button=(label,fn,main=false)=><button className={(main?'primary':'ghost')+' small'} disabled={busy} onClick={fn}>{label}</button>;
  return <section className="accountability-prompt" aria-label="Work check-in" role="status">
    <div><h2>{type==='work_prompt'&&data.minutes?'Ready for '+data.minutes+' minutes?':titles[type]}</h2><p>{prompt.message}</p>{error&&<small role="alert">{error}</small>}</div>
    <div className="accountability-prompt-actions">
      {type==='focus_check'?<>
        {button('On track',()=>act('on_track'),true)}
        {button('I’m stuck',()=>act('stuck'))}
      </>:type==='rest_prompt'?
        button(running?'End focus & take 5 min':'Take 5 min',()=>pause('rest',5),true):
        button(running?'Back to focus':'Choose focus',resume,true)}
      {type==='drift_prompt'&&button('It’s relevant',()=>act('relevant'))}
      {type==='overrun_prompt'&&button(data.mode==='rest'?'Another 5 min':'10 min leisure',()=>pause(data.mode,data.mode==='rest'?5:10))}
      {type==='browse_prompt'&&button('15 min leisure',()=>pause('leisure',15))}
      {type==='return_prompt'&&button(running?'End focus & take 5 min':'Take 5 min',()=>pause('rest',5))}
      <Options label="Later" width={215} disabled={busy}>{close=><>
        {button('Snooze 15 min',()=>{close();act('snooze');})}
        {button('Away for 30 min',()=>{close();act('open',()=>api.accountability.snooze(30));})}
        {button('Add exception',()=>{close();act('open',()=>{sessionStorage.setItem('apex.reminderSection','exceptions');window.dispatchEvent(new Event('apex:reminders'));go('focus-accountability');});})}
      </>}</Options>
      <button className="ghost small prompt-close" disabled={busy} onClick={()=>act('dismiss')} aria-label="Dismiss reminder">×</button>
    </div>
  </section>;
}
