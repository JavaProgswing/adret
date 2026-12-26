import React,{useId,useState} from 'react';

// Keep drafts mounted while closed. Only the open preference is persisted.
export default function Fold({name,title,summary,children,initial=false,className=''}) {
  const id=useId(),key='apex.fold.'+name;
  const [open,setOpen]=useState(()=>{
    try {const value=localStorage.getItem(key);return value===null?initial:value==='1';}catch{return initial;}
  });
  function toggle(){
    try{localStorage.setItem(key,open?'0':'1');}catch{}
    setOpen(!open);
  }
  return <section className={'app-fold '+className} data-fold={name}>
    <button type="button" className="fold-toggle" aria-expanded={open} aria-controls={id} onClick={toggle}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
      <strong>{title}</strong>{summary&&<small>{summary}</small>}
    </button>
    <div className="fold-content" id={id} hidden={!open}>{children}</div>
  </section>;
}
