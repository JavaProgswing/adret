import {useLayoutEffect,useRef} from 'react';

const CHOSEN='[aria-selected=true],[aria-checked=true],[aria-pressed=true],[aria-current=page]';
const place=(box,name,el)=>{for(const [k,v] of [['x',el.offsetLeft],['y',el.offsetTop],['w',el.offsetWidth],['h',el.offsetHeight]])box.style.setProperty(`--${name}-${k}`,v+'px');};
const MOVING_MS=600;

/**
 * A row of choices where the chosen one is a pill. It slides only when someone picks another;
 * a value that arrives from storage, or a row that changes size, just puts it in place.
 * A second, lighter pill follows the pointer over the others. It is never on, or comes out from
 * under, the chosen one. Drawn in motion.css.
 */
export function useGlide(value){
  const ref=useRef(null),timer=useRef(0);
  useLayoutEffect(()=>{
    const box=ref.current;if(!box)return undefined;
    const settle=()=>{const on=box.querySelector(CHOSEN);box.toggleAttribute('data-chosen',!!on);if(on)place(box,'on',on);};
    // Positions are read from this row, which it only becomes the reference for once it is styled.
    box.dataset.glide='';settle();
    const watch=new ResizeObserver(settle);watch.observe(box);for(const el of box.children)watch.observe(el);
    return()=>watch.disconnect();
  },[value]);
  const unhover=()=>{const box=ref.current;delete box.dataset.over;delete box.dataset.hover;};
  const picked=()=>{
    const box=ref.current;unhover();box.dataset.moving='';
    clearTimeout(timer.current);timer.current=setTimeout(()=>{delete box.dataset.moving;},MOVING_MS);
  };
  return {
    ref,
    onClickCapture:picked,
    onKeyDownCapture:picked,
    onPointerOver:e=>{
      const box=ref.current,el=e.target.closest('button');if(!el||el.disabled||el.parentElement!==box)return;
      if(el.matches(CHOSEN)){unhover();return;}
      // It appears where the pointer came in, and moves only between neighbours.
      if('hover' in box.dataset)box.dataset.over='';
      place(box,'at',el);box.dataset.hover='';
    },
    onPointerLeave:unhover,
  };
}
