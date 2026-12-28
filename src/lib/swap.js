// Changing what is on screen in one step. A new page asks for its data after it is made, so
// without this it shows up empty and fills in piece by piece. Here the old view stays in place
// until the new one has its answers, then the two are exchanged with one short fade.
import {flushSync} from 'react-dom';

const LONGEST=320, QUIET=24;
let waiting=0,started=0;

/** The same calls, counted while they are out. */
export function counted(api){
  if(!api||typeof api!=='object')return api;
  return Object.fromEntries(Object.entries(api).map(([key,value])=>[key,typeof value!=='function'?counted(value):(...args)=>{
    const answer=value(...args);
    if(typeof answer?.then==='function'){const turn=started;waiting++;const back=()=>{if(turn===started)waiting--;};answer.then(back,back);}
    return answer;
  }]));
}

/** Waits until nothing asked for since `begin` is out, for a third of a second at most. */
export function answers(longest=LONGEST){
  const end=Date.now()+longest;let calm=0;
  return new Promise(done=>{
    const look=()=>{
      calm=waiting?0:calm+1;
      if(calm>=3||Date.now()>=end)done();else setTimeout(look,QUIET/3);
    };
    setTimeout(look,0);
  });
}
/** Calls that were already out belong to the old view and are not waited for. */
export const begin=()=>{started++;waiting=0;};

let turn=0;
/** Makes a change that shows another view. */
export function swap(change){
  const root=document.documentElement;
  if(!document.startViewTransition||document.visibilityState!=='visible')return change();
  const mine=++turn;
  begin();
  const view=document.startViewTransition(async()=>{
    root.dataset.swap='';
    flushSync(change);
    await answers();
  });
  const over=()=>{if(mine===turn)delete root.dataset.swap;};
  // Skipped by a newer one, or by a window that went away: the change itself still happened.
  view.ready.catch(()=>{});
  view.updateCallbackDone.then(()=>setTimeout(over,60),e=>{over();console.error(e);});
  view.finished.catch(()=>{});
}
