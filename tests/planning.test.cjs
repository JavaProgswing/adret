// Everyday sentences: what they turn into, and what must be left alone.
const test=require('node:test'),assert=require('node:assert/strict');
const open=require('./db-fixture.cjs');
const NOW=new Date(2026,11,30,14,10); // a Wednesday
const get=n=>require('../electron/services/'+n+'.cjs');
async function app(t){
  const f=await open();t.after(f.close);
  f.db._db().exec('DELETE FROM tasks');
  const add=(title,deadline=null,estimated_minutes=null)=>f.db.createTask({title,deadline,estimated_minutes,kind:'task',category:'Personal',priority:3});
  return {...f,add};
}
const say=text=>get('assistant-actions').propose(text,NOW);

test('a time in words becomes the right moment, and leaves the title whole',async t=>{
  await app(t);
  for(const [text,due,title] of [
    ['remind me tomorrow at 9 to call the bank','2026-12-31T09:00','call the bank'],
    ['remind me about the lab report tonight','2026-12-30T20:00','the lab report'],
    ['remind me in half an hour to check the oven','2026-12-30T14:40','check the oven'],
    ['remind me to drink water every 2 hours','2026-12-30T16:10','drink water'],
    ['remind me at 8 every weekday to pack my bag','2026-12-31T08:00','pack my bag']
  ]){const r=say(text);assert.deepEqual([r.kind,r.starts,r.title],['reminder',due,title],text);}
  for(const [text,due,title] of [
    ['i need to submit the seminar report by jan 5','2027-01-05','submit the seminar report'],
    ['add read chapter 4 by friday','2027-01-01','read chapter 4'],
    ['add task read the 3rd chapter','','read the 3rd chapter'],
    ['add morning run to my list','','morning run'],
    ['add task book weekend trip by friday','2027-01-01','book weekend trip']
  ]){const r=say(text);assert.deepEqual([r.kind,r.due||'',r.title],['task',due,title],text);}
  for(const text of ['how can i add a task?','i need to know more about trees','i want to be better by friday'])assert.equal(say(text),null,text);
});
test('something with a start and an end goes in the schedule, and says what it overlaps',async t=>{
  const {db}=await app(t),schedule=get('workspace-schedule');
  const pick=r=>[r.kind,r.title,r.date,r.start_time,r.end_time];
  assert.deepEqual(pick(say('schedule gym tomorrow 7am to 8am')),['event','Gym','2026-12-31','07:00','08:00']);
  assert.deepEqual(pick(say('schedule a meeting with sam on friday at 4pm')),['event','Meeting with sam','2027-01-01','16:00','17:00']);
  assert.deepEqual(pick(say('set up a call with sam tomorrow 5pm for 30 min')),['event','Call with sam','2026-12-31','17:00','17:30']);
  assert.deepEqual(pick(say('gym tomorrow 7am to 8am')),['event','Gym','2026-12-31','07:00','08:00'],'no verb needed');
  for(const text of ['what did i do from 7am to 8am','i slept 11pm to 6am','pages 10 to 20'])assert.equal(say(text),null,text);
  schedule.saveEvent({title:'Hackathon call',date:'2026-12-30',start_time:'16:00',end_time:'17:00'});
  assert.match(say('block 4 to 6pm for revision').clash,/^Hackathon call/);
  assert.equal(say('add 2 to 3 examples to the report'),null,'a count is not a time');
  assert.equal(db._db().prepare('SELECT count(*) n FROM schedule_events').get().n,1,'a proposal saves nothing');
});
test('a planned day fits between what is fixed, saves as blocks and can be taken back',async t=>{
  const {db,add}=await app(t),plan=get('day-plan'),schedule=get('workspace-schedule'),actions=get('assistant-actions');
  add('Lab report','2026-12-28',60);add('Compiler assignment','2026-12-31',90);add('Some day');
  schedule.saveEvent({title:'Hackathon call',date:'2026-12-30',start_time:'16:00',end_time:'17:00'});
  const draft=actions.forChat('plan the rest of my day',NOW);
  assert.equal(draft.kind,'plan');assert.equal(draft.day,'today');
  assert.equal(draft.rows.find(r=>!r.fixed).title,'Lab report','what is late comes first');
  for(let i=1;i<draft.rows.length;i++)assert.ok(draft.rows[i].start>=draft.rows[i-1].end);
  assert.ok(draft.rows[0].start>=14*60+10,'nothing is planned in the past');
  assert.ok(!draft.rows.some(r=>r.title==='Some day'),'a task without a date waits');
  const skip=draft.rows.filter(r=>!r.fixed)[1].from,receipt=await actions.apply(draft,{...draft,out:[skip]},()=>{});
  assert.equal(receipt.ids.length,1);assert.match(receipt.label,/^1 block added for today/);
  const saved=schedule.events('2026-12-30').find(e=>e.title==='Lab report');
  assert.ok(saved.task_id&&!saved.task_done);
  assert.ok(!plan.plan(NOW).rows.some(r=>!r.fixed&&r.title==='Lab report'),'planning again does not double it');
  plan.undo(receipt.ids);assert.equal(schedule.events('2026-12-30').length,1);
  assert.equal(db._db().prepare("SELECT deadline d FROM tasks WHERE title='Lab report'").get().d,'2026-12-28','the task itself is untouched');
});
test('a task due at an hour is planned before that hour',async t=>{
  const {add}=await app(t),plan=get('day-plan');
  add('Lab report','2026-12-28',60);add('Compiler assignment',new Date(2026,11,30,18,30).toISOString(),90);
  get('workspace-schedule').saveEvent({title:'Hackathon call',date:'2026-12-30',start_time:'17:30',end_time:'18:15'});
  const rows=plan.plan(NOW).rows,at=title=>rows.find(r=>r.title===title);
  assert.ok(at('Compiler assignment').end<=18*60+30);assert.ok(at('Lab report'),'the late one still gets a place');
});
test('a task that already has its time today is not planned for tomorrow too',async t=>{
  const {add}=await app(t),plan=get('day-plan');
  const id=add('Lab report','2026-12-30',60).id;add('Read chapter 4','2026-12-31',30);
  const titles=()=>plan.plan(NOW,{date:'2026-12-31'}).rows.filter(r=>!r.fixed).map(r=>r.title).sort();
  assert.deepEqual(titles(),['Lab report','Read chapter 4']);
  get('workspace-schedule').saveEvent({title:'Lab report',date:'2026-12-30',start_time:'16:00',end_time:'17:00',task_id:id});
  assert.deepEqual(titles(),['Read chapter 4']);
});
test('a receipt says when in words',async t=>{
  await app(t);
  t.mock.timers.enable({apis:['Date'],now:NOW}); // tomorrow has to be a weekday
  const actions=get('assistant-actions'),day=n=>{const d=new Date();d.setDate(d.getDate()+n);return new Date(+d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);};
  const reminder={kind:'reminder',title:'Call the bank',starts:day(1)+'T09:00',cadence:'weekdays'};
  assert.equal((await actions.apply(reminder,reminder)).label,'Reminder set · Call the bank · Tomorrow at 09:00, on weekdays');
  const task={kind:'task',title:'Seminar report',due:day(1)};
  assert.equal((await actions.apply(task,task)).label,'Added to Planner · Seminar report · Tomorrow');
});
test('"plan my evening" stays in the evening, "plan my week" is not a day',async t=>{
  const {add}=await app(t),plan=get('day-plan');add('Lab report','2026-12-28',60);
  const rows=plan.plan(NOW,plan.asks('plan my evening',NOW)).rows;
  assert.equal(rows.length,1);assert.ok(rows[0].start>=17*60);
  assert.equal(plan.asks('plan my week',NOW),null);assert.equal(plan.asks('plan a trip to the sea',NOW),null);
  assert.equal(plan.asks('plan tomorrow',NOW).date,'2026-12-31');
});
test('free time and the timer are answered from what is saved',async t=>{
  const {db}=await app(t),{answer}=get('day-plan');
  get('workspace-schedule').saveEvent({title:'Exam',date:'2026-12-31',start_time:'10:00',end_time:'13:00'});
  const free=answer('when am i free tomorrow',NOW);
  assert.match(free,/08:00 to 10:00/);assert.match(free,/13:00 to 22:00/);
  assert.match(answer("what's on my calendar tomorrow",NOW),/Exam/);
  assert.equal(answer('how long is left',NOW),'No timer is running.');
  for(const text of ['how much time is left today','how much time do i have left today','what time is left in the day'])assert.match(answer(text,NOW),/free until 22:00/,text);
  db.getActiveTimer=()=>({started_at:new Date(+NOW-10*60000).toISOString(),planned_minutes:25,extended_minutes:0});
  assert.match(answer('how long is left',NOW),/15 min/);
  assert.equal(answer('explain free variables',NOW),null);
});
test('edits by sentence: finishing by a date moves it, "is done" ticks it, a list adds several',async t=>{
  const {add}=await app(t),{propose}=get('task-edit');add('Lab report','2026-12-28',60);
  const [move]=propose('finish the lab report by friday',NOW);
  assert.equal(move.changes[0].patch.deadline.slice(0,10),'2027-01-01');assert.ok(!('done' in move.changes[0].patch));
  assert.equal(propose('lab report is done',NOW)[0].changes[0].patch.done,true);
  assert.equal(propose('i submitted the lab report',NOW)[0].changes[0].patch.done,true);
  assert.equal(propose('reschedule overdue tasks',NOW)[0].changes.length,1);
  const [list]=propose('add tasks: read chapter 4, solve 3 problems by friday, call mom',NOW);
  assert.deepEqual(list.add.map(a=>[a.title,a.deadline]),[['Read chapter 4',null],['Solve 3 problems','2027-01-01'],['Call mom',null]]);
});
test('a short note to self is taken as one, a question is not',async t=>{
  await app(t);const {forChat}=get('assistant-actions');
  assert.deepEqual((r=>[r.kind,r.title,r.starts])(forChat('call mom at 7',NOW)),['reminder','call mom','2026-12-30T19:00']);
  assert.equal(forChat('meeting tomorrow at 3',NOW).kind,'event');
  for(const text of ['what is due tomorrow?','explain what happened at 7','i am tired today','buy 2 kg rice','thanks'])assert.equal(forChat(text,NOW),null,text);
});
test('the timer can be extended or stopped from the chat only while it runs',async t=>{
  const {db}=await app(t),a=get('assistant-actions');db.getActiveTimer=()=>null;
  assert.equal(a.forChat('stop the timer',NOW),null);
  db.getActiveTimer=()=>({label:'Parser',started_at:NOW.toISOString(),planned_minutes:25});
  const more=a.forChat('extend the timer by 10 minutes',NOW),calls=[];
  assert.deepEqual([more.kind,more.minutes],['more',10]);
  await a.apply(more,more,{more:m=>{calls.push(m);return {id:1};}});assert.deepEqual(calls,[10]);
  assert.equal(a.forChat('stop the timer',NOW).kind,'stop');
  await assert.rejects(a.apply({kind:'stop',title:'x'},{},{stop:()=>({ok:false,error:'Locked until 15:00'})}),/Locked until/);
});
