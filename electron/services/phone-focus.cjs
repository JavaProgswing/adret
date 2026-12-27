// Focus on this PC, seen and run from the phone over Wi-Fi.
// `use` holds the parts main.cjs owns: start(input), extend(minutes), stop(startedAt).
const db=require('./db.cjs');
const KEY='focus.paused',KEEP_MS=45*60_000;
const fail=(status,message)=>Object.assign(Error(message),{status});
const totalOf=t=>(+t.planned_minutes||0)+(+t.extended_minutes||0);
const endOf=t=>Date.parse(t.started_at)+totalOf(t)*60_000;
function paused(timer,now){
  let p;try{p=JSON.parse(db.getSetting(KEY)||'null');}catch{}
  if(!p)return null;
  // It belongs to one break: still running, or over for a short while.
  return timer?(timer.started_at===p.break_started_at?p:null):(now<p.break_ends_at+KEEP_MS?p:null);
}
const forget=()=>db.setSetting(KEY,'');
function state(now=Date.now()){
  const timer=db.getActiveTimer(),zen=db.activeZenSession?.()||null,p=paused(timer,now);
  return {
    running:timer?{title:timer.title||'Focus',started_at:timer.started_at,ends_at:new Date(endOf(timer)).toISOString(),minutes:totalOf(timer),
      kind:timer.category==='productive'?'focus':timer.category==='rest'?'break':'other',
      mode:zen?.mode||'timer',locked:zen?.mode==='locked'&&Date.parse(zen.ends_at)>now,can_break:timer.category==='productive'&&!zen}:null,
    paused:p?{title:p.title,minutes:p.minutes}:null,
  };
}
const whole=(n,low,high,text)=>{const v=Number(n);if(!Number.isInteger(v)||v<low||v>high)throw fail(422,text);return v;};
const must=r=>{if(!r||r.ok===false)throw fail(409,r?.error||'The PC could not do that.');return r;};
async function control(input={},use,now=Date.now()){
  const timer=db.getActiveTimer();
  const work=timer?.category==='productive';
  if(input.action==='start'){
    const minutes=whole(input.minutes,5,240,'Choose 5 to 240 minutes.');
    const title=String(input.title||'').trim().slice(0,180)||'Focus';
    if(work)throw fail(409,'A block is already running on the PC.');
    if(timer)must(await use.stop(timer.started_at));
    must(await use.start({title,task_id:input.task_id||undefined,outcome:title,planned_minutes:minutes}));
    forget();
  }else if(input.action==='extend'){
    if(!timer)throw fail(409,'Nothing is running on the PC.');
    must(await use.extend(whole(input.minutes,1,60,'Choose 1 to 60 minutes.'),timer.started_at));
    const p=paused(timer,now);
    if(p)db.setSetting(KEY,JSON.stringify({...p,break_ends_at:endOf(db.getActiveTimer())}));
  }else if(input.action==='stop'){
    if(!timer)throw fail(409,'Nothing is running on the PC.');
    must(await use.stop(timer.started_at));
    forget();
  }else if(input.action==='break'){
    if(!work)throw fail(409,'Nothing is running on the PC.');
    if(db.activeZenSession?.())throw fail(409,'A protected block has no breaks. End it first.');
    const minutes=whole(input.minutes??5,5,30,'Choose 5 to 30 minutes.');
    const left=Math.max(5,Math.ceil((endOf(timer)-now)/60_000));
    must(await use.stop(timer.started_at));
    must(await use.start({mode:'rest',title:'Break',planned_minutes:minutes}));
    const rest=db.getActiveTimer();
    db.setSetting(KEY,JSON.stringify({title:timer.title||'Focus',task_id:timer.task_id||null,minutes:left,break_started_at:rest.started_at,break_ends_at:endOf(rest)}));
  }else if(input.action==='resume'){
    const p=paused(timer,now);
    if(!p)throw fail(409,'There is no block to go back to.');
    if(timer)must(await use.stop(timer.started_at));
    const open=p.task_id&&db.rawTask?.(p.task_id);
    must(await use.start({title:p.title,task_id:open&&!open.completed?p.task_id:undefined,outcome:p.title,planned_minutes:p.minutes}));
    forget();
  }else if(input.action!=='state')throw fail(422,'Unknown action.');
  return state();
}
module.exports={state,control};
