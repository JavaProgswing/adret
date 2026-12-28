// Only the user's current message can request an action. A model reply, a
// pasted note or a window title can never invoke a tool. Every write is reviewed.
const db=require('./db.cjs');
const work=require('./workspace.cjs');
const reminder=require('./reminders.cjs');
const verbs={
  reminder:/^(?:remind me\b|(?:set|add|create|schedule)(?: me)? (?:a |an )?reminder\b)/i,
  task:/^(?:(?:add|make|create|schedule|new)(?: me)? (?:a |the |new )*(?:task|to-do|todo)\b|add to (?:my )?planner\b)/i,
  project:/^(?:add|make|create|new|start)(?: me)? (?:a |the |new )*project\b/i,
  pin:/^pin(?: (?:the )?task\b| )/i,
  complete:/^(?:complete (?:the )?task\b|mark (?:the )?(?:task )?(?=.+\s(?:as )?(?:done|completed?)$))/i,
  timer:/^(?:(?:start|take|set|begin|give me)(?: a| an| me)? (?:\d+\s*[- ]?(?:m(?:in(?:ute)?s?)?|h(?:our)?s?)\s+)?(?:focus|break|rest|leisure|timer|pomodoro)\b|focus (?:for|on) |take \d+\s*min\b)/i
};
const duration=/\b(\d{1,3})\s*[- ]?(minutes?|mins?|m|hours?|hrs?|h)\b/i;
const stamp=d=>work.day(d)+'T'+d.toTimeString().slice(0,5);
const tidy=text=>text.replace(/^[\s:,\-]+|[\s.,!?]+$/g,'').trim();
const minutes=m=>Number(m[1])*(/^h/i.test(m[2])?60:1);
function timing(text,now,alarm){
  const relative=text.match(/\bin\s+(\d{1,3})\s*(minutes?|mins?|m|hours?|hrs?|h)\b/i);
  if(relative&&alarm)return {time:stamp(new Date(+now+minutes(relative)*60000)),text:text.replace(relative[0],' ')};
  let d=new Date(now);
  const day=text.match(/\b(today|tomorrow|tonight|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\d{4}-\d\d-\d\d)\b/i)?.[0];
  const time=text.match(/\b(?:at |by |due )?(\d{1,2})(?::(\d\d)\s*(am|pm)?|\s*(am|pm))\b/i);
  let explicit=false;
  if(day){
    const short=day.toLowerCase().slice(0,3);
    const target=['sun','mon','tue','wed','thu','fri','sat'].indexOf(short);
    if(target>=0)d.setDate(d.getDate()+(target-d.getDay()+7)%7);
    else if(short==='tom')d.setDate(d.getDate()+1);
    else if(/^\d/.test(day))d=new Date(day+'T12:00:00');
    explicit=true;
    text=text.replace(day,' ');
  }
  if(time){
    const ap=(time[3]||time[4]||'').toLowerCase();
    let h=Number(time[1]),m=Number(time[2]||0);
    if(h>(ap?12:23)||m>59||ap&&h===0)return {time:'',text};
    if(ap)h=h%12+(ap==='pm'?12:0);
    d.setHours(h,m,0,0);
    if(!day&&d<=now)d.setDate(d.getDate()+1);
    if(day&&/^[a-z]+$/i.test(day)&&!/^to/i.test(day)&&d<=now)d.setDate(d.getDate()+7);
    text=text.replace(time[0],' ');
  }
  text=text.replace(/\s+(?:due(?: on)?|by|on|at|for)\s*$/i,'').replace(/\s+/g,' ');
  return {text,time:!Number.isFinite(+d)?'':time?stamp(d):explicit?work.day(d)+(alarm?'T09:00':''):''};
}
const clean=s=>tidy(s).replace(/^(?:(?:to|for|called|named|that says|about|due)\s+)+/i,'').trim();
function propose(raw,now=new Date()){
  let text=tidy(raw).replace(/^(?:(?:hey )?adret[ ,]+|(?:could|can|would|will) (?:you|u) |please |pls )+/i,'');
  // "add buy graph paper by friday to my list" names no kind, but means a task.
  const listed=text.match(/^(?:add|put|note(?: down)?|jot(?: down)?)\s+(.+?)\s+(?:to|on|in) (?:my |the )?(?:to-?do(?: list)?s?|list|tasks?(?: list)?|planner)$/i);
  if(listed)text='add task '+listed[1];
  const kind=Object.keys(verbs).find(k=>verbs[k].test(text));
  if(!kind)return null;
  let rest=text.replace(verbs[kind],'');
  if(kind==='timer'){
    const mode=/\b(?:break|rest)\b/i.test(text.match(verbs.timer)[0])?'rest':/\bleisure\b/i.test(text.match(verbs.timer)[0])?'leisure':'focus';
    const m=text.match(duration);
    rest=rest.replace(/^\s*(?:(?:session|timer|block)\b\s*)*/i,'').replace(/\b(?:for\s+)?\d{1,3}\s*[- ]?(?:minutes?|mins?|m|hours?|hrs?|h)\b/i,'').replace(/^\s*on\s+/i,'');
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
  const cadence=/\b(?:every weekday|weekdays)\b/i.test(rest)?'weekdays':/\b(?:daily|every day)\b/i.test(rest)?'daily':/\b(?:weekly|every (?:mon|tue|wed|thu|fri|sat|sun))/i.test(rest)?'weekly':'once';
  if(kind==='reminder')rest=rest.replace(/\b(?:every weekday|weekdays|daily|every day|weekly|every)\b/i,'');
  const {time,text:body}=timing(rest,now,kind==='reminder');
  let title=clean(body).replace(/^(?:at|on|for)\s+(?:to\s+)?/i,'');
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
  if(!title||title.length>180)throw Error('Enter a title of up to 180 characters.');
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
    return {kind,title,id,label:'Reminder saved · '+title+' · '+starts.replace('T',' ')+' · '+cadence};
  }
  if(kind==='task'||kind==='project'){
    const due=checkDate(input.due||'');
    if(kind==='project'){
      work.saveLane({title,kind:'project',status:'active',due,next_step:String(input.next_step||'').trim().slice(0,240)});
      return {kind,title,label:'Project created · '+title};
    }
    const row=db.createTask({title,kind:'task',deadline:due||null,source:'assistant'});
    return {kind,title,id:row.id,label:'Added to Planner · '+title+(due?' · '+input.due.replace('T',' '):'')};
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
module.exports={propose,apply};
