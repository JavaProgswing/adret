// One day, as things that can still be acted on: work no timer saw, tasks left open,
// and plan areas that were not started. Everything is counted from saved rows.
const db=require('./db.cjs');
const workspace=require('./workspace.cjs');
const schedule=require('./workspace-schedule.cjs');
const attention=require('./attention.cjs');
const {plus}=require('./repeat.cjs');
const MIN=60000;
const KIND={'Work':'work','Study material':'work','Break':'play','Leisure':'play','Media & leisure':'play','Possible detour':'play','Other browsing & apps':'play'};
const STUDY=['Study video','Coursework','Documentation','Research'];
const span=minutes=>{const m=Math.round(minutes);return m<60?m+'m':Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':'');};

/** Saved timer blocks that touch this day, clipped to it. */
function timers(from,to,now){
  const rows=db._db().prepare("SELECT started_at,ended_at,category FROM activity_sessions WHERE source='timer' AND ended_at IS NOT NULL").all()
    .map(r=>({from:Date.parse(r.started_at),to:Date.parse(r.ended_at),kind:r.category}));
  const live=db.getActiveTimer?.();
  if(live)rows.push({from:Date.parse(live.started_at),to:+now,kind:live.category});
  return rows.filter(r=>r.to>from&&r.from<to).map(r=>({...r,from:Math.max(from,r.from),to:Math.min(to,r.to)})).sort((a,b)=>a.from-b.from);
}
/** The parts of [from,to] that no timer covers. */
function outside(from,to,blocks){
  let parts=[[from,to]];
  for(const b of blocks)parts=parts.flatMap(([a,z])=>b.to<=a||b.from>=z?[[a,z]]:[[a,b.from],[b.to,z]].filter(([x,y])=>y>x));
  return parts;
}
function join(rows,gap,same){
  const out=[];
  for(const r of rows){
    const last=out.at(-1);
    if(last&&r.from-last.to<=gap&&same(last,r)){last.to=Math.max(last.to,r.to);last.active+=r.active;last.rows.push(r);}
    else out.push({...r,rows:[r]});
  }
  return out;
}
/** Work of a quarter hour or more, split so that each piece fits one saved session. */
function untimed(spans,blocks){
  const pieces=spans.filter(s=>s.kind==='work').flatMap(s=>outside(s.from,s.to,blocks).map(([from,to])=>({...s,from,to,active:to-from})));
  return join(pieces,12*MIN,(a,b)=>!blocks.some(t=>t.from<b.from&&t.to>a.to)&&b.to-a.from<=240*MIN).filter(b=>b.active>=15*MIN).map(b=>{
    const names=new Map();
    for(const r of b.rows){const name=STUDY.includes(r.topic)?r.topic:'';const key=r.app+'\n'+name;names.set(key,(names.get(key)||0)+r.active);}
    const [app,topic]=[...names].sort((a,z)=>z[1]-a[1])[0][0].split('\n');
    return {from:b.from,to:b.to,minutes:Math.max(1,Math.floor((b.to-b.from)/MIN)),app,topic};
  });
}
function open(date,now){
  const today=workspace.day(now),state=workspace.list(),to=date<today?today:plus(today,1);
  const when=require('./when.cjs');
  const rows=state.tasks.filter(t=>!t.completed&&(!t.kind||t.kind==='task')).map(t=>({...t,due:t.deadline?t.deadline.length===10?t.deadline:workspace.day(new Date(t.deadline)):null}))
    .filter(t=>t.due?t.due<=date:date===today&&state.picks.includes(t.id))
    .sort((a,b)=>String(b.due||'9').localeCompare(String(a.due||'9')));
  return {to:to===today?'today':'tomorrow',rows:rows.map(t=>({id:t.id,title:t.title,category:t.category||'',due:t.due,patch:{deadline:when.apply(t.deadline,{date:to},now)}}))};
}
function state(value,now=new Date()){
  const today=workspace.day(now),date=value||today;
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||date>today)throw Error('Choose today or an earlier day.');
  const from=+new Date(date+'T00:00:00'),to=Math.min(+new Date(plus(date,1)+'T00:00:00'),+now);
  const blocks=timers(from,to,now);
  const spans=attention.spans(from,to).filter(r=>r.active>0).map(r=>({from:Math.max(from,r.start_ms),to:Math.max(from,r.start_ms)+r.active,active:r.active,app:r.app,topic:r.topic,kind:KIND[attention.purpose(r)]||'other'}));
  const strip=join(spans,4*MIN,(a,b)=>a.kind===b.kind).filter(s=>s.active>=2*MIN).map(({from,to,kind})=>({from,to,kind}));
  const total=kind=>spans.filter(s=>s.kind===kind).reduce((n,s)=>n+s.active,0)/MIN;
  const off=schedule.breaksOn(date).some(b=>b.scope==='all');
  const missed=off||date!==today?[]:workspace.daily(date).rows.filter(r=>r.lane.status==='active'&&r.progress.status==='not_started')
    .map(r=>({id:r.lane.id,title:r.lane.title,next:r.lane.next_step||'',minutes:Math.min(60,Math.max(15,r.lane.target_minutes||25))})).slice(0,4);
  const tasks=open(date,now);
  return {date,today:date===today,running:!!db.getActiveTimer?.(),strip,timers:blocks.map(({from,to,kind})=>({from,to,kind})),
    work:Math.round(total('work')),play:Math.round(total('play')),untimed:untimed(spans,blocks).slice(-5),open:tasks.rows.slice(0,6),more:Math.max(0,tasks.rows.length-6),to:tasks.to,missed,off};
}
/** The same day in one sentence, or nothing when there is nothing to do about it. */
function line(s){
  const lost=s.untimed.reduce((n,b)=>n+b.minutes,0),count=s.open.length+s.more;
  const said=[lost&&span(lost)+' of work without a timer',count&&count+(count===1?' task':' tasks')+' still open'].filter(Boolean).join(' and ');
  return said?said[0].toUpperCase()+said.slice(1)+'.':'';
}
module.exports={state,line,span};
