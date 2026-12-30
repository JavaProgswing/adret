// Turns an order such as "push everything overdue to monday" into a list of exact
// changes. Nothing is written until apply(), and the last change can be undone.
const db=require('./db.cjs');
const when=require('./when.cjs');
const repeat=require('./repeat.cjs');
const {iso,plus,DAYS}=repeat;

const PRIORITY={urgent:1,critical:1,highest:1,top:1,high:2,important:2,medium:3,normal:3,low:4,lowest:5,someday:5};
const MOVE=/^(?:move|push|shift|postpone|delay|defer|reschedule|snooze|bump|bring|pull|put off)\s+(.+)$/i;
const tidy=s=>String(s||'').replace(/\s+/g,' ').replace(/^[\s:,\-"']+|[\s.,!?"']+$/g,'').trim();
const plain=s=>tidy(s).replace(/^(?:(?:my|the|task|tasks|called|named)\s+)+/i,'').replace(/\s+tasks?$/i,'').trim();
const dueDay=t=>!t.deadline||!Number.isFinite(+new Date(t.deadline))?null:t.deadline.length===10?t.deadline:iso(new Date(t.deadline));

const open=()=>db.listTasks({kind:'task',completed:false}).filter(t=>!t.completed&&(!t.kind||t.kind==='task'));

/** Which open tasks the words mean. {tasks, all, sure}: `sure` is false when it was a loose match. */
function target(text,now,timer){
  let words=plain(text).toLowerCase();
  if(!words)return null;
  const rows=open(),today=iso(now);
  if(/^(?:it|this|this one|that|current(?: task)?)$/.test(words)){
    const row=timer?.task_id&&rows.find(t=>t.id===timer.task_id);
    return row?{tasks:[row],all:false,sure:true}:null;
  }
  let except=[];
  const but=words.match(/\s+(?:except|but not|other than|apart from)\s+(.+)$/);
  if(but){except=target(but[1],now,timer)?.tasks||[];words=words.slice(0,but.index);}
  const group=/^(?:(?:everything|all(?: of)?(?: my| the)?|every|the rest|anything|my|whatever)\b|(?:overdue|late|missed)\b)/.test(words)||/\b(?:tasks|stuff|things|ones)\b/.test(String(text).toLowerCase());
  if(group){
    const week=plus(today,(7-now.getDay())%7),lists=db.taskLists?.().map(l=>l.name)||[];
    const list=lists.find(n=>new RegExp('(^|\\s)'+n.toLowerCase().replace(/[^a-z0-9 ]/g,'.')+'(\\s|$)').test(words));
    const tests=[];
    if(/\b(?:overdue|late|missed|past due)\b/.test(words))tests.push(t=>dueDay(t)&&dueDay(t)<today);
    else if(/\btoday\b|tonight/.test(words))tests.push(t=>dueDay(t)&&dueDay(t)<=today);
    else if(/\btomorrow\b/.test(words))tests.push(t=>dueDay(t)===plus(today,1));
    else if(/\bthis week\b/.test(words))tests.push(t=>dueDay(t)&&dueDay(t)<=week);
    if(/\b(?:low|unimportant|less important|optional)\b/.test(words))tests.push(t=>(t.priority||3)>3);
    if(/\b(?:urgent|high|important)\b/.test(words)&&!/less important|unimportant/.test(words))tests.push(t=>(t.priority||3)<3);
    if(/\bundated|without a? ?(?:date|deadline)/.test(words))tests.push(t=>!t.deadline);
    if(list)tests.push(t=>t.category===list);
    if(!tests.length&&!/^(?:everything|all(?: of)?(?: my| the)?|every)?\s*(?:tasks|stuff|things|ones)?$/.test(words))return null;
    const tasks=rows.filter(t=>tests.every(f=>f(t))&&!except.some(x=>x.id===t.id));
    return {tasks,all:true,sure:true};
  }
  const {terms,score}=require('./quick-search.cjs');
  const list=terms(words);
  const ranked=(need)=>rows.map(t=>({t,n:need.length?score(need,t.title):0})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n);
  let hits=ranked(list);
  let sure=hits.length>0;
  if(!hits.length&&list.length>1){
    // One wrong or extra word should not lose the task.
    const {root}=require('./quick-search.cjs');
    hits=rows.map(t=>({t,n:list.filter(w=>w.length>2&&score([root(w)],t.title)).length/list.length})).filter(x=>x.n>=.6).sort((a,b)=>b.n-a.n);
  }
  if(!hits.length)return null;
  const best=hits.filter(h=>h.n>=hits[0].n*.75).slice(0,4).map(h=>h.t);
  return {tasks:best,all:false,sure};
}

const day=d=>new Date(d+'T12:00:00').toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'});
function dueText(deadline){
  if(!deadline)return 'no date';
  if(deadline.length===10)return day(deadline);
  const d=new Date(deadline);return day(iso(d))+', '+d.toTimeString().slice(0,5);
}
const length=m=>m<60?m+' min':Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':'');
function repeatText(rule){
  if(!rule)return 'does not repeat';
  const names={mon:'Mon',tue:'Tue',wed:'Wed',thu:'Thu',fri:'Fri',sat:'Sat',sun:'Sun'};
  return rule.split('|').map(p=>{const [k,v]=p.split(':');
    return p==='daily'?'every day':p==='weekdays'?'every weekday':k==='every'?'every '+v+' days':k==='weekly'?names[v]:k==='biweekly'?'every other '+names[v]:k==='monthly'?'monthly on the '+v:'day order '+v;}).join(', ');
}
/** One field on one task, with the words that describe it before and after. */
function change(t,patch){
  const [key]=Object.keys(patch),value=patch[key];
  const show={
    deadline:v=>v?dueText(v):'no date',priority:v=>'P'+(v||3),estimated_minutes:v=>v?length(v):'no length',
    category:v=>v||'no list',title:v=>v,recurrence_rule:repeatText,steps:v=>v?.length?v.length+' step'+(v.length===1?'':'s'):'no steps',
    done:v=>v?'done':'open',delete:v=>v?'deleted':'kept',description:v=>v||'no notes',remind_minutes:v=>v==null?'usual reminder':v<0?'no reminder':v+' min before',
  }[key]||String;
  return {id:t.id,title:t.title,key,patch,from:key==='delete'?'':show(key==='done'?t.completed:t[key]),to:show(value)};
}
const same=(t,patch)=>Object.entries(patch).every(([k,v])=>k!=='done'&&k!=='delete'&&JSON.stringify(t[k]??null)===JSON.stringify(v??null));
function plan(kind,found,make,label){
  const list=found.tasks.map(t=>({t,p:make(t)})).filter(x=>x.p&&!same(x.t,x.p)).map(x=>change(x.t,x.p));
  if(!list.length)return null;
  if(found.all)return [{kind:'edit',op:kind,label:label(list.length===1?'“'+list[0].title+'”':list.length+' tasks',list[0]),changes:list,sure:true}];
  return list.map(c=>({kind:'edit',op:kind,label:label(c.title,c),changes:[c],sure:found.sure}));
}

/** Drafts for one sentence, best first. Empty when it is not an order about existing tasks. */
function propose(raw,now=new Date(),timer=db.getActiveTimer?.()){
  const text=tidy(raw).replace(/^(?:(?:hey )?adret[ ,]+|(?:could|can|would|will) (?:you|u) |please |pls |i (?:want|need) to |let'?s )+/i,'').replace(/ (?:one|thing)$/i,'');
  if(!text||text.length>300)return [];
  // "did I finish the lab record" asks. It does not tick anything.
  if(/^(?:did|have|has|is|was|are|do|does|when|what|which|who|why|how)\b/i.test(text)&&(/^(?:did|have|has|do|does|is|was|are) (?:i|we|you|the|my|it|there)\b/i.test(text)||/\?\s*$/.test(String(raw))))return [];
  let m,found;
  if(/^(?:undo|revert)(?: (?:that|it|this|last(?: change)?))?$/i.test(text))return last?[{kind:'undo',label:'Undo: '+last.label}]:[];
  // "clear today" and "free up this evening" both mean: not today.
  if(/^(?:clear|free up|empty)(?: up)? (?:my |the )?(?:day|today|evening|schedule|rest of (?:the|my) day)$/i.test(text)){
    return plan('move',target('everything today',now,timer),t=>({deadline:when.apply(t.deadline,{date:plus(iso(now),1)},now)}),w=>'Move '+w+' to tomorrow')||[];
  }
  if(/^(?:spread|space|even) (?:out )?/i.test(text)){
    found=target(text.replace(/^(?:spread|space|even) (?:out )?/i,'').replace(/\s+(?:across|over|out|through)\b.*$/i,'')||'overdue tasks',now,timer);
    const days=require('./suggest.cjs').freeDays(found?.tasks||[],now);
    return found&&plan('move',{...found,all:true},t=>days.get(t.id)&&({deadline:when.apply(t.deadline,{date:days.get(t.id)},now)}),(w,c)=>w[0]==='“'?'Move '+w+' to '+c.to:'Spread '+w+' over the next days')||[];
  }
  // "reschedule overdue tasks" names no day, so each one gets a day with room.
  if(/^(?:reschedule|spread out|re-?plan|sort out|fix)\s+(?:all )?(?:my |the )?(?:overdue|late|missed)(?: tasks?| stuff| work| ones)?$/i.test(text))return propose('spread overdue tasks',now,timer);
  // "add tasks: read chapter 4, solve 3 problems, call mom"
  if((m=text.match(/^(?:add|create|make)\s+(?:these |the following |some |\d+ )?(?:tasks|to-?dos)\s*:?\s+(.+)$/i))||(m=text.match(/^(?:tasks|to-?dos):\s*(.+)$/i))){
    const add=m[1].split(/\s*(?:[,;\n]|\band then\b)\s*(?:and\s+)?/).map(tidy).filter(Boolean).slice(0,12).map(line=>{
      const at=when.readTitle(line,now),title=tidy((at?.date?at.rest:line).replace(/\s+(?:due|by|on|at|for|before)$/i,''));
      return title&&{title:title[0].toUpperCase()+title.slice(1,180),deadline:at?.date?at.time?new Date(at.date+'T'+at.time).toISOString():at.date:null};
    }).filter(Boolean);
    if(add.length)return [{kind:'edit',op:'add',label:'Add '+add.length+' task'+(add.length===1?'':'s'),changes:[],add,sure:true}];
  }
  if((m=text.match(/^rename\s+(.+?)\s+(?:to|as|into)\s+(.+)$/i))&&(found=target(m[1],now,timer))){
    const title=tidy(m[2]);return plan('rename',{...found,all:false},()=>({title:title[0].toUpperCase()===title[0]?title:title[0].toUpperCase()+title.slice(1)}),(w,c)=>'Rename to “'+c.to+'”')||[];
  }
  if((m=text.match(/^(?:stop|don'?t|do not) repeat(?:ing)?\s+(.+)$/i))&&(found=target(m[1],now,timer)))
    return plan('repeat',found,()=>({recurrence_rule:null}),w=>'Stop repeating '+w)||[];
  if((m=text.match(/^(?:repeat|make)\s+(.+?)\s+(?:repeat\s+)?(every\b.+|daily|weekly|monthly|on weekdays|weekdays)$/i))){
    const rule=ruleFrom(m[2],now);
    if(rule&&(found=target(m[1],now,timer)))return plan('repeat',found,()=>({recurrence_rule:rule}),w=>'Repeat '+w+' '+repeatText(rule))||[];
  }
  if((m=text.match(/^(?:add|put)\s+(?:the )?steps?:?\s+(.+?)\s+(?:to|under|in)\s+(.+)$/i))&&(found=target(m[2],now,timer))){
    const more=m[1].split(/\s*(?:,|;| then | and then )\s*/).map(tidy).filter(Boolean).map(t=>({t}));
    return plan('steps',found,t=>({steps:[...(t.steps||[]),...more]}),w=>'Add '+more.length+' step'+(more.length===1?'':'s')+' to '+w)||[];
  }
  if((m=text.match(/^(?:delete|remove|drop|cancel|get rid of)\s+(.+)$/i))&&(found=target(m[1],now,timer)))
    return plan('delete',found,()=>({delete:true}),w=>'Delete '+w)||[];
  // "finish the lab report by friday" sets its day. It does not tick it off.
  if((m=text.match(/^(?:finish|complete|submit|do|hand in|turn in)\s+(.+)\s+(?:by|before|on|due|until)\s+(.+)$/i))){
    const at=when.read(m[2],now);
    if(at)return tidy(at.rest)||!(found=target(m[1],now,timer))?[]:plan('move',found,t=>({deadline:when.apply(t.deadline,at,now)}),(w,c)=>'Move '+w+' to '+dueText(c.patch.deadline))||[];
  }
  if((m=text.match(/^(.+?)\s+(?:is|are|'s) (?:all )?(?:done|finished|completed?|submitted)(?: now)?$/i))&&(found=target(m[1],now,timer)))
    return plan('done',found,()=>({done:true}),w=>'Mark '+w+' done')||[];
  if((m=text.match(/^(?:(?:i(?:'ve| have)? )?(?:just )?(?:finished|submitted|handed in|turned in|completed|done(?: with)?|did)|finish|complete|tick(?: off)?|check off)\s+(.+)$/i))||(m=text.match(/^mark\s+(.+?)\s+(?:as )?(?:done|completed?|finished)$/i)))
    if((found=target(m[1],now,timer)))return plan('done',found,()=>({done:true}),w=>'Mark '+w+' done')||[];
  if((m=text.match(/^(?:make|set|mark|change)?\s*(?:the )?(?:priority (?:of|for|on) )?(.+?)\s+(?:to |as |is )?(?:a )?(?:p([1-5])|(urgent|critical|highest|top|high|important|medium|normal|low|lowest|someday)(?: priority)?)$/i))
    &&/^(?:make|set|mark|change|priority)\b/i.test(text)&&(found=target(m[1].replace(/\s+priority$/i,''),now,timer))){
    const p=m[2]?+m[2]:PRIORITY[m[3].toLowerCase()];
    return plan('priority',found,()=>({priority:p}),w=>'Set '+w+' to P'+p)||[];
  }
  if((m=text.match(/^(?:make|set|change)?\s*(?:the )?(?:length|time|estimate)?\s*(?:of|for)?\s*(.+?)\s+(?:to |takes |will take |needs |is )?(?:about )?(\d{1,3})\s*(m|mins?|minutes?|h|hrs?|hours?)(?: long)?$/i))
    &&(/^(?:make|set|change)\b/i.test(text)||/\b(?:takes|will take|needs)\b/i.test(text))&&(found=target(m[1].replace(/\s+(?:takes|will take|needs)$/i,''),now,timer))){
    const n=Math.min(480,+m[2]*(/^h/i.test(m[3])?60:1));
    return n?plan('length',found,()=>({estimated_minutes:n}),w=>'Set '+w+' to '+length(n))||[]:[];
  }
  if((m=text.match(MOVE))||(m=text.match(/^(?:make|set|change)\s+(.+?\s+(?:due|for)\s+.+)$/i))||(m=text.match(/^(?:put|move|file)\s+(.+)$/i))){
    let body=m[1];
    const into=body.match(/^(.+?)\s+(?:in|into|under|to)\s+(?:the |my )?(.+?)(?: list| category)?$/i);
    const list=into&&db.taskLists?.().find(l=>l.name.toLowerCase()===into[2].toLowerCase());
    if(list&&(found=target(into[1],now,timer)))return plan('list',found,()=>({category:list.name}),w=>'Move '+w+' to '+list.name)||[];
    // The last "to" splits the task from the moment, so "talk to Asha to friday" works.
    const cuts=[...body.matchAll(/\s+(?:to|until|till|by|for|due|on)\s+/gi)].reverse().map(c=>[body.slice(0,c.index),(/by|for/i.test(c[0])?c[0]:'')+body.slice(c.index+c[0].length)]);
    cuts.push([body.replace(/\s+(?:(?:later )?(?:today|tomorrow|tonight|next week|a day|a week))$/i,''),body.match(/(?:today|tomorrow|tonight|next week|a day|a week)$/i)?.[0]||''],[body,/^(?:postpone|delay|defer|snooze|push|bump|put off)/i.test(text)?'by 1 day':'']);
    for(const [who,time] of cuts){
      const at=time&&when.read(time,now);
      if(!at||tidy(at.rest).replace(/^(?:by|for|to)$/i,''))continue;
      if(!(found=target(who,now,timer)))continue;
      const what=at.shift?'by '+at.shift+' day'+(at.shift===1?'':'s'):'';
      return plan('move',found,t=>({deadline:when.apply(t.deadline,at,now)}),(w,c)=>'Move '+w+' '+(what||'to '+dueText(c.patch.deadline)))||[];
    }
  }
  return [];
}
function ruleFrom(text,now=new Date()){
  const s=String(text).toLowerCase();
  if(/weekday/.test(s))return 'weekdays';
  if(/\bdaily|every day|everyday/.test(s))return 'daily';
  let m=s.match(/every (\d{1,3}|two|three|four|five|other) (day|week)s?/);
  if(m){const n={two:2,three:3,four:4,five:5,other:2}[m[1]]||+m[1];return repeat.clean('every:'+n*(m[2]==='week'?7:1));}
  const days=DAYS.filter(d=>new RegExp('\\b'+d+'(?:day|sday|nesday|rsday|urday)?s?\\b').test(s));
  if(days.length)return days.map(d=>(/other/.test(s)?'biweekly:':'weekly:')+d).join('|');
  if(/monthly|every month/.test(s))return 'monthly:'+now.getDate();
  if(/weekly|every week/.test(s))return 'weekly:'+DAYS[now.getDay()];
  return null;
}

const FIELDS={title:v=>typeof v==='string'&&v.trim().length>0&&v.length<=180,deadline:v=>v===null||typeof v==='string'&&Number.isFinite(+new Date(v)),priority:v=>Number.isInteger(v)&&v>=1&&v<=5,
  estimated_minutes:v=>v===null||Number.isInteger(v)&&v>0&&v<=1440,category:v=>typeof v==='string'&&v.length<=40,recurrence_rule:v=>v===null||repeat.clean(v)===v,
  steps:Array.isArray,done:v=>v===true,delete:v=>v===true,description:v=>typeof v==='string'&&v.length<=4000};
let last=null;
/** Writes the changes the user agreed to. `add` holds new tasks. */
function apply({label='Tasks changed',changes=[],add=[]}={}){
  const rows=[];
  for(const c of changes.slice(0,60)){
    const before=db.rawTask(Number(c.id));
    if(!before||before.title!==c.title)throw Error('“'+String(c.title).slice(0,60)+'” changed in the meantime. Try again.');
    const keys=Object.keys(c.patch||{});
    if(!keys.length||!keys.every(k=>FIELDS[k]?.(c.patch[k])))throw Error('That change cannot be made.');
    rows.push({before,patch:c.patch});
  }
  const made=[],undo=[];
  for(const {before,patch} of rows){
    if(patch.delete)db.deleteTask(before.id);
    else if(patch.done){if(!before.completed)db.toggleTask(before.id);}
    else db.updateTask(before.id,patch);
    undo.push({before,keys:Object.keys(patch)});
  }
  for(const t of add.slice(0,12))made.push(db.createTask({kind:'task',priority:3,category:'Personal',...t,source:'assistant'}).id);
  if(!undo.length&&!made.length)throw Error('Nothing to change.');
  last={label,undo,made,at:Date.now()};
  return {ok:true,label,undo:true};
}
function undoLast(){
  if(!last)return {ok:false,error:'Nothing to undo.'};
  const {undo,made,label}=last;last=null;
  for(const id of made)db.deleteTask(id);
  for(const {before,keys} of undo.reverse()){
    if(keys.includes('delete')){db.restoreTask(before);continue;}
    const now=db.rawTask(before.id);
    if(!now)continue;
    if(keys.includes('done')){if(now.completed&&!before.completed)db.toggleTask(before.id);continue;}
    const patch={};
    for(const k of keys)patch[k]=k==='steps'?JSON.parse(before.steps||'[]'):before[k]??null;
    db.updateTask(before.id,patch);
  }
  return {ok:true,label:'Undone: '+label};
}
module.exports={propose,apply,undoLast,target,change,ruleFrom,repeatText,length,dueText,dueDay,open,FIELDS,canUndo:()=>last&&Date.now()-last.at<3600000?last.label:null};
