// A day laid out by the clock: what is fixed, and where the open work fits around it.
// Saving a plan puts its blocks in the schedule, so each one shows there and says when it starts.
const db=require('./db.cjs');
const workspace=require('./workspace.cjs');
const schedule=require('./workspace-schedule.cjs');
const {iso,plus}=require('./repeat.cjs');

const mins=s=>/^\d\d:\d\d/.test(s||'')?+s.slice(0,2)*60+ +s.slice(3,5):0;
const clock=m=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const REST=10;

/** Everything on a date that has a time of its own, earliest first. */
function agenda(date,classes){
  const list=classes||require('./timetable.cjs').on(date);
  return [...list.filter(c=>c.override_status!=='cancelled').map(c=>({kind:'class',title:c.subject,detail:c.room||'Class',start:mins(c.start_time),end:mins(c.end_time)})),
    ...schedule.events(date).map(e=>({kind:'event',id:e.id,task_id:e.task_id,done:!!e.task_done,title:e.title,detail:e.note||'Event',start:mins(e.start_time),end:mins(e.end_time)})),
    ...require('./contests.cjs').events(date).map(e=>({kind:'contest',title:e.title,detail:'Contest',start:mins(e.start_time),end:mins(e.end_time)}))]
    .filter(x=>x.end>x.start).sort((a,b)=>a.start-b.start);
}
/** The hours that may be planned. Asking about today means from now on, whatever the usual hours are. */
function hours(date,now,classes){
  const pref=schedule.settings(),weekend=[0,6].includes(new Date(date+'T12:00:00').getDay()),end=k=>mins(pref[k])||24*60;
  // A weekday without classes is free from the weekend's start, and still has its usual evening.
  const from=mins(pref[weekend||!classes?'weekend_start':'weekday_start']),to=weekend?end('weekend_end'):classes?end('weekday_end'):Math.max(end('weekday_end'),end('weekend_end'));
  if(date!==iso(now))return {from,to};
  const at=Math.ceil((now.getHours()*60+now.getMinutes()+1)/5)*5;
  // Past the usual end, a plan still gets the time until eleven.
  return {from:at,to:at+30>to?Math.max(at,23*60):to};
}
/** Open work worth a place on the date: overdue and due first, then the next step of each project. */
function wanted(date,today){
  const state=workspace.list(),steps=workspace.projectSteps(db._db(),date).filter(s=>s.title),taken=new Set(steps.map(s=>s.task_id));
  const due=t=>t.deadline?iso(new Date(t.deadline.length===10?t.deadline+'T12:00:00':t.deadline)):null;
  const rank=t=>(state.picks.includes(t.id)?0:!due(t)?6:due(t)<date?1:due(t)===date?2:4)+(t.priority||3)*.5;
  const tasks=state.tasks.filter(t=>(!t.kind||t.kind==='task')&&!taken.has(t.id)&&(state.picks.includes(t.id)||due(t)&&due(t)<=plus(date,2))).sort((a,b)=>rank(a)-rank(b)||String(due(a)||'9').localeCompare(String(due(b)||'9')));
  // An hour on the date itself is a promise: that task goes in first, and before its time.
  const by=t=>due(t)===date&&t.deadline.length>10?new Date(t.deadline).getHours()*60+new Date(t.deadline).getMinutes():null;
  tasks.sort((a,b)=>(by(a)??1e4)-(by(b)??1e4));
  const say=t=>!due(t)?'Pinned':due(t)<today?'Overdue':due(t)===today?'Due today':due(t)===plus(today,1)?'Due tomorrow':'Due '+new Date(due(t)+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
  return [...tasks.map(t=>({task_id:t.id,due:due(t),by:by(t),title:t.title,detail:say(t),minutes:Math.min(90,t.estimated_minutes||30)})),
    ...steps.map(s=>({task_id:s.task_id||null,lane_id:s.lane_id||null,title:s.title,detail:s.project+(s.step?': '+s.step:''),minutes:Math.min(90,s.minutes||45)}))];
}
/** Tasks that already have their time between now and that day. */
function ahead(date,now){
  const out=[],minute=now.getHours()*60+now.getMinutes();
  for(let d=iso(now),n=0;d<date&&n<7;d=plus(d,1),n++)for(const x of agenda(d,[]))if(x.task_id&&!x.done&&(n||x.end>minute))out.push(x.task_id);
  return out;
}
const PARTS={morning:[7*60,12*60],afternoon:[12*60,17*60],evening:[17*60,22*60],night:[19*60,23*60]};
/** {date, rows, left}: fixed things and proposed blocks by time, and what found no room. */
function plan(now=new Date(),{date=iso(now),part='',classes}={}){
  const all=agenda(date,classes),at=date===iso(now)?now.getHours()*60+now.getMinutes():0;
  let {from,to}=hours(date,now,all.some(x=>x.kind==='class'));
  const only=PARTS[part];
  if(only&&(date!==iso(now)||at<only[1]-30))[from,to]=[Math.max(date===iso(now)?from:0,only[0]),only[1]];
  const fixed=all.filter(x=>x.end>Math.max(at,only?from:0)&&(!only||x.start<to));
  const planned=new Set([...fixed.map(f=>f.task_id),...ahead(date,now)].filter(Boolean)),rows=fixed.map(f=>({...f,fixed:true})),left=[];
  for(const w of wanted(date,iso(now))){
    if(w.task_id&&planned.has(w.task_id))continue;
    // The earliest gap that holds it, so a short task can go before a class.
    const clear=s=>rows.every(r=>s>=r.end+REST||s+w.minutes+(r.fixed?5:REST)<=r.start);
    const open=[from,...rows.map(r=>Math.ceil((r.end+REST)/5)*5)].filter(s=>s>=from&&s+w.minutes<=to&&clear(s)).sort((a,b)=>a-b);
    // Late in the day the hour may be past, and then any gap is better than none.
    const start=(w.by==null?null:open.find(s=>s+w.minutes<=w.by))??open[0];
    if(start==null)left.push(w);else rows.push({...w,start,end:start+w.minutes});
  }
  return {date,rows:rows.sort((a,b)=>a.start-b.start).map(r=>({...r,from:clock(r.start),to:clock(r.end)})),left};
}
/** The day, and the part of it, that a sentence wants planned. Null for anything else. */
function asks(text,now=new Date()){
  const m=String(text).trim().replace(/[?.!\s]+$/,'').match(/^(?:please |pls |can you |could you |help me |let'?s )*(?:re-?)?(?:plan|schedule|organi[sz]e|arrange)(?: out)? (?:the )?(?:rest of )?(?:my |the )?(day|today|evening|afternoon|morning|tonight|tomorrow|(?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)(?:'s)?(?: (?:day|evening|morning|afternoon|out|for me|please|tomorrow|today))*$/i);
  if(!m)return null;
  const part=/tonight/i.test(text)?'night':(text.match(/\b(morning|afternoon|evening)\b/i)?.[1]||'').toLowerCase();
  if(/tomorrow/i.test(text))return {date:plus(iso(now),1),part};
  return {date:/day$/i.test(m[1])&&!/^(?:day|today)$/i.test(m[1])?require('./when.cjs').read(m[1],now)?.date||iso(now):iso(now),part};
}
/** Saves the blocks that were kept. The ids undo it. */
function save({date,rows=[]}){
  const made=[];
  db._db().transaction(()=>{for(const r of rows.filter(r=>!r.fixed).slice(0,20))made.push(schedule.saveEvent({title:r.title,date,start_time:r.from,end_time:r.to,task_id:r.task_id||null}).id);})();
  if(!made.length)throw Error('Nothing is left to add.');
  return made;
}
const undo=ids=>{for(const id of ids)schedule.removeEvent(id);};

const at=(date,now)=>date===iso(now)?'today':date===plus(iso(now),1)?'tomorrow':'on '+new Date(date+'T12:00:00').toLocaleDateString([],{weekday:'long',day:'numeric',month:'short'});
const said=s=>String(s).replace(/[\r\n]+/g,' ').replace(/[\\*_[\]<>~`]/g,'\\$&').slice(0,180);
/** Gaps of half an hour or more between what is fixed. */
function gaps(date,now,part=''){
  const span=PARTS[part]||[8*60,22*60],out=[];
  let from=date===iso(now)?Math.max(span[0],Math.ceil((now.getHours()*60+now.getMinutes())/5)*5):span[0];
  const busy=agenda(date).filter(x=>x.end>from&&x.start<span[1]);
  for(const x of [...busy,{start:span[1],end:span[1]}]){if(x.start-from>=30)out.push({from,to:x.start});from=Math.max(from,x.end);}
  return {free:out,busy};
}
/** Questions about the clock: when is there time, and what is on. Null for anything else. */
function answer(raw,now=new Date()){
  const text=String(raw).trim().replace(/[?!.\s]+$/,'');
  if(text.length>120)return null;
  // Only reached when nothing could be fitted in: a plan with blocks is a card.
  const planned=asks(text,now);
  if(planned){
    const {rows,left}=plan(now,planned),when=at(planned.date,now);
    if(!rows.length&&!left.length)return 'Nothing is planned or due '+when+', and no project has a next step.';
    return (rows.length?'**'+when.replace(/^(?:on )?./,c=>c.toUpperCase())+'**\n\n'+rows.map(r=>'- **'+r.from+' to '+r.to+'** '+said(r.title)).join('\n'):'')+(left.length?(rows.length?'\n\n':'')+'**No room '+when+'**\n\n'+left.map(l=>'- '+said(l.title)).join('\n'):'');
  }
  // "Left today" is about the day, "left" alone about the timer.
  const leftOfDay=/^(?:how (?:long|much time)\b.{0,16}\b(?:left|remaining)|(?:how much|what) time is left)\b.{0,8}\b(?:today|tonight|(?:in|of) (?:the|my) day)$/i.test(text);
  if(leftOfDay){
    const {free,busy}=gaps(iso(now),now),mins=free.reduce((n,f)=>n+f.to-f.from,0);
    if(!mins)return 'No free half hour is left today.';
    return '**'+(mins>=60?Math.floor(mins/60)+' h'+(mins%60?' '+mins%60+' min':''):mins+' min')+'** free until 22:00'+(busy.length?', around what is planned':'')+'.\n\n'+free.map(f=>'- '+clock(f.from)+' to '+clock(f.to)).join('\n');
  }
  if(/^how (?:long|much time)\b.{0,12}\b(?:left|remaining|to go)\b|^(?:how much|what) time is left\b/i.test(text)){
    const t=db.getActiveTimer?.();if(!t)return 'No timer is running.';
    const left=Math.ceil((+new Date(t.started_at)+((+t.planned_minutes||0)+(+t.extended_minutes||0))*60000-now)/60000);
    return left>0?'**'+left+' min** left.':'The planned time is up.';
  }
  const day=()=>/\btonight\b/i.test(text)?iso(now):require('./when.cjs').read(text.replace(/\b(?:morning|afternoon|evening|night)\b/gi,' '),now)?.date||iso(now);
  if(/^(?:(?:so )?when (?:am|will) i (?:be )?free|am i free|do i have (?:any )?(?:free )?time|(?:what|which) (?:slots?|hours|times?) (?:are|am i|is) free|how much (?:free )?time do i have|any free (?:time|slots?))\b/i.test(text)&&!/\bto\b/i.test(text)){
    const date=day(),part=/tonight/i.test(text)?'night':(text.match(/\b(morning|afternoon|evening|night)\b/i)?.[1]||'').toLowerCase(),{free,busy}=gaps(date,now,part),when=/tonight/i.test(text)?'tonight':!part?at(date,now):date===iso(now)?'this '+part:date===plus(iso(now),1)?'tomorrow '+part:'on '+new Date(date+'T12:00:00').toLocaleDateString([],{weekday:'long'})+' '+part;
    if(!free.length)return 'No free half hour is left '+when+'.'+(busy.length?'\n\n'+busy.map(b=>'- **'+clock(b.start)+' to '+clock(b.end)+'** '+said(b.title)).join('\n'):'');
    return '**Free '+when+'**\n\n'+free.map(f=>'- '+clock(f.from)+' to '+clock(f.to)).join('\n')+(busy.length?'\n\n**Taken**\n\n'+busy.map(b=>'- '+clock(b.start)+' to '+clock(b.end)+' '+said(b.title)).join('\n'):'');
  }
  const next=/^(?:what(?:'s| is)?|which|when(?:'s| is)?|do i have)\b.{0,12}\b(class|lab|lecture|event|meeting)\b.{0,14}\b(?:next|now)\b|^(?:what(?:'s| is)|when(?:'s| is)|which is) (?:my |the )?next (class|lab|lecture|event|meeting)\b|^next (class|lab|lecture|event|meeting)$/i.exec(text);
  if(next){
    const kind=/class|lab|lecture/i.test(next[1]||next[2]||next[3])?'class':'event';
    for(let n=0;n<8;n++){
      const date=plus(iso(now),n),row=agenda(date).find(x=>x.kind===kind&&(n||x.end>now.getHours()*60+now.getMinutes()));
      if(row)return '**'+said(row.title)+'**  \n'+(n===0&&row.start<=now.getHours()*60+now.getMinutes()?'On now, until '+clock(row.end):at(date,now).replace(/^./,c=>c.toUpperCase())+', '+clock(row.start)+' to '+clock(row.end))+(row.detail&&!/^(?:Class|Event)$/.test(row.detail)?', '+said(row.detail):'')+'.';
    }
    return 'No '+(kind==='class'?'class':'event')+' is saved for the next seven days.';
  }
  if(/^(?:what(?:'s| is| do i have| have i got)?|show(?: me)?|any(?:thing)?|do i have(?: any(?:thing)?)?|is there anything)\b.{0,16}\b(?:calendar|schedule|timetable|agenda|class(?:es)?|events?)\b/i.test(text)){
    const date=day(),only=/\bclass(?:es)?|timetable\b/i.test(text),rows=agenda(date).filter(x=>!only||x.kind==='class');
    return rows.length?'**'+at(date,now).replace(/^(?:on )?./,c=>c.toUpperCase())+'**\n\n'+rows.map(r=>'- **'+clock(r.start)+' to '+clock(r.end)+'** '+said(r.title)+(r.detail&&!/^(?:Class|Event)$/.test(r.detail)?', '+said(r.detail):'')).join('\n'):'No '+(only?'class':'class or event')+' '+at(date,now)+'.';
  }
  return null;
}
module.exports={plan,asks,save,undo,agenda,answer,clock,at};
