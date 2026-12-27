import React,{useId,useRef,useState,useEffect} from 'react';

// Top-layer controls stay anchored to the opener without reflowing the page.
export function Options({label,title=label,children,width=320,align='end',disabled=false,active=false,dots=false,className=''}) {
  const ref=useRef(null),button=useRef(null),id=useId();
  const [open,setOpen]=useState(false);
  function close(){ref.current?.hidePopover();button.current?.focus({preventScroll:true});}
  useEffect(()=>{
    const box=ref.current,anchor=button.current;
    function place(){
      if(!box.matches(':popover-open'))return;
      const b=anchor.getBoundingClientRect();
      if(b.bottom<0||b.top>innerHeight){box.hidePopover();return;}
      const above=b.top-15,below=innerHeight-b.bottom-15;
      const up=below<Math.min(340,box.scrollHeight)&&above>below;
      box.style.maxHeight=Math.max(80,up?above:below)+'px';
      box.style.left=Math.max(8,Math.min(innerWidth-box.offsetWidth-8,align==='start'?b.left:b.right-box.offsetWidth))+'px';
      box.style.top=(up?b.top-box.offsetHeight-7:b.bottom+7)+'px';
    }
    function toggle(){const showing=box.matches(':popover-open');setOpen(showing);place();
      if(showing)box.querySelector('[data-first]')?.focus({preventScroll:true});}
    function scroll(e){if(!box.contains(e.target))place();}
    box.setAttribute('popover','auto');
    anchor.popoverTargetElement=box;
    box.addEventListener('toggle',toggle);
    window.addEventListener('resize',place);
    document.addEventListener('scroll',scroll,true);
    const observer=new ResizeObserver(()=>requestAnimationFrame(place));observer.observe(box);
    return ()=>{observer.disconnect();box.removeEventListener('toggle',toggle);window.removeEventListener('resize',place);document.removeEventListener('scroll',scroll,true);};
  },[]);
  return <><button type="button" className={'ghost small opt-trigger '+(active?'has-choice':'')+(dots?' row-dots':'')} aria-label={dots?label:undefined} ref={button} aria-expanded={open} aria-controls={id} disabled={disabled}>{dots?<Dots/>:<>{label}<Chevron open={open}/></>}</button>
    <div className={'opt-menu '+className} id={id} role="group" aria-label={title} ref={ref} style={{width}}>{typeof children==='function'?children(close):children}</div></>;
}
const Dots=()=><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>;
export function usePage(rows,size,scope=''){
  const [cursor,set]=useState({scope,page:0});
  const page=cursor.scope===scope?Math.min(cursor.page,Math.max(0,Math.ceil(rows.length/size)-1)):0;
  const start=page*size;
  const pager=rows.length>size?<nav className="list-pages" aria-label="Pagination">
    <span>{start+1}–{Math.min(start+size,rows.length)} of {rows.length}</span>
    <button className="ghost small" type="button" disabled={!page} onClick={()=>set({scope,page:page-1})}>Previous</button>
    <button className="ghost small" type="button" disabled={start+size>=rows.length} onClick={()=>set({scope,page:page+1})}>Next</button>
  </nav>:null;
  return [rows.slice(start,start+size),pager];
}
export function Chevron({open=false,side=false,turn}){
  return <svg className="ui-chevron" aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" style={{transform:'rotate('+(turn??(side?(open?0:-90):(open?180:0)))+'deg)'}}>
    <path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
