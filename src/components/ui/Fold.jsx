import React,{useId,useRef,useState} from 'react';
import {reducedMotion} from '../../lib/celebrate.js';

// Keep drafts mounted while closed. Only the open preference is persisted.
export default function Fold({name,title,summary,children,initial=false,className=''}) {
  const id=useId(),key='adret.fold.'+name,body=useRef(null),moving=useRef(null);
  const [open,setOpen]=useState(()=>{
    try {const value=localStorage.getItem(key);return value===null?initial:value==='1';}catch{return initial;}
  });
  function toggle(){
    const el=body.current,next=!open;
    try{localStorage.setItem(key,next?'1':'0');}catch{}
    setOpen(next);
    if(!el||reducedMotion())return;
    // Start from wherever a fold that is still moving has got to.
    const from=moving.current?el.offsetHeight:next?0:el.offsetHeight;
    moving.current?.cancel();
    el.hidden=false;
    const to=next?el.scrollHeight:0;
    el.style.overflow='clip';
    const run=moving.current=el.animate([{height:from+'px',opacity:next?.2:1},{height:to+'px',opacity:next?1:0}],{duration:Math.min(300,150+Math.abs(to-from)/6),easing:'cubic-bezier(.2,.8,.3,1)'});
    run.onfinish=()=>{moving.current=null;el.style.overflow='';el.hidden=!next;};
  }
  return <section className={'app-fold '+className} data-fold={name}>
    <button type="button" className="fold-toggle" aria-expanded={open} aria-controls={id} onClick={toggle}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
      <strong>{title}</strong>{summary&&<small>{summary}</small>}
    </button>
    <div className="fold-content" id={id} ref={body} hidden={!open&&!moving.current}>{children}</div>
  </section>;
}
