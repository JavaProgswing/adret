// All time thresholds here refer to foreground samples or system idle time.
// No window titles, screenshots or browsing history are needed.
const db = require('./db.cjs');
const attention = require('./attention.cjs');
const MIN = 60000;
const durations = {
  interval:[15,30,45,60], returnAfter:[0,5,10,15,30,60],
  overrunAfter:[0,3,5,10,15,30], browseAfter:[0,15,30,45,60,90,120]
};
const defaults = {returnAfter:15, overrunAfter:5, browseAfter:45, nightly:true, daily:true, weekly:true, monthly:true, adaptive:true, recapAt:'21:30'};
function validate(input,next) {
  for(const [key,choices] of Object.entries(durations)){
    if(!Object.hasOwn(input,key))continue;
    if(!choices.includes(input[key]))throw Error('Choose a valid reminder interval');
    next[key]=input[key];
  }
  if(Object.hasOwn(input,'recapAt')){
    if(typeof input.recapAt!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.recapAt))throw Error('Choose a valid recap time');
    next.recapAt=input.recapAt;
  }
}
// Require an observed idle period and a fresh return. A sleep gap or restart
// cannot be interpreted as time at the keyboard.
let away;
function returned(now,ctx,prefs,timer,canAsk){
  const old=away;
  away=null;
  if(!canAsk||!prefs.returnAfter||!Number.isFinite(ctx.idleSeconds))return 0;
  const block=timer?.started_at||null;
  const seconds=timer?Math.min(ctx.idleSeconds,(+now-Date.parse(block))/1000):ctx.idleSeconds;
  if(seconds>=prefs.returnAfter*60){
    away={at:+now,seconds,block};
    return 0;
  }
  return old&&old.block===block&&+now-old.at<=75000&&+now>=old.at&&ctx.idleSeconds<60?Math.floor(old.seconds/60):0;
}
function latestBreak(ms){
  const d=db._db();
  if(!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='timer_segments'").get())return;
  const row=d.prepare("SELECT a.ended_at,a.category,m.block_start,m.reason FROM activity_sessions a JOIN timer_segments m ON m.activity_id=a.id WHERE a.source='timer' AND a.started_at>=? ORDER BY a.started_at DESC LIMIT 1").get(new Date(ms-86400000).toISOString());
  if(!row||!['rest','leisure'].includes(row.category)||!['completed','expired'].includes(row.reason))return;
  const end=Date.parse(row.ended_at);
  if(end>ms||end<ms-60*MIN)return;
  return {...row,end};
}
function overrun(now,prefs,ctx,target){
  if(!prefs.overrunAfter||ctx.category==='productive')return;
  const ms=+now,block=latestBreak(ms);
  if(!block)return;
  const id='overrun:'+block.block_start;
  if(db._db().prepare("SELECT 1 FROM accountability_events WHERE id=?").get(id))return;
  // Suppress generic prompts during the grace period. Stop following up
  // after work resumes, even if the user later switches back to a browser.
  const rows=attention.spans(block.end,ms);
  if(rows.some(r=>r.mode==='productive'||r.category==='productive'&&r.active&&r.mode==='untimed'))return;
  const elapsed=rows.filter(r=>r.mode==='untimed').reduce((n,r)=>n+r.active,0);
  if(elapsed<prefs.overrunAfter*MIN||!rows.at(-1)?.active||ms-rows.at(-1).end_ms>75000)return {waiting:true};
  const name=block.category==='rest'?'break':'leisure';
  if(typeof target==='function')target=target();
  return {id,type:'overrun_prompt',title:'Ready to switch back?',
    message:Math.floor(elapsed/MIN)+' active minutes since your '+name+' timer ended.'+(target?' Next up — '+target.title:''),
    data:{...target,mode:block.category,started_at:null}};
}
function browserReminder(now,prefs,target){
  if(!prefs.browseAfter||!target)return;
  const ms=+now;
  const rows=attention.spans(ms-(prefs.browseAfter+2)*MIN,ms).reverse();
  const top=rows[0];
  if(!top||top.topic==='Window title hidden')return;
  let duration=0,until=ms;
  for(const r of rows){
    if(until-r.end_ms>75000||r.mode!=='untimed'||r.idle||r.app!==top.app||
       r.category==='productive'||r.topic==='Window title hidden'||
       (r.category!=='distraction'&&!['Reddit','Streaming','YouTube'].includes(r.topic)))break;
    duration+=r.active;
    until=r.start_ms;
  }
  if(duration<prefs.browseAfter*MIN)return;
  return {id:'browse:'+Math.floor(ms/(prefs.interval*MIN)),type:'browse_prompt',title:'Keep going or switch tasks?',
    message:Math.floor(duration/MIN)+' active minutes in '+top.app+'. Still planning to work on '+target.title+'?',
    data:{...target,started_at:null}};
}
module.exports={defaults,validate,returned,overrun,browserReminder};
