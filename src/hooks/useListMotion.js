import {useLayoutEffect,useRef} from 'react';
import {reducedMotion} from '../lib/celebrate.js';

/**
 * Rows glide to their new place, slide out when they leave and fade in when they arrive.
 * Put the ref on the container and `data-row={key}` on each direct child.
 */
export default function useListMotion(){
  const box=useRef(null),was=useRef(new Map());
  useLayoutEffect(()=>{
    const root=box.current;
    if(!root){was.current=new Map();return;}
    const now=new Map(),top=root.getBoundingClientRect().top;
    for(const el of root.children)if(el.dataset.row)now.set(el.dataset.row,{el,y:el.getBoundingClientRect().top-top,h:el.offsetHeight});
    const old=was.current;
    was.current=now;
    // A different list altogether (another page or filter) is not a change to this one.
    const kept=[...now.keys()].filter(k=>old.has(k)).length;
    if(!old.size||reducedMotion()||document.hidden||kept<Math.min(old.size,now.size)/2)return;
    const ease='cubic-bezier(.2,.8,.3,1)';
    for(const [key,{el,y}] of now){
      const from=old.get(key);
      if(!from)el.animate([{opacity:0,transform:'translateY(-8px)'},{opacity:1,transform:'none'}],{duration:240,easing:ease});
      else if(Math.abs(from.y-y)>1&&Math.abs(from.y-y)<1600)el.animate([{transform:'translateY('+(from.y-y)+'px)'},{transform:'none'}],{duration:280,easing:ease});
    }
    if(old.size-kept>4)return;
    for(const [key,{el,y,h}] of old){
      if(now.has(key)||el.isConnected)continue;
      const ghost=el.cloneNode(true);
      ghost.setAttribute('aria-hidden','true');ghost.inert=true;ghost.removeAttribute('data-row');ghost.classList.add('row-ghost');
      Object.assign(ghost.style,{position:'absolute',left:0,right:0,top:y+root.scrollTop+'px',height:h+'px',margin:0,pointerEvents:'none',animation:'none'});
      root.append(ghost);
      ghost.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateX(28px)'}],{duration:240,easing:'ease-in',fill:'forwards'}).finished.finally(()=>ghost.remove());
    }
  });
  return box;
}
