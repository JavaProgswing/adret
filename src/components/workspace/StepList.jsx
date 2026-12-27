import React from 'react';

/** Ring with the steps done, which opens the checklist. */
export function StepsButton({steps,open,title,onClick}){
  const done=steps.filter(s=>s.d).length;
  return <button type="button" className="steps-button" aria-expanded={open} aria-label={'Steps for '+title+': '+done+' of '+steps.length} onClick={onClick}>
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="7.500"/><circle cx="10" cy="10" r="7.500" pathLength="100" strokeDasharray={100*done/steps.length+' 100'} data-none={!done||undefined}/></svg>{done}/{steps.length}</button>;
}
export function StepList({steps,save}){
  return <div className="step-list">{steps.map((s,i)=><label key={i} data-done={s.d||undefined}>
    <input type="checkbox" checked={!!s.d} onChange={e=>save(steps.map((x,n)=>n===i?{t:x.t,...(e.target.checked?{d:1}:{})}:x))}/><span>{s.t}</span></label>)}</div>;
}
