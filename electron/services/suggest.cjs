// What Adret would change about the plan, worked out from saved tasks and logged time.
// Each suggestion carries the exact change it would make. No model is involved.
const db=require('./db.cjs');
const {iso,plus,moveTo}=require('./repeat.cjs');
const HIDE_DAYS=3;
const estimate=t=>t.estimated_minutes>0?t.estimated_minutes:30;
const edits=()=>require('./task-edit.cjs');

function breaks(date){try{return require('./workspace-schedule.cjs').breaksOn(date).some(b=>b.scope==='all');}catch{return false;}}
/** Minutes of tasks a day can hold: what is usually done on a working day, between one and four hours. */
function capacity(){
  try{
    const days=db._db().prepare("SELECT date,SUM(minutes) m FROM activity_sessions WHERE source='timer' AND category='productive' AND date>=date('now','localtime','-28 days') AND date<date('now','localtime') GROUP BY date").all().map(r=>r.m).sort((a,b)=>a-b);
    if(days.length>=5)return Math.max(60,Math.min(240,Math.round(days[Math.floor(days.length*.6)])));
  }catch{/* no history yet */}
  return 120;
}
/** A day for each task: important and oldest first, never more than three or a full day of work. */
function freeDays(tasks,now=new Date(),{from,skip}={}){
  const {open,dueDay}=edits(),moving=new Set(tasks.map(t=>t.id)),limit=capacity(),load=new Map();
  for(const t of open()){
    const d=dueDay(t);
    if(d&&!moving.has(t.id)){const l=load.get(d)||{n:0,m:0};l.n++;l.m+=estimate(t);load.set(d,l);}
  }
  const first=from||(now.getHours()<18?iso(now):plus(iso(now),1)),out=new Map();
  const order=[...tasks].sort((a,b)=>(a.priority||3)-(b.priority||3)||String(dueDay(a)||'9').localeCompare(String(dueDay(b)||'9')));
  for(const t of order)for(let n=0;n<30;n++){
    const date=plus(first,n),l=load.get(date)||{n:0,m:0};
    if(date===skip||breaks(date)||l.n>=3||l.n&&l.m+estimate(t)>limit)continue;
    load.set(date,{n:l.n+1,m:l.m+estimate(t)});out.set(t.id,date);break;
  }
  return out;
}
/** Keep what matters most on one day within `minutes`; everything else due then gets another day. */
function fitDay(day,minutes,now=new Date(),first=[]){
  const {open,dueDay,change}=edits(),today=iso(now),spent=spentOn();
  const due=open().filter(t=>dueDay(t)&&(day===today?dueDay(t)<=today:dueDay(t)===day));
  const left=t=>Math.max(10,estimate(t)-Math.floor((spent[t.id]||0)/60));
  const order=[...due].sort((a,b)=>first.includes(b.id)-first.includes(a.id)||(a.priority||3)-(b.priority||3)||String(dueDay(a)).localeCompare(String(dueDay(b)))||left(a)-left(b));
  const keep=[],go=[];
  let used=0;
  for(const t of order)if(minutes>0&&used+left(t)<=minutes*1.1){keep.push(t);used+=left(t);}else go.push(t);
  const days=freeDays(go,now,{from:day===today?plus(today,1):today,skip:day});
  const moved=t=>days.get(t.id)||day;
  const changes=[...keep.filter(t=>dueDay(t)!==day).map(t=>change(t,{deadline:moveTo(t.deadline,day)})),...go.filter(t=>moved(t)!==dueDay(t)).map(t=>change(t,{deadline:moveTo(t.deadline,moved(t))}))];
  return {changes,keep,go,used,left};
}
/** How often each task's date was moved later in the last six weeks. */
function postponed(now){
  const out=new Map();
  try{
    for(const r of db._db().prepare("SELECT task_id,payload FROM task_events WHERE action='updated' AND at>=?").all(new Date(+now-42*86400000).toISOString())){
      const p=JSON.parse(r.payload||'{}');
      if(!p.changed?.includes('deadline')||p.source==='undo')continue;
      if(p.from!==undefined&&!(p.from&&p.to&&p.to>p.from))continue;
      out.set(r.task_id,(out.get(r.task_id)||0)+1);
    }
  }catch{/* the log is optional */}
  return out;
}
const spentOn=()=>{try{return require('./session-log.cjs').taskTotals();}catch{return {};}};
const hidden=now=>{
  let saved={};try{saved=JSON.parse(db.getSetting('suggest.hidden')||'{}');}catch{/* start clean */}
  return Object.fromEntries(Object.entries(saved).filter(([,at])=>+now-at<HIDE_DAYS*86400000));
};
function hide(id,now=new Date()){db.setSetting('suggest.hidden',JSON.stringify({...hidden(now),[String(id)]:+now}));return {ok:true};}

function list(now=new Date()){
  if(db.getSetting('suggest.enabled')==='0')return [];
  const {open,change,dueDay,length}=edits(),tasks=open(),today=iso(now),off=hidden(now),out=[];
  const add=s=>{if(!off[s.id])out.push(s);};
  const moves=(rows,days)=>rows.filter(t=>days.get(t.id)).map(t=>change(t,{deadline:moveTo(t.deadline,days.get(t.id))}));
  const name=t=>'“'+(t.title.length>46?t.title.slice(0,44).trim()+'…':t.title)+'”';
  const timer=db.getActiveTimer?.(),spent=spentOn(),moved=postponed(now);

  const late=tasks.filter(t=>dueDay(t)&&dueDay(t)<today);
  if(late.length){
    const changes=moves(late,freeDays(late,now));
    if(changes.length)add({id:'late:'+today+':'+late.map(t=>t.id).join('-'),tone:'warn',tile:'calendar',
      title:late.length===1?name(late[0])+' is past due':late.length+' tasks are past due',
      detail:late.length===1?'Move it to '+changes[0].to:'Give each a day that has room',action:late.length===1?'Move it':'Give new days',
      edit:{label:late.length===1?'Moved '+name(late[0]):'Gave '+changes.length+' tasks new days',changes}});
  }
  const soon=tasks.filter(t=>dueDay(t)&&dueDay(t)<=plus(today,1)&&dueDay(t)>=today&&!(spent[t.id]>300)&&(t.estimated_minutes>=25||(t.priority||3)<=2)&&timer?.task_id!==t.id)
    .sort((a,b)=>String(a.deadline).localeCompare(String(b.deadline))||(a.priority||3)-(b.priority||3))[0];
  if(soon&&!timer)add({id:'soon:'+soon.id+':'+today,tone:'now',tile:'timer',title:name(soon)+' is due '+(dueDay(soon)===today?'today':'tomorrow'),
    detail:'Nothing logged on it yet',action:'Start '+Math.min(50,Math.max(15,estimate(soon)))+' min',
    start:{task_id:soon.id,title:soon.title,minutes:Math.min(50,Math.max(15,estimate(soon)))}});

  const dueToday=tasks.filter(t=>dueDay(t)===today),need=dueToday.reduce((n,t)=>n+Math.max(5,estimate(t)-Math.floor((spent[t.id]||0)/60)),0);
  const left=Math.max(0,(23-now.getHours())*60-now.getMinutes());
  const fits=Math.min(left,Math.round(capacity()*1.5));
  if(dueToday.length>1&&need>fits){
    const spare=[...dueToday].sort((a,b)=>(b.priority||3)-(a.priority||3)||estimate(b)-estimate(a)),go=[];
    let over=need-fits;
    for(const t of spare){if(over<=0||go.length>=dueToday.length-1)break;go.push(t);over-=estimate(t);}
    const changes=moves(go,freeDays(go,now,{from:plus(today,1)}));
    if(changes.length)add({id:'full:'+today,tone:'warn',tile:'flame',title:length(need)+' is due today',detail:'About '+length(Math.max(15,fits))+' fits. Move '+(changes.length===1?name(go[0]):changes.length+' less urgent tasks')+'.',
      action:'Make room',edit:{label:'Made room today',changes}});
  }
  for(const t of tasks){
    const n=moved.get(t.id)||0,secs=spent[t.id]||0;
    if(n>=3&&!t.steps?.length)add({id:'again:'+t.id+':'+n,tone:'idea',tile:'bulb',title:name(t)+' keeps moving',detail:'Postponed '+n+' times. Smaller steps make it easier to start.',action:'Break it down',guide:{task_id:t.id}});
    if(t.estimated_minutes>0&&secs/60>t.estimated_minutes*1.5&&secs>1800){
      const minutes=Math.min(1440,Math.ceil((secs/60*1.25)/15)*15);
      add({id:'over:'+t.id+':'+minutes,tone:'idea',tile:'chart',title:name(t)+' is taking longer',detail:length(Math.round(secs/60))+' so far, planned '+length(t.estimated_minutes)+'.',action:'Set to '+length(minutes),
        edit:{label:'Updated the length',changes:[change(t,{estimated_minutes:minutes})]}});
    }
    if(t.steps?.length>1&&t.steps.every(s=>s.d))add({id:'steps:'+t.id,tone:'good',tile:'task',title:name(t)+' has every step ticked',detail:'',action:'Mark it done',edit:{label:'Marked done',changes:[change(t,{done:true})]}});
  }
  const rank={now:0,good:1,warn:2,idea:3};
  return out.sort((a,b)=>rank[a.tone]-rank[b.tone]).slice(0,5).map(s=>{
    const ids=s.start?[s.start.task_id]:s.guide?[s.guide.task_id]:s.edit?.changes.map(c=>c.id)||[];
    const t=ids.length===1&&tasks.find(x=>x.id===ids[0]);
    // The one task it names, so the card can wear that task's colour.
    return t&&s.title.startsWith(name(t))?{...s,about:{title:t.title,category:t.category,look:t.look}}:s;
  });
}
/** Typical time for this kind of task: the median logged on the last finished ones in its list. */
function typical(category){
  if(!category)return null;
  const spent=spentOn(),done=db.listTasks({kind:'task',completed:true,category}).filter(t=>spent[t.id]>300).slice(0,20).map(t=>spent[t.id]/60).sort((a,b)=>a-b);
  return done.length>=3?Math.round(done[Math.floor(done.length/2)]/5)*5:null;
}
module.exports={list,hide,freeDays,fitDay,estimate,typical,capacity,postponed};
