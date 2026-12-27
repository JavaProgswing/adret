const test=require('node:test');const assert=require('node:assert/strict');
const fixture=require('./db-fixture.cjs');
const repeat=require('../electron/services/repeat.cjs');
const when=require('../electron/services/when.cjs');
const now=new Date(2026,11,23,10,0); // a Wednesday
async function setup(t){
  const f=await fixture();t.after(()=>f.close());
  t.mock.timers.enable({apis:['Date'],now:+now});
  const add=(title,more={})=>f.db.createTask({title,category:'Personal',...more});
  return {...f,add,edit:f.service('task-edit'),suggest:f.service('suggest')};
}
const deadline=(date,time)=>time?new Date(date+'T'+time).toISOString():date;

test('repeat rules find the next date, over month ends and day orders',()=>{
  assert.equal(repeat.next('daily','2026-12-31'),'2027-01-01');
  assert.equal(repeat.next('weekdays','2026-12-25'),'2026-12-28');
  assert.equal(repeat.next('weekly:mon|weekly:thu','2026-12-23'),'2026-12-24');
  assert.equal(repeat.next('biweekly:sat','2026-12-26'),'2027-01-09');
  assert.equal(repeat.next('monthly:31','2027-01-31'),'2027-02-28');
  assert.equal(repeat.next('every:3','2026-12-23'),'2026-12-26');
  assert.equal(repeat.next('day:2','2026-12-23',d=>d==='2026-12-29'?2:1),'2026-12-29');
  assert.equal(repeat.next('nonsense','2026-12-23'),null);
  assert.equal(repeat.clean('daily|weekly:xyz|DAILY'),'daily');
});
test('dates are read from plain words',()=>{
  const read=s=>{const r=when.read(s,now);return r&&[r.date,r.time,r.shift].map(x=>x??null);};
  assert.deepEqual(read('tomorrow'),['2026-12-24',null,null]);
  assert.deepEqual(read('friday'),['2026-12-25',null,null]);
  assert.deepEqual(read('next friday'),['2027-01-01',null,null]);
  assert.deepEqual(read('next monday'),['2026-12-28',null,null]);
  assert.deepEqual(read('next week'),['2026-12-28',null,null]);
  assert.deepEqual(read('tomorrow morning'),['2026-12-24','09:00',null]);
  assert.deepEqual(read('5 jan 5:30pm'),['2027-01-05','17:30',null]);
  assert.deepEqual(read('by 2 days'),[null,null,2]);
  assert.deepEqual(read('in a week'),['2026-12-30',null,null]);
  assert.deepEqual(read('the 3rd'),['2027-01-03',null,null]);
  assert.deepEqual(read('6pm'),['2026-12-23','18:00',null]);
  assert.equal(read('buy lamps'),null);
});
test('finishing a repeating task makes the next one, and reopening takes it back',async t=>{
  const {db,add}=await setup(t);
  const a=add('Water plants',{deadline:deadline('2026-12-21','18:30'),recurrence_rule:'weekly:mon',steps:[{t:'Balcony',d:1},{t:'Desk'}],remind_minutes:15});
  db.toggleTask(a.id);
  let open=db.listTasks({completed:false});
  assert.equal(open.length,1);assert.equal(new Date(open[0].deadline).toString(),new Date('2026-12-28T18:30').toString());
  assert.deepEqual(open[0].steps,[{t:'Balcony'},{t:'Desk'}]);assert.equal(open[0].remind_minutes,15);
  db.toggleTask(a.id);
  open=db.listTasks({completed:false});assert.deepEqual(open.map(r=>r.id),[a.id]);
  db.toggleTask(a.id);assert.equal(db.listTasks({completed:false}).length,1);
});
test('a ticked habit returns on its next day; one ticked long ago stays put',async t=>{
  const f=await setup(t),{db}=f;
  db._db().prepare("INSERT INTO tasks(title,kind,completed,completed_at,recurrence_rule) VALUES('Old','habit',1,'2026-10-01T06:00:00.000Z','daily')").run();
  const h=db.createTask({title:'Read',kind:'habit',recurrence_rule:'daily'});
  db.listTasks({kind:'habit'});db.toggleTask(h.id);
  assert.equal(db.listTasks({kind:'habit',completed:false}).length,0);
  t.mock.timers.setTime(+now+86400000);
  assert.deepEqual(db.listTasks({kind:'habit',completed:false}).map(r=>r.title),['Read']);
});
test('plain orders become exact changes',async t=>{
  const {edit,add,db}=await setup(t);
  const lab=add('Finish lab report',{deadline:'2026-12-22',priority:2}),quiz=add('Physics quiz',{deadline:'2026-12-20'}),call=add('Call Asha',{deadline:deadline('2026-12-23','17:00')});
  const one=s=>edit.propose(s,now)[0];
  assert.deepEqual(one('push all overdue to monday').changes.map(c=>[c.id,c.patch.deadline]).sort(),[[lab.id,'2026-12-28'],[quiz.id,'2026-12-28']]);
  assert.equal(one('move lab report to friday').changes[0].patch.deadline,'2026-12-25');
  assert.equal(one('can you postpone the lab report by 2 days').changes[0].patch.deadline,'2026-12-25');
  assert.equal(one('move call asha to tomorrow').changes[0].patch.deadline,deadline('2026-12-24','17:00'));
  assert.equal(one('move call asha to 7pm').changes[0].patch.deadline,deadline('2026-12-23','19:00'));
  assert.equal(one('make physics quiz urgent').changes[0].patch.priority,1);
  assert.equal(one('set lab report to p4').changes[0].patch.priority,4);
  assert.equal(one('lab report takes 2h').changes[0].patch.estimated_minutes,120);
  assert.equal(one('put physics quiz in academics').changes[0].patch.category,'Academics');
  assert.equal(one('rename physics quiz to thermodynamics quiz').changes[0].patch.title,'Thermodynamics quiz');
  assert.equal(one('repeat call asha every sunday').changes[0].patch.recurrence_rule,'weekly:sun');
  assert.deepEqual(one('add steps draft, check figures to lab report').changes[0].patch.steps,[{t:'draft'},{t:'check figures'}]);
  assert.equal(one('finished the lab report').changes[0].patch.done,true);
  assert.equal(one('delete physics quiz').changes[0].patch.delete,true);
  const spread=one('spread overdue').changes.map(c=>c.patch.deadline);assert.equal(spread.length,2);assert(spread.every(d=>d>='2026-12-23'));
  assert.deepEqual(one('move everything today except call asha to friday').changes.map(c=>c.id).sort(),[lab.id,quiz.id]);
  assert.equal(db.listTasks({completed:false}).length,3,'nothing is written before Apply');
});
test('text that is not about a saved task is left alone',async t=>{
  const {edit,add}=await setup(t);add('Finish lab report');
  for(const s of ['move furniture tomorrow','delete old photos','finish reading chapter 3','buy lamp','make dinner','what is due','drop off parcel','rename photos to album'])assert.deepEqual(edit.propose(s,now),[],s);
});
test('changes are checked, applied together and undone exactly',async t=>{
  const {edit,add,db}=await setup(t);
  const a=add('Lab report',{deadline:'2026-12-20',priority:2,steps:[{t:'Draft',d:1}],look:{icon:'book',hue:40}}),b=add('Quiz',{category:null});
  const before=JSON.stringify([db.rawTask(a.id),db.rawTask(b.id)].map(({updated_at,...r})=>r));
  edit.apply(edit.propose('delete lab report',now)[0]);
  assert.equal(db.rawTask(a.id),null);assert.equal(edit.undoLast().ok,true);
  edit.apply({changes:[{id:a.id,title:'Lab report',patch:{deadline:'2027-01-02'}},{id:b.id,title:'Quiz',patch:{category:'DSA'}}],add:[{title:'Extra'}]});
  assert.equal(db.listTasks({completed:false}).length,3);edit.undoLast();
  assert.equal(JSON.stringify([db.rawTask(a.id),db.rawTask(b.id)].map(({updated_at,...r})=>r)),before);
  assert.equal(edit.undoLast().ok,false);
  assert.throws(()=>edit.apply({changes:[{id:a.id,title:'Other',patch:{priority:1}}]}),/changed/);
  assert.throws(()=>edit.apply({changes:[{id:a.id,title:'Lab report',patch:{id:9}}]}),/cannot/);
  assert.throws(()=>edit.apply({changes:[{id:a.id,title:'Lab report',patch:{priority:1}},{id:b.id,title:'Quiz',patch:{priority:9}}]}),/cannot/);
  assert.equal(db.rawTask(a.id).priority,2,'one bad change writes none');
});
test('suggestions come from the plan, carry a change that works, and stay hidden once dismissed',async t=>{
  const {suggest,edit,add,db}=await setup(t);
  assert.deepEqual(suggest.list(now),[]);
  for(let i=0;i<5;i++)add('Late '+i,{deadline:'2026-12-1'+i,estimated_minutes:45});
  const late=suggest.list(now).find(s=>s.id.startsWith('late:'));
  const days={};for(const c of late.edit.changes)days[c.patch.deadline]=(days[c.patch.deadline]||0)+1;
  assert.equal(late.edit.changes.length,5);assert(Object.keys(days).every(d=>d>='2026-12-23'));assert(Math.max(...Object.values(days))<=3);
  edit.apply(late.edit);assert(!suggest.list(now).some(s=>s.id.startsWith('late:')));
  const essay=add('Essay',{deadline:'2026-12-23'});
  for(const d of ['2026-12-27','2026-12-28','2026-12-29'])db.updateTask(essay.id,{deadline:d});
  const again=suggest.list(now).find(s=>s.guide);assert.equal(again.guide.task_id,essay.id);
  suggest.hide(again.id,now);assert(!suggest.list(now).some(s=>s.guide));
  assert(suggest.list(new Date(+now+4*86400000)).some(s=>s.guide));
});
test('too much due today moves the less urgent part',async t=>{
  const {suggest,add}=await setup(t);
  add('Big one',{deadline:'2026-12-23',estimated_minutes:150,priority:1});add('Small one',{deadline:'2026-12-23',estimated_minutes:60,priority:4});
  const full=suggest.list(now).find(s=>s.id.startsWith('full:'));
  assert.deepEqual(full.edit.changes.map(c=>c.title),['Small one']);assert(full.edit.changes[0].patch.deadline>'2026-12-23');
});
test('a plan for the day is worked out in code, and the model only reads the wish',async t=>{
  const f=await setup(t),{add}=f,reflection=f.service('workspace-reflection'),guide=f.service('task-guide');
  const lab=add('Lab',{deadline:'2026-12-23',priority:2,estimated_minutes:60}),quiz=add('Quiz',{deadline:'2026-12-23',estimated_minutes:45}),old=add('Paper',{deadline:'2026-12-20',priority:4,estimated_minutes:50}),big=add('Compiler',{deadline:'2026-12-26',estimated_minutes:90});
  let reply={},asked=0;t.mock.method(reflection,'request',async input=>{asked++;assert.equal(input.provider,'local');return {ok:true,content:JSON.stringify(reply)};});
  const moves=async q=>Object.fromEntries((await guide.rearrange(q,now)).changes.map(c=>[c.title,c.patch.deadline||c.patch.priority]));
  let plan=await guide.rearrange('i only have 1 hour today, move the rest',now);
  assert.deepEqual(plan.changes.map(c=>c.title).sort(),['Paper','Quiz']);assert(plan.changes.every(c=>c.patch.deadline>'2026-12-23'));assert.match(plan.note,/Lab/);
  assert.equal(Object.keys(await moves("i'm sick today")).length,3);
  assert.equal(asked,0,'plain wishes need no model');
  reply={goal:'first',first:[big.id,999]};
  plan=await guide.rearrange('reorganise so the compiler comes first',now);
  assert(plan.changes.some(c=>c.id===big.id&&c.patch.priority===1));assert(plan.changes.some(c=>c.id===big.id&&c.patch.deadline==='2026-12-23'));
  reply={goal:'prepare',day:'2020-01-01',sessions:[{title:'Revise processes',minutes:40},{title:'Practice scheduling',minutes:5000}]};
  plan=await guide.rearrange('i have an os exam on friday, make room',now);
  assert.equal(plan.add.length,2);assert(plan.add.every(a=>a.deadline>='2026-12-23'&&a.deadline<'2026-12-25'&&a.estimated_minutes<=90));
  reply={goal:'none'};plan=await guide.rearrange('i am wondering about lunch',now);assert.equal(plan.changes.length+plan.add.length,0);
  assert.equal(guide.breakdown('break down the lab into steps',now).task_id,lab.id);assert.equal(guide.breakdown('split the bill',now),null);
  assert(guide.wants('reorganise my week around the exam'));assert(!guide.wants('buy lamp'));
});
test('lists can be renamed, removed and coloured',async t=>{
  const {db,add}=await setup(t);const a=add('Run',{category:'Health'}),b=add('Read',{category:'Leisure'});
  const next=db.taskLists().filter(l=>l.name!=='Leisure').map(l=>l.name==='Health'?{name:'Fitness',was:'Health',hue:140}:l);
  db.saveTaskLists(next);
  assert.equal(db.rawTask(a.id).category,'Fitness');assert.equal(db.rawTask(b.id).category,'Deep work');
  assert.deepEqual(db.taskLists().find(l=>l.name==='Fitness'),{name:'Fitness',hue:140});
  assert.throws(()=>db.saveTaskLists([]),/at least one/);
});
test('requests about the plan are told apart from tasks and searches',async t=>{
  const {service,add,edit}=await setup(t);add('Lab report');
  const {wants}=service('task-guide');
  for(const s of ['only have 1 hour today','i only have 1 hour today','got 2 hours tonight','plan my week','i am sick today','exam on friday help me prepare'])assert.equal(wants(s),true,s);
  for(const s of ['buy milk','lab report','have lunch with sam','got the tickets','test the login page','plan trip'])assert.equal(wants(s),false,s);
  assert.equal(edit.propose('done lab report',now)[0].label,'Mark Lab report done'.replace('Lab report',edit.propose('finish lab report',now)[0].label.slice(5,-5)));
});
test('what is behind and what comes next are answered from the tasks',async t=>{
  const {service,add}=await setup(t);const {answer}=service('insights');
  assert.match(answer('What am I behind on?',now),/^Nothing\. No task is overdue/);
  add('Lab report',{deadline:'2026-12-21',priority:2,steps:[{t:'Readings',d:1},{t:'Draw graphs'}]});add('Gym',{deadline:'2026-12-23'});add('Someday');
  const behind=answer('what am i behind on',now);
  assert.match(behind,/Overdue/);assert.match(behind,/Lab report/);assert.doesNotMatch(behind,/Gym|Someday/);
  for(const q of ['what should i do next','what now?','what do i do first?','What should I work on today?']){const a=answer(q,now);assert.match(a,/^\*\*Lab report\*\*/,q);assert.match(a,/Start with: Draw graphs/);}
  for(const q of ['what is a mutex','which algorithm is best','what should i do about my cold'])assert.equal(answer(q,now),null,q);
});
