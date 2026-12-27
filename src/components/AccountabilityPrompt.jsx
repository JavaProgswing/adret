import React,{useEffect,useState} from 'react';
import api from '../lib/api.js';
import useAccountability from '../hooks/useAccountability.js';
import {Options} from './ui/Options.jsx';
import {Tile} from './ui/Art.jsx';

const LOOK={return_prompt:'sun',overrun_prompt:'timer',browse_prompt:'laptop',drift_prompt:'laptop',focus_check:'timer',work_prompt:'play'};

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
      if(state?.pending)return {...state.pending,actions:state.actions};
      if(old?.fromNotification&&state?.preferences.enabled&&state.recent?.some(e=>e.id===old.id&&!e.handled_at)&&
        Date.now()-Date.parse(old.at)<15*60000&&(old.type!=='focus_check'||state.checksEnabled))return old;
      return null;
    });
  },[state]);
  useEffect(()=>{setError('');},[prompt?.id]);
  if(!prompt||!state?.preferences.enabled||(!state.preferences.popups&&!prompt.fromNotification)||(prompt.type==='focus_check'&&!state.preferences.checkins))return null;
  const {id,type,data}=prompt,actions=prompt.actions||state.actions||[];
  async function run(fn){
    setBusy(true);setError('');
    try{await fn();setPrompt(null);await load();}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  const act=(action,before)=>run(async()=>{await before?.();await api.accountability.respond({id,action});});
  const button=(label,fn,main=false)=><button className={(main?'primary':'ghost')+' small'} disabled={busy} onClick={fn}>{label}</button>;
  const resting=type==='rest_prompt';
  return <section className="accountability-prompt" data-type={type} aria-label="Work check-in" role="status">
    {resting?<span className="breath-orb" aria-hidden="true"><i/><i/><i/></span>:<Tile kind={LOOK[type]||'timer'}/>}
    <div className="prompt-words"><h2>{type==='work_prompt'&&data.minutes?'Ready for '+data.minutes+' minutes?':titles[type]}</h2><p>{prompt.message}</p>{error&&<small role="alert">{error}</small>}</div>
    <div className="accountability-prompt-actions">
      {actions.filter(x=>x.id!=='snooze'&&!(resting&&x.id==='dismiss')).map(x=><React.Fragment key={x.id}>{button(x.label,()=>run(()=>api.accountability.answer({id,action:x.id})),x.main)}</React.Fragment>)}
      <Options label="Later" width={215} disabled={busy}>{close=><>
        {button('Snooze 15 min',()=>{close();act('snooze');})}
        {button('Away for 30 min',()=>{close();act('open',()=>api.accountability.snooze(30));})}
        {button('Add exception',()=>{close();act('open',()=>{sessionStorage.setItem('apex.reminderSection','exceptions');window.dispatchEvent(new Event('apex:reminders'));go('focus-accountability');});})}
      </>}</Options>
      <button className="ghost small prompt-close" disabled={busy} onClick={()=>act('dismiss')} aria-label="Dismiss reminder">×</button>
    </div>
  </section>;
}
