// Local wall-clock reminders. Only manually created reminders store text here.
// Planner, project and practice titles always come from the current source rows.
const db=require('./db.cjs');
const {day}=require('./workspace.cjs');
const schedule=require('./workspace-schedule.cjs');
const MIN=60000;
const stamp=d=>day(d)+'T'+d.toTimeString().slice(0,5);
const dateOnly=s=>/^\d{4}-\d{2}-\d{2}$/.test(s);
const shift=(date,n)=>{
  const d=new Date(date+'T12:00:00');
  d.setDate(d.getDate()+n);
  return day(d);
};
function connection(){
  const d=db._db();
  d.exec(`CREATE TABLE IF NOT EXISTS desktop_reminders(
    id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,starts TEXT NOT NULL,
    cadence TEXT NOT NULL,snooze INTEGER,version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS desktop_deliveries(
    token TEXT PRIMARY KEY,shown INTEGER NOT NULL
  );`);
  return d;
}
// Find only the latest occurrence. A week away should never produce seven toasts.
function occurrence(row,now){
  if(row.cadence==='once'||row.starts>stamp(now))return row.starts;
  const hm=row.starts.slice(10),start=new Date(row.starts).getDay();
  for(let n=0;n<=7;n++){
    const date=shift(day(now),-n),at=date+hm;
    if(at>stamp(now)||at<row.starts)continue;
    const wd=new Date(date+'T12:00:00').getDay();
    if(row.cadence==='weekdays'&&(wd===0||wd===6)||row.cadence==='weekly'&&wd!==start)continue;
    return at;
  }
  return row.starts;
}
function following(row,now){
  let date=occurrence(row,now).slice(0,10);
  do{date=shift(date,row.cadence==='weekly'?7:1);}
  while(row.cadence==='weekdays'&&[0,6].includes(new Date(date+'T12:00:00').getDay()));
  return date+row.starts.slice(10);
}
function change(input={},now=new Date()){
  const d=connection();
  const {action,id,version}=input;
  const row=action==='add'?null:d.prepare('SELECT * FROM desktop_reminders WHERE id=?').get(id);
  if(action!=='add'&&(!row||version!==row.version))throw Error('This reminder changed. Reopen Reminders.');
  switch(action){
    case 'add':
    case 'edit':{
      const title=typeof input.title==='string'?input.title.trim():'';
      if(!title||title.length>160)throw Error('Enter a reminder up to 160 characters.');
      const {starts,cadence}=input;
      const at=new Date(starts);
      if(typeof starts!=='string'||!Number.isFinite(+at)||stamp(at)!==starts||at<=now)throw Error('Choose a future date and time.');
      if(!['once','daily','weekdays','weekly'].includes(cadence))throw Error('Choose a repeat interval.');
      if(cadence==='weekdays'&&[0,6].includes(at.getDay()))throw Error('Choose a weekday for the first reminder.');
      if(row)d.prepare('UPDATE desktop_reminders SET title=?,starts=?,cadence=?,snooze=NULL,version=version+1 WHERE id=?').run(title,starts,cadence,id);
      else return Number(d.prepare('INSERT INTO desktop_reminders(title,starts,cadence) VALUES(?,?,?)').run(title,starts,cadence).lastInsertRowid);
      break;
    }
    case 'done':
    case 'later':
      if(row.starts>stamp(now)||row.snooze>+now||input.occurrence!==occurrence(row,now))throw Error('That occurrence is no longer due.');
      if(action==='later')d.prepare('UPDATE desktop_reminders SET snooze=?,version=version+1 WHERE id=?').run(+now+15*MIN,id);
      else if(row.cadence==='once')d.prepare('DELETE FROM desktop_reminders WHERE id=?').run(id);
      else d.prepare('UPDATE desktop_reminders SET starts=?,snooze=NULL,version=version+1 WHERE id=?').run(following(row,now),id);
      break;
    case 'delete':d.prepare('DELETE FROM desktop_reminders WHERE id=?').run(id);break;
    default:throw Error('Unknown reminder action.');
  }
  if(row)d.prepare('DELETE FROM desktop_deliveries WHERE token LIKE ?').run('personal:'+row.id+':%');
}
function personal(d,now){
  return d.prepare('SELECT * FROM desktop_reminders').all().map(row=>{
    const at=occurrence(row,now);
    const when=Math.max(+new Date(at),row.snooze||0);
    return {...row,kind:'personal',occurrence:at,when,due:when<=+now,
      token:['personal',row.id,row.version,at].join(':')};
  });
}
function tasks(d){
  return d.prepare(`SELECT * FROM tasks WHERE completed=0 AND
    COALESCE(kind,'task')='task' AND deadline IS NOT NULL AND deadline<>''`).all().map(t=>{
    const allDay=dateOnly(t.deadline);
    const when=+new Date(t.deadline+(allDay?'T00:00:00':''));
    return {...t,when,allDay,kind:'deadline',token:'task:'+t.id+':'+when};
  }).filter(t=>Number.isFinite(t.when));
}
// Contacts with a linked Planner task already have a timed alert.
function followups(d,now){
  if(!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_contact_links'").get())return [];
  return d.prepare(`SELECT p.id,p.name,p.follow_up,p.next_step FROM workspace_people p
    LEFT JOIN workspace_contact_links l ON p.id=l.contact_id
    LEFT JOIN tasks t ON t.id=l.task_id AND (t.completed=0 OR date(t.deadline,'localtime')=p.follow_up)
    WHERE p.archived=0 AND p.follow_up<>'' AND t.id IS NULL`).all().map(p=>{
    const when=+new Date(p.follow_up+'T09:00:00');
    return {id:p.id,title:'Follow up with '+p.name,detail:p.next_step,kind:'followup',
      when,due:when<=+now,token:'followup:'+p.id+':'+p.follow_up};
  });
}
function agenda(d,now,deadlines){
  const today=day(now),tomorrow=shift(today,1);
  const hasProjects=d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_lanes'").get();
  const projects=!hasProjects?[]:d.prepare("SELECT id,title,due AS date FROM workspace_lanes WHERE status='active' AND kind IN ('project','hackathon') AND due<>''").all()
    .filter(t=>dateOnly(t.date)).map(t=>({...t,kind:'project',when:+new Date(t.date+'T00:00:00'),allDay:true,due:t.date<=tomorrow}));
  const attempts=require('./practice.cjs').list().latest.filter(a=>a.review_on<=today);
  const practice=attempts.length?[{kind:'practice',id:'reviews',title:attempts.length+' practice review'+(attempts.length===1?'':'s')+' due',
    count:attempts.length,allDay:true,when:+new Date(attempts[0].review_on+'T00:00:00'),due:true}]:[];
  const dated=deadlines.map(t=>({...t,due:t.allDay?day(new Date(t.when))<=today:t.when<=+now}));
  return [...dated,...projects,...practice];
}
// Contest alerts are sent by contests.cjs. Here they are only listed, the next five.
function contests(now){
  return require('./contests.cjs').upcoming(+now).slice(0,5).map(c=>({id:c.id,title:c.name,url:c.url,kind:'contest',
    when:c.start,due:c.start-now<=24*60*MIN,token:'contest:'+c.id}));
}
function inbox(now=new Date()){
  const d=connection();
  const list=[...personal(d,now),...contests(now),...followups(d,now),...agenda(d,now,tasks(d))];
  return list.sort((a,b)=>Number(b.due)-Number(a.due)||(a.due?Number(b.kind==='personal')-Number(a.kind==='personal'):0)||a.when-b.when);
}
function send(d,now,fire,items,title,kind,body,token){
  if(!items.length)return false;
  const message={title,body,kind,payload:{reminders:true,kind,id:items[0].id}};
  function receipt(){
  const store=d.prepare('INSERT OR REPLACE INTO desktop_deliveries(token,shown) VALUES(?,?)');
  d.transaction(()=>{
    if(kind==='personal')for(const item of items){
      const row=d.prepare('SELECT version FROM desktop_reminders WHERE id=?').get(item.id);
      if(!row||row.version!==item.version)continue;
      d.prepare('DELETE FROM desktop_deliveries WHERE token LIKE ?').run('personal:'+item.id+':%');
      store.run(item.token,+now);
    }
    if(kind!=='personal')for(const key of token?[token]:items.map(i=>i.token))store.run(key,+now);
    db.setSetting('notifications.lastList',now.toISOString());
  })();
  }
  if(fire.usesReceipt)return fire(message,receipt);
  if(!fire(message))return false;
  receipt();return true;
}
function check(now,{kinds,lead,fire,classes=[],idle=false}){
  const d=connection(),today=day(now);
  // Prune only old receipts. Keep outstanding one-off receipts until dismissed.
  const cutoff=+now-35*86400000;
  d.prepare("DELETE FROM desktop_deliveries WHERE shown<? AND token NOT LIKE 'personal:%' AND token NOT LIKE 'followup:%'").run(cutoff);
  const seen=d.prepare('SELECT 1 FROM desktop_deliveries WHERE token=?');
  const personalRows=kinds.personal?personal(d,now):[];
  const fresh=personalRows.filter(r=>r.due&&!seen.get(r.token));
  if(kinds.personal&&fresh.length){
    return send(d,now,fire,fresh,fresh.length===1?fresh[0].title:fresh.length+' reminders','personal',
      fresh.length===1?'Reminder for '+fresh[0].occurrence.slice(11,16):fresh.map(r=>r.title).slice(0,3).join(', '));
  }
  const deadlines=kinds.deadline?tasks(d):[];
  // Compare timestamps, never mixed SQLite text dates and UTC ISO strings.
  const early=t=>t.remind_minutes==null?lead:t.remind_minutes;
  const next=deadlines.filter(t=>!t.allDay&&early(t)>=0&&t.when<=+now+early(t)*MIN&&t.when>=+now-5*MIN&&!seen.get(t.token))
    .sort((a,b)=>a.when-b.when);
  if(next.length){
    const mins=Math.ceil((next[0].when-now)/MIN);
    return send(d,now,fire,next,next.length>1?next.length+' tasks due soon':mins<=0?'Task due now':'Task due in '+(mins<100?mins+' min':mins<36*60?Math.round(mins/60)+' hours':Math.round(mins/1440)+' days'),'deadline',next[0].title);
  }
  if(kinds.followup&&now.getHours()>=9&&now.getHours()<21){
    const due=followups(d,now).filter(r=>r.due&&!seen.get(r.token)).sort((a,b)=>a.when-b.when);
    if(due.length)return send(d,now,fire,due,due.length===1?due[0].title:due.length+' follow-ups due',
      'followup',due.length===1?due[0].detail||'Open Network to review.':due[0].title);
  }
  // The daily list uses the user's available hours, never interrupt a running
  // block for optional work. Explicit reminders and timed deadlines take priority.
  const token='agenda:'+today;
  if(idle||seen.get(token)||db.getActiveTimer?.()||!kinds.project&&!kinds.practice&&!kinds.deadline)return false;
  const s=schedule.settings(),key=[0,6].includes(now.getDay())?'weekend':'weekday',clock=stamp(now).slice(11);
  if(!s.enabled||clock<s[key+'_start']||clock>=s[key+'_end'])return false;
  const c=require('./accountability.cjs');
  if(!c.preferences().workPrompts||!c.permitted(now)||c.blocked(now,{classes:typeof classes==='function'?classes():classes})||c.recentPrompt(now))return false;
  if(d.prepare('SELECT 1 FROM desktop_deliveries WHERE shown>? LIMIT 1').get(+now-5*MIN))return false;
  const rows=agenda(d,now,deadlines).filter(t=>kinds[t.kind]&&t.due&&
    (t.kind!=='deadline'||t.allDay||t.when<+now-5*MIN&&!seen.get(t.token)));
  const parts=[];
  for(const [kind,label] of [['deadline','task'],['project','project'],['practice','practice review']]){
    const n=rows.filter(r=>r.kind===kind).reduce((sum,r)=>sum+(r.count||1),0);
    if(n)parts.push(n+' '+label+(n===1?'':'s'));
  }
  return send(d,now,fire,rows,'Due today or soon','agenda',parts.join(' · '),token);
}
function delivered(id,at){
  const d=connection(),key='class:'+id;
  if(at!=null)d.prepare('INSERT OR REPLACE INTO desktop_deliveries(token,shown) VALUES(?,?)').run(key,at);
  return !!d.prepare('SELECT 1 FROM desktop_deliveries WHERE token=?').get(key);
}
module.exports={inbox,change,check,delivered};
