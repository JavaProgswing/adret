// Only the user's current message can request an action. A model reply, a
// pasted note or a window title can never invoke a tool. Every write is reviewed.
const db=require('./db.cjs');
const work=require('./workspace.cjs');
const reminder=require('./reminders.cjs');
const when=require('./when.cjs');
const planner=require('./day-plan.cjs');
const verbs={
  reminder:/^(?:remind me\b|(?:set|add|create|schedule)(?: me)? (?:a |an )?reminder\b)/i,
  task:/^(?:(?:add|make|create|schedule|new)(?: me)? (?:a |the |new )*(?:task|to-do|todo)\b|add to (?:my )?planner\b)/i,
  project:/^(?:add|make|create|new|start)(?: me)? (?:a |the |new )*project\b/i,
  pin:/^pin(?: (?:the )?task\b| )/i,
  complete:/^(?:complete (?:the )?task\b|mark (?:the )?(?:task )?(?=.+\s(?:as )?(?:done|completed?)$))/i,
  timer:/^(?:(?:start|take|set|begin|give me)(?: a| an| me)? (?:(?:\d+|half an|an)\s*[- ]?(?:m(?:in(?:ute)?s?)?|h(?:our)?s?)\s+)?(?:focus|break|rest|leisure|timer|pomodoro)\b|focus (?:for|on) |lock (?:me )?in\b|(?:take|start|do) (?:\d+|half an|an)\s*(?:m(?:in(?:ute)?s?)?|h(?:our)?s?)\b)/i
};
const duration=/\b(\d{1,3}|half an|an?)\s*[- ]?(minutes?|mins?|m|hours?|hrs?|h)\b/i;
const stamp=d=>work.day(d)+'T'+d.toTimeString().slice(0,5);
const tidy=text=>text.replace(/^[\s:,\-]+|[\s.,!?]+$/g,'').trim();
const minutes=m=>(Number(m[1])||(/half/i.test(m[1])?.5:1))*(/^h/i.test(m[2])?60:1);
/** The moment in a sentence, and the sentence without it. A day alone is a date; an alarm needs an hour too. */
function timing(text,now,alarm){
  const at=when.readTitle(text,now);
  if(!at?.date)return {time:'',text};
  const left=at.rest.replace(/\s+(?:due(?: on)?|by|on|at|for|before|until|till)\s*$/i,'').replace(/\s+/g,' ');
  let time=at.time?at.date+'T'+at.time:at.date;
  if(alarm&&!at.time)time=at.date>work.day(now)?at.date+'T09:00':stamp(new Date(Math.ceil((+now+1800000)/1800000)*1800000));
  return {text:left,time};
}
const RANGE=/\b(?:from |between |at )?(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:to|-|–|until|till|and)\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)?\b/i;
const NAMED=/^(?:an? |the )?(?:event|meeting|appointment|call|class|time ?block|block|slot)\b/i;
// Short, and neither a question nor a remark.
const SAYING=/^(?:what|when|how|why|who|where|which|is|are|was|do|does|did|can|should|will|explain|tell|show|give|write|quiz|compare|summari[sz]e|recap|help|plan|if|i|i'm|we|it|the|my|and|so|but|no|yes|ok|okay|thanks?)\b/i;
const isNote=(raw,text)=>text.length<=70&&!/\?\s*$/.test(String(raw))&&!SAYING.test(text);
/** "Schedule gym tomorrow 7am to 8am": something with a start and an end goes in the schedule. */
function event(text,now){
  const lead=text.match(/^(add|create|schedule|book|put|set up|block(?: out| off)?)\s+(?:me )?/i);
  if(!lead)return null;
  let rest=text.slice(lead[0].length),start=null,end=null,m=rest.match(RANGE);
  const booked=/^(?:schedule|book|block)/i.test(lead[1])||NAMED.test(rest);
  if(m&&(m[2]||m[3]||m[5]||m[6]||/^from|^between/i.test(m[0]))&&(booked||m[3]||m[6]||m[2]&&m[5])){
    const late=m[6]||m[3]||'',to=(h,ap)=>ap?h%12+(/pm/i.test(ap)?12:0):h>0&&h<7?h+12:h;
    end=to(+m[4],m[6]||(m[3]&&+m[4]<+m[1]?'':m[3]))*60+ +(m[5]||0);
    start=to(+m[1],m[3]||(late&&+m[1]%12<=+m[4]%12?late:late?/pm/i.test(late)?'am':'pm':''))*60+ +(m[2]||0);
    if(end<=start||end>1439)return null;
    rest=rest.replace(m[0],' ');
  }else if(!booked)return null;
  const length=rest.match(/\bfor (?:about )?(\d{1,3}|half an|an?) ?(hours?|hrs?|h|minutes?|mins?|m)\b/i);
  if(length&&start==null)rest=rest.replace(length[0],' ');
  const at=when.readTitle(rest,now);
  if(start==null){
    if(!at?.time)return null;
    start=+at.time.slice(0,2)*60+ +at.time.slice(3);end=Math.min(1439,start+(length?minutes(length):60));
  }
  const today=work.day(now),clock=now.getHours()*60+now.getMinutes();
  let date=at?.date||today;
  if(date===today&&start<=clock&&!/\btoday|tonight\b/i.test(text))date=work.day(new Date(+now+86400000));
  // "a hackathon call" keeps its name; "an event hackathon call" loses the word that only says what it is.
  const title=clean((at?.rest||rest).replace(/\s+(?:to|on|in) (?:my |the )?(?:calendar|schedule|timetable|planner)\b/i,' ')).replace(/^(?:an? |the )/i,'').replace(/^(?:event|time ?block|block|slot)\b(?:\s+(?:for|called|named|about|to))?\s*/i,'').replace(/\s+(?:on|at|by|for|from)$/i,'').trim();
  if(!title)return null;
  const hit=planner.agenda(date).find(x=>x.start<end&&x.end>start);
  return {kind:'event',title:title[0].toUpperCase()+title.slice(1,180),date,start_time:planner.clock(start),end_time:planner.clock(end),clash:hit?hit.title+', '+planner.clock(hit.start)+' to '+planner.clock(hit.end):''};
}
const clean=s=>tidy(s).replace(/^(?:(?:to|for|called|named|that says|about|due)\s+)+/i,'').trim();
function propose(raw,now=new Date()){
  let text=tidy(raw).replace(/^(?:(?:hey )?adret[ ,]+|(?:could|can|would|will) (?:you|u) |please |pls )+/i,'');
  // "add buy graph paper by friday to my list" names no kind, but means a task.
  const listed=text.match(/^(?:add|put|note(?: down)?|jot(?: down)?)\s+(.+?)\s+(?:to|on|in) (?:my |the )?(?:to-?do(?: list)?s?|list|tasks?(?: list)?|planner)$/i);
  if(listed)text='add task '+listed[1];
  // "I need to submit the report by jan 5" and "add read chapter 4 by friday" are tasks once they have a day.
  const need=text.match(/^(?:(?:i |we )?(?:need|have|want|got|ought) to|(?:i )?(?:must|gotta|should)|don'?t (?:let me )?forget(?: to)?|remember to)\s+(.+)$/i);
  if(need&&!/^(?:move|push|shift|postpone|delay|reschedule|delete|remove|rename|cancel|mark|start|focus|take|stop|know|ask|be|go)\b/i.test(need[1])&&when.readTitle(need[1],now)?.date&&!require('./task-edit.cjs').propose(need[1],now).length)text='add task '+need[1];
  let kind=Object.keys(verbs).find(k=>verbs[k].test(text));
  if(!kind){
    const slot=event(text,now);
    if(slot)return slot;
    // "Gym tomorrow 7am to 8am" needs no verb: both ends of it are clearly times.
    const span=text.match(RANGE);
    if(span&&(span[3]||span[6]||span[2]&&span[5])&&isNote(raw,text))return event('schedule '+text,now);
    const bare=text.match(/^(?:add|note(?: down)?|jot(?: down)?|put down)\s+(?!steps?\b|tasks\b)(.+)$/i);
    if(!bare||!when.readTitle(bare[1],now)?.date)return null;
    text='add task '+bare[1];kind='task';
  }
  let rest=text.replace(verbs[kind],'');
  if(kind==='timer'){
    const mode=/\b(?:break|rest)\b/i.test(text.match(verbs.timer)[0])?'rest':/\bleisure\b/i.test(text.match(verbs.timer)[0])?'leisure':'focus';
    const m=text.match(duration);
    rest=rest.replace(/^\s*(?:(?:session|timer|block)\b\s*)*/i,'').replace(/\b(?:for\s+)?(?:\d{1,3}|half an|an)\s*[- ]?(?:minutes?|mins?|m|hours?|hrs?|h)\b/i,'').replace(/^\s*on\s+/i,'');
    const title=clean(rest)||({focus:'Focus',rest:'Break',leisure:'Leisure'})[mode];
    return {kind,mode,title:title.slice(0,180),minutes:m?minutes(m):mode==='rest'?5:25};
  }
  if(kind==='pin'||kind==='complete'){
    const query=clean(rest.replace(/\s+(?:as )?(?:done|completed?)$/i,'').replace(/\s+(?:for|to) today$/i,'')).toLowerCase();
    const options=work.list().tasks.filter(t=>!t.kind||t.kind==='task').map(t=>({id:t.id,title:t.title}));
    const matches=options.filter(t=>query&&t.title.toLowerCase().includes(query));
    const selected=matches.length===1?matches[0]:null;
    return {kind,task:selected?.id||'',title:selected?.title||query};
  }
  // Alerts repeat by the day at most. "Every 2 hours" starts with the next one.
  if(kind==='reminder')rest=rest.replace(/\bevery (?=(?:\d{1,2}|half an|an?|other) ?(?:hours?|hrs?|h|minutes?|mins?)\b)/i,'in ').replace(/\bevery hour\b|\bhourly\b/i,'in an hour');
  const cadence=/\b(?:every weekday|weekdays)\b/i.test(rest)?'weekdays':/\b(?:daily|every day)\b/i.test(rest)?'daily':/\b(?:weekly|every (?:mon|tue|wed|thu|fri|sat|sun))/i.test(rest)?'weekly':'once';
  if(kind==='reminder')rest=rest.replace(/\b(?:every weekday|weekdays|daily|every day|weekly|every)\b/i,'');
  // A repeating alarm at "8" means the morning, even when this morning is over.
  const repeats=kind==='reminder'&&cadence!=='once',midnight=new Date(now);midnight.setHours(0,0,0,0);
  let {time,text:body}=timing(rest,repeats?midnight:now,kind==='reminder');
  if(repeats&&time&&time<=stamp(now)){const d=new Date(time);d.setDate(d.getDate()+(cadence==='weekly'?7:1));time=stamp(d);}
  const title=clean(body).replace(/^(?:at|on|for|about)\s+(?:to\s+)?/i,'');
  if(kind==='reminder'){
    let starts=time;
    if(cadence==='weekdays'&&starts){
      const d=new Date(starts);
      while([0,6].includes(d.getDay()))d.setDate(d.getDate()+1);
      starts=stamp(d);
    }
    return {kind,title:title.slice(0,160),starts,cadence};
  }
  return {kind,title:title.slice(0,180),due:kind==='task'?time:time.slice(0,10)};
}
function checkDate(date){
  if(!date)return '';
  const d=new Date(date.length===10?date+'T12:00:00':date);
  if(!Number.isFinite(+d)||(date.length===10?work.day(d):stamp(d))!==date)throw Error('Choose a valid due date.');
  return date.length===10?date:d.toISOString();
}
async function apply(draft,input,startTimer){
  const kind=draft.kind;
  if(input.dismiss===true)return {kind,dismissed:true,label:'Dismissed'};
  if(kind==='edit'){const r=require('./task-edit.cjs').apply(draft);return {kind,label:r.label,undo:true};}
  let title=typeof input.title==='string'?input.title.trim():'';
  if(kind==='plan'){
    const rows=draft.rows.filter(r=>!r.fixed&&!(Array.isArray(input.out)&&input.out.includes(r.from)));
    const ids=planner.save({date:draft.date,rows});
    return {kind,ids,label:ids.length+' block'+(ids.length===1?'':'s')+' added '+(draft.day==='today'||draft.day==='tomorrow'?'for '+draft.day:'to the schedule')};
  }
  if(kind==='more'||kind==='stop'){
    const r=await startTimer[kind](draft.minutes);
    if(!r||r.ok===false)throw Error(r?.error||'No timer is running.');
    return {kind,label:kind==='more'?draft.minutes+' min added':'Timer stopped'};
  }
  if(kind==='steps')return {kind,label:String(input.label||'Steps saved').slice(0,80)};
  if(!title||title.length>180)throw Error('Enter a title of up to 180 characters.');
  if(kind==='event'){
    const {date,start_time,end_time}=input;
    const {id}=require('./workspace-schedule.cjs').saveEvent({title,date,start_time,end_time});
    return {kind,title,ids:[id],label:title+' · '+planner.at(date,new Date()).replace(/^(?:on )?./,c=>c.toUpperCase())+', '+start_time+' to '+end_time};
  }
  if(kind==='timer'){
    const mode=draft.mode;
    const args={mode,title,outcome:title,planned_minutes:input.minutes,checkin_minutes:input.checkin};
    if(input.link){
      const [type,id]=String(input.link).split(':');
      const w=work.list();
      const item=type==='task'?w.tasks.find(t=>t.id===+id):type==='area'?w.lanes.find(l=>l.id===+id&&l.status==='active'):null;
      if(!item||item.title!==title)throw Error('That link changed. Choose an open task or area again.');
      args[type==='task'?'task_id':'lane_id']=item.id;
    }
    const result=await require('./focus-assist.cjs').start(args,startTimer);
    if(!result.ok)throw Error(result.error);
    return {kind,title,label:'Started '+input.minutes+' min · '+title};
  }
  if(kind==='reminder'){
    const {starts,cadence}=input;
    const id=reminder.change({action:'add',title,starts,cadence});
    return {kind,title,id,label:'Reminder set · '+title+' · '+said(starts)+({daily:', every day',weekdays:', on weekdays',weekly:', every week'}[cadence]||'')};
  }
  if(kind==='task'||kind==='project'){
    const due=checkDate(input.due||'');
    if(kind==='project'){
      work.saveLane({title,kind:'project',status:'active',due,next_step:String(input.next_step||'').trim().slice(0,240)});
      return {kind,title,label:'Project created · '+title};
    }
    const row=db.createTask({title,kind:'task',deadline:due||null,source:'assistant'});
    return {kind,title,id:row.id,label:'Added to Planner · '+title+(due?' · '+said(input.due):'')};
  }
  if(kind==='pin'||kind==='complete'){
    const row=work.list().tasks.find(t=>t.id===input.task&&(!t.kind||t.kind==='task'));
    if(!row||row.title!==title)throw Error('This task changed or is already complete. Choose an open task.');
    if(kind==='pin')work.pick(row.id,true);
    else db.toggleTask(row.id);
    return {kind,id:row.id,title,label:(kind==='pin'?'Pinned to Today · ':'Completed · ')+title};
  }
  throw Error('Unsupported request.');
}
/** "Tomorrow at 09:00", for a receipt. */
function said(when){
  const [date,time]=when.split('T');
  return planner.at(date,new Date()).replace(/^(?:on )?./,c=>c.slice(-1).toUpperCase())+(time?' at '+time.slice(0,5):'');
}
/** Orders that only make sense in a chat, where the card can hold more than one line. */
function forChat(raw,now=new Date()){
  const text=tidy(raw).replace(/^(?:(?:hey )?adret[ ,]+|(?:could|can|would|will) (?:you|u) |please |pls )+/i,''),timer=db.getActiveTimer?.();
  const m=text.match(/^(?:add|extend|give me)\b.{0,24}?\b(\d{1,3}|half an|an?) (?:more )?(minutes?|mins?|m|hours?|hrs?|h)\b(.*)$/i)
    ||(/\b(?:more|another)\b/i.test(text)?text.match(/^(?:just |another )?(\d{1,3}|half an|an?) (?:more )?(minutes?|mins?|m|hours?|hrs?|h)(?: more)?(?: (?:please|on (?:this|it)))?()$/i):null);
  if(timer&&m&&(/\b(?:timer|block|session|focus)\b/i.test(text)||/^extend/i.test(text)||/^\s*(?:more)?$/i.test(m[3])&&/more|another/i.test(text)))return {kind:'more',title:timer.title||'Focus',minutes:Math.max(1,Math.min(180,minutes(m)))};
  if(timer&&/^(?:stop|end|finish|cancel)(?: (?:the|my|this))?(?: (?:current|focus|running))* (?:timer|block|session|focus|break)$/i.test(text))return {kind:'stop',title:timer.title||'Focus'};
  const day=planner.asks(text,now);
  if(day){
    const plan=planner.plan(now,day);
    return plan.rows.some(r=>!r.fixed)?{kind:'plan',day:planner.at(day.date,now),...plan}:null;
  }
  const step=require('./task-guide.cjs').breakdown(text,now);
  if(step)return {kind:'steps',...step};
  // "Call mom at 7" and "meeting tomorrow at 3" are notes to self: short, with a moment, and no question.
  if(!isNote(raw,text))return null;
  const at=when.readTitle(text,now);
  if(!at?.date||!clean(at.rest)||!at.time&&!/^(?:call|buy|submit|pay|pick up|return|read|revise|clean|wash|meet|print|renew|fix|apply|register|collect|finish)\b/i.test(text))return null;
  return /\b(?:meeting|appointment|interview|class|lecture|call with|event|party|dinner|lunch|exam|viva)\b/i.test(text)&&at.time?event('add event '+text,now):propose(at.time?'remind me to '+text:'add task '+text,now);
}
module.exports={propose,apply,forChat};
