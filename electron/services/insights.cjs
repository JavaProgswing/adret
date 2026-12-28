// What the last seven full days say, and what to do about it. Every number is counted
// from saved rows here, so neither Progress nor the assistant has to guess.
const db=require('./db.cjs');
const workspace=require('./workspace.cjs');
const schedule=require('./workspace-schedule.cjs');
const {phoneGroup}=require('./limits.cjs');
const {day}=workspace;
const shift=(date,n)=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+n);return day(d);};
const weekday=date=>new Date(date+'T12:00:00').getDay();
const two=n=>String(n).padStart(2,'0');
const clock=m=>two(Math.floor(m/60)%24)+':'+two(m%60);
const mins=t=>{const [h,m]=t.split(':');return +h*60+ +m;};
const time=m=>{m=Math.round(m);return m<60?m+' min':Math.floor(m/60)+' h'+(m%60?' '+m%60+' min':'');};
const short=date=>new Date(date+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
const exists=(d,name)=>!!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const FUN=app=>/bloons/i.test(app)?'games':phoneGroup(app);

function span(d,from,to){
  const out={phone:0,fun:0,pc:0,timed:0,tasks:0,apps:new Map(),days:new Map()};
  for(let date=from;date<=to;date=shift(date,1))out.days.set(date,{date,fun:0,pc:0,timed:0});
  // Phone totals are daily figures that may be written twice, so take the largest per app and day.
  for(const r of d.prepare("SELECT date,app,max(minutes) m FROM activity_sessions WHERE source='mobile' AND date BETWEEN ? AND ? GROUP BY date,app").all(from,to)){
    out.phone+=r.m;
    if(!FUN(r.app))continue;
    out.fun+=r.m;out.days.get(r.date).fun+=r.m;out.apps.set(r.app,(out.apps.get(r.app)||0)+r.m);
  }
  for(const r of d.prepare("SELECT date,sum(minutes) m FROM activity_sessions WHERE source='desktop' AND category='productive' AND lower(app)<>'adret' AND date BETWEEN ? AND ? GROUP BY date").all(from,to)){
    out.pc+=r.m;out.days.get(r.date).pc=r.m;
  }
  for(const r of d.prepare("SELECT date,sum(minutes) m FROM activity_sessions WHERE source='timer' AND category='productive' AND date BETWEEN ? AND ? GROUP BY date").all(from,to)){
    out.timed+=r.m;out.days.get(r.date).timed=r.m;
  }
  out.tasks=d.prepare("SELECT count(*) n FROM tasks WHERE completed=1 AND date(completed_at,'localtime') BETWEEN ? AND ?").get(from,to).n;
  return out;
}
function trackRows(d,from,today){
  const lanes=workspace.list().lanes.filter(l=>l.status==='active'&&!['project','hackathon'].includes(l.kind)).sort((a,b)=>a.plan_order-b.plan_order||a.id-b.id);
  const timed=exists(d,'timer_segments')?d.prepare(`SELECT s.date,m.lane_id,m.task_id,m.seconds/60.0 AS minutes FROM timer_segments m JOIN activity_sessions s ON s.id=m.activity_id
    WHERE s.category='productive' AND s.date BETWEEN ? AND ?`).all(from,today):[];
  const items=exists(d,'study_items')?d.prepare('SELECT s.key,s.lane_id,s.spec,s.task_id,s.checks,s.done,s.worked,t.completed FROM study_items s LEFT JOIN tasks t ON t.id=s.task_id WHERE s.lane_id IS NOT NULL').all():[];
  const logged=d.prepare('SELECT lane_id,sum(minutes) m FROM workspace_progress WHERE date BETWEEN ? AND ? GROUP BY lane_id').all(from,today);
  return lanes.map(lane=>{
    const mine=items.filter(i=>i.lane_id===lane.id).map(i=>({...i,...JSON.parse(i.spec||'{}')})).sort((a,b)=>(a.order??0)-(b.order??0));
    const tasks=new Set(mine.map(i=>i.task_id).filter(Boolean));
    // A track added on Friday was never due on Monday.
    const since=lane.created_at?day(new Date(lane.created_at.replace(' ','T')+'Z')):from;
    let planned=0;
    for(let date=since>from?since:from;date<today;date=shift(date,1))if(lane.weekdays.includes(weekday(date))&&!schedule.breaksOn(date).some(b=>b.scope==='all'))planned++;
    const minutes=timed.filter(t=>t.lane_id===lane.id||tasks.has(t.task_id)).reduce((n,t)=>n+t.minutes,0)+(logged.find(l=>l.lane_id===lane.id)?.m||0);
    const next=mine.find(i=>!(i.task_id?i.completed:i.done));
    const days=new Set([...timed.filter(t=>t.lane_id===lane.id||tasks.has(t.task_id)).map(t=>t.date),...mine.map(i=>i.worked).filter(w=>w>=from)]);
    return {id:lane.id,title:lane.title,planned,sittings:days.size,minutes:Math.round(minutes),target:lane.target_minutes,today:lane.weekdays.includes(weekday(today)),
      topics:mine.length,topicsDone:mine.filter(i=>i.task_id?i.completed:i.done).length,next:next?{key:next.key,title:next.title,question:next.question||'',goal:next.goal||''}:null};
  });
}
/** The two-hour window with the most work-app time over four weeks, if it is a real habit. */
function bestWindow(d,today){
  const hours=Array(24).fill(0),seen=Array.from({length:24},()=>new Set());
  for(const r of d.prepare("SELECT date,started_at,minutes FROM activity_sessions WHERE source='desktop' AND category='productive' AND lower(app)<>'adret' AND date BETWEEN ? AND ?").all(shift(today,-28),shift(today,-1))){
    const h=new Date(r.started_at).getHours();
    if(!Number.isInteger(h))continue;
    hours[h]+=r.minutes;seen[h].add(r.date);
  }
  let best=null;
  for(let h=0;h<23;h++){
    const days=new Set([...seen[h],...seen[h+1]]).size,total=hours[h]+hours[h+1];
    if(days>=8&&(!best||total>best.total))best={from:clock(h*60),to:clock(h*60+120),days,total};
  }
  return best;
}
function report(now=new Date()){
  const d=db._db(),today=day(now),to=shift(today,-1),from=shift(today,-7);
  const week=span(d,from,to),before=span(d,shift(today,-14),shift(today,-8)),tracks=trackRows(d,from,today);
  const findings=[];
  const add=(id,title,detail,action)=>findings.push({id,title,detail,action});
  const missed=tracks.filter(t=>t.planned>=2&&t.sittings<t.planned/2);
  if(missed.length){
    const t=missed[0];
    add('behind',t.title+' is behind',(t.sittings?t.sittings+' of '+t.planned+' planned sittings':'None of '+t.planned+' planned sittings')+' in the last seven days.'+(t.next?' Next: '+t.next.title+'.':'')+(missed.length>1?' Also behind: '+missed.slice(1).map(m=>m.title).join(', ')+'.':''),{kind:'study',label:'Open checklist',track:t.title});
  }
  const [app]=[...week.apps].sort((a,b)=>b[1]-a[1]);
  if(app&&week.fun>=420){
    const top=tracks[0],change=before.fun>=60?Math.round((week.fun/before.fun-1)*100):null;
    add('phone',time(week.fun/7)+' a day on social, video and games',app[0]+' alone took '+time(app[1])+' in seven days'+(top?.target?'. That is '+Math.round(app[1]/top.target)+' sittings of '+top.title:'')+'.'+(change===null||Math.abs(change)<10?'':' All of it is '+(change>0?'up ':'down ')+Math.abs(change)+'% on the week before.'),{kind:'limits',label:'Set limits'});
  }
  if(week.pc>=300&&week.timed<week.pc*0.3)
    add('untimed',time(week.pc)+' in work apps, '+(week.timed>=1?'only '+time(week.timed):'none')+' of it timed','Without a timer nothing shows which track the time went to, so your tracks look idle.',{kind:'focus',label:'Set a timer'});
  const goal=d.prepare("SELECT id,title,deadline FROM tasks WHERE completed=0 AND COALESCE(kind,'task')='task' AND deadline IS NOT NULL AND date(deadline,'localtime')>=? ORDER BY deadline LIMIT 1").get(today);
  if(goal){
    const due=day(new Date(goal.deadline.length===10?goal.deadline+'T12:00:00':goal.deadline)),left=Math.round((new Date(due+'T12:00:00')-new Date(today+'T12:00:00'))/86400000);
    if(left<=60)add('goal',goal.title,left===0?'Due today.':left+(left===1?' day':' days')+' left, due '+short(due)+'.',{kind:'task',label:'Open task',title:goal.title});
  }
  const best=bestWindow(d,today);
  if(best)add('hours','You work most between '+best.from+' and '+best.to,'Seen on '+best.days+' of the last 28 days. Put your hardest track there.',null);
  return {from,to,totals:{timed:week.timed,fun:week.fun,phone:week.phone,pc:week.pc,tasks:week.tasks},
    before:{timed:before.timed,fun:before.fun,phone:before.phone,pc:before.pc,tasks:before.tasks},
    days:[...week.days.values()],apps:[...week.apps].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name,minutes])=>({name,minutes})),tracks,findings};
}
/** Fit today's sittings and due tasks around classes, events and contests, from now on. */
function dayPlan(now=new Date(),classes){
  const today=day(now),pref=schedule.settings(),weekend=[0,6].includes(weekday(today));
  const at=now.getHours()*60+now.getMinutes();
  const end=mins(pref[weekend?'weekend_end':'weekday_end'])||24*60;
  let cursor=Math.max(mins(pref[weekend?'weekend_start':'weekday_start']),Math.ceil(at/15)*15);
  const list=classes||require('./timetable.cjs').today().classes||[];
  const fixed=[...list.filter(c=>c.override_status!=='cancelled').map(c=>({title:c.subject,detail:c.room||'Class',start:mins(c.start_time),end:mins(c.end_time)})),
    ...schedule.events(today).map(e=>({title:e.title,detail:'Event',start:mins(e.start_time),end:mins(e.end_time)})),
    ...require('./contests.cjs').events(today).map(e=>({title:e.title,detail:'Contest',start:mins(e.start_time),end:mins(e.end_time)}))]
    .filter(x=>x.end>at).sort((a,b)=>a.start-b.start);
  const state=workspace.list(),steps=workspace.projectSteps(db._db(),today).filter(r=>r.title),used=new Set(steps.map(s=>s.task_id));
  const soon=shift(today,2);
  const due=state.tasks.filter(t=>(!t.kind||t.kind==='task')&&!used.has(t.id)&&(state.picks.includes(t.id)||t.deadline&&t.deadline.slice(0,10)<=soon));
  const wanted=[...due.map(t=>({title:t.title,detail:t.deadline?'Due '+short(t.deadline.slice(0,10)):'Pinned',minutes:Math.min(90,t.estimated_minutes||30)})),
    ...steps.map(s=>({title:s.title,detail:s.project+(s.step?': '+s.step:''),minutes:Math.min(90,s.minutes||45)}))];
  const rows=fixed.map(f=>({...f,fixed:true})),left=[];
  for(const w of wanted){
    let start=cursor;
    for(const f of fixed)if(start<f.end+10&&start+w.minutes>f.start-5)start=f.end+10;
    if(start+w.minutes>end){left.push(w);continue;}
    rows.push({...w,start,end:start+w.minutes});cursor=start+w.minutes+10;
  }
  return {date:today,rows:rows.sort((a,b)=>a.start-b.start).map(r=>({...r,from:clock(r.start),to:clock(r.end)})),left};
}
const plain=s=>String(s).replace(/[\r\n]+/g,' ').replace(/[\\*_[\]<>~`]/g,'\\$&').slice(0,180);
/** Open tasks with the day they are due, soonest and most important first. */
function dueTasks(){
  return workspace.list().tasks.filter(t=>!t.kind||t.kind==='task').map(t=>({...t,on:t.deadline?day(new Date(t.deadline.length===10?t.deadline+'T12:00:00':t.deadline)):null}));
}
/** The one thing to do now, why, and what comes after it. */
function nextUp(now){
  const today=day(now),step=t=>{try{return (Array.isArray(t.steps)?t.steps:JSON.parse(t.steps||'[]')).find(s=>!s.d)?.t;}catch{return null;}};
  const rank=t=>(t.on&&t.on<today?0:t.on===today?1:t.on&&t.on<=shift(today,2)?3:t.on?5:6)+(t.priority||3)*.6;
  const rows=dueTasks().sort((a,b)=>rank(a)-rank(b)||String(a.on||'9').localeCompare(String(b.on||'9')));
  if(!rows.length)return 'No open tasks. Add one, or pick a topic from **Learning**.';
  const why=t=>[t.on?(t.on<today?'overdue since '+short(t.on):t.on===today?'due today':'due '+short(t.on)):'no date',(t.priority||3)<=2?'high priority':'',t.estimated_minutes?'about '+time(t.estimated_minutes):''].filter(Boolean).join(', ');
  const [t,...rest]=rows,first=step(t);
  return ['**'+plain(t.title)+'**  \n'+why(t)[0].toUpperCase()+why(t).slice(1)+'.'+(first?'  \nStart with: '+plain(first)+'.':''),
    rest.length?'**Then**\n\n'+rest.slice(0,2).map(x=>'- '+plain(x.title)+': '+why(x)).join('\n'):''].filter(Boolean).join('\n\n');
}
/** The saved task a question names, open or finished in the last month. */
function namedTask(words){
  const {terms,score,root}=require('./quick-search.cjs'),list=terms(words).map(root);if(!list.length)return null;
  const rows=db._db().prepare("SELECT id,title,completed,completed_at,deadline FROM tasks WHERE COALESCE(kind,'task')='task' AND (completed=0 OR date(completed_at)>=date('now','-30 days'))").all();
  return rows.map(t=>({t,n:score(list,t.title)})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n||b.t.id-a.t.id)[0]?.t||null;
}
function tasksDone(from,to){
  return db._db().prepare("SELECT title,date(completed_at,'localtime') on_day FROM tasks WHERE completed=1 AND COALESCE(kind,'task')='task' AND date(completed_at,'localtime') BETWEEN ? AND ? ORDER BY completed_at").all(from,to);
}
/** Questions about the task list that a small model gets wrong. */
function aboutTasks(text,now){
  const today=day(now),on=t=>t.on?(t.on<today?'overdue since '+short(t.on):t.on===today?'due today':t.on===shift(today,1)?'due tomorrow':'due '+short(t.on)):'no date';
  const rows=()=>dueTasks().sort((a,b)=>String(a.on||'9').localeCompare(String(b.on||'9')));
  let m;
  if((m=text.match(/^(?:what|which(?: tasks?| things?)?|show(?: me)?(?: what)?|list(?: what)?)\b.{0,16}\b(?:did|have|had|has)?\s*i(?:'ve)?\s*(?:finish|complete|done|do|get done|tick)(?:ed)?(?: off)?\b(.{0,24})$/i))&&/\b(today|yesterday|this week|so far|last week)\b/i.test(m[1])){
    const last=/last week/i.test(m[1]),from=/yesterday/i.test(m[1])?shift(today,-1):last?shift(today,-(weekday(today)+6)%7-7):/week/i.test(m[1])?shift(today,-(weekday(today)+6)%7):today,to=/yesterday/i.test(m[1])?from:last?shift(from,6):today;
    const list=tasksDone(from,to),t=db._db().prepare("SELECT sum(minutes) m FROM activity_sessions WHERE source='timer' AND category='productive' AND date BETWEEN ? AND ?").get(from,to).m||0;
    return [list.length?list.map(x=>'- '+plain(x.title)+(from===to?'':': '+short(x.on_day))).join('\n'):'No task was ticked off '+(from===to?(from===today?'today':'yesterday'):'in that week')+'.',t>=1?time(t)+' of timed focus.':''].filter(Boolean).join('\n\n');
  }
  if((m=text.match(/^(?:did|have|has) (?:i|we) (?:already )?(?:finish(?:ed)?|completed?|done?|submit(?:ted)?|sent|send) (.+)$/i))||(m=text.match(/^(?:is|was) (.+?) (?:done|finished|complete|completed|submitted)$/i))){
    const t=namedTask(m[1]);if(!t)return null;
    if(t.completed)return 'Yes. **'+plain(t.title)+'** was ticked off on '+short(day(new Date(t.completed_at.replace(' ','T')+(/Z|[+-]\d\d:/.test(t.completed_at)?'':'Z'))))+'.';
    const open=dueTasks().find(x=>x.id===t.id);return 'Not yet. **'+plain(t.title)+'** is still open'+(open?.on?', '+on(open):'')+'.';
  }
  if(/\b(?:no|without(?: an?)?|missing(?: an?)?) (?:due )?(?:deadlines?|dates?|due dates?)\b/i.test(text)&&/\b(?:tasks?|which|what|anything|things)\b/i.test(text)){
    const list=rows().filter(t=>!t.on);return list.length?list.slice(0,12).map(t=>'- '+plain(t.title)).join('\n'):'Every open task has a date.';
  }
  if(/\b(?:miss(?:ed)?|late|overdue|forgot(?:ten)?|past due)\b/i.test(text)&&/^(?:any|did|do|have|am|what|which|is there|show|list|anything)\b/i.test(text)&&!/\b(?:class|bus|train|call|sleep|because|why)\b/i.test(text)){
    const list=rows().filter(t=>t.on&&t.on<today);return list.length?'**Overdue**\n\n'+list.slice(0,12).map(t=>'- '+plain(t.title)+': '+short(t.on)).join('\n'):'Nothing is overdue.';
  }
  if((m=text.match(/^(?:do i have |is there |have i got |what(?:'s| is| do i have)? |anything )(?:anything |something |stuff |due |on |for |planned |happening )*(today|tomorrow|(?:on |this )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))$/i))){
    const at=/today/i.test(m[1])?today:/tomorrow/i.test(m[1])?shift(today,1):require('./when.cjs').read(m[1],now)?.date;if(!at)return null;
    const due=rows().filter(t=>t.on===at),events=schedule.events(at);
    if(!due.length&&!events.length)return 'Nothing is due or planned '+(at===today?'today':at===shift(today,1)?'tomorrow':'on '+short(at))+'.';
    return [...events.map(e=>'- **'+e.start_time+'** '+plain(e.title)),...due.map(t=>'- '+plain(t.title)+': '+on(t))].join('\n');
  }
  // A short gap: what fits, soonest first.
  const gap=text.match(/\b(\d{1,3})\s*(min(?:ute)?s?|m|h(?:ou)?rs?|hr?)\b/i);
  if(gap&&/\b(?:what|which|something|anything)\b/i.test(text)&&/\b(?:do|fit|small|quick|finish|start|now)\b/i.test(text)&&/\b(?:i have|i've got|got|in|free|with|only)\b/i.test(text)&&!/\bexplain|practi[cs]e|question|problem|code\b/i.test(text)){
    const n=+gap[1]*(/^h/i.test(gap[2])?60:1),fit=rows().filter(t=>!t.estimated_minutes||t.estimated_minutes<=n).slice(0,3);
    if(fit.length)return '**'+plain(fit[0].title)+'**  \n'+on(fit[0])[0].toUpperCase()+on(fit[0]).slice(1)+(fit[0].estimated_minutes?', about '+time(fit[0].estimated_minutes):'')+'.'+(fit.length>1?'\n\n**Or**\n\n'+fit.slice(1).map(t=>'- '+plain(t.title)+': '+on(t)).join('\n'):'');
  }
  return null;
}
/** Questions with one right answer are answered from the rows, instantly and offline. */
function answer(message,now=new Date()){
  const text=message.trim();
  const listed=text.length<140?aboutTasks(text.replace(/[?!.\s]+$/,'').replace(/^(?:hey |so |and |ok |okay |pls |please )+/i,''),now):null;
  if(listed)return listed;
  if(/^(?:please |can you |help me )*(?:plan|schedule|organi[sz]e) (?:out )?(?:the )?(?:rest of )?(?:my |the )?(?:day|today|evening|afternoon)\b.{0,25}$/i.test(text)){
    const plan=dayPlan(now);
    if(!plan.rows.length&&!plan.left.length)return 'Nothing is planned or due today, and no track is set for this weekday. Set track days in **Today → Learning → Order and days**.';
    const lines=plan.rows.map(r=>'- **'+r.from+' to '+r.to+'** '+plain(r.title)+'  \n  '+plain(r.detail));
    if(!plan.rows.length)lines.push('No room is left in your available hours today.');
    return ['**What is left of today**',lines.join('\n'),plan.left.length?'**Does not fit today**\n\n'+plan.left.map(l=>'- '+plain(l.title)).join('\n'):'',
      ].filter(Boolean).join('\n\n');
  }
  const r=/\b(?:behind|off track|falling back|slipping)\b/i.test(text)||/^(?:how am i doing|what stands out)\b/i.test(text)?report(now):null;
  if(/^(?:so )?(?:what|which (?:task|one|thing))(?:'s| is| should| do| to| must| can)*(?: i| we)?(?: do| start| work on| next| with| on)*(?: next| now| first| today| right now)*\??$/i.test(text)&&/\b(?:next|now|first|start|do|work on)\b/i.test(text))return nextUp(now);
  if(r&&text.length<120){
    const late=dueTasks().filter(t=>t.on&&t.on<=r.to).sort((a,b)=>a.on.localeCompare(b.on));
    if(/\b(?:behind|off track|falling back|slipping)\b/i.test(text)){
      const missed=r.tracks.filter(t=>t.planned&&t.sittings<t.planned);
      if(!late.length&&!missed.length)return 'Nothing. No task is overdue'+(r.tracks.length?' and every planned sitting of the last seven days was done.':'.');
      return [late.length?'**Overdue**\n\n'+late.slice(0,10).map(t=>'- '+plain(t.title)+': '+short(t.on)).join('\n'):'',
        missed.length?'**Learning, last seven days**\n\n'+missed.map(t=>'- '+plain(t.title)+': '+t.sittings+' of '+t.planned+' sittings'+(t.next?'  \n  Next: '+plain(t.next.title):'')).join('\n'):''].filter(Boolean).join('\n\n');
    }
    const lines=r.tracks.map(t=>'- **'+plain(t.title)+'** '+(t.planned?t.sittings+' of '+t.planned+' planned sittings':'starts counting from its first planned day')+(t.next?'  \n  Next: '+plain(t.next.title):''));
    return ['**'+short(r.from)+' to '+short(r.to)+'**',lines.join('\n'),...r.findings.filter(f=>f.id!=='behind').slice(0,3).map(f=>'**'+plain(f.title)+'**  \n'+plain(f.detail))].filter(Boolean).join('\n\n');
  }
  const ask=text.match(/^(?:what(?:'s| is| are)?|which tasks are|anything|show(?: me)?(?: what is)?) (?:my |all )?(?:is |tasks |things )?(?:due|overdue)\b(.{0,20}?)\??$/i);
  if(ask){
    const today=day(now),span=/\btoday\b/i.test(ask[1])?0:/\btomorrow\b/i.test(ask[1])?1:/\bmonth\b/i.test(ask[1])?30:7,until=shift(today,span);
    const rows=workspace.list().tasks.filter(t=>(!t.kind||t.kind==='task')&&t.deadline).map(t=>({...t,on:day(new Date(t.deadline.length===10?t.deadline+'T12:00:00':t.deadline))}))
      .filter(t=>t.on<=until).sort((a,b)=>a.on.localeCompare(b.on));
    if(!rows.length)return 'Nothing is due '+({0:'today',1:'by tomorrow',7:'in the next seven days'}[span]||'in the next 30 days')+'.';
    const group=(name,list)=>list.length?'**'+name+'**\n\n'+list.slice(0,12).map(t=>'- '+plain(t.title)+(t.on===today?'':': '+short(t.on))).join('\n'):'';
    return [group('Overdue',rows.filter(t=>t.on<today)),group('Today',rows.filter(t=>t.on===today)),group('Coming up',rows.filter(t=>t.on>today))].filter(Boolean).join('\n\n');
  }
  if(/^where (?:did|does|is) (?:all )?my (?:time|week)(?: go(?:ing)?)?\b.{0,20}$/i.test(text)){
    const w=report(now),t=w.totals,b=w.before;
    const row=(name,key)=>'- '+name+': **'+time(t[key])+'**'+(b[key]>=30?' (week before: '+time(b[key])+')':'');
    return ['**'+short(w.from)+' to '+short(w.to)+'**',[row('Timed focus','timed'),row('Work apps on this PC','pc'),row('Social, video and games on the phone','fun')].join('\n'),
      w.apps.length?'**Biggest on the phone**\n\n'+w.apps.map(a=>'- '+plain(a.name)+': **'+time(a.minutes)+'**').join('\n'):''].filter(Boolean).join('\n\n');
  }
  return null;
}
/** Shown after a greeting. Empty when nothing is open. */
function next(now=new Date()){return dueTasks().length?nextUp(now):'';}
module.exports={tasksDone,report,dayPlan,answer,next};
