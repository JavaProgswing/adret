// The screen shown when a daily limit runs out, and the timer that drives it.
const limits=require('./limits.cjs');
const puzzle=require('./puzzle.cjs');
const cover=require('./cover-window.cjs');
const lock=require('./lock.cjs');
const {minimise}=require('./window-actions.cjs');
let shown=null,timer=null,hooks={};

function hide(){shown=null;cover.hide('limit');}
function show(info){
  if(shown&&cover.showing('limit')){shown=info;return;}
  const ask=f=>{try{return f?.()||null;}catch{return null;}},next=ask(hooks.next),day=ask(hooks.day);
  if(cover.show('limit',{why:`${info.label} · ${info.used} of ${info.limit} min used today`,task:next?'Next: '+next:'',note:day?.text||'',share:day?.share,
    main:{act:next?'next':'back',label:'Back to work'},other:info.study&&!lock.until()?{act:'study',label:'This video is for study'}:null,
    puzzle:info.extensions>0?`10 more minutes (${info.extensions} left)`:null},{act,solve}))shown=info;
}
function act(action,solved=false){
  const info=shown;
  if(!info)return;
  if(action==='more'){if(limits.config().puzzle&&!solved)return;if(!limits.extend(info.group))return;}
  else if(action==='study'&&info.study&&!lock.until())limits.markStudy(info.title);
  else{minimise(info.hwnd);limits.quiet(15000);if(action==='next')hooks.open?.();}
  hide();
  hooks.changed?.();
}
// Extra time costs a short puzzle: two answers in a row, three the second time that day.
function solve(input){
  const info=shown;
  if(!info||info.extensions<1)return {expired:true};
  const about='limit:'+info.group;
  if(!limits.config().puzzle){act('more');return {done:true};}
  if(!input?.id)return puzzle.begin(about,info.extensions>1?2:3);
  const r=puzzle.answer(input.id,input.choice);
  if(r.done&&r.about===about)act('more',true);
  return r.expired?puzzle.begin(about,info.extensions>1?2:3):r;
}
function tick(){
  const {powerMonitor}=require('electron');
  const fg=require('./foregroundProbe.cjs').get(4000);
  const r=limits.step(fg,Date.now(),powerMonitor.getSystemIdleTime());
  if(r.action==='block')show(r);
  else if(r.action==='hide'&&shown)hide();
  else if(r.action==='warn')hooks.notify?.({title:r.label+': '+r.left+' min left today',body:'Finish what you are on. The screen is covered when time runs out.'});
}
function start(h={}){
  hooks=h;
  if(timer)return;
  limits.loadGames();
  timer=setInterval(()=>{try{tick();}catch(e){console.warn('[limits]',e.message);}},limits.TICK_MS);
  // New games appear in the Windows list after their first run.
  setInterval(()=>limits.loadGames(),3600000).unref?.();
}
function shutdown(){clearInterval(timer);timer=null;hide();}
module.exports={start,shutdown,tick,show,act,solve,_show:info=>{shown=info;}};
