const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function fixture() {
  const connection = new DatabaseSync(':memory:');
  connection.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  connection.exec('PRAGMA foreign_keys=ON');
  const settings = {};
  const d = {
    exec: sql => connection.exec(sql),
    prepare(sql) { const s = connection.prepare(sql); return { run: (...a)=>s.run(...a),get: (...a)=>s.get(...a),all: (...a)=>s.all(...a) }; },
    transaction(fn) { return (...args)=>{connection.exec('BEGIN');try {const result=fn(...args);connection.exec('COMMIT');return result;}catch(e){connection.exec('ROLLBACK');throw e;}}; },
  };
  const db = {
    _db: ()=>d, getSetting: key=>settings[key],setSetting:(key,value)=>{settings[key]=value;},
    hasDayNotePasscode: ()=>settings['test.journalLock']==='1',
    getDayNote: date=>d.prepare('SELECT * FROM day_notes WHERE date=?').get(date),
    listTasks: ()=>d.prepare('SELECT * FROM tasks WHERE completed=0').all(),
    createTask(value) {
      const result=d.prepare('INSERT INTO tasks(title,description,category,links) VALUES (?,?,?,?)').run(value.title,value.description||'',value.category||'',JSON.stringify(value.links||[]));
      return d.prepare('SELECT * FROM tasks WHERE id=?').get(Number(result.lastInsertRowid));
    },
    appendDayNoteMoment(date,content,{label}) {
      const old=d.prepare('SELECT body FROM day_notes WHERE date=?').get(date)?.body||'';
      d.prepare('INSERT INTO day_notes(date,body) VALUES (?,?) ON CONFLICT(date) DO UPDATE SET body=excluded.body').run(date,`${old}\n\n#### ${label}\n${content}`);
    },
  };
  const filename=require.resolve('../electron/services/db.cjs');
  require.cache[filename]={id:filename,filename,loaded:true,exports:db};
  for(const mod of ['assistant-brief','assistant-orders','quick-search','course-context','contests','insights','study','practice-catalog','assistant-actions','assistant-recap','notifier','reminders','patterns','nightly','day-recap','coaching','wrapped','routine','attention','notes-vault','cp','chat-history','practice','session-log','accountability','assistant','workspace','workspace-reflection','workspace-schedule','workspace-coach','focus-assist','tidy','plugins','timetable','ollama'])delete require.cache[require.resolve(`../electron/services/${mod}.cjs`)];
  return {connection,d,db,settings,workspace:require('../electron/services/workspace.cjs'),reflection:require('../electron/services/workspace-reflection.cjs')};
}

test('new workspace preserves existing tasks and has no unsolicited starter data',()=>{
  const {workspace,db}=fixture();const old=db.createTask({title:'Existing college work'});
  const result=workspace.list();assert.equal(result.tasks[0].id,old.id);assert.equal(result.lanes.length,0);assert.equal(result.resources.length,0);
  workspace.starterPlan();workspace.starterPlan();
  const after=workspace.list();assert.equal(after.tasks.length,1);assert.equal(after.lanes.length,6);assert.equal(after.resources.length,0);assert.equal(after.lanes.filter(l=>l.primary_track).length,1);
});
test('pin limit is daily, idempotent, and completed tasks free a place',()=>{
  const {workspace,db,d}=fixture();const tasks=Array.from({length:4},(_,i)=>db.createTask({title:`Task ${i}`}));
  tasks.slice(0,3).forEach(t=>workspace.pick(t.id,true));workspace.pick(tasks[0].id,true);
  assert.throws(()=>workspace.pick(tasks[3].id,true),/Three priorities/);
  d.prepare('UPDATE tasks SET completed=1 WHERE id=?').run(tasks[0].id);
  assert.equal(workspace.pick(tasks[3].id,true).picks.length,3);
  d.prepare('UPDATE tasks SET completed=0 WHERE id=?').run(tasks[0].id);
  assert.equal(workspace.list().picks.length,3);
  assert.ok(!workspace.list().picks.includes(tasks[0].id));
  d.prepare('UPDATE tasks SET completed=1 WHERE id=?').run(tasks[0].id);
  assert.throws(()=>workspace.pick(tasks[0].id,true),/open task/);
  d.prepare("UPDATE workspace_picks SET date='2000-01-01'").run();assert.deepEqual(workspace.list().picks,[]);
});
test('only one active main learning track, including edits and invalid transaction rollback',()=>{
  const {workspace}=fixture();
  workspace.saveLane({title:'First',kind:'learning',status:'active',primary_track:1});
  workspace.saveLane({title:'Second',kind:'learning',status:'active',primary_track:1});
  let lanes=workspace.list().lanes;assert.equal(lanes.filter(l=>l.primary_track).length,1);assert.equal(lanes[0].title,'Second');
  assert.throws(()=>workspace.saveLane({title:'',kind:'learning',status:'active',primary_track:1}),/required/);
  assert.equal(workspace.list().lanes[0].title,'Second');
  workspace.saveLane({...lanes[0],status:'parked'});assert.equal(workspace.list().lanes.filter(l=>l.primary_track).length,0);
});
test('resource conversion reuses existing task, and archiving never deletes it',()=>{
  const {workspace,d}=fixture();
  const r=workspace.saveResource({title:'Kaggle exercise',url:'https://www.kaggle.com/learn?utm_source=ig',note:'Implement the split'}).resources[0];
  workspace.resourceToTask(r.id);workspace.resourceToTask(r.id);
  let state=workspace.list();assert.equal(state.tasks.length,1);assert.equal(state.tasks[0].title,'Implement the split');
  assert.match(state.tasks[0].links,/https:\/\/www.kaggle.com\/learn/);
  workspace.saveResource({...state.resources[0],status:'archived'});assert.equal(workspace.list().tasks.length,1);
  d.prepare('DELETE FROM tasks').run();assert.equal(workspace.list().resources[0].task_id,null);
  workspace.resourceToTask(r.id);assert.equal(workspace.list().tasks.length,1);
  assert.throws(()=>workspace.saveResource({title:'Duplicate',url:'https://www.kaggle.com/learn'}),/already/);
});
test('resource URLs and follow-up dates reject invalid input without losing records',()=>{
  const {workspace}=fixture();
  for(const url of ['javascript:alert(1)','file:///C:/private','https://user:pass@example.com','https://example.com/?token=private'])assert.throws(()=>workspace.safeUrl(url));
  assert.equal(workspace.safeUrl('https://example.com/?utm_source=ig&q=ml'),'https://example.com/?q=ml');
  assert.throws(()=>workspace.savePerson({name:'Peer',follow_up:'2026-02-30'}),/valid date/);
  assert.throws(()=>workspace.savePerson({name:'Peer',follow_up:'2026-99-01'}),/valid date/);
  workspace.savePerson({name:'Teammate',context:'Met at hackathon',follow_up:workspace.day()});
  assert.equal(workspace.review().followups.length,1);
  const person=workspace.list().people[0];workspace.savePerson({...person,last_contact:workspace.day(),follow_up:''});
  assert.equal(workspace.review().followups.length,0);assert.equal(workspace.list().people[0].context,'Met at hackathon');
});
test('review is derived from the last seven days and never changes the journal',()=>{
  const {workspace,db,d}=fixture();const recent=db.createTask({title:'Finished baseline'});const old=db.createTask({title:'Old work'});
  d.prepare('UPDATE tasks SET completed=1,completed_at=? WHERE id=?').run(new Date().toISOString(),recent.id);
  d.prepare("UPDATE tasks SET completed=1,completed_at='2000-01-01' WHERE id=?").run(old.id);
  d.prepare("INSERT INTO day_notes(date,body) VALUES ('2026-12-01','Keep my journal')").run();
  assert.deepEqual(workspace.review().completed.map(t=>t.title),['Finished baseline']);
  assert.equal(d.prepare('SELECT body FROM day_notes').get().body,'Keep my journal');
});
test('private reflection blocks remote hosts and cloud-only models before sending personal data',async t=>{
  const {reflection,settings}=fixture();const calls=[];
  t.mock.method(global,'fetch',async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({models:[{name:'gpt-oss:120b-cloud'}]})};});
  settings['ollama.host']='https://remote.example.com';assert.equal((await reflection.reflect({note:'Private'})).ok,false);assert.equal(calls.length,0);
  settings['ollama.host']='http://127.0.0.1:11434';assert.equal((await reflection.reflect({note:'Private'})).ok,false);assert.equal(calls.length,1);assert.match(calls[0].url,/api\/tags$/);
});
test('reflection sends only selected review fields to a pinned local model; redirects forbidden',async t=>{
  const {reflection}=fixture();const calls=[];
  t.mock.method(global,'fetch',async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>url.endsWith('/tags')?{models:[{name:'qwen3:4b'}]}:{message:{content:'Recorded progress: trained a baseline.'}}};});
  const result=await reflection.reflect({completed:['Trained a baseline'],note:'A bit distracted',journal:'SECRET'});
  assert.equal(result.ok,true);assert.equal(calls.length,2);const request=JSON.parse(calls[1].options.body);
  assert.equal(request.model,'qwen3:4b');assert.equal(calls[1].options.redirect,'error');assert.ok(!calls[1].options.body.includes('SECRET'));assert.match(request.messages[0].content,/not a therapist/);
});
test('private Ollama calls have no configured cloud fallback and reject remote hosts',async t=>{
  const {settings}=fixture();settings['ollama.model']='gpt-oss:120b-cloud';const calls=[];
  t.mock.method(global,'fetch',async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({message:{content:'ok'}})};});
  const ollama=require('../electron/services/ollama.cjs');
  assert.equal((await ollama.chat({localOnly:true,model:'gpt-oss:120b-cloud',user:'private'})).ok,false);assert.equal(calls.length,0);
  settings['ollama.host']='https://remote.example.com';assert.equal((await ollama.chatStream({localOnly:true,model:'qwen3:4b',messages:[]})).ok,false);assert.equal(calls.length,0);
  settings['ollama.host']='http://localhost:11434';assert.equal((await ollama.chat({localOnly:true,model:'qwen3:4b',user:'private'})).ok,true);assert.equal(JSON.parse(calls[0].options.body).model,'qwen3:4b');assert.equal(calls[0].options.redirect,'error');
});

test('starter plan has an ordered cadence and preserves edited budgets on repeat',()=>{
  const {workspace}=fixture();workspace.starterPlan();
  const monday=workspace.daily('2026-12-07');
  assert.deepEqual(monday.rows.map(r=>r.lane.kind),['academics','learning','practice','project','life']);
  assert.equal(monday.target,180);
  assert.deepEqual(workspace.daily('2026-12-08').rows.map(r=>r.lane.kind),['academics','learning','practice','research','life']);
  const ml=workspace.list().lanes.find(l=>l.kind==='learning');workspace.saveLane({...ml,target_minutes:35});workspace.starterPlan();
  assert.equal(workspace.list().lanes.find(l=>l.id===ml.id).target_minutes,35);
  workspace.moveLane(ml.id,-1);assert.equal(workspace.daily('2026-12-07').rows[0].lane.id,ml.id);
});
test('daily logs persist by area and date, preserve a target snapshot, and allow an unscheduled check-in',()=>{
  const {workspace}=fixture();workspace.starterPlan();const ml=workspace.list().lanes.find(l=>l.kind==='learning');
  workspace.saveProgress({date:'2026-12-07',lane_id:ml.id,status:'in_progress',minutes:20,note:'Baseline has high error; inspect validation split.'});
  workspace.saveProgress({date:'2026-12-07',lane_id:ml.id,status:'done',minutes:55});
  workspace.saveLane({...ml,target_minutes:90});
  const logged=workspace.daily('2026-12-07').rows.find(r=>r.lane.id===ml.id);
  assert.equal(logged.progress.status,'done');assert.equal(logged.progress.minutes,55);assert.equal(logged.progress.target_minutes,60);assert.match(logged.progress.note,/validation split/);
  assert.equal(workspace.daily('2026-12-08').done,0);
  workspace.saveProgress({date:'2026-12-06',lane_id:ml.id,status:'rest'});
  assert.equal(workspace.daily('2026-12-06').rows.find(r=>r.lane.id===ml.id).progress.status,'rest');
  assert.equal(workspace.daily('2026-12-08').history.days.length,7);
});
test('invalid daily logs do not replace a valid log',()=>{
  const {workspace}=fixture();workspace.starterPlan();const lane=workspace.list().lanes[0];
  workspace.saveProgress({date:'2026-12-07',lane_id:lane.id,status:'done',minutes:25,note:'Keep this'});
  for(const patch of [{minutes:-1},{minutes:1.5},{status:'fake'},{date:'2999-01-01'},{date:'2026-02-30'}])assert.throws(()=>workspace.saveProgress({date:'2026-12-07',lane_id:lane.id,...patch}));
  assert.equal(workspace.daily('2026-12-07').rows.find(r=>r.lane.id===lane.id).progress.note,'Keep this');
});
test('saved recaps preserve journal writing, are idempotent and can be forgotten as AI context',()=>{
  const {workspace,d}=fixture();workspace.starterPlan();
  d.prepare("INSERT INTO day_notes(date,body) VALUES ('2026-12-07','Original private writing')").run();
  const value={date:'2026-12-07',kind:'review',content:'I understood validation better and want a smaller next task.'};
  workspace.saveRecap(value);workspace.saveRecap(value);
  let state=workspace.list();assert.equal(state.recaps.length,1);
  const body=d.prepare("SELECT body FROM day_notes WHERE date='2026-12-07'").get().body;assert.match(body,/Original private writing/);assert.equal(body.split(value.content).length-1,1);
  assert.equal(workspace.reflectionContext('2026-12-08').earlier_saved_recaps.length,1);
  assert.equal(workspace.reflectionContext('2026-12-08',false).earlier_saved_recaps.length,0);
  workspace.forgetRecap(state.recaps[0].id);assert.equal(workspace.list().recaps.length,0);assert.equal(d.prepare("SELECT body FROM day_notes WHERE date='2026-12-07'").get().body,body);
});
test('failed journal append rolls back the recap instead of claiming it was saved',()=>{
  const {workspace,db}=fixture();db.appendDayNoteMoment=()=>{throw Error('disk full');};
  assert.throws(()=>workspace.saveRecap({date:'2026-12-07',content:'Do not lose me'}),/disk full/);assert.equal(workspace.list().recaps.length,0);
});
test('contextual AI uses persisted plan, check-ins and previous recaps, without reading private journal text',async t=>{
  const {workspace,reflection,d}=fixture();workspace.starterPlan();const ml=workspace.list().lanes.find(l=>l.kind==='learning');
  workspace.saveProgress({date:'2026-12-07',lane_id:ml.id,status:'done',minutes:60,note:'Validated baseline on unseen data'});
  workspace.saveRecap({date:'2026-12-06',kind:'ai',content:'Earlier possible interpretation'});
  d.prepare("INSERT INTO day_notes(date,body) VALUES ('2026-12-05','PRIVATE JOURNAL NEVER SHARED')").run();
  let request;
  t.mock.method(global,'fetch',async(url,options)=>{if(url.endsWith('/chat'))request=JSON.parse(options.body);return {ok:true,json:async()=>url.endsWith('/tags')?{models:[{name:'qwen3:4b'}]}:{message:{content:'A grounded recap'}}};});
  const result=await reflection.reflect({date:'2026-12-08',note:'What next?'});assert.equal(result.ok,true);
  const evidence=JSON.parse(request.messages[1].content);assert.equal(evidence.plan.length,6);assert.match(evidence.daily_progress[0].note,/unseen data/);assert.equal(evidence.earlier_saved_recaps.length,1);assert.ok(!JSON.stringify(request).includes('PRIVATE JOURNAL'));
  await reflection.reflect({date:'2026-12-08',includeHistory:false});assert.equal(JSON.parse(request.messages[1].content).earlier_saved_recaps.length,0);
});
test('the requested starter plan initializes once and does not restore an intentionally cleared area',()=>{
  const {workspace,d}=fixture();workspace.initializePlan({budget:'light'});assert.equal(workspace.list().lanes.length,6);
  const lane=workspace.list().lanes[0];assert.ok(lane.target_minutes<60);
  d.prepare('DELETE FROM workspace_lanes WHERE id=?').run(lane.id);workspace.initializePlan();assert.equal(workspace.list().lanes.length,5);
});
test('Harbor can cite workspace context and respects its off switch',()=>{
  const {workspace,settings}=fixture();workspace.starterPlan();
  for(const rel of ['harbor/store.cjs','harbor/companion.cjs'])delete require.cache[require.resolve(`../electron/services/${rel}`)];
  const companion=require('../electron/services/harbor/companion.cjs');
  assert.ok(companion.gather('Recap my study day').refs.some(r=>r.kind==='workspace'));
  settings['harbor.workspaceContext']='0';assert.ok(!companion.gather('Recap my study day').refs.some(r=>r.kind==='workspace'));
});


test('inclusive holidays and breaks pause targets, keep logs, and resume the usual cadence',()=>{
  const {workspace}=fixture();workspace.starterPlan();
  const schedule=require('../electron/services/workspace-schedule.cjs');
  const ml=workspace.list().lanes.find(l=>l.kind==='learning');
  workspace.saveProgress({date:'2026-12-07',lane_id:ml.id,status:'done',minutes:25,note:'Kept result'});
  schedule.saveBreak({title:'Travel',kind:'break',start_date:'2026-12-07',end_date:'2026-12-09'});
  assert.equal(workspace.daily('2026-12-07').target,0);
  assert.equal(workspace.daily('2026-12-09').breaks.length,1);
  assert.equal(workspace.daily('2026-12-07').minutes,25);
  assert.equal(workspace.daily('2026-12-10').breaks.length,0);
  assert.ok(workspace.daily('2026-12-10').target>0);
  assert.ok(workspace.daily('2026-12-10').history.breaks.includes('2026-12-08'));
  assert.throws(()=>schedule.saveBreak({kind:'break',start_date:'2026-12-09',end_date:'2026-12-07'}),/end/);
  assert.throws(()=>schedule.saveBreak({kind:'holiday',start_date:'2026-02-30'}),/valid date/);
  schedule.removeBreak(workspace.list().schedule.breaks[0].id);
  assert.equal(workspace.daily('2026-12-07').target,180);
  assert.equal(workspace.daily('2026-12-07').rows.find(r=>r.lane.id===ml.id).progress.note,'Kept result');
});
test('reminders follow weekdays, defer around classes, deduplicate durably and respect time off and switches',()=>{
  const {workspace}=fixture();workspace.starterPlan();
  const schedule=require('../electron/services/workspace-schedule.cjs');
  const first=workspace.daily('2026-12-07').rows[0].lane;
  const at=time=>new Date('2026-12-07T'+time+':00');
  const classes=[{start_time:'17:30',end_time:'18:30'}];
  assert.equal(schedule.due(at('18:00'),classes).length,0);
  let due=schedule.due(at('18:40'),classes);assert.equal(due.length,1);assert.equal(due[0].lane_id,first.id);
  schedule.delivered(due[0]);assert.equal(schedule.due(at('18:41'),classes).length,0);
  delete require.cache[require.resolve('../electron/services/workspace-schedule.cjs')];
  assert.equal(require('../electron/services/workspace-schedule.cjs').due(at('18:42'),classes).length,0);
  workspace.saveLane({...first,reminder_time:'19:30'});
  assert.equal(workspace.list().lanes.find(l=>l.id===first.id).reminder_time,'19:30');
  assert.throws(()=>workspace.saveLane({...first,reminder_time:'29:30'}),/valid reminder/);
  schedule.saveBreak({kind:'holiday',start_date:'2026-12-08'});
  assert.equal(schedule.due(new Date('2026-12-08T18:00:00')).length,0);
  schedule.saveSettings({enabled:false});assert.equal(schedule.due(new Date('2026-12-09T18:00:00')).length,0);
  assert.throws(()=>schedule.saveSettings({weekday_start:'23:00',weekday_end:'18:00'}),/end after/);
  assert.throws(()=>schedule.saveSettings({enabled:'false'}),/enabled/);
  assert.equal(schedule.due(at('23:30')).length,0);
});
test('AI progress previews are inert, apply selected valid areas once, and preserve journal and tasks',async t=>{
  const {workspace,db,d}=fixture();workspace.starterPlan();
  const coach=require('../electron/services/workspace-coach.cjs');const ml=workspace.list().lanes.find(l=>l.kind==='learning');
  const task=db.createTask({title:'Existing task'});
  t.mock.method(global,'fetch',async(url)=>({ok:true,json:async()=>url.endsWith('/tags')?{models:[{name:'qwen3:4b'}]}:{message:{content:JSON.stringify({recap:'You evaluated a baseline.',suggestions:[{lane_id:ml.id,status:'done',minutes:30,note:'Evaluated baseline',reason:'User explicitly finished a 30 minute baseline exercise'},{lane_id:999,status:'done',minutes:100,note:'Fake',reason:'Fake'}]})}}}));
  const result=await coach.preview({date:'2026-12-07',note:'Finished a baseline evaluation in 30 minutes.'});
  assert.equal(result.ok,true);assert.equal(result.suggestions.length,1);assert.equal(workspace.daily('2026-12-07').done,0);
  assert.throws(()=>coach.apply({token:result.token,lane_ids:[999]}),/only areas/);
  coach.apply({token:result.token,lane_ids:[ml.id]});
  assert.equal(workspace.daily('2026-12-07').rows.find(r=>r.lane.id===ml.id).progress.minutes,30);
  assert.equal(d.prepare('SELECT completed FROM tasks WHERE id=?').get(task.id).completed,0);
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM day_notes').get().n,0);
  assert.throws(()=>coach.apply({token:result.token,lane_ids:[ml.id]}),/expired/);
});
test('AI rejects malformed output and stale updates, keeping manual work including edits during generation',async t=>{
  const {workspace}=fixture();workspace.starterPlan();const coach=require('../electron/services/workspace-coach.cjs');
  const ml=workspace.list().lanes.find(l=>l.kind==='learning');let malformed=true;
  t.mock.method(global,'fetch',async(url)=>{
    if(url.endsWith('/tags'))return {ok:true,json:async()=>({models:[{name:'qwen3:4b'}]})};
    if(!malformed)workspace.saveProgress({date:'2026-12-07',lane_id:ml.id,status:'in_progress',minutes:45,note:'Manual edit while AI was working'});
    return {ok:true,json:async()=>({message:{content:malformed?'invalid JSON':JSON.stringify({recap:'Preview',suggestions:[{lane_id:ml.id,status:'done',minutes:30,note:'Model proposal',reason:'User note'}]})}})};
  });
  assert.equal((await coach.preview({date:'2026-12-07',note:'Studied for 30 minutes'})).ok,false);
  malformed=false;const result=await coach.preview({date:'2026-12-07',note:'Studied for 30 minutes'});
  assert.equal(result.ok,true);assert.throws(()=>coach.apply({token:result.token,lane_ids:[ml.id]}),/log changed/);
  assert.equal(workspace.daily('2026-12-07').rows.find(r=>r.lane.id===ml.id).progress.minutes,45);
});
test('cloud reflection requires explicit selection and never substitutes a cloud model for local mode',async t=>{
  const {reflection}=fixture();let requests=[];
  t.mock.method(global,'fetch',async(url,options)=>{
    requests.push({url,options});return {ok:true,json:async()=>url.endsWith('/tags')?{models:[{name:'gpt-oss:120b-cloud'}]}:{message:{content:'Recorded progress.'}}};
  });
  assert.equal((await reflection.reflect({note:'Test'})).ok,false);assert.equal(requests.length,1);
  const cloud=await reflection.reflect({provider:'cloud',note:'Test'});assert.equal(cloud.ok,true);assert.equal(cloud.provider,'cloud');
  assert.equal(JSON.parse(requests[2].options.body).model,'gpt-oss:120b-cloud');assert.equal(requests[2].options.redirect,'error');
});


test('notifier sends a workspace reminder once, honours global off, and waits for a running timer',t=>{
  const {workspace,db,settings,d}=fixture();workspace.starterPlan();
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-07T18:00:00')});
  for(const kind of ['class','deadline','timer','morning','evening','streak','accountability','journal'])settings['notifications.kind.'+kind]='0';
  const timetable=require('../electron/services/timetable.cjs');t.mock.method(timetable,'today',()=>({classes:[]}));
  delete require.cache[require.resolve('../electron/services/notifier.cjs')];
  const notifier=require('../electron/services/notifier.cjs');let shown=[];
  class Notification {static isSupported(){return true;}constructor(value){this.value=value;}on(){}show(){shown.push(this.value);}}
  notifier.attach(Notification);notifier.setEnabled(false);notifier.tick();assert.equal(shown.length,0);
  notifier.setEnabled(true);
  d.prepare("INSERT INTO live_timer(id,kind,title,started_at,planned_minutes) VALUES(1,'task','Focus',?,25)").run(new Date().toISOString());
  notifier.tick();assert.equal(shown.length,0);
  d.prepare('DELETE FROM live_timer').run();notifier.tick();assert.equal(shown.length,1);assert.match(shown[0].title,/Coursework/);
  notifier.tick();assert.equal(shown.length,1);
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM workspace_reminder_deliveries').get().n,1);
});


test('semester breaks and leave hide classes while preserving the personal plan and deadlines',()=>{
  const {workspace,db}=fixture();workspace.starterPlan();
  db.dayOrderForDate=()=>undefined;db.classesForDayOrder=()=>[{id:1,subject:'Lecture',start_time:'09:00',end_time:'10:00'}];db.listClassOverrides=()=>[];
  const schedule=require('../electron/services/workspace-schedule.cjs'),tt=require('../electron/services/timetable.cjs');
  schedule.saveBreak({kind:'semester_break',start_date:'2026-12-07',end_date:'2026-12-09'});
  const daily=workspace.daily('2026-12-07');assert.equal(daily.paused,false);assert.equal(daily.target,180);
  const week=tt.upcoming(7,'2026-12-07');assert.equal(week[0].classes.length,0);assert.ok(week[0].plan.length>0);assert.equal(week[2].classes.length,0);assert.equal(week[3].classes.length,1);
  schedule.saveBreak({kind:'leave',scope:'all',start_date:'2026-12-08'});assert.equal(workspace.daily('2026-12-08').paused,true);assert.equal(tt.upcoming(1,'2026-12-08')[0].plan.length,0);
  assert.throws(()=>schedule.saveBreak({kind:'semester_break',scope:'fake',start_date:'2026-12-07'}),/what to pause/);
  assert.throws(()=>tt.upcoming(32),/1 to 31/);assert.throws(()=>tt.upcoming(7,'2026-02-30'),/valid week/);
});
test('personal calendar events validate edits and keep working without Academia',()=>{
  const {workspace,db}=fixture();workspace.starterPlan();
  db.dayOrderForDate=()=>undefined;db.classesForDayOrder=()=>[];db.listClassOverrides=()=>[];
  const schedule=require('../electron/services/workspace-schedule.cjs');
  schedule.saveEvent({title:'Build a feature',date:'2026-12-07',start_time:'18:00',end_time:'19:00',note:'A runnable demo'});
  const event=schedule.events('2026-12-07')[0];assert.equal(event.title,'Build a feature');
  schedule.saveEvent({...event,end_time:'19:30'});assert.equal(schedule.events('2026-12-07')[0].end_time,'19:30');
  assert.throws(()=>schedule.saveEvent({...event,end_time:'17:00'}),/end time/);assert.throws(()=>schedule.saveEvent({...event,date:'2026-02-30'}),/valid date/);
  const tt=require('../electron/services/timetable.cjs');assert.equal(tt.upcoming(1,'2026-12-07')[0].events[0].id,event.id);
  schedule.removeEvent(event.id);assert.equal(schedule.events('2026-12-07').length,0);
});
const planner=()=>{
  const head=['Dt','Day',"Jul '26",'DO','','Dt','Day',"Aug '26",'DO',''].map(x=>`<th><font>${x}</font></th>`).join('');
  const body=[['1','Wed','','1','','1','Sat','','-',''],['2','Thu','Holiday','-','','2','Sun','','-',''],['3','Fri','','2','','3','Mon','','3',''],['','','','','','31','Mon','','4','']];
  return `<table><tr>${head}</tr>${body.map(r=>'<tr>'+r.map(c=>`<td>${c}</td>`).join('')+'</tr>').join('')}</table>`;
};
const timetable=(rows)=>{
  const heads=['S.No','Course Code','Course Title','Credit','Regn. Type','Category','Course Type','Faculty Name','Slot','Room No.','Academic Year'];
  const html='<table border="0" align="left"><tr><td>Combo / Batch:</td><td>1/2</td><td>Semester:</td><td>5</td></tr></table><table class="course_tbl"><tr>'+heads.map(h=>`<td><strong>${h}</strong></td>`).join('')+'</tr>'
    +rows.map((r,i)=>'<tr>'+[i+1,r[0],r[1],'4','Regular','Core',r[2],'A Teacher (1)',r[3],r[4],'AY2026-27-ODD'].map(c=>`<td>${c}</td>`).join(''));
  return `x pageSanitizer.sanitize('${html.replaceAll('<','\\x3C').replaceAll('/','\\/')}') y`;
};
const academiaSite=(rows,opts={})=>async address=>{
  if(opts.offline)throw Error('offline');
  const name=address.split('/').pop();
  if(opts.signedOut)return{status:200,url:address,text:'<iframe id="signinFrame">'};
  if(name==='My_Time_Table_2023_24')return{status:200,url:address,text:timetable(rows)};
  if(name==='Academic_Planner_2026_27_ODD')return{status:200,url:address,text:`<div zmlvalue="${planner().replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')}">`};
  return{status:200,url:address,text:'<p>No such page'};
};
const pluginFiles=require('../electron/services/plugin-page.cjs');
const academia=(plugins,rows,now,opts)=>plugins.sync('srm-academia',(p,told)=>pluginFiles.run(p,told,academiaSite(rows,opts)),now);
test('Academia timetable and planner become classes, and edits made in Adret survive the next update',async()=>{
  const {db,d}=fixture();const plugins=require('../electron/services/plugins.cjs');const now=new Date(2026,6,3,9),state=at=>plugins.state('srm-academia',at);
  assert.equal(state().connected,false);assert.deepEqual(plugins.due(),[]);
  d.prepare("INSERT INTO classes(day_order,subject,start_time,end_time) VALUES (6,'Gym','07:00','08:00'),(1,'Added by hand','18:30','19:00')").run();
  const rows=[['21CSC301T','Formal Language and Automata','Theory','A','TP 101'],['21CSC302L','Computer Networks','Lab Based Theory','P1-P2-','LAB 3']];
  const r=await academia(plugins,rows,now);
  assert.equal(r.ok,true,r.error);assert.equal(r.courses,2);assert.equal(r.label,'Semester 5');assert.equal(r.daysUntil,'2026-08-31');assert.equal(plugins.institution(),'SRM Institute of Science and Technology');
  const one=d.prepare("SELECT * FROM classes WHERE day_order=1 AND source='srm-academia' ORDER BY start_time").all();
  assert.deepEqual(one.map(c=>[c.subject,c.start_time,c.end_time,c.kind,c.period]),[['CN','08:00','09:40','lab',1],['FLA','12:30','14:15','lecture',2]]);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM classes WHERE source IS NULL").get().n,2);
  assert.equal(d.prepare("SELECT day_order o FROM day_order_overrides WHERE date='2026-07-02'").get().o,null);

  d.prepare("UPDATE classes SET room='Moved' WHERE id=?").run(one[0].id);
  assert.equal((await academia(plugins,rows,now)).changed,false);
  assert.equal(d.prepare('SELECT room FROM classes WHERE id=?').get(one[0].id).room,'Moved');
  assert.equal((await academia(plugins,[rows[0]],now)).changed,true);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM classes WHERE subject='CN'").get().n,0);

  plugins.setOption('srm-academia','batch','1');await academia(plugins,[rows[0]],now);
  assert.equal(d.prepare("SELECT start_time s FROM classes WHERE day_order=1 AND source='srm-academia'").get().s,'08:00');assert.throws(()=>plugins.setOption('srm-academia','batch','3'),/Batch 2/);
  assert.deepEqual(plugins.due(+now+3600e3),[]);assert.deepEqual(plugins.due(+now+13*3600e3),['srm-academia']);
  plugins.setOn('srm-academia',false);assert.deepEqual(plugins.due(+now+13*3600e3),[]);plugins.setOn('srm-academia',true);

  d.prepare("DELETE FROM classes WHERE subject='Added by hand'").run();
  db.dayOrderForDate=iso=>d.prepare('SELECT day_order FROM day_order_overrides WHERE date=?').get(iso)?.day_order;
  db.classesForDayOrder=o=>o?d.prepare('SELECT * FROM classes WHERE day_order=?').all(o):[];db.listClassOverrides=()=>[];
  const tt=require('../electron/services/timetable.cjs');
  assert.deepEqual(tt.upcoming(3,'2026-07-01').map(x=>x.dayOrder),[1,null,2]);
  assert.equal(tt.upcoming(1,'2026-09-02')[0].dayOrder,null);

  // January: the new planner is out, but Academia still lists the old courses.
  d.prepare("INSERT INTO day_order_overrides VALUES ('2027-01-11',1),('2026-12-14',1)").run();
  const on=iso=>tt.upcoming(1,iso)[0].classes.map(c=>c.subject);
  assert.deepEqual(on('2026-12-14'),['Gym','FLA']);assert.deepEqual(on('2027-01-11'),['Gym']);
  assert.equal(state(new Date(2026,11,31)).ended,false);assert.equal(state(new Date(2027,0,11)).ended,true);
  const next=async a=>{const r=await academiaSite([['21CSC400T','Compiler Design','Theory','A','TP 1']])(a);return{...r,text:r.text.replaceAll('2026-27-ODD','2026-27-EVEN')};};
  const jan=await plugins.sync('srm-academia',(p,told)=>pluginFiles.run(p,told,next),new Date(2027,0,12));assert.equal(jan.newCourses,true);assert.equal(jan.ended,false);
  assert.deepEqual(on('2027-01-11'),['Gym','CD']);
});
test('late lab hours are kept',()=>{
  const {classesOf}=require('../plugins/srm-academia/plugin.js');
  const rows=classesOf([{code:'L1',title:'Deep Learning',slot:'L51-L52-',type:'Practical'}],2);
  assert.deepEqual(rows.map(r=>[r.dayOrder,r.start,r.end,r.kind]),[[5,'16:50','18:10','lab']]);
});
test('Academia problems keep the saved classes and say what to do',async()=>{
  const {d}=fixture();const plugins=require('../electron/services/plugins.cjs');const now=new Date(2026,6,3);const rows=[['X1','Operating Systems','Theory','A','1']],state=()=>plugins.state('srm-academia');
  const first=await academia(plugins,[],now,{signedOut:true});assert.equal(first.needsLogin,true);assert.equal(state().needsLogin,false);
  assert.match((await academia(plugins,[],now)).error,/not be published/);
  await academia(plugins,rows,now);const count=()=>d.prepare('SELECT COUNT(*) n FROM classes').get().n;const had=count();assert.ok(had>0);
  assert.match((await academia(plugins,[],now,{offline:true})).error,/could not be reached/);assert.equal(state().needsLogin,false);assert.match(state().problem,/could not be reached/);
  await academia(plugins,[],now,{signedOut:true});assert.equal(state().needsLogin,true);assert.deepEqual(plugins.due(+now+99*3600e3),[]);assert.equal(count(),had);
  assert.equal(plugins.forget('srm-academia').connected,false);assert.equal(count(),had);
  assert.equal(plugins.forget('srm-academia',{clear:true}).connected,false);assert.equal(count(),0);
});
test('an account from before there were plugins carries over, with its edits',async()=>{
  const {d,settings}=fixture();const now=new Date(2026,6,3),rows=[['X1','Operating Systems','Theory','A','1']];
  // What the old code left behind, made with the same rows.
  let plugins=require('../electron/services/plugins.cjs');await academia(plugins,rows,now);
  const marks=JSON.parse(settings['plugins.state'])['srm-academia'].marks;
  Object.assign(settings,{'plugins.state':'','plugins.adopted':'','srm.syncedAt':now.toISOString(),'srm.savedClasses':marks.classes,'srm.savedPlanner':marks.days,'srm.termUntil':'2026-12-31','srm.plannerUntil':'2026-08-31','srm.batchChosen':'2',
    'srm.lastStudentJson':JSON.stringify({Semester:5,Courses:[{'Course Code':'X1'}]})});
  d.prepare("UPDATE classes SET source=NULL, room='Moved'").run();
  d.prepare("INSERT INTO classes(day_order,subject,start_time,end_time) VALUES (1,'Added by hand','18:30','19:00')").run();
  const s=plugins.state('srm-academia');assert.equal(s.connected,false,'nothing carries over until plugins are read');
  const [p]=plugins.list().filter(x=>x.id==='srm-academia');
  assert.deepEqual([p.on,p.connected,p.label,p.courses,p.until,p.chosen.batch],[true,true,'Semester 5',1,'2026-12-31','2']);
  const again=await academia(plugins,rows,now);assert.equal(again.changed,false);assert.equal(again.newCourses,false);
  assert.ok(d.prepare("SELECT room FROM classes WHERE source='srm-academia'").all().every(c=>c.room==='Moved'));
  assert.equal(d.prepare("SELECT source FROM classes WHERE subject='Added by hand'").get().source,null);
});
test('intentional focus links an open task and never replaces an existing timer',async()=>{
  const {db,d}=fixture();const task=db.createTask({title:'Implement hashing'});
  db.getActiveTimer=()=>d.prepare('SELECT * FROM live_timer WHERE id=1').get()||null;
  let starts=0;
  const startTimer=async p=>{starts++;const at=new Date().toISOString();d.prepare('INSERT INTO live_timer(id,title,kind,category,task_id,started_at,planned_minutes) VALUES(1,?,?,?,?,?,?)').run(p.title,p.kind,p.category,p.task_id,at,p.planned_minutes);return db.getActiveTimer();};
  const focus=require('../electron/services/focus-assist.cjs');
  const value={title:'Hashing',task_id:task.id,outcome:'One solution with complexity explained',planned_minutes:25,checkin_minutes:10};
  assert.equal((await focus.start(value,startTimer)).ok,true);assert.equal(focus.state().intention.task_id,task.id);
  assert.equal((await focus.start({...value,title:'New task'},startTimer)).ok,false);assert.equal(starts,1);assert.equal(db.getActiveTimer().title,task.title);
  assert.throws(()=>focus.validate({...value,checkin_minutes:-1}),/interval/);assert.throws(()=>focus.validate({...value,outcome:''}),/finish condition/);
});
test('focus check-ins persist, stale updates are rejected and block reviews do not complete tasks',async()=>{
  const {db,d}=fixture();const task=db.createTask({title:'Learn validation'});
  db.getActiveTimer=()=>d.prepare('SELECT * FROM live_timer WHERE id=1').get()||null;
  const focus=require('../electron/services/focus-assist.cjs');
  const at='2026-12-07T18:00:00.000Z';
  await focus.start({title:'Learn',task_id:task.id,outcome:'Reproduce the split',planned_minutes:25,checkin_minutes:5},async p=>{d.prepare('INSERT INTO live_timer(id,title,started_at,planned_minutes) VALUES(1,?,?,?)').run(p.title,at,25);return db.getActiveTimer();});
  focus.checkIn({started_at:at,verdict:'stuck'});assert.equal(focus.state().intention.last_checkin,'stuck');
  assert.throws(()=>focus.checkIn({started_at:'stale',verdict:'on_track'}),/no longer active/);
  assert.throws(()=>focus.review({started_at:at,result:'Done'}),/Finish this timer/);
  d.prepare('DELETE FROM live_timer').run();assert.equal(focus.state().pending.started_at,at);
  focus.review({started_at:at,result:'Reproduced the split; next test leakage'});assert.equal(focus.state().pending,null);
  assert.equal(d.prepare('SELECT completed FROM tasks WHERE id=?').get(task.id).completed,0);
  assert.equal(d.prepare('SELECT result FROM focus_intentions').get().result,'Reproduced the split; next test leakage');
});


test('preload exposes focus guidance together with the existing emergency stop',async()=>{
  const vm=require('node:vm');let exposed;const calls=[];
  const electron={contextBridge:{exposeInMainWorld:(_name,value)=>{exposed=value;}},ipcRenderer:{invoke:(channel,...args)=>{calls.push(channel);return Promise.resolve({});},on(){},removeListener(){},send(){}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../electron/preload.cjs'),'utf8'),{process,require:name=>{assert.equal(name,'electron');return electron;}});
  await exposed.focus.state();await exposed.focus.start({});await exposed.focus.checkIn({});await exposed.focus.review({});await exposed.focus.emergencyStop();
  assert.deepEqual(calls,['focus:state','focus:start','focus:checkIn','focus:review','focus:emergencyStop']);assert.equal(typeof exposed.focus.onStopped,'function');
});


test('personal appointments and available hours bound suggested work blocks',()=>{
  const {workspace}=fixture();workspace.starterPlan();const schedule=require('../electron/services/workspace-schedule.cjs');
  const lanes=workspace.daily('2026-12-07').rows.map(r=>r.lane);
  const slots=schedule.slots('2026-12-07',lanes,[{start_time:'18:15',end_time:'19:00'}]);
  assert.equal(slots[0].time,'19:10');
  for(const slot of slots.filter(s=>s.time)){const at=Number(slot.time.slice(0,2))*60+Number(slot.time.slice(3));assert.ok(at+slot.minutes<=22*60);}
  schedule.saveEvent({title:'Appointment',date:'2026-12-07',start_time:'18:15',end_time:'19:00'});
  assert.equal(schedule.due(new Date('2026-12-07T18:00:00')).length,0);
});


function assistantModel(t,callback) {
  t.mock.method(global,'fetch',async(url,options)=>{
    if(url.endsWith('/tags'))return {ok:true,json:async()=>({models:[{name:'qwen3:4b'},{name:'gpt-oss:120b-cloud'}]})};
    const payload=JSON.parse(options.body);
    // A local chat about your work gets plain lines in the system message, everything else gets JSON.
    const last=payload.messages.at(-1).content;let value;try{value=JSON.parse(payload.messages[1].content);}catch{value={text:payload.messages[0].content};}
    if(typeof value!=='object'||!value)value={text:payload.messages[0].content};callback?.(value,options,payload,last);
    return {ok:true,json:async()=>({message:{content:'One useful next step.'}})};
  });
}
test('assistant work context is bounded and excludes journal entries, imports and unselected notes',async t=>{
  const {workspace,db,d}=fixture();workspace.starterPlan();db.createTask({title:'Existing task'});
  d.prepare('INSERT INTO day_notes(date,body,private) VALUES (?,?,1)').run('2026-12-07','Never send this private diary');
  let evidence;assistantModel(t,value=>{evidence=value;});
  const assistant=require('../electron/services/assistant.cjs');
  assert.deepEqual(assistant.preferences(),{workspace:true,health:true,notes:false,diary:false,cloud:false,model:'',journalLock:false});
  const result=await assistant.chat({message:'What next?',workspace:true,date:'2026-12-07'},{owner:1});
  assert.equal(result.ok,true);assert.equal(result.provider,'local');assert.match(evidence.text,/Tasks with no date:\n(?:- .*\n)*- Existing task, no date/);assert.match(evidence.text,/Projects and tracks:/);assert.ok(evidence.text.length<9000);
  assert.doesNotMatch(JSON.stringify(evidence),/Never send/);assert.equal(d.prepare('SELECT COUNT(*) AS n FROM day_notes').get().n,1);
});
test('assistant rejects disabled permissions, diary cloud and invalid scopes before networking',async t=>{
  const {settings}=fixture();let requests=0;t.mock.method(global,'fetch',async()=>{requests++;throw Error('Do not send');});
  const assistant=require('../electron/services/assistant.cjs');
  for(const input of [{provider:'cloud'},{noteIds:[1]},{mode:'diary'},{mode:'work',diaryConsent:true},{date:'2026-02-30'},{date:'2999-01-01'},{noteIds:[1,2,3,4]}])assert.equal((await assistant.chat({message:'Test',...input},{owner:1,canReadDiary:()=>true})).ok,false);
  assert.throws(()=>assistant.savePreferences({diary:true}),/passcode/);assert.throws(()=>assistant.savePreferences({cloud:'true'}),/permission/);
  settings['test.journalLock']='1';assistant.savePreferences({diary:true,cloud:true,notes:true});
  for(const input of [{mode:'diary',provider:'cloud'},{mode:'diary',workspace:true},{mode:'diary',noteIds:[1]}])assert.equal((await assistant.chat({message:'Test',...input},{owner:1,canReadDiary:()=>true})).ok,false);
  assert.equal(requests,0);
});
test('diary context requires permission, unlock and consent for exactly one selected day',async t=>{
  const {settings,d}=fixture();settings['test.journalLock']='1';
  d.prepare('INSERT INTO day_notes(date,body,private) VALUES (?,?,1)').run('2026-12-07','Chosen private entry');
  d.prepare('INSERT INTO day_notes(date,body,private) VALUES (?,?,1)').run('2026-12-06','Other private entry');
  const assistant=require('../electron/services/assistant.cjs');let evidence,turn;assistantModel(t,(value,opts,payload)=>{evidence=value;turn=payload.messages.at(-1);});
  const input={message:'Reflect',date:'2026-12-07',mode:'diary'};
  assert.equal((await assistant.chat(input,{owner:1,canReadDiary:()=>false})).ok,false);
  assert.equal((await assistant.chat({...input,diaryConsent:true},{owner:1,canReadDiary:()=>true})).ok,false);
  assert.equal((await assistant.chat(input,{owner:1,canReadDiary:()=>true})).ok,true);assert.equal(evidence.diary,undefined);
  assistant.savePreferences({diary:true});
  const result=await assistant.chat({...input,diaryConsent:true},{owner:1,canReadDiary:()=>true});
  assert.equal(result.ok,true,result.error);assert.equal(assistant.history().chats.length,0);assert.deepEqual(turn,{role:'user',content:'Reflect'});assert.equal(evidence.diary.body,'Chosen private entry');assert.equal(evidence.diary.private_entry,true);assert.doesNotMatch(JSON.stringify(evidence),/Other private/);assert.equal(evidence.plan,undefined);
  assert.throws(()=>assistant.saveReply({threadId:result.threadId,replyId:result.replyId,kind:'note'},{owner:1,canReadDiary:()=>true}),/only be saved to Journal/);
  assert.throws(()=>assistant.saveReply({threadId:result.threadId,replyId:result.replyId,kind:'diary'},{owner:1,canReadDiary:()=>false}),/Unlock/);
  const auth={owner:1,canReadDiary:()=>true};
  const all={...input,diaryConsent:true,diaryScope:'all'};
  assert.equal((await assistant.chat({...all,threadId:result.threadId},auth)).ok,false);
  assert.equal((await assistant.chat({...all,diaryConsent:false},auth)).ok,true);
  assert.equal(evidence.entries,undefined);
  for(let i=1;i<=5;i++)d.prepare('INSERT INTO day_notes(date,body,private) VALUES (?,?,1)').run('2026-12-0'+i,'earlier');
  d.prepare('INSERT INTO day_notes(date,body,private) VALUES (?,?,1)').run('2026-11-30','large'.repeat(10000));
  await assistant.chat({...all,diaryScope:'recent'},auth);
  assert.equal(evidence.entries.length,7);
  const packed=await assistant.chat(all,auth);
  assert.equal(evidence.entries.length,8);
  assert.match(packed.sources[0].date,/context limit/);
  assert.equal(evidence.entries[0].date,input.date);
  const save={threadId:result.threadId,replyId:result.replyId,kind:'diary'},access={owner:1,canReadDiary:()=>true};
  assistant.saveReply(save,access);assert.equal(assistant.saveReply(save,access).alreadySaved,true);
  const saved=d.prepare('SELECT body FROM day_notes WHERE date=?').get('2026-12-07').body;assert.match(saved,/Chosen private entry/);assert.equal(saved.match(/One useful next step/g).length,1);
});
test('assistant threads cannot change provider, context, owner or mode and revoke with permissions',async t=>{
  fixture();assistantModel(t);const assistant=require('../electron/services/assistant.cjs');
  const base={message:'Plan',workspace:true,date:'2026-12-07'};
  const first=await assistant.chat(base,{owner:1});assert.equal(first.ok,true);
  for(const [patch,owner]of [[{workspace:false},1],[{},2],[{date:'2026-12-06'},1]])assert.equal((await assistant.chat({...base,...patch,threadId:first.threadId},{owner})).ok,false);
  const second=await assistant.chat({...base,threadId:first.threadId,message:'Make it smaller'},{owner:1});assert.equal(second.ok,true);
  assert.throws(()=>assistant.cancel(first.threadId,2),/another window/);
  assistant.savePreferences({workspace:false});
  assert.throws(()=>assistant.saveReply({threadId:first.threadId,replyId:first.replyId,kind:'note'},{owner:1}),/ended/);
  assert.equal((await assistant.chat({...base,workspace:false,threadId:first.threadId},{owner:1})).ok,false);
});
test('locking a diary aborts an in-flight request and prevents retaining or saving its reply',async t=>{
  const {settings}=fixture();settings['test.journalLock']='1';const assistant=require('../electron/services/assistant.cjs');
  let locked=false,signal;
  assistantModel(t,(_e,options)=>{signal=options.signal;locked=true;assistant.clear(undefined,true);});
  const result=await assistant.chat({message:'Reflect',mode:'diary'},{owner:1,canReadDiary:()=>!locked});
  assert.equal(result.ok,false);assert.equal(signal.aborted,true);assert.match(result.error,/cleared/);
  assert.throws(()=>assistant.saveReply({threadId:result.threadId,kind:'diary'},{owner:1,canReadDiary:()=>true}),/ended/);
});
test('selected notes are explicit and work replies save to Notes only on request',async t=>{
  fixture();const assistant=require('../electron/services/assistant.cjs');assistant.savePreferences({notes:true});
  const filename=require.resolve('../electron/services/notes.cjs'),prior=require.cache[filename];let saved=[],evidence;
  require.cache[filename]={id:filename,filename,loaded:true,exports:{get:id=>id===7?{title:'Only selected',body:'This is the selected note'}:null,create:value=>saved.push(value)}};
  t.after(()=>{if(prior)require.cache[filename]=prior;else delete require.cache[filename];});assistantModel(t,value=>{evidence=value;});
  const result=await assistant.chat({message:'Explain',noteIds:[7]},{owner:1});assert.equal(result.ok,true);assert.equal(assistant.history().chats.length,0);assert.equal(saved.length,0);assert.deepEqual(evidence.notes,[{title:'Only selected',body:'This is the selected note'}]);
  const save={threadId:result.threadId,replyId:result.replyId,kind:'note'};assistant.saveReply(save,{owner:1});assistant.saveReply(save,{owner:1});assert.equal(saved.length,1);assert.equal(saved[0].body,result.content);
  assert.equal((await assistant.chat({message:'Explain',noteIds:[8]},{owner:1})).ok,false);
});
test('assistant preload exposes the privacy and conversation methods',async()=>{
  const vm=require('node:vm');let exposed;const calls=[];
  const electron={contextBridge:{exposeInMainWorld:(_name,value)=>{exposed=value;}},ipcRenderer:{invoke:(channel)=>{calls.push(channel);return Promise.resolve({});},on(){},removeListener(){},send(){}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../electron/preload.cjs'),'utf8'),{process,require:()=>electron});
  await exposed.assistant.preferences();await exposed.assistant.savePreferences({});await exposed.assistant.chat({});await exposed.assistant.saveReply({});await exposed.assistant.cancel('id');await exposed.assistant.clear();
  assert.deepEqual(calls,['assistant:preferences','assistant:savePreferences','assistant:chat','assistant:saveReply','assistant:cancel','assistant:clear']);
});


test('focus history uses the exact timer activity rows, attaches reviews and excludes tracker time',t=>{
  const {d,db}=fixture();db.getActiveTimer=()=>null;
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T10:00:00')});
  const focus=require('../electron/services/focus-assist.cjs');focus.history({days:7});
  const at='2026-12-10T09:00:00Z';
  d.prepare('INSERT INTO activity_sessions(date,source,app,category,started_at,ended_at,minutes) VALUES(?,?,?,?,?,?,?)').run('2026-12-10','timer','Hashing','productive',at,'2026-12-10T09:25:00Z',25);
  d.prepare('INSERT INTO activity_sessions(date,source,app,category,started_at,ended_at,minutes) VALUES(?,?,?,?,?,?,?)').run('2026-12-10','desktop','IDE','productive','2026-12-10T09:01:00Z','2026-12-10T09:20:00Z',19);
  d.prepare('INSERT INTO activity_sessions(date,source,app,category,started_at,ended_at,minutes) VALUES(?,?,?,?,?,?,?)').run('2026-12-01','timer','Old session','productive','2026-12-01T09:00:00Z','2026-12-01T09:30:00Z',30);
  d.prepare('INSERT INTO focus_intentions(started_at,title,outcome,checked_at,result,reviewed_at) VALUES(?,?,?,?,?,?)').run(at,'Hashing','A correct map solution',at,'Explained the invariant','2026-12-10T09:26:00Z');
  const today=focus.history({days:1});assert.equal(today.rows.length,1);assert.equal(today.minutes,25);assert.equal(today.blocks,1);assert.equal(today.rows[0].result,'Explained the invariant');assert.equal(today.rows[0].outcome,'A correct map solution');
  assert.equal(focus.history({days:30}).minutes,55);assert.throws(()=>focus.history({days:10000}),/day, week or month/);
});


test('work, rest and leisure share one timer and breaks never create work reviews',async()=>{
  const {db,d}=fixture();let active=null,starts=[];db.getActiveTimer=()=>active;
  const focus=require('../electron/services/focus-assist.cjs');
  const start=p=>{starts.push(p);active={...p,started_at:new Date().toISOString()};return active;};
  const value={mode:'rest',title:'Walk outside',planned_minutes:5};
  assert.equal((await focus.start(value,start)).ok,true);assert.equal(active.category,'rest');assert.equal(active.checkin_minutes,0);assert.equal(focus.state().intention,null);assert.equal(d.prepare('SELECT COUNT(*) AS n FROM focus_intentions').get().n,0);
  assert.equal((await focus.start({...value,mode:'leisure'},start)).ok,false);assert.equal(starts.length,1);
  active=null;assert.equal((await focus.start({...value,mode:'leisure'},start)).ok,true);assert.equal(active.category,'leisure');assert.equal(focus.state().pending,null);
  assert.throws(()=>focus.validate({...value,mode:'bad'}),/work, a break or leisure/);
  assert.throws(()=>focus.validate({...value,task_id:1}),/Only work blocks/);
});


test('accountability nudges honor hours, rest, observed work, cooldown and global off',()=>{
 const {workspace,db,settings}=fixture();workspace.starterPlan();const a=require('../electron/services/accountability.cjs');const now=new Date('2026-12-10T18:15:00');
 assert.equal(a.due(new Date('2026-12-10T08:00:00')),null);assert.equal(a.due(now,{category:'productive'}),null);assert.equal(a.due(now,{idle:true}),null);assert.equal(a.due(now,{classes:[{start_time:'18:00',end_time:'19:00'}]}),null);
 const item=a.due(now);assert.equal(item.type,'work_prompt');assert.equal(a.delivered(item,now),true);assert.equal(a.delivered(item,now),false);assert.equal(a.due(new Date(now.getTime()+29*60000)),null);assert.ok(a.due(new Date(now.getTime()+31*60000)));
 settings['notifications.enabled']='0';assert.equal(a.due(new Date(now.getTime()+31*60000)),null);settings['notifications.enabled']='1';a.snooze(15,now);assert.equal(a.due(new Date(now.getTime()+5*60000)),null);assert.throws(()=>a.snooze(999),/supported/);
 a.savePreferences({enabled:false});assert.equal(a.due(new Date(now.getTime()+31*60000)),null);
});
test('a check-in sent as a notification is not shown again inside Adret',()=>{
 const {workspace}=fixture();workspace.starterPlan();const a=require('../electron/services/accountability.cjs'),now=new Date('2026-12-10T18:15:00');
 const item=a.due(now);assert.equal(a.delivered(item,now,'card'),true);
 assert.equal(a.state(now).pending,null);
 assert.equal(a.state(now,true).pending.id,item.id);
 a.respond({id:item.id,action:'dismiss'},now);assert.equal(a.state(now,true).pending,null);
});
test('focus checks do not restart timers, suppress duplicates and acknowledge the live intention',()=>{
 const {db,d}=fixture();let timer={started_at:'2026-12-10T18:00:00Z',title:'Study',category:'productive',planned_minutes:45};db.getActiveTimer=()=>timer;const f=require('../electron/services/focus-assist.cjs');f.state();
 d.prepare('INSERT INTO focus_intentions(started_at,title,outcome,checked_at,checkin_minutes) VALUES(?,?,?,?,10)').run(timer.started_at,'Study','One lesson',timer.started_at);
 const a=require('../electron/services/accountability.cjs'),now=new Date('2026-12-10T18:11:00Z');const prompt=a.due(now);assert.equal(prompt.type,'focus_check');a.delivered(prompt,now);assert.equal(a.due(new Date('2026-12-10T18:12:00Z')),null);
 a.respond({id:prompt.id,action:'on_track'},now);assert.equal(f.state().intention.last_checkin,'on_track');assert.equal(timer.title,'Study');assert.equal(a.state(now).pending,null);
 timer=null;assert.equal(a.state(now).pending,null);
});
test('exceptions expire after restart, app allowances are scoped and reasons are auditable',()=>{
 const {settings}=fixture(),now=new Date('2026-12-10T18:00:00');let a=require('../electron/services/accountability.cjs');
 a.grant({kind:'exam',reason:'Revision using lecture recordings',minutes:30,app:'Chrome'},'manual','',now);
 assert.equal(a.allowsApp('chrome.exe',new Date(now.getTime()+1000)),true);assert.equal(a.allowsApp('msedge.exe',new Date(now.getTime()+1000)),false);assert.equal(a.due(new Date(now.getTime()+60000)),null);
 delete require.cache[require.resolve('../electron/services/accountability.cjs')];a=require('../electron/services/accountability.cjs');assert.equal(a.active(new Date(now.getTime()+20*60000)).length,1);assert.equal(a.active(new Date(now.getTime()+31*60000)).length,0);
 assert.equal(a.resume(new Date(now.getTime()+20*60000)).exceptions.length,0);
 assert.throws(()=>a.grant({kind:'exam',minutes:999,reason:'Exam'}),/5–180/);assert.throws(()=>a.savePreferences({enabled:'yes'}),/preference/);
});


test('history supports past dates without blending another day or accepting invalid dates',t=>{
 const {d,db}=fixture();db.getActiveTimer=()=>null;t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T10:00:00')});const f=require('../electron/services/focus-assist.cjs');f.history();
 for(const [day,n]of [['2026-12-08',22],['2026-12-09',11],['2026-12-10',30]])d.prepare('INSERT INTO activity_sessions(date,source,app,category,started_at,ended_at,minutes) VALUES(?,?,?,?,?,?,?)').run(day,'timer','History','productive',day+'T09:00:00Z',day+'T10:00:00Z',n);
 assert.equal(f.history({date:'2026-12-08',days:1}).minutes,22);assert.equal(f.history({date:'2026-12-09',days:7}).minutes,33);for(const date of ['2026-02-30','tomorrow','2026-12-11'])assert.throws(()=>f.history({date}),/valid history date/);
});
test('quick answers use only the question and a local model even when cloud and private contexts are enabled',async t=>{
 const {settings}=fixture();settings['ollama.model']='gpt-oss:120b-cloud';settings['profile.bio']='PRIVATE-PROFILE';settings['test.journalLock']='1';let payload;
 t.mock.method(global,'fetch',async(url,opts)=>({ok:true,json:async()=>{if(url.endsWith('/tags'))return {models:[{name:'qwen3:4b'},{name:'gpt-oss:120b-cloud'}]};payload=JSON.parse(opts.body);return {message:{content:'Use one small step.'}};}}));
 const a=require('../electron/services/assistant.cjs');a.savePreferences({cloud:true,diary:true,notes:true,workspace:true});assert.equal((await a.quickAnswer('What should a clear goal contain?')).ok,true);assert.equal(payload.model,'qwen3:4b');assert.deepEqual(JSON.parse(payload.messages[1].content),{question:'What should a clear goal contain?'});assert.doesNotMatch(JSON.stringify(payload),/PRIVATE-PROFILE/);
});
test('old prompts disappear when work begins, checks are disabled, snoozed or acknowledged from Focus',()=>{
 const {db,workspace,d}=fixture();workspace.starterPlan();let timer=null;db.getActiveTimer=()=>timer;const a=require('../electron/services/accountability.cjs'),f=require('../electron/services/focus-assist.cjs');const now=new Date();
 a.delivered({id:'work-old',type:'work_prompt',message:'Start',data:{}},now);assert.equal(a.state(now).pending?.id,'work-old');timer={started_at:now.toISOString(),title:'Test',category:'productive',planned_minutes:30};assert.equal(a.state(now).pending,null);f.state();d.prepare('INSERT INTO focus_intentions(started_at,title,outcome,checked_at,checkin_minutes) VALUES(?,?,?,?,5)').run(timer.started_at,'Test','One result',timer.started_at);a.delivered({id:'check-old',type:'focus_check',message:'Check',data:{started_at:timer.started_at}},now);assert.equal(a.state(now).pending?.id,'check-old');a.savePreferences({checkins:false});assert.equal(a.state(now).pending,null);a.savePreferences({checkins:true});f.checkIn({started_at:timer.started_at,verdict:'stuck'});assert.equal(a.state(now).pending,null);assert.equal(a.state(now).recent.some(row=>row.type==='focus_response'&&row.data.verdict==='stuck'),true);
});


test('unified reminders suppress both legacy prompt schedulers, including during exceptions',t=>{
 const {workspace,db,settings,d}=fixture();workspace.starterPlan();db.getActiveTimer=()=>null;db.activityTotalsOn=()=>({distraction:120});
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-07T18:00:00')});for(const kind of ['class','deadline','timer','morning','evening','streak','journal'])settings['notifications.kind.'+kind]='0';
 d.prepare('INSERT INTO activity_sessions(date,source,app,category,started_at,ended_at,minutes) VALUES(?,?,?,?,?,?,?)').run('2026-12-07','desktop','Browser','distraction','2026-12-07T17:50:00Z',new Date().toISOString(),10);
 t.mock.method(require('../electron/services/timetable.cjs'),'today',()=>({classes:[]}));const a=require('../electron/services/accountability.cjs');a.initialize();a.grant({kind:'exam',reason:'Reviewing an exam notice',minutes:30});
 delete require.cache[require.resolve('../electron/services/notifier.cjs')];const n=require('../electron/services/notifier.cjs');let shown=[];class Notification{static isSupported(){return true;}constructor(v){this.value=v;}on(){}show(){shown.push(this.value);}}n.attach(Notification);n.setEnabled(true);n.tick();assert.deepEqual(shown,[]);assert.equal(a.due(),null);assert.equal(settings['accountability.lastTimerNudge'],undefined);assert.equal(settings['accountability.lastDistractionWarnLevel'],undefined);
});

test('manual sessions link tasks and areas, split at midnight and reject double counting',t=>{
  const {workspace,db}=fixture();
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T10:00:00')});
  db.getActiveTimer=()=>null;
  const lane=workspace.starterPlan().lanes[0],focus=require('../electron/services/focus-assist.cjs');
  const task=db.createTask({title:'Read notes'});
  const log=(time,extra)=>focus.manual({title:'Session',planned_minutes:10,outcome:'Study',end:'2026-12-10T'+time,...extra});
  log('09:00',{lane_id:lane.id});
  log('09:10',{task_id:task.id});
  log('09:20',{mode:'leisure'});
  log('00:05',{mode:'rest'});
  assert.throws(()=>log('09:15',{mode:'rest'}),/overlaps/);
  assert.throws(()=>log('10:10',{mode:'rest'}),/past/);
  const h=focus.history({days:1});
  assert.deepEqual(h.totals,{productive:1200,rest:300,leisure:600});
  assert.equal(h.rows.find(r=>r.task_id===task.id).seconds,600);
  assert.equal(workspace.daily().rows.find(r=>r.lane.id===lane.id).progress.timer_seconds,600);
  assert.equal(focus.history({days:7}).totals.rest,600);
});
test('short timers retain exact seconds and a stale checkpoint is finalized once', t=>{
  const {d,db,workspace}=fixture();
  const start=new Date('2026-12-10T12:00:00');
  t.mock.timers.enable({apis:['Date'],now:start.getTime()+200000});
  const task=db.createTask({title:'Same name'}),task2=db.createTask({title:'Same name'});
  const focus=require('../electron/services/focus-assist.cjs');
  const timer={started_at:start.toISOString(),kind:'task',category:'productive',title:task.title,task_id:task.id,planned_minutes:25};
  d.prepare("INSERT INTO activity_sessions(date,source,app,category,started_at,minutes,note) VALUES(?,'timer',?,'productive',?,1,'(in-progress)')").run(workspace.day(),task.title,timer.started_at);
  d.prepare("INSERT INTO live_timer(id,title,started_at,planned_minutes) VALUES(1,?,?,25)").run(task.title,timer.started_at);
  assert.equal(focus.history({days:1}).rows.length,0);
  const end=start.getTime()+14300;
  focus.finish(timer,'stopped',end);
  focus.finish(timer,'stopped',end);
  d.exec('DELETE FROM live_timer');
  const history=focus.history({days:1,withTasks:true});
  assert.equal(history.rows.length,1);assert.equal(history.totals.productive,14);
  assert.equal(history.taskSeconds[task.id],14);assert.equal(history.taskSeconds[task2.id],undefined);
  assert.equal(d.prepare('SELECT note FROM activity_sessions').get().note,'(stopped)');
  assert.equal(history.rows[0].planned_seconds,1500);assert.equal(history.rows[0].reason,'stopped');
  d.exec('DELETE FROM activity_sessions');assert.equal(d.prepare('SELECT count(*) n FROM timer_segments').get().n,0);
});
test('extended timers cap at their deadline after sleep and split across local midnight',t=>{
  const {db,d}=fixture();
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T11:00:00')});
  const focus=require('../electron/services/focus-assist.cjs');
  const at=new Date('2026-12-09T23:57:12').toISOString();
  const timer={started_at:at,kind:'task',title:'Test',category:'productive',planned_minutes:5,extended_minutes:5};
  const saved=focus.finish(timer,'completed');
  assert.equal(saved.seconds,600);assert.equal(Date.parse(saved.ended_at),Date.parse(at)+600000);
  d.prepare('INSERT INTO focus_intentions(started_at,title,outcome,checked_at,result) VALUES(?,?,?,?,?)').run(at,'Test','Goal',at,'Result');
  const today=focus.history({days:1});
  assert.equal(today.totals.productive,432);assert.equal(today.rows[0].result,'Result');
  assert.equal(focus.history({days:1,date:'2026-12-09'}).totals.productive,168);
  assert.equal(focus.history({days:7}).blocks,1);assert.equal(focus.history({days:7}).totals.productive,600);
});
test('category totals exclude passive activity and remain correct beyond 200 sessions',t=>{
  const {d}=fixture();
  const at=new Date('2026-12-10T09:00:00');
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T22:00:00')});
  const focus=require('../electron/services/focus-assist.cjs');
  for(let i=0;i<210;i++){
    const category=['productive','rest','leisure'][i%3],start=at.getTime()+i*60000;
    focus.finish({started_at:new Date(start).toISOString(),title:'Reading',kind:category,category,planned_minutes:5},'stopped',start+(10+i%3)*1000);
  }
  d.prepare("INSERT INTO activity_sessions(date,source,app,category,minutes) VALUES('2026-12-10','desktop','Reading','productive',90)").run();
  const log=focus.history({days:1});
  assert.deepEqual(log.totals,{productive:700,rest:770,leisure:840});assert.equal(log.blocks,70);
});
test('area timers add to manual effort without changing an explicit result or duplicating edits',async t=>{
  const {workspace,db}=fixture();
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T10:00:00')});
  const lane=workspace.starterPlan().lanes[0],focus=require('../electron/services/focus-assist.cjs');
  let live=null;db.getActiveTimer=()=>live;
  const at=new Date('2026-12-10T09:00:00').toISOString();
  const input={title:'plan',lane_id:lane.id,planned_minutes:25,outcome:'Practice'};
  assert.throws(()=>focus.validate({...input,lane_id:99999}),/active plan/);
  assert.throws(()=>focus.validate({...input,mode:'leisure'}),/task or plan/);
  await focus.start(input,async value=>live={...value,started_at:at});
  focus.finish(live,'completed');live=null;
  const getRow=()=>workspace.daily().rows.find(r=>r.lane.id===lane.id).progress;
  assert.equal(getRow().timer_seconds,1500);assert.equal(getRow().status,'in_progress');
  workspace.saveProgress({...getRow(),minutes:15,status:'done'});
  workspace.saveProgress({...getRow(),note:'Updated'});
  assert.equal(getRow().minutes,15);assert.equal(getRow().timer_seconds,1500);assert.equal(getRow().status,'done');
  assert.equal(focus.history({days:1}).totals.productive,1500);
});
test('a review can explicitly complete its task exactly once and dismissal does not reopen an older review',t=>{
  const {d,db}=fixture();const task=db.createTask({title:'Experiment'});
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T15:30:00')});
  let toggles=0;
  db.getActiveTimer=()=>null;
  db.toggleTask=id=>{toggles++;d.prepare('UPDATE tasks SET completed=1,completed_at=? WHERE id=?').run(new Date().toISOString(),id);};
  const focus=require('../electron/services/focus-assist.cjs');focus.state();
  for(let i=0;i<2;i++){
    const at=new Date(Date.now()-(2-i)*3600000).toISOString();
    d.prepare('INSERT INTO focus_intentions(started_at,task_id,title,outcome,checked_at) VALUES(?,?,?,?,?)').run(at,task.id,task.title,'One result',at);
  }
  const started_at=focus.state().pending.started_at;
  focus.review({started_at,complete:true,result:'Finished'});
  focus.review({started_at,complete:true,result:'Should not change'});
  assert.equal(toggles,1);assert.equal(focus.state().pending,null);
  assert.equal(focus.history({days:1}).completed[0].id,task.id);
  assert.equal(d.prepare('SELECT result FROM focus_intentions WHERE started_at=?').get(started_at).result,'Finished');
});

test('practice schedules the latest result and undo restores the prior review date',t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T12:00:00')});
  fixture();
  const attempts=require('../electron/services/practice.cjs');
  const input={slug:'two-sum',note:'Check duplicate values'};
  for (const [verdict,date] of [['retry','2026-12-11'],['hint','2026-12-13'],['solved','2026-12-17']]){
    const state=attempts.record({...input,verdict});
    assert.equal(state.latest.length,1);
    assert.equal(state.latest[0].review_on,date);
  }
  const again=attempts.record({...input,verdict:'solved'});
  assert.equal(again.today.solved,1);
  assert.equal(again.today.attempts,4);
  attempts.remove(again.recent[0].id);
  const reverted=attempts.remove(again.recent[1].id);
  assert.equal(reverted.latest[0].review_on,'2026-12-13');
  assert.equal(reverted.latest[0].note,input.note);
  assert.equal(reverted.today.solved,0);
  assert.throws(()=>attempts.record({...input,verdict:'constructor'}),/result/);
  assert.throws(()=>attempts.record({...input,verdict:'retry',slug:'invalid slug'}),/problem/);
  assert.equal(attempts.list().recent.length,2);
});

test('practice recommendations prioritize due reviews and count distinct accepted submissions only',async()=>{
  const {rankProblems,solvedCount}=await import('../src/lib/practice.mjs');
  const today='2026-12-10';
  const submissions=['AC','Accepted','Wrong Answer',''].map((verdict,i)=>({
    platform:'leetcode',title:i<=1?'Two Sum':'Palindrome',verdict,submitted_at:'2026-12-10T12:00:00Z'
  }));
  assert.equal(solvedCount(submissions,today,d=>d.toISOString().slice(0,10)),1);
  const bank=['two-sum','pending','palindrome','due'].map(slug=>({slug,topic:'Arrays',difficulty:'easy'}));
  const latest=[{slug:'pending',review_on:'2026-12-11'},{slug:'due',review_on:today}];
  const ranked=rankProblems(bank,{tracks:['Arrays'],difficulty:'easy',submissions,today,latest});
  assert.deepEqual(ranked.map(r=>r.slug),['due','palindrome','two-sum','pending']);
});

test('contact follow-ups link once, keep notes private and only complete the linked task',()=>{
  const {workspace,d,db}=fixture();
  const profile_id=Number(d.prepare("INSERT INTO people(name,source,tags) VALUES('Peer','manual','[]')").run().lastInsertRowid);
  const unrelated=db.createTask({title:'Another task'});
  const create=db.createTask;
  db.updateTask=(id,{deadline})=>d.prepare('UPDATE tasks SET deadline=? WHERE id=?').run(deadline,id);
  db.createTask=input=>{const task=create(input);db.updateTask(task.id,input);return task;};
  db.toggleTask=id=>d.prepare('UPDATE tasks SET completed=1 WHERE id=?').run(id);
  const input={profile_id,name:'Peer',context:'Private meeting notes',next_step:'Private discussion',follow_up:'2026-12-11',plan:true};
  const first=workspace.savePerson(input).people[0];
  assert.ok(first.open_task);
  assert.doesNotMatch(JSON.stringify(db.listTasks()),/Private/);
  assert.throws(()=>workspace.savePerson(input),/already has/);
  assert.equal(workspace.list().people.length,1);
  const moved=workspace.savePerson({...first,follow_up:'2026-12-18',plan:true}).people[0];
  assert.equal(moved.open_task,first.open_task);
  assert.equal(db.listTasks().length,2);
  assert.equal(db.listTasks().find(x=>x.id===moved.open_task).deadline,new Date('2026-12-18T18:00:00').toISOString());
  const done=workspace.savePerson({...moved,follow_up:'',connected:true,last_contact:'2026-12-17'}).people[0];
  assert.equal(done.open_task,null);
  assert.deepEqual(db.listTasks().map(t=>t.id),[unrelated.id]);
});

test('assistant receives saved session totals only with workspace context and never sends timer notes',async t=>{
  const {workspace}=fixture();
  workspace.list();
  const log=require('../electron/services/session-log.cjs');
  const start=new Date('2026-12-10T09:00:00');
  log.record({title:'Sensitive session title',description:'Sensitive reflection',category:'leisure',started_at:start.toISOString(),planned_minutes:10},'finished',start.getTime()+5*60000);
  const assistant=require('../electron/services/assistant.cjs');
  let evidence;assistantModel(t,value=>{evidence=value;});
  for(const enabled of [true,false]){
    const response=await assistant.chat({message:'Overview',date:'2026-12-10',workspace:enabled},{owner:1});
    assert.equal(response.ok,true);
    assert.doesNotMatch(JSON.stringify(evidence),/Sensitive/);
    assert.equal(/Now: /.test(evidence.text),true);if(!enabled)assert.doesNotMatch(evidence.text,/Tasks|Last 7 days/);
  }
});

test('work history resumes in a new process, respects permission changes and supports deletion', async t=>{
  fixture();let sent;assistantModel(t,(_e,_o,payload)=>{sent=payload.messages;});
  const file=require.resolve('../electron/services/assistant.cjs');
  const first=require(file);
  const r=await first.chat({message:'Plan sorting practice',workspace:true},{owner:1});
  assert.equal(r.saved,true);assert.equal(first.history().chats[0].title,'Plan sorting practice');
  delete require.cache[file];
  const next=require(file);
  const restored=next.restore(r.threadId,3);
  assert.equal(restored.messages.length,2);
  const result=await next.chat({...restored.options,threadId:restored.id,message:'What was first?'},{owner:3});
  assert.equal(result.saved,true);assert.equal(sent[1].content,'Plan sorting practice');
  assert.equal(next.history().chats.length,1);
  next.savePreferences({workspace:false,history:false});
  assert.throws(()=>next.restore(r.threadId,3),/workspace|plan/i);
  assert.equal((await next.chat({message:'Do not keep'},{owner:3})).saved,false);
  assert.equal(next.history().chats.length,1);
  assert.deepEqual(next.forget(r.threadId,3),{enabled:false,chats:[]});
  assert.throws(()=>next.restore(r.threadId,3),/removed/);
  next.savePreferences({history:true});
  assert.equal((await next.chat({message:'Another chat'},{owner:3})).saved,true);
  assert.equal(next.forget('all',3).chats.length,0);
});

test('automatic local chat streams only public response text and keeps the selected model warm',async t=>{
  const {reflection}=fixture();
  const model='qwen3:4b-instruct-2507-q4_K_M',parts=[];
  let input;
  t.mock.method(global,'fetch',async (url,options)=>{
    if(url.endsWith('/tags'))return Response.json({models:['embed','gpt-oss:120b-cloud','llama3',model].map(name=>({name}))});
    input=JSON.parse(options.body);
    return new Response([{message:{thinking:'hidden',content:'Start'}},{message:{content:' small.'},done:true}].map(c=>JSON.stringify(c)).join('\n'));
  });
  assert.deepEqual(await reflection.models(),{names:['llama3',model],recommended:model});
  const reply=await reflection.request({system:'Help',evidence:{question:'Plan'},fast:true,onToken:t=>parts.push(t)});
  assert.equal(reply.content,'Start small.');assert.deepEqual(parts,['Start','Start small.']);
  assert.equal(input.model,model);assert.equal(input.think,false);assert.equal(input.keep_alive,'20m');assert.equal(input.options.num_ctx,8192,'same size as notes and study, or the model reloads');
});

test('a reply that repeats the data is turned into words, greetings need no model and phone questions stay short',async t=>{
  const {plain,isData,smallTalk}=require('../electron/services/plain-reply.cjs');
  assert.equal(plain('Start with the compiler assignment, due Wednesday. Nothing saved mentions that.','what next'),'Start with the compiler assignment, due Wednesday.');
  assert.equal(plain('Nothing saved mentions that.','when is the exam'),'Nothing saved mentions that.');
  assert.equal(plain('{"next_step":"Set the practice rule and test it","area":"DSA and contests","target_minutes":45}'),'**DSA and contests**: Set the practice rule and test it.');
  assert.equal(plain('```json\n{"response":"Start with graphs."}\n```'),'Start with graphs.');
  assert.equal(plain('{"answer":"Read chapter two and then'),'Read chapter two and then');
  assert.equal(plain('[{"title":"Lab report","due":"Friday"},{"title":"Quiz"}]'),'- Lab report, due Friday.\n- Quiz.');
  assert.doesNotMatch(plain('{"a":{'),/[{}"]/);
  assert.equal(plain('{"a":1}','give me json'),'{"a":1}');assert.equal(plain('Use {braces} here.'),'Use {braces} here.');assert.equal(isData('[link](x)'),false);
  assert.equal(smallTalk('hello world program in C'),null);assert.equal(smallTalk('thanks!'),'Any time.');
  const {db,d}=fixture();db.getActiveTimer=()=>null;
  d.prepare("INSERT INTO tasks(title,completed,created_at,updated_at) VALUES('Lab report',0,?,?)").run(new Date().toISOString(),new Date().toISOString());
  const assistant=require('../electron/services/assistant.cjs');assistant.savePreferences({workspace:true});
  const sent=[];let reply='{"next_step":"Read chapter two","area":"Track"}';
  t.mock.method(global,'fetch',async(url,o)=>{
    if(url.endsWith('/tags'))return Response.json({models:[{name:'qwen3:4b'}]});
    sent.push(JSON.parse(o.body));return Response.json({message:{content:reply}});
  });
  const access={owner:'phone:1',canReadDiary:()=>false,quick:true},input={mode:'work',provider:'local',workspace:true};
  const hi=await assistant.chat({...input,message:'hello'},access);
  assert.equal(hi.ok,true);assert.equal(sent.length,0);assert.match(hi.content,/^Hi\. Next up:\n\n\*\*Lab report/);
  const next=await assistant.chat({...input,message:'explain two pointers',threadId:hi.threadId},access);
  assert.equal(next.content,'**Track**: Read chapter two.');
  const [system,...turns]=sent[0].messages;
  assert.ok(system.content.length<3500);assert.match(system.content,/- Lab report, no date/);assert.doesNotMatch(system.content,/next_step|target_minutes/);
  assert.deepEqual(turns.map(m=>m.role),['user','assistant','user']);assert.equal(turns.at(-1).content,'explain two pointers');
  assert.equal(sent[0].options.num_ctx,8192);assert.equal(sent[0].options.num_predict,260);
});

test('profile breakdown counts distinct solves, groups topics and prioritizes retries near the personal rating',async t=>{
  fixture();
  const cp=require('../electron/services/cp.cjs');
  const {profileAnalysis}=await import('../src/lib/practice.mjs');
  t.mock.method(global,'fetch', async url=>{
    const result=url.includes('user.info')?[{rating:471,maxRating:471,rank:'newbie'}]:
      url.includes('user.rating')?[{contestName:'Round',rank:50,newRating:471,oldRating:390,ratingUpdateTimeSeconds:1791000000}]:
      [['A','OK',800],['A','WRONG_ANSWER',800],['B','WRONG_ANSWER',1200],['C','WRONG_ANSWER',900]].map(([index,verdict,rating],i)=>({
        creationTimeSeconds:1791000000+i,verdict,problem:{index,rating,name:'Problem '+index,contestId:1,tags:['dp']}
      }));
    return Response.json({status:'OK',result});
  });
  const cf=await cp.fetchCodeforces('demo',true);
  assert.equal(cf.totalSolved,1);assert.equal(cf.complete,true);assert.equal(cf.contestsLog[0].previous,390);
  const stats=profileAnalysis(cf);
  assert.deepEqual(stats.bands,[[800,1]]);assert.equal(stats.tags[0].total,3);
  assert.equal(stats.cfTarget,800);assert.equal(stats.retry.title,'Problem C');
});
test('LeetCode public contest history is separate from recent submissions and preserves the last good profile offline',async t=>{
  const {settings}=fixture();settings['cp.leetcode']='demo';
  const cp=require('../electron/services/cp.cjs');
  let offline=false;
  t.mock.method(global,'fetch',async(url,options)=>{
    if(offline)return new Response('',{status:403});
    const data=JSON.parse(options.body).query.includes('userContestRankingHistory')?
      {userContestRankingHistory:[{attended:true,rating:1600.1,ranking:50,problemsSolved:2,totalProblems:4,contest:{title:'Round',startTime:1791000000}}]}:
      {matchedUser:{submitStats:{acSubmissionNum:[{difficulty:'All',count:105}]}},userContestRanking:{rating:1600,topPercentage:10},
        recentAcSubmissionList:[{title:'Sample',titleSlug:'sample',timestamp:'1791000000'}]};
    return Response.json({data});
  });
  const lc=(await cp.fetchSelf()).results.leetcode;
  assert.equal(lc.contestsLog[0].solved,2);assert.equal(lc.submissions.length,1);assert.equal(lc.totalSolved,105);
  offline=true;
  const saved=(await cp.fetchSelf()).results.leetcode;
  assert.equal(saved.rating,1600);assert.ok(saved.refreshError);
  settings['cp.leetcode']='another';
  assert.equal((await cp.fetchSelf()).results.leetcode.rating,undefined);
});

test('note image previews require a reference inside the configured vault',async t=>{
  const {settings}=fixture();
  const vault=require('../electron/services/notes-vault.cjs');
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'adret-vault-test-'));
  settings['notes.vaultPath']=root;
  const files=['photo.png','other.png','draft.md'];
  t.after(()=>{for(const f of files)fs.unlinkSync(path.join(root,f));fs.rmdirSync(root);});
  for(const f of files)fs.writeFileSync(path.join(root,f),f==='draft.md'?'![[photo.png|320]]':'pixel');
  assert.match(await vault.previewImage('draft','photo.png'),/^data:image\/png;base64,/);
  assert.equal(await vault.previewImage('draft','other.png'),null);
  assert.equal(await vault.previewImage('../draft','photo.png'),null);
  assert.equal(await vault.previewImage('draft','../photo.png'),null);
});

test('same Brave window separates topics and backdates idle without creating active time across sleep',()=>{
  const {settings}=fixture();settings['activity.tracking']='1';
  const activity=require('../electron/services/attention.cjs');
  const start=+new Date('2026-12-10T11:00:00');
  const page={exe:'Brave.exe',title:'Problems – LeetCode',category:'productive'};
  const video={exe:'Brave.exe',title:'YouTube',category:'distraction'};
  const at=(at,fg,idle=0)=>activity.sample(fg,start+at*1000,idle,60,null);
  at(0,page);at(30,page);at(60,video);at(90,video);at(120,video,30);at(150,video,60);
  at(3600,page);
  const data=activity.breakdown(1,'2026-12-10');
  assert.equal(data.items.length,1);
  const brave=data.items[0];
  assert.equal(brave.app,'brave');assert.equal(brave.active,90000);assert.equal(brave.idle,60000);
  assert.equal(brave.topics.find(r=>r.name==='YouTube').idle,60000);
  assert.equal(brave.topics.find(r=>r.name==='LeetCode').active,60000);
  assert.equal(activity.topic({...page,title:'Password – LeetCode'}),'Window title hidden');
  assert.doesNotMatch(JSON.stringify(data),/Problems/);
});
test('break and drift alerts respect exceptions, timer type, snooze, rest, idle and repeat limits',()=>{
  const {db,settings}=fixture();
  Object.assign(settings,{'activity.tracking':'1','activity.nudgeAfterMin':'10','activity.distractionNudgeMin':'2'});
  const a=require('../electron/services/attention.cjs'),c=require('../electron/services/accountability.cjs');
  let live=null;db.getActiveTimer=()=>live;
  const now=new Date('2026-12-10T15:00:00');
  const fg={exe:'brave',title:'YouTube',category:'distraction'};
  c.initialize();
  for(let i=0;i<=20;i++)a.sample({...fg,title:'Parser',category:'productive',exe:i<10?'brave':'code'},+now-(20-i)*30000,0,60,null);
  const rest=c.due(now);assert.equal(rest.type,'rest_prompt');
  live={category:'leisure'};assert.equal(c.due(now),null);
  live={category:'rest'};assert.equal(c.due(now),null);
  live=null;assert.equal(c.due(now,{idle:true}),null);
  assert.equal(c.delivered(rest,now),true);assert.equal(c.due(now),null);
  assert.equal(c.state(now).pending.type,'rest_prompt');
  c.respond({id:rest.id,action:'dismiss'},now);
  assert.equal(c.state(now).pending,null);
  a.configure({rest:false});
  const later=new Date(+now+20*60000);
  live={started_at:new Date(+later-150000).toISOString(),category:'productive',planned_minutes:30};
  for(let i=0;i<=5;i++)a.sample(fg,+later-(5-i)*30000,0,60,live);
  assert.equal(c.due(later).type,'drift_prompt');
  c.snooze(15,later);assert.equal(c.due(later),null);
  c.resume();c.grant({kind:'exam',reason:'Midterm week',minutes:30},'manual','',later);
  assert.equal(c.due(later),null);
});
test('app-specific local checks require opt-in and a foreground productive timer with no private title',()=>{
  const {settings}=fixture();settings['activity.tracking']='1';
  const a=require('../electron/services/attention.cjs');
  const win={exe:'brave',title:'LeetCode',hwnd:'101'},live={started_at:new Date(Date.now()-90000).toISOString(),category:'productive'};
  assert.ok(!a.eligible(win,live,0));
  assert.throws(()=>a.configure({screen:true}),/select an app/);
  a.configure({apps:['Brave.exe'],screen:true});
  assert.ok(a.eligible(win,live,0));
  for(const change of [{exe:'other'},{title:'Private window'},{title:'Journal – Adret'},{title:'Password'}])
    assert.ok(!a.eligible({...win,...change},live,0));
  assert.ok(!a.eligible(win,live,60));assert.ok(!a.eligible(win,{...live,category:'leisure'},0));
  a.configure({apps:[]});assert.equal(a.options().screen,false);
});
test('verified plan targets mark only once and solved practice matches exactly one linked Planner task',async t=>{
  const {workspace,db}=fixture();
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T10:00:00')});
  const lane=workspace.starterPlan().lanes[0],focus=require('../electron/services/focus-assist.cjs');
  workspace.saveLane({...lane,target_minutes:25});
  const a=require('../electron/services/attention.cjs');
  let live=null;db.getActiveTimer=()=>live;
  await focus.start({title:'Area',lane_id:lane.id,planned_minutes:25,outcome:'Study'},async v=>live={...v,started_at:new Date('2026-12-10T09:00:00').toISOString()});
  focus.finish(live,'completed');live=null;
  assert.equal(workspace.daily().rows.find(r=>r.lane.id===lane.id).progress.status,'done');
  assert.equal(a.markArea(lane.id,workspace.day()),false);
  const tasks=[{id:10,tags:['practice','leetcode'],links:['https://leetcode.com/problems/two-sum/']},{id:20,tags:[],links:['https://leetcode.com/problems/two-sum/']}];
  db.listTasks=()=>tasks;db.toggleTask=id=>{tasks.find(t=>t.id===id).completed=true;};
  const practice=require('../electron/services/practice.cjs');
  assert.equal(practice.record({slug:'two-sum',verdict:'hint'}).completedTask,false);
  assert.equal(practice.record({slug:'two-sum',verdict:'solved'}).completedTask,true);
  assert.ok(tasks[0].completed);assert.ok(!tasks[1].completed);
  assert.equal(a.markPractice('two-sum'),false);
  a.configure({auto:false});tasks[0].completed=false;
  assert.equal(a.markPractice('two-sum'),false);
});
test('activity context requires local work, opted-in summaries and workspace access',async t=>{
  const {settings}=fixture();settings['activity.tracking']='1';
  const a=require('../electron/services/attention.cjs'),assistant=require('../electron/services/assistant.cjs');
  const fg={exe:'brave',title:'My private question - LeetCode',category:'productive'};
  const now=+new Date(new Date().setHours(11,30,0,0));
  a.sample(fg,now-60000,0,60,null);a.sample(fg,now,0,60,null);
  assistant.savePreferences({cloud:true});
  const sent=[];assistantModel(t,e=>sent.push(e));
  await assistant.chat({message:'next?',workspace:true},{owner:1});
  a.configure({share:true});
  await assistant.chat({message:'next?',workspace:true},{owner:1});
  await assistant.chat({message:'next?',workspace:true,provider:'cloud'},{owner:1});
  await assistant.chat({message:'next?',workspace:false},{owner:1});
  assert.equal(sent.length,4);assert.doesNotMatch(sent[0].text,/Apps today|work apps on this PC/);
  assert.match(sent[1].text,/Apps today on this PC: .*1 min \(LeetCode\)/);
  assert.doesNotMatch(JSON.stringify(sent),/My private question/);
  assert.equal(sent[2].local_activity,undefined);assert.doesNotMatch(sent[3].text,/Apps today/);
});

test('screen check selects the matching window, stores a label only and skips a stale answer',async t=>{
  const {db,settings,reflection}=fixture();
  const activity=require('../electron/services/attention.cjs');
  const electron=require.resolve('electron'),probe=require.resolve('../electron/services/foregroundProbe.cjs');
  const before=[require.cache[electron],require.cache[probe]];
  t.after(()=>[electron,probe].forEach((key,i)=>{if(before[i])require.cache[key]=before[i];else delete require.cache[key];}));
  const now=Date.now(),fg={exe:'Brave',title:'LeetCode - secret phrase',hwnd:'15',category:'productive'};
  const live={started_at:new Date(now-100000).toISOString(),title:'Solve one problem',category:'productive',planned_minutes:25};
  db.getActiveTimer=()=>live;settings['activity.tracking']='1';
  let current=fg,calls=0;
  require.cache[probe]={loaded:true,exports:{get:()=>current}};
  require.cache[electron]={loaded:true,exports:{powerMonitor:{getSystemIdleTime:()=>0},desktopCapturer:{getSources:async()=>[
    {id:'window:16:0',name:fg.title,thumbnail:{isEmpty:()=>false,toJPEG:()=>Buffer.from('wrong frame')}},
    {id:'window:15:0',name:fg.title,thumbnail:{isEmpty:()=>false,toJPEG:()=>Buffer.from('chosen frame')}}
  ]}}};
  t.mock.method(reflection,'request',async args=>{
    calls++;
    assert.equal(args.provider,'local');assert.equal(Buffer.from(args.images[0],'base64').toString(),'chosen frame');
    if(calls===2)current={...fg,title:'Other'};
    return {ok:true,content:JSON.stringify({status:calls===1?'on_track':'off_track',text:'Do not store'})};
  });
  activity.configure({apps:['brave'],screen:true});
  activity.sample(fg,now-30000,0,60,live);activity.sample(fg,now,0,60,live);
  await activity.checkWindow(fg,live,0,now);
  assert.equal(calls,1);
  const rows=activity.spans(now-30000,now);
  assert.equal(rows[0].assessment,'on_track');assert.doesNotMatch(JSON.stringify(rows),/secret phrase|Do not store|chosen frame/);
  await activity.checkWindow(fg,live,0,now+10000);assert.equal(calls,1);
  activity.sample(fg,now+300000,0,60,live);activity.sample(fg,now+330000,0,60,live);
  await activity.checkWindow(fg,live,0,now+330000);
  assert.equal(calls,2);assert.equal(activity.spans(now+300000,now+330000)[0].assessment,'');
});

test('a saved work chat can continue after the in-memory timeout without changing permissions',async t=>{
  fixture();assistantModel(t);const assistant=require('../electron/services/assistant.cjs');
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const first=await assistant.chat({message:'Sort a list'},{owner:7});
  t.mock.timers.tick(31*60000);
  const reply=await assistant.chat({threadId:first.threadId,resumeSaved:true,message:'How do I test it?'},{owner:7});
  assert.equal(reply.ok,true);
  assert.equal(assistant.restore(first.threadId,7).messages.length,4);
});

test('Wrapped calendar ranges are local, Monday based, leap aware and never extend into the future',()=>{
  fixture();const {bounds}=require('../electron/services/wrapped.cjs');
  const now=new Date(2026,11,12,12);
  assert.deepEqual(bounds('week','2026-12-12',now),{period:'week',from:'2026-12-07',to:'2026-12-12',prev:'2026-12-06',next:null});
  assert.deepEqual(bounds('month','2024-02-09',now),{period:'month',from:'2024-02-01',to:'2024-02-29',prev:'2024-01-31',next:'2024-03-01'});
  assert.equal(bounds('week','2026-01-01',now).from,'2025-12-29');
  assert.throws(()=>bounds('week','2026-02-31',now));
  assert.throws(()=>bounds('day','2026-12-13',now));
  assert.throws(()=>bounds('year','2026-01-01',now));
});
test('Wrapped splits a live timer at midnight and agrees with the finished session, counts actual completions',()=>{
  const {db,d,workspace}=fixture();workspace.list();
  const {snapshot}=require('../electron/services/wrapped.cjs');
  const log=require('../electron/services/session-log.cjs');
  const now=new Date(2026,11,12,0,4,10);
  const timer={category:'leisure',started_at:new Date(2026,11,11,23,53).toISOString(),planned_minutes:10,extended_minutes:1};
  db.getActiveTimer=()=>timer;
  assert.equal(snapshot({period:'day'},now).totals.leisure,240);
  assert.equal(snapshot({period:'week'},now).totals.leisure,660);
  assert.equal(snapshot({date:'2026-12-11'},now).totals.leisure,420);
  log.record(timer,'expired',+now);
  db.getActiveTimer=()=>null;
  const t=db.createTask({title:'Done yesterday'});
  d.prepare('UPDATE tasks SET completed=1,completed_at=? WHERE id=?').run(new Date(2026,11,11,23,58).toISOString(),t.id);
  const month=snapshot({period:'month'},now);
  assert.equal(month.totals.leisure,660);
  // A running month is compared with the same days of the month before.
  assert.deepEqual([month.before.from,month.before.to,month.before.seconds],['2026-11-01','2026-11-12',0]);
  assert.equal(month.tasks,1);
  assert.equal(month.days.length,12);
  assert.equal(month.days[10].tasks,1);
  assert.equal(snapshot({},now).tasks,0);
  assert.equal(month.live,null);
});
test('Wrapped keeps first input, tray, PC power and confirmed check-ins separate and hides app details from cloud context',()=>{
  const {workspace}=fixture();
  const routine=require('../electron/services/routine.cjs');
  const {snapshot,context}=require('../electron/services/wrapped.cjs');
  const date=workspace.day();
  routine.logEvent('wake_done',{date,automatic:true,title:'private window'});
  routine.markDayStartedFromActivity({date,idleSeconds:0});
  routine.markDayStartedFromActivity({date,idleSeconds:0});
  for(const kind of ['app_open','window_hidden_to_tray','desktop_resume','desktop_suspend','app_open','app_close'])routine.logEvent(kind,{date,secret:'private text'});
  const seen=snapshot({date});
  assert.equal(seen.routine.wake.length,0);
  assert.equal(seen.routine.firstInput.length,1);
  assert.equal(seen.routine.closed.length,1);
  assert.equal(seen.routine.hidden.length,1);
  assert.equal(seen.routine.opened.length,2);
  assert.equal(seen.routine.resumed.length,1);
  assert.equal(seen.routine.suspended.length,1);
  for(const kind of ['sleep_done','wake_done','wake_done'])routine.logEvent(kind,{date});
  const marked=snapshot({date,period:'week'});
  assert.equal(marked.routine.wake.length,1);assert.equal(marked.routine.windDown.length,1);
  assert.equal(context(marked).app_closes,undefined);assert.equal(context(marked,true).app_closes,1);
  assert(!JSON.stringify(marked).includes('private'));
});
test('Wake and wind-down reminders respect active timers, opt-in times, confirmations and once-per-day delivery',t=>{
  t.mock.timers.enable({apis:['Date'],now:+new Date(2026,11,12,7,15)});
  const {db}=fixture();const routine=require('../electron/services/routine.cjs');
  assert.equal(routine.nextNudge(),null);
  assert.throws(()=>routine.desktopTimes({wake:'26:00'}));
  routine.desktopTimes({morning:true,evening:true,wake:'07:10',sleep:'21:00'});
  db.getActiveTimer=()=>({category:'rest'});
  assert.equal(routine.nextNudge(),null);
  db.getActiveTimer=()=>null;
  routine.markDayStartedFromActivity({idleSeconds:0});
  assert.equal(routine.nextNudge().key,'wake');assert.equal(routine.nextNudge(),null);
  t.mock.timers.setTime(+new Date(2026,11,12,21,5));
  assert.equal(routine.nextNudge().key,'sleep');assert.equal(routine.nextNudge(),null);
  t.mock.timers.setTime(+new Date(2026,11,13,7,30));
  routine.logEvent('wake_done',{source:'wrapped'});assert.equal(routine.nextNudge(),null);
});
test('Projects create one Planner task per step, even after completion, and allow changing steps',()=>{
  const {workspace,d}=fixture();
  const lane=workspace.saveLane({title:'Demo',kind:'project',status:'active',next_step:'Implement retry'}).lanes[0];
  const first=workspace.nextTask(lane.id).linkedTasks[0];
  assert.equal(workspace.nextTask(lane.id).tasks.length,1);
  d.prepare('UPDATE tasks SET completed=1 WHERE id=?').run(first.id);
  assert.equal(workspace.nextTask(lane.id).linkedTasks[0].completed,1);
  workspace.saveLane({id:lane.id,next_step:'Write a test'});
  assert.equal(workspace.nextTask(lane.id).linkedTasks[0].title,'Write a test');
  workspace.saveLane({id:lane.id,status:'parked'});
  assert.throws(()=>workspace.nextTask(lane.id),/active/);
  assert.equal(d.prepare('SELECT count(*) n FROM tasks').get().n,2);
});

test('Wrapped uses distinct solved problems, sampled time and the current personal focus goal',()=>{
  const {workspace,d,settings}=fixture();
  const wrap=require('../electron/services/wrapped.cjs');
  const practice=require('../electron/services/practice.cjs');
  const attention=require('../electron/services/attention.cjs');
  practice.record({slug:'two-sum',verdict:'solved'});
  practice.record({slug:'two-sum',verdict:'solved'});
  practice.record({slug:'binary-search',verdict:'hint'});
  settings['home.focusGoal']='90';settings['activity.tracking']='1';
  attention.breakdown(1,workspace.day());
  const at=+new Date(workspace.day()+'T00:02:00');
  d.prepare("INSERT INTO attention_samples VALUES (?,?,'Brave','private topic','neutral','',?,'')").run(at,at+30000,at+20000);
  const today=wrap.snapshot({period:'day'});
  assert.equal(today.solved,1);assert.equal(today.attempts,3);
  assert.deepEqual(today.apps,[{name:'Brave',active:20,idle:10}]);
  assert.equal(today.goalMinutes,90);
  assert(!JSON.stringify(wrap.context(today)).includes('Brave'));
  assert(!JSON.stringify(wrap.context(today,true)).includes('private topic'));
});
test('Vault images resolve unique nested basenames and reject ambiguous names',async t=>{
  const {settings}=fixture();
  const vault=require('../electron/services/notes-vault.cjs');
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'adret-vault-links-'));
  settings['notes.vaultPath']=root;
  fs.writeFileSync(path.join(root,'topic.md'),'![[Pasted file.png]]');
  t.after(()=>{
    for(const folder of ['one','two']){
      const dir=path.join(root,folder);if(!fs.existsSync(dir))continue;
      fs.unlinkSync(path.join(dir,'Pasted file.png'));fs.rmdirSync(dir);
    }
    fs.unlinkSync(path.join(root,'topic.md'));fs.rmdirSync(root);
  });
  for(const folder of ['one','two']){
    fs.mkdirSync(path.join(root,folder));fs.writeFileSync(path.join(root,folder,'Pasted file.png'),'img');
    const uri=await vault.previewImage('topic','Pasted file.png');
    if(folder==='one')assert.match(uri,/^data:image/);else assert.equal(uri,null);
  }
});

test('a linked focus block appears once in Wrapped and credits the project without finishing it',async()=>{
  const {workspace,db}=fixture();
  const lane=workspace.saveLane({title:'Lab review',kind:'project',status:'active',next_step:'Check samples'}).lanes[0];
  const task=workspace.nextTask(lane.id).linkedTasks[0];
  const focus=require('../electron/services/focus-assist.cjs'),wrap=require('../electron/services/wrapped.cjs');
  let timer;db.getActiveTimer=()=>timer;
  const date=workspace.day(),start=new Date(date+'T09:00:00');
  const input={title:task.title,task_id:task.id,outcome:'Check samples',planned_minutes:25};
  const live=await focus.start(input,async x=>timer={...x,started_at:start.toISOString()});
  assert.equal(live.intention.lane_id,lane.id);
  const early=wrap.snapshot({date},new Date(+start+120000));
  assert.equal(early.topAreas[0].seconds,120);assert.equal(early.totals.productive,120);
  focus.finish(timer,'completed',+start+25*60000);timer=null;
  const summary=wrap.snapshot({date});
  assert.equal(summary.topAreas[0].seconds,1500);assert.equal(summary.totals.productive,1500);
  assert.equal(summary.tasks,0);assert.equal(summary.projects.length,0);
  workspace.saveLane({id:lane.id,status:'completed'});
  assert.equal(wrap.snapshot({date}).projects[0].title,lane.title);
  workspace.saveLane({id:lane.id,status:'active'});
  assert.equal(wrap.snapshot({date}).projects.length,0);
});
test('Windows close to tray, exit, and session-end use distinct events and count a quit only once',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../electron/main.cjs'),'utf8');
  const extract=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j);};
  const {EventEmitter}=require('node:events');
  const vm=require('node:vm');
  for(const scenario of ['tray','exit','session-end']){
    const {settings,db}=fixture(),routine=require('../electron/services/routine.cjs');
    const mainWindow=new EventEmitter(),app=new EventEmitter();
    let hidden=0,quits=0;
    mainWindow.hide=()=>hidden++;
    app.quit=()=>{quits++;app.emit('before-quit');app.emit('will-quit');};
    settings['ui.minimizeToTray']=scenario==='exit'?'0':'1';
    const scope={app,db,mainWindow,routine,console,process:{platform:'win32',pid:10},setImmediate:f=>f(),
      isQuitting:false,appCloseLogged:false,hasSingleInstanceLock:true,isolatedPreview:false,tray:true,appSessionId:'test',
      appOpenedAt:new Date().toISOString(),launchedAtLogin:false,routinePoll:null,lock:{until:()=>null}};
    vm.runInNewContext(extract('function uptimeMs()', 'function focusMainWindow()')+
      extract('  mainWindow.on("session-end"', '\n}')+
      extract('app.on("will-quit"', '// Helpers to push progress')+'logAppOpen();',scope);
    if(scenario==='session-end'){mainWindow.emit('session-end');app.quit();}
    else mainWindow.emit('close',{preventDefault(){}});
    let r=require('../electron/services/wrapped.cjs').snapshot().routine;
    if(scenario==='tray'){
      assert.equal(hidden,1);assert.equal(quits,0);assert.equal(r.closed.length,0);assert.equal(r.hidden.length,1);
      app.quit();r=require('../electron/services/wrapped.cjs').snapshot().routine;
    }
    assert.equal(r.opened.length,1);assert.equal(r.closed.length,1);assert.equal(quits,1);
  }
});

function coachingFixture(t,clock='18:15'){
  const now=new Date('2026-12-10T'+clock+':00');
  t.mock.timers.enable({apis:['Date'],now});
  const f=fixture();
  const c=require('../electron/services/accountability.cjs');
  c.initialize();
  const a=require('../electron/services/attention.cjs');
  Object.assign(f.settings,{'activity.tracking':'1','activity.distractionNudgeMin':'2'});
  const task=f.db.createTask({title:'Check the parser'});
  f.workspace.pick(task.id,true);
  const fg={exe:'Brave',title:'YouTube',category:'neutral'};
  function sample(at,minutes,app=fg,timer=null){
    for(let i=0;i<=minutes*2;i++)a.sample(app,+at+i*30000,0,300,timer);
  }
  return {...f,c,a,now,fg,sample,task};
}
test('return reminder waits for input and never treats a suspended computer as a return',t=>{
 const {c,now,task}=coachingFixture(t);
 assert.equal(c.due(now,{idleSeconds:905}),null);
 const at=new Date(+now+30000);
 const item=c.due(at,{idleSeconds:3});
 assert.equal(item.type,'return_prompt');assert.equal(item.data.task_id,task.id);
 assert.equal(c.delivered(item,at),true);
 assert.equal(c.due(at,{idleSeconds:3}),null);
 assert.equal(c.state(at).pending.id,item.id);
 c.snooze(15,at);c.resume();assert.equal(c.state(at).pending,null);
 c.due(new Date(+now+900000),{idleSeconds:960});
 assert.notEqual(c.due(new Date(+now+1100000),{idleSeconds:4})?.type,'return_prompt');
});
test('return check respects active focus, class time, tracking, exceptions and timer continuity',t=>{
 const {c,now,db,settings}=coachingFixture(t);
 let live={category:'productive',started_at:new Date(+now-1200000).toISOString(),planned_minutes:50,title:'Build tests'};
 db.getActiveTimer=()=>live;
 const back=new Date(+now+30000);
 c.due(now,{idleSeconds:1000});
 assert.equal(c.due(back,{idleSeconds:1}).type,'return_prompt');
 c.due(now,{idleSeconds:1000});
 assert.equal(c.due(back,{idleSeconds:1,classes:[{start_time:'18:00',end_time:'19:00'}]}),null);
 c.due(now,{idleSeconds:1000});live={...live,started_at:now.toISOString()};
 assert.equal(c.due(back,{idleSeconds:2}),null);
 settings['activity.tracking']='0';
 c.due(now,{idleSeconds:1000});assert.equal(c.due(back,{idleSeconds:1}),null);
 settings['activity.tracking']='1';c.grant({kind:'exam',reason:'exam study',minutes:60});
 assert.equal(c.due(back,{idleSeconds:1}),null);
});
for(const mode of ['leisure','rest'])test(mode+' follow-up waits five active minutes and fires once per expired timer',t=>{
 const {c,now,sample,db}=coachingFixture(t);
 const timer={category:mode,started_at:new Date(+now-600000).toISOString(),planned_minutes:10,title:'Time off'};
 const log=require('../electron/services/session-log.cjs');
 log.record(timer,'completed',+now);
 sample(now,4);
 assert.equal(c.due(new Date(+now+240000)),null);
 sample(+now+240000,1);
 const at=new Date(+now+300000),item=c.due(at);
 assert.equal(item.type,'overrun_prompt');assert.equal(item.data.mode,mode);
 assert(c.delivered(item,at));assert.equal(c.state(at).pending.id,item.id);
 c.respond({id:item.id,action:'dismiss'},at);
 assert.notEqual(c.due(new Date(+at+6*60000))?.type,'overrun_prompt');
 db.getActiveTimer=()=>timer;
 assert.equal(c.due(new Date(+at+20*60000)),null);
});
test('return to productive use, idle time or an early stop do not count as an overrun',t=>{
 const {c,now,sample,a,fg}=coachingFixture(t);
 const timer={category:'leisure',started_at:new Date(+now-600000).toISOString(),planned_minutes:10};
 const log=require('../electron/services/session-log.cjs');
 log.record(timer,'completed',+now);
 sample(now,5);a.sample(fg,+now+330000,330,300,null);
 assert.equal(c.due(new Date(+now+330000)),null);
 sample(+now+360000,2,{...fg,category:'productive'});
 sample(+now+480000,6);
 assert.notEqual(c.due(new Date(+now+840000))?.type,'overrun_prompt');
 log.record({...timer,started_at:new Date(+now+840000).toISOString()},'stopped',+now+900000);
 sample(+now+900000,6);
 assert.notEqual(c.due(new Date(+now+1260000))?.type,'overrun_prompt');
});
test('extended browsing needs timed evidence and a priority, never just an open browser',t=>{
 const {c,now,sample,fg,task,workspace}=coachingFixture(t);
 c.savePreferences({browseAfter:15});
 sample(+now-900000,15,{...fg,title:'Documentation'});
 assert.equal(c.due(now).type,'work_prompt');
 sample(now,16);
 const at=new Date(+now+960000);
 const item=c.due(at);
 assert.equal(item.type,'browse_prompt');assert.equal(item.data.task_id,task.id);
 assert.equal(c.due(at,{category:'productive'}),null);
 workspace.pick(task.id,false);assert.equal(c.due(at),null);
 c.savePreferences({browseAfter:0,returnAfter:0,overrunAfter:0});
 assert.throws(()=>c.savePreferences({recapAt:'24:01'}));
 assert.throws(()=>c.savePreferences({returnAfter:-1}));
});
test('leisure and break samples reset the active streak even if the timer is now closed',t=>{
 const {c,now,sample,fg,settings}=coachingFixture(t);
 settings['activity.nudgeAfterMin']='10';
 sample(+now-30*60000,15,fg,{category:'leisure',started_at:new Date(+now-30*60000).toISOString()});
 sample(+now-15*60000,10,fg,{category:'rest',started_at:new Date(+now-15*60000).toISOString()});
 sample(+now-5*60000,5,{...fg,title:'Parser',category:'productive'});
 assert.notEqual(c.due(now)?.type,'rest_prompt');
 sample(now,6,{...fg,title:'Parser',category:'productive'});assert.equal(c.due(new Date(+now+6*60000)).type,'rest_prompt');
});
test('a local vision correction is specific to the app, topic and current focus block',t=>{
 const {c,a,now,sample,db,d,fg}=coachingFixture(t);
 let live={category:'productive',started_at:new Date(+now-3*60000).toISOString(),planned_minutes:45,title:'Watch tutorial'};
 db.getActiveTimer=()=>live;
 sample(+now-180000,3,fg,live);
 d.prepare("UPDATE attention_samples SET assessment='off_track' WHERE start_ms=?").run(+now-30000);
 const item=c.due(now);assert.equal(item.type,'drift_prompt');assert(item.data.ai);
 c.delivered(item,now);c.respond({id:item.id,action:'relevant'},now);
 assert.equal(a.summarize(a.spans(+now-180000,+now)).drift,0);
 sample(now,12,{...fg,category:'distraction'},live);
 assert.equal(c.due(new Date(+now+720000)),null);
 sample(+now+720000,4,{...fg,title:'Reddit',category:'distraction'},live);
 assert.equal(c.due(new Date(+now+960000)).type,'drift_prompt');
 live={...live,started_at:new Date(+now+960000).toISOString()};
 sample(+now+960000,4,{...fg,category:'distraction'},live);
 assert.equal(c.due(new Date(+now+1200000)).type,'drift_prompt');
});
test('evening recap is announced once, names what is left, and saves no chat',t=>{
 const {now,db,reflection}=coachingFixture(t,'21:31');
 const nightly=require('../electron/services/nightly.cjs');
 db.getDayNote=()=>{throw Error('journal access forbidden');};
 reflection.request=async()=>{throw Error('No model is needed');};
 const item=nightly.tick(now);
 assert.deepEqual(item,{date:'2026-12-10',period:'day',title:'Close the day',body:'1 task still open.'});
 delete require.cache[require.resolve('../electron/services/nightly.cjs')];
 assert.equal(require('../electron/services/nightly.cjs').tick(now),undefined);
 assert.equal(require('../electron/services/assistant.cjs').history().chats.length,0);
});
test('a day with nothing left over is not announced',t=>{
 const {now,db,task,workspace}=coachingFixture(t,'21:31');
 workspace.pick(task.id,false);
 const nightly=require('../electron/services/nightly.cjs');
 assert.equal(nightly.due(now),'2026-12-10');assert.equal(nightly.tick(now),undefined);
 assert.equal(nightly.due(now),undefined);assert.equal(db.listTasks().length,1);
});
test('evening recap is deferred while busy or snoozed, and a missed one comes the next morning',t=>{
 const {c,now,db,settings}=coachingFixture(t,'21:30');
 const service=require('../electron/services/nightly.cjs');
 assert.equal(service.due(new Date(+now-60000)),undefined);
 db.getActiveTimer=()=>({category:'leisure'});assert.equal(service.due(now),undefined);db.getActiveTimer=()=>null;
 for(const key of ['notifications.enabled','notifications.kind.evening']){
   settings[key]='0';assert.equal(service.due(now),undefined);settings[key]='1';
 }
 assert.equal(service.due(now,{idleSeconds:200}),undefined);
 assert.equal(service.due(now,{classes:[{start_time:'21:00',end_time:'22:00'}]}),undefined);
 c.snooze(15,now);assert.equal(service.due(now),undefined);c.resume();
 c.savePreferences({nightly:false});assert.equal(service.due(now),undefined);c.savePreferences({nightly:true});
 assert.equal(service.due(new Date('2026-12-11T09:00:00')),'2026-12-10');
});
test('a day recap finds work no timer covered, saves it once and offers open tasks a new date',t=>{
 const {now,a,sample,db,workspace,task}=coachingFixture(t,'21:00');
 const code={exe:'Code.exe',title:'main.py',category:'productive'};
 sample(new Date('2026-12-10T10:00:00'),40,code);
 sample(new Date('2026-12-10T14:00:00'),30,code,{category:'productive',started_at:new Date('2026-12-10T14:00:00').toISOString()});
 logExample('2026-12-10T14:00:00',30);
 sample(new Date('2026-12-10T16:00:00'),8,code);
 sample(new Date('2026-12-10T18:00:00'),40);
 const dated=(title,day)=>{const row=db.createTask({title});db._db().prepare('UPDATE tasks SET deadline=? WHERE id=?').run(day,row.id);return row;};
 const late=dated('Lab report','2026-12-08');dated('Next week','2026-12-17');
 const recap=require('../electron/services/day-recap.cjs'),s=recap.state('2026-12-10',now);
 assert.equal(s.untimed.length,1);assert.equal(s.untimed[0].minutes,40);assert.equal(s.untimed[0].from,+new Date('2026-12-10T10:00:00'));
 assert.deepEqual(s.open.map(x=>x.title).sort(),['Check the parser','Lab report']);
 assert.equal(s.open.find(x=>x.id===late.id).patch.deadline,'2026-12-11');assert.equal(s.to,'tomorrow');
 assert.equal(recap.line(s),'40m of work without a timer and 2 tasks still open.');
 assert(s.strip.some(x=>x.kind==='work')&&s.strip.some(x=>x.kind==='play'));
 require('../electron/services/focus-assist.cjs').manual({mode:'focus',title:'Editor',outcome:'Editor',planned_minutes:40,end:new Date(s.untimed[0].to).toISOString()});
 assert.equal(recap.state('2026-12-10',now).untimed.length,0);
 assert.throws(()=>recap.state('2026-12-11',now),/earlier/);
});
test('the scheduled review never follows immediately after a coaching prompt',t=>{
 const {c,now}=coachingFixture(t,'21:31');
 const service=require('../electron/services/nightly.cjs');
 const card=c.due(now);
 c.delivered(card,now);
 assert.equal(service.due(new Date(+now+30000)),undefined);
 assert.equal(service.due(new Date(+now+300000)),'2026-12-10');
});
test('a planned day off is never announced or listed as missed',t=>{
 const {now}=coachingFixture(t,'21:31');
 const schedule=require('../electron/services/workspace-schedule.cjs');
 schedule.saveBreak({title:'Holiday',kind:'holiday',scope:'all',start_date:'2026-12-10',end_date:'2026-12-10'});
 assert.equal(require('../electron/services/nightly.cjs').tick(now),undefined);
 assert.deepEqual(require('../electron/services/day-recap.cjs').state('2026-12-10',now).missed,[]);
});
function logExample(date,minutes=25,overrides={},reason='completed'){
 const start=new Date(date);
 return require('../electron/services/session-log.cjs').record({category:'productive',title:'Test focus',started_at:start.toISOString(),planned_minutes:minutes,...overrides},reason,+start+minutes*60000);
}
test('three distinct matching days establish a focus preference without learning from weekends or leisure',t=>{
 const {c,now}=coachingFixture(t);
 const patterns=require('../electron/services/patterns.cjs');
 logExample('2026-12-07T18:30:00');
 logExample('2026-12-07T18:56:00');
 logExample('2026-12-08T18:25:00',30);
 logExample('2026-12-09T18:30:00',15,{category:'leisure'});
 logExample('2026-12-06T18:30:00');
 logExample('2026-12-04T18:30:00',20,{},'stopped');
 assert.equal(patterns.rhythm().weekday,null);
 assert.equal(c.due(now).type,'work_prompt');
 logExample('2026-12-09T18:35:00');
 const r=patterns.rhythm();
 assert.equal(r.weekday.days,3);assert.equal(r.weekday.at,'18:30');assert.equal(r.weekday.minutes,25);
 assert.equal(r.weekend,null);
 assert.equal(c.due(now),null);
 assert.equal(c.due(new Date('2026-12-10T18:30:00')).data.minutes,25);
 assert.equal(c.due(new Date('2026-12-10T22:00:00')),null);
 c.savePreferences({adaptive:false});assert.equal(c.due(now).type,'work_prompt');
});
test('two dismissed work prompts in the same hour on separate days slow the cadence',t=>{
 const {c,now}=coachingFixture(t);
 for(const [i,date] of ['2026-12-08T18:15:00','2026-12-09T18:15:00'].entries()){
   const then=new Date(date),id='prev'+i;
   c.delivered({id,type:'work_prompt',data:{},message:'Work?'},then);
   c.respond({id,action:'dismiss'},then);
 }
 const current=c.due(now);assert.equal(current.type,'work_prompt');c.delivered(current,now);
 assert.equal(c.due(new Date(+now+31*60000)),null);
 c.savePreferences({adaptive:false});assert.equal(c.due(new Date(+now+31*60000)).type,'work_prompt');
 assert.throws(()=>c.savePreferences({weekly:1}),/preference/);
});
test('saved guidance is scoped to local work with workspace enabled and can be erased independently',t=>{
 const {workspace}=coachingFixture(t);
 const assistant=require('../electron/services/assistant.cjs');
 const context={mode:'work',provider:'local',date:workspace.day(),workspace:true,noteIds:[]};
 const read=options=>assistant.contextFor({...context,...options}).evidence;
 assert.equal(assistant.guidance('  Give Java examples  '),'Give Java examples');
 assert.equal(read({}).user_preferences,'Give Java examples');
 assert.equal(read({provider:'cloud'}).user_preferences,undefined);
 assert.equal(read({workspace:false}).user_preferences,undefined);
 assert.equal(read({mode:'diary',workspace:false}).user_preferences,undefined);
 assert.equal(assistant.history().chats.length,0);
 assert.throws(()=>assistant.guidance('x'.repeat(601)),/600/);
 assert.equal(assistant.guidance(''),'');assert.equal(read({}).user_preferences,undefined);
});
test('calendar recaps handle a month closing on Sunday, compare the period before and send one notice',t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-06-01T09:15:00')});
 const {settings}=fixture();
 require('../electron/services/accountability.cjs').initialize();
 const nightly=require('../electron/services/nightly.cjs');
 logExample('2026-04-03T18:00:00',55);
 logExample('2026-05-20T16:00:00',30);
 logExample('2026-05-31T19:00:00',25);
 logExample('2026-06-01T07:00:00',20);
 const week=nightly.tick(new Date(),{},'week');
 assert.equal(week.date,'2026-05-31');assert.equal(week.body,'25m focused. 5m less focus than the week before.');
 const notice=nightly.cycle();
 assert.equal(notice.period,'month');assert.equal(notice.title,'Your month');assert.equal(notice.body,'55m focused.');
 assert.equal(nightly.cycle(),undefined);
 assert.equal(settings['accountability.lastRecap.month'],'2026-05-31');
});
test('weekly/monthly catch-up spans three mornings and respects opt-out, blocked hours and saved chat settings',t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-06-01T09:15:00')});
 const {settings}=fixture();const c=require('../electron/services/accountability.cjs');c.initialize();
 const service=require('../electron/services/nightly.cjs');
 const due=(p,at='2026-06-01T09:15:00',ctx={})=>service.calendarDue(p,new Date(at),ctx);
 assert.equal(due('week'),'2026-05-31');assert.equal(due('month','2026-06-03T07:00:00'),'2026-05-31');
 assert.equal(due('week','2026-06-04T09:00:00'),undefined);
 assert.equal(due('month','2026-06-01T05:59:00'),undefined);
 assert.equal(service.due(new Date()),'2026-05-31');
 c.savePreferences({daily:false});assert.equal(service.due(new Date()),undefined);assert.ok(due('week'));
 c.savePreferences({weekly:false});assert.equal(due('week'),undefined);assert.ok(due('month'));
 c.savePreferences({nightly:false});assert.equal(due('month'),undefined);
 c.savePreferences({nightly:true});assert.ok(due('month'));
 c.snooze(15);assert.equal(due('month'),undefined);
});
test('project milestone history derives effort from task ids, completion is explicit and idempotent',()=>{
 const {workspace,db,d}=fixture();
 db.toggleTask=id=>d.prepare('UPDATE tasks SET completed=1-completed WHERE id=?').run(id);
 const lane=workspace.saveLane({title:'Compiler',kind:'project',status:'active',next_step:'Build parser'}).lanes[0];
 const first=workspace.nextTask(lane.id).linkedTasks[0];
 logExample('2026-12-04T23:50:00',25,{task_id:first.id});
 let row=workspace.milestones()[0];
 assert.equal(row.seconds,1500);assert.equal(row.completed,0);assert.equal(row.current,1);
 const done={lane:lane.id,task:first.id,done:true};
 workspace.stepStatus(done);workspace.stepStatus(done);
 workspace.saveLane({id:lane.id,next_step:'Add types'});workspace.nextTask(lane.id);
 const steps=workspace.milestones();
 assert.equal(steps.length,2);assert.equal(steps[1].completed,1);assert.equal(steps[0].current,1);
 assert.equal(steps[0].seconds,0);
 workspace.stepStatus({...done,done:false});assert.equal(workspace.milestones()[1].completed,0);
 assert.throws(()=>workspace.stepStatus({...done,lane:lane.id+1}),/linked/);
});
test('study material and intentional leisure stay separate from idleness and distraction',()=>{
 fixture();
 const a=require('../electron/services/attention.cjs');
 const topic=a.topic({exe:'brave',title:'YouTube - Java coding lesson'});
 assert.equal(topic,'Study video');
 const samples=[{topic,active:30000,idle:50000,category:'productive',mode:'untimed'},
 {topic:'YouTube',active:60000,mode:'leisure',category:'distraction'},
 {topic:'YouTube',active:30000,mode:'productive',category:'distraction'},
 {topic:'YouTube',active:20000,mode:'productive',category:'distraction',assessment:'relevant'}];
 assert.deepEqual(Object.fromEntries(a.mix(samples).map(x=>[x.name,x.active])),{'Study material':30000,Leisure:60000,'Possible detour':30000,Work:20000});
});
test('Smart adjusts by one level, respects filters and puts due reviews before fresh drills',async()=>{
 const {practicePlan,rankProblems}=await import('../src/lib/practice.mjs');
 const bank=['a','b','c','d','e','f'].map((slug,i)=>({slug,topic:i===5?'Trees':'Graphs',difficulty:i===4?'medium':'hard'}));
 const latest=['a','b','c'].map((slug,id)=>({id,slug,day:'2026-12-08',verdict:'retry',review_on:'2026-12-09'}));
 const conf={tracks:['Graphs'],rating:1862,today:'2026-12-10',latest,submissions:[]};
 const plan=practicePlan(bank,conf);assert.equal(plan.level,'medium');assert.equal(plan.topics[0].count,3);
 assert.deepEqual(rankProblems(bank,{...conf,plan,difficulty:plan.level}).map(q=>q.slug),['a','b','c','e']);
 assert.deepEqual(rankProblems(bank,{...conf,difficulty:'medium'}).map(q=>q.slug),['e']);
 assert.equal(practicePlan(bank,{...conf,rating:1400,latest:latest.map(a=>({...a,verdict:'solved'}))}).level,'hard');
 assert.equal(practicePlan(bank,{...conf,tracks:['Trees']}).topics.length,0);
});
test('linked profiles count each unresolved problem once and ignore unknown, stale and solved attempts',async()=>{
 const {practicePlan}=await import('../src/lib/practice.mjs');
 const bank=[{slug:'two-sum',title:'Two Sum',topic:'Arrays & hashing'}];
 const cf={platform:'codeforces',submitted_at:'2026-12-06T10:00:00Z',problem_id:'800A',verdict:'WRONG_ANSWER',tags:['graphs','shortest paths']};
 const submissions=[cf,cf,{...cf,problem_id:'other',verdict:'TESTING'},{...cf,problem_id:'old',submitted_at:'2026-01-01T10:00:00Z'},
   {...cf,platform:'leetcode',problem_id:'two-sum',verdict:'Wrong Answer'}];
 const analyze=()=>practicePlan(bank,{today:'2026-12-10',submissions}).topics;
 assert.equal(analyze().length,2);assert.equal(analyze().find(t=>t.topic==='Graphs').cf,1);
 submissions.push({...cf,verdict:'OK'});assert.equal(analyze().length,1);
 submissions.push({...cf,platform:'leetcode',problem_id:'two-sum',verdict:'Accepted'});assert.equal(analyze().length,0);
});

test('LeetCode acceptance clears only earlier retry signals, leaving manual reviews intact',async()=>{
 const {practicePlan}=await import('../src/lib/practice.mjs');
 const bank=[{slug:'two-sum',title:'Two Sum',topic:'Arrays & hashing',difficulty:'easy'}];
 const attempt={slug:'two-sum',day:'2026-12-06',attempted_at:'2026-12-06T10:00:00Z',verdict:'retry',review_on:'2026-12-07'};
 const analyze=at=>practicePlan(bank,{today:'2026-12-10',latest:[attempt],submissions:[
   {platform:'leetcode',title:'Two Sum',verdict:'Accepted',submitted_at:at}]}).topics;
 assert.equal(analyze('2026-12-06T09:00:00Z')[0].retry,1);
 assert.equal(analyze('2026-12-06T11:00:00Z').length,0);
 assert.equal(attempt.review_on,'2026-12-07');
});

test('recurring reminders persist, support snooze and skip weekends after Friday',()=>{
  fixture();
  const r=require('../electron/services/reminders.cjs');
  const at=s=>new Date('2026-12-'+s+':00');
  const ctx={kinds:{personal:true},fire:()=>true};
  const id=r.change({action:'add',title:'Stretch',cadence:'weekdays',starts:'2026-12-11T18:05'},at('11T18:00'));
  assert.throws(()=>r.change({action:'add',title:'   ',cadence:'once',starts:'2026-12-11T19:00'},at('11T18:00')));
  assert.equal(r.check(at('11T18:04'),ctx),false);
  assert.equal(r.check(at('11T18:05'),ctx),true);
  delete require.cache[require.resolve('../electron/services/reminders.cjs')];
  assert.equal(require('../electron/services/reminders.cjs').check(at('11T18:06'),ctx),false);
  const item=r.inbox(at('11T18:06'))[0];assert.equal(item.id,id);
  r.change({...item,action:'later'},at('11T18:06'));
  assert.throws(()=>r.change({...item,action:'delete'}),/changed/);
  assert.equal(r.check(at('11T18:20'),ctx),false);
  assert.equal(r.check(at('11T18:21'),ctx),true);
  r.change({...r.inbox(at('11T18:21'))[0],action:'done'},at('11T18:21'));
  assert.equal(r.inbox(at('12T20:00'))[0].starts,'2026-12-14T18:05');
  assert.equal(r.check(at('14T18:05'),ctx),true);
});
test('timed task alerts do not repeat at the hour, agenda respects timers, class and idle',t=>{
  const {d,db,workspace}=fixture();
  const now=new Date('2026-12-10T18:40:00');
  t.mock.timers.enable({apis:['Date'],now:+now});
  const r=require('../electron/services/reminders.cjs'),p=require('../electron/services/practice.cjs');
  const seen=[],ctx={kinds:{deadline:true,project:true,practice:true},lead:60,fire:o=>{seen.push(o);return true;}};
  const add=d.prepare('INSERT INTO tasks(title,deadline) VALUES(?,?)');
  add.run('Dated','2026-12-10');add.run('Meeting',new Date(+now+45*60000).toISOString());
  workspace.saveLane({title:'Prototype',kind:'project',status:'active',due:'2026-12-11'});
  p.record({slug:'two-sum',verdict:'retry'});d.exec("UPDATE practice_attempts SET review_on='2026-12-10'");
  assert.equal(r.check(now,ctx),true);assert.equal(seen[0].body,'Meeting');
  const next=new Date(+now+21*60000);
  db.getActiveTimer=()=>({category:'leisure'});
  assert.equal(r.check(next,ctx),false);db.getActiveTimer=()=>null;
  assert.equal(r.check(next,{...ctx,idle:true}),false);
  assert.equal(r.check(next,{...ctx,classes:[{start_time:'19:00',end_time:'19:30'}]}),false);
  assert.equal(r.check(next,ctx),true);assert.equal(seen[1].kind,'agenda');
  assert.match(seen[1].body,/1 task.*1 project.*1 practice review/);
  assert.equal(r.check(next,ctx),false);
});
test('desktop alerts hide private details and global disable suppresses alerts',()=>{
  fixture();const n=require('../electron/services/notifier.cjs');let shown;
  n.attach(class {static isSupported(){return true;}constructor(o){shown=o;}on(){}show(){}});
  n.setEnabled(true);n.setPrivate(true);
  const msg={title:'Private reminder',body:'secret',kind:'personal'};
  assert.equal(n.fire(msg),true);assert.doesNotMatch(JSON.stringify(shown),/Private|secret/);
  n.setEnabled(false);assert.equal(n.fire(msg),false);
});
test('check-in preference is enforced at timer creation for every entry point',()=>{
  const {settings}=fixture();
  const a=require('../electron/services/accountability.cjs'),focus=require('../electron/services/focus-assist.cjs');
  const input={title:'Math',outcome:'Revise',planned_minutes:25,checkin_minutes:10};
  a.savePreferences({checkins:false});
  assert.equal(focus.validate(input).checkin_minutes,0);
  a.savePreferences({checkins:true});
  assert.equal(focus.validate({...input,checkin_minutes:0}).checkin_minutes,0);
  assert.equal(focus.validate(input).checkin_minutes,10);
  settings['notifications.enabled']='0';assert.equal(focus.validate(input).checkin_minutes,0);
});
test('reviewed weekly classes preserve the timetable, reject conflicts atomically and skip repeats',()=>{
  const {db,d}=fixture();const schedule=require('../electron/services/timetable.cjs');
  const row={day_order:6,subject:'Algorithms',start_time:'09:00',end_time:'10:00',room:'B12'};
  assert.equal(schedule.importFromImageRows([row,{...row,day_order:2}]).count,2);
  assert.equal(schedule.importFromImageRows([row]).skipped,1);
  schedule.importFromImageRows([{...row,start_time:'10:00',end_time:'11:00'},{...row,start_time:'11:00',end_time:'12:00'}]);
  assert.deepEqual(d.prepare('SELECT period FROM classes WHERE day_order=6 ORDER BY period').all().map(c=>c.period),[1,2,3]);
  assert.throws(()=>schedule.importFromImageRows([{...row,day_order:7},{...row,subject:'Physics'}]),/overlap/);
  assert.equal(d.prepare('SELECT count(*) n FROM classes').get().n,4);
  db.dayOrderForDate=()=>undefined;db.classesForDayOrder=n=>d.prepare('SELECT * FROM classes WHERE day_order=?').all(n);db.listClassOverrides=()=>[];
  assert(schedule.upcoming(7,'2026-12-14').some(d=>d.classes.some(c=>c.subject==='Algorithms'&&c.day_order===6)));
});
test('chat actions require confirmation and owner, survive restore and never duplicate writes',async()=>{
  const {db,workspace}=fixture();const a=require('../electron/services/assistant.cjs');
  const chat=message=>a.chat({workspace:true,message},{owner:2});
  const first=await chat('Add a task: Prepare DBMS tomorrow');
  assert.equal(first.draft.title,'Prepare DBMS');assert.equal(db.listTasks().length,0);
  const req={threadId:first.threadId,replyId:first.replyId,values:{...first.draft,title:'Review joins'}};
  await assert.rejects(a.perform(req,4),/Reopen/);
  await a.perform(req,2);assert.equal(db.listTasks().length,1);
  a.clear();const snapshot=a.restore(req.threadId,2);
  assert.equal(snapshot.messages.at(-1).receipt.title,'Review joins');
  await a.perform(req,2);assert.equal(db.listTasks().length,1);
  const pin=await chat('Pin Review joins');
  await a.perform({threadId:pin.threadId,replyId:pin.replyId,values:pin.draft},2);
  assert.deepEqual(workspace.list().picks,[db.listTasks()[0].id]);
  const task=await chat('Mark Review joins as done');
  db.toggleTask=id=>db._db().prepare('UPDATE tasks SET completed=1 WHERE id=?').run(id);
  await a.perform({threadId:task.threadId,replyId:task.replyId,values:task.draft},2);
  assert.equal(db.listTasks().length,0);
  const project=await chat('Create a project: Sound lab');
  await a.perform({threadId:project.threadId,replyId:project.replyId,values:project.draft},2);
  assert.equal(workspace.list().lanes[0].title,'Sound lab');
});
test('action dates and focus modes use local time and do not interrupt running sessions',async()=>{
  const {db}=fixture();const a=require('../electron/services/assistant-actions.cjs');
  const now=new Date('2026-12-11T23:50:00');
  assert.equal(a.propose('Remind me to stretch in 20 minutes',now).starts,'2026-12-12T00:10');
  assert.equal(a.propose('Remind me to read every weekday at 8 am',now).starts,'2026-12-14T08:00');
  assert.equal(a.propose('Add a task: Assignment due tomorrow at 7 pm',now).due,'2026-12-12T19:00');
  assert.equal(a.propose('How can I add a task?'),null);
  const timer=a.propose('Take a 5 minute break');assert.equal(timer.mode,'rest');
  db.getActiveTimer=()=>({category:'productive'});
  await assert.rejects(a.apply(timer,timer,()=>assert.fail('No interrupt')),/already running/);
});
test('recap and app answers use the requested calendar window, preserve idle and avoid raw titles',async t=>{
  const {settings,db}=fixture();
  const now=new Date('2026-12-12T09:00:00');t.mock.timers.enable({apis:['Date'],now:+now});
  settings['activity.tracking']='1';settings['attention.share']='1';
  const a=require('../electron/services/assistant.cjs'),log=require('../electron/services/attention.cjs');
  const fg={exe:'brave.exe',title:'Private page - LeetCode',category:'productive'};
  const earlier=+new Date('2026-12-09T09:00:00');
  [0,1,2].forEach((n)=>log.sample(fg,earlier+n*60000,n===2?60:0,60,null));
  const ask=message=>a.chat({workspace:true,message},{owner:1});
  const answer=await ask('How long was I on Brave this week?');
  assert.match(answer.content,/1m active · 1m idle/);assert.match(answer.content,/LeetCode/);assert.doesNotMatch(answer.content,/Private page/);
  db.getActiveTimer=()=>({category:'rest',started_at:new Date(+now-120000).toISOString(),planned_minutes:5});
  const recap=await ask('Recap my day');
  assert.match(recap.content,/2m on breaks/);assert.doesNotMatch(recap.content,/LeetCode/);
  assert.doesNotMatch(recap.content,/\b0m? /);
});
test('sheet order, saved acceptances and solved rotation work across both platforms',async()=>{
  const {parseSheet,solvedSlugs,cfLevel,acceptedBank,nextInSheet,revisitOrder}=await import('../src/lib/sheets.mjs');
  const rows=parseSheet('https://leetcode.com/problems/two-sum/ https://codeforces.com/contest/4/problem/A https://codeforces.com/problemset/problem/4/A');
  assert.deepEqual(rows.map(r=>r.slug),['two-sum','cf-4-a']);
  assert.equal(parseSheet('https://fake.example/problems/unknown').length,0);
  const remote=[{platform:'codeforces',verdict:'OK',problem_id:'4_A'}];
  assert.equal(acceptedBank(remote)[0].slug,'cf-4-a');
  const solved=solvedSlugs(remote,[]);assert.equal(nextInSheet(rows,solved).length,1);
  solved.add('two-sum');assert.deepEqual(nextInSheet(rows,solved),rows);
  assert.equal(revisitOrder(rows,solved,[{slug:'cf-4-a',review_on:'2026-12-01'}],'2026-12-10')[0].slug,'cf-4-a');
  assert.equal(cfLevel(471),800);assert.equal(cfLevel(1540),1600);
});

test('the Codeforces set uses rating bands with a cached fallback',async t=>{
  const {settings}=fixture(),catalog=require('../electron/services/practice-catalog.cjs');
  let requests=0;
  t.mock.method(require('../electron/services/cp.cjs'),'safeFetch',async(url,opts)=>{
    requests++;
    if(requests>1)throw Error('Offline');
    return {ok:true,json:async()=>({status:'OK',result:{problems:[1000,1200,800,900].map(rating=>({index:'A',name:'Q',rating,contestId:rating,tags:['dp']}))}})};
  });
  const target={platform:'codeforces',target:800};
  assert.deepEqual((await catalog.catalog(target)).rows.map(r=>r.rating),[800,900]);
  await catalog.catalog(target);assert.equal(requests,1);
  await assert.rejects(catalog.catalog({platform:'leetcode',target:'hard'}),/level/);
  const key='practice.catalog.codeforces.800';settings[key]=JSON.stringify({...JSON.parse(settings[key]),at:1});
  assert.equal((await catalog.catalog(target)).stale,true);
  await assert.rejects(catalog.catalog({...target,target:-10}),/level/);
});
test('older reviews are accessible in pages and saving does not expand automatic context',()=>{
  const {workspace}=fixture();
  for(let i=0;i<8;i++)workspace.saveRecap({content:'Sample '+i,date:'2026-01-01'});
  assert.equal(workspace.list().recaps.length,5);
  assert.equal(workspace.recapHistory().total,8);
  assert.equal(workspace.recapHistory({page:2}).rows.at(-1).content,'Sample 0');
});
test('weekly reminder and class receipt survive restart, canceled reminders disappear',()=>{
  fixture();const r=require('../electron/services/reminders.cjs');
  r.change({action:'add',title:'Review',starts:'2026-12-14T08:00',cadence:'weekly'},new Date('2026-12-12T08:00'));
  const now=new Date('2026-12-23T09:00'),item=r.inbox(now)[0];
  assert.equal(item.occurrence,'2026-12-21T08:00');
  r.change({...item,action:'done'},now);
  assert.equal(r.inbox(now)[0].starts,'2026-12-28T08:00');
  r.change({...r.inbox(now)[0],action:'delete'},now);assert.equal(r.inbox(now).length,0);
  assert.equal(r.delivered('test'),false);r.delivered('test',+now);
  delete require.cache[require.resolve('../electron/services/reminders.cjs')];
  assert(require('../electron/services/reminders.cjs').delivered('test'));
});

test('an unacknowledged Windows alert stays due until a popup succeeds, without duplicate ticks',async t=>{
  const {db,d,settings}=fixture();
  t.mock.timers.enable({apis:['Date'],now:+new Date('2026-12-13T13:12:00')});
  settings['accountability.settings']='{}';
  db.getActiveTimer=()=>null;
  const n=require('../electron/services/notifier.cjs'), r=require('../electron/services/reminders.cjs');
  const {EventEmitter}=require('node:events');
  let toasts=0,popups=0,display,activate,clicked;
  n.attach(class extends EventEmitter{
    static isSupported(){return true;}
    show(){toasts++;this.emit('failed');}
  },async (payload,click)=>{popups++;display=payload;activate=click;return 'popup';});
  n.onClick(e=>clicked=e);
  n.setEnabled(true);n.setPrivate(true);n.setMethod('windows');
  for(const kind of Object.keys(n.getStatus().kinds))if(kind!=='personal')n.setKindEnabled(kind,false);
  const id=r.change({action:'add',title:'Private title',cadence:'once',starts:'2026-12-13T13:13'});
  t.mock.timers.tick(60001);
  const count=()=>d.prepare('SELECT COUNT(*) n FROM desktop_deliveries').get().n;
  const settle=()=>new Promise(done=>setImmediate(done));
  n.tick();n.tick();await settle();
  assert.equal(toasts,1);assert.equal(count(),0);assert.equal(n.getStatus().lastDelivery.ok,false);
  n.setMethod('auto');n.tick();n.tick();await settle();n.tick();await settle();
  assert.equal(popups,1);assert.equal(toasts,2);assert.equal(count(),1);
  assert.doesNotMatch(JSON.stringify(display),/Private title/);
  activate();assert.equal(clicked.payload.id,id);
  n.setMethod('popup');assert.equal((await n.test()).channel,'popup');assert.equal(toasts,2);
});
test('native success keeps the requested alert channel',async()=>{
  fixture();const n=require('../electron/services/notifier.cjs');
  const {EventEmitter}=require('node:events');
  n.attach(class extends EventEmitter{
    static isSupported(){return true;}
    show(){this.emit('show');this.emit('close');}
  },()=>{throw Error('Unexpected secondary popup');});
  assert.equal((await n.test()).channel,'windows');
});
test('last hour clips at the minute across midnight and both halves resume the same task',async()=>{
  const {db}=fixture();db.getActiveTimer=()=>null;
  const task=db.createTask({title:'Evaluate a baseline'});
  const focus=require('../electron/services/focus-assist.cjs'),log=require('../electron/services/session-log.cjs');
  focus.state();
  const {sessionChoice,sessionPayload}=await import('../src/lib/session-actions.mjs');
  log.record({title:task.title,task_id:task.id,category:'productive',started_at:new Date('2026-12-12T23:10:00').toISOString(),planned_minutes:90},'stopped',+new Date('2026-12-13T00:10:00'));
  const slice=log.lastHour(+new Date('2026-12-13T00:20:00'));
  assert.equal(slice.blocks,1);assert.equal(slice.totals.productive,3000);
  assert.equal(slice.rows.length,2);assert.equal(slice.rows[1].clipped,true);
  for(const row of slice.rows){
    assert.deepEqual(sessionChoice(row),{minutes:30,resume:true,used:3600});
    const v=sessionPayload({...row,lane_id:123},30,0);
    assert.equal(v.task_id,task.id);assert.equal(v.lane_id,null);
    assert.equal(sessionPayload({...row,task_done:1},30,0).task_id,null);
  }
});
test('a dated follow-up fires once and the Planner deadline replaces a second alert',()=>{
  const {workspace}=fixture(),r=require('../electron/services/reminders.cjs');
  workspace.savePerson({name:'Alex',follow_up:'2026-12-13',next_step:'Ask about the test cases'});
  workspace.savePerson({name:'Lee',follow_up:'2026-12-13',plan:true});
  const messages=[],ctx={kinds:{followup:true},fire:msg=>{messages.push(msg);return true;}};
  assert.equal(r.check(new Date('2026-12-13T08:59:00'),ctx),false);
  assert.equal(r.check(new Date('2026-12-13T09:01:00'),ctx),true);
  assert.equal(r.check(new Date('2026-12-13T11:00:00'),ctx),false);
  assert.equal(messages.length,1);assert.match(messages[0].title,/Alex/);
  assert.equal(messages[0].kind,'followup');
});
test('project step edits are atomic and reject stale changes',()=>{
  const {workspace}=fixture();
  const lane=workspace.saveLane({title:'Tiny DB',kind:'project',status:'active'}).lanes[0];
  workspace.nextTask({id:lane.id,previous:lane.next_step,step:'Benchmark reads'});
  assert.throws(()=>workspace.nextTask({id:lane.id,previous:lane.next_step,step:'Stale'}),/changed/);
  workspace.nextTask(lane.id);
  assert.equal(workspace.list().lanes[0].next_step,'Benchmark reads');
  assert.deepEqual(workspace.list().tasks.map(r=>r.title),['Benchmark reads']);
});
test('repository summaries group repeated uploads when the local model is unavailable',async()=>{
  fixture();
  const {summarize}=require('../electron/services/commit-summary.cjs');
  let provider;
  const result=await summarize({full_name:'sample/work'},[1,2].map(i=>({message:'add: two-sum - submission-'+i})),async req=>{
    provider=req.provider;throw Error('Ollama 402: Add usage credits');
  });
  assert.equal(provider,'local');assert.equal(result.source,'messages');assert.equal(result.summary,'two sum (\u00d72)');
});
test('LeetCode refresh retains previous practice only for the same profile',async t=>{
  const {settings}=fixture();
  const cp=require('../electron/services/cp.cjs');
  settings['cp.leetcode']='test';
  settings['cp.self.cache']=JSON.stringify({leetcode:{ok:true,handle:'test',topics:{array:7},submissions:[{title:'Stock prices'}]}});
  const mock=t.mock.method(global,'fetch',async()=>({ok:true,json:async()=>({data:{matchedUser:{submitStats:{acSubmissionNum:[{difficulty:'All',count:90}]}},recentAcSubmissionList:[]}})}));
  const [left,right]=await Promise.all([cp.fetchSelf(),cp.fetchSelf()]);
  assert.equal(left,right);assert.equal(mock.mock.callCount(),3); // profile, contests, topics
  assert.deepEqual(left.results.leetcode.topics,{array:7});
  assert.equal(left.results.leetcode.savedSubmissions,true);
  assert.equal(left.results.leetcode.totalSolved,90);
  assert.equal(left.results.leetcode.submissions[0].title,'Stock prices');
  settings['cp.leetcode']='someone-else';
  assert.deepEqual((await cp.fetchSelf()).results.leetcode.submissions,[]);
});

test('a full Codeforces band still leaves room for nearby ratings',async t=>{
  fixture();
  const cp=require('../electron/services/cp.cjs'),catalog=require('../electron/services/practice-catalog.cjs');
  const problems=Array.from({length:1050},(_,i)=>({index:'B',contestId:i+1,rating:i<1000?800:900,name:'Item '+i}));
  t.mock.method(cp,'safeFetch',async()=>({ok:true,json:async()=>({status:'OK',result:{problems}})}));
  const rows=await catalog.fetchList(800);
  assert.equal(rows.length,800);assert.equal(rows.filter(q=>q.rating===900).length,50);
});
test('the Network 24h range excludes older ISO timestamps and reaches past 40 repos',()=>{
  const {d}=fixture();
  d.exec("INSERT INTO people(name,source) VALUES('Casey','manual')");
  const add=d.prepare('INSERT INTO repos(person_id,full_name,pushed_at) VALUES(1,?,?)');
  for(let i=0;i<51;i++)add.run('example/'+i,new Date(Date.now()-i*60000).toISOString());
  add.run('example/old',new Date(Date.now()-25*3600000).toISOString());
  delete require.cache[require.resolve('../electron/services/activity.cjs')];
  const a=require('../electron/services/activity.cjs');
  assert.equal(a.recentPushes({days:1}).length,51);
  assert.equal(a.recentPushes({days:1,limit:5}).length,5);
  assert.equal(a.recentPushes({days:7}).length,52);
});
test('popup escapes its content, does not take focus, and only its open link routes to the app',async t=>{
  const {EventEmitter}=require('node:events'),moduleApi=require('node:module');
  const original=moduleApi._load;
  let window,opened=0,visible=false;
  class Popup extends EventEmitter{
    constructor(opts){
      super();this.opts=opts;this.webContents=new EventEmitter();
      this.webContents.setWindowOpenHandler=()=>{};window=this;
    }
    loadURL(value){this.html=decodeURIComponent(value);this.emit('ready-to-show');return Promise.resolve();}
    setBounds(){}setAlwaysOnTop(){}showInactive(){visible=true;}
    isDestroyed(){return this.closed;}
    destroy(){this.closed=true;this.emit('closed');}
  }
  t.mock.method(moduleApi,'_load',function(id,...args){
    if(id==='electron')return {BrowserWindow:Popup,nativeTheme:{shouldUseDarkColors:true},screen:{getPrimaryDisplay:()=>({workArea:{x:0,y:0,width:1280,height:800}})}};
    return original.call(this,id,...args);
  });
  const {popup}=require('../electron/services/desktop-alert.cjs');
  const show=()=>popup({title:'<script>',body:'<b>hello</b>'},()=>opened++);
  assert.equal(await show(),'popup');assert.equal(visible,true);
  assert.equal(window.opts.webPreferences.javascript,false);assert(!window.html.includes('<script>'));
  assert(window.html.includes('&lt;b&gt;hello&lt;/b&gt;'));
  const click=path=>window.webContents.emit('will-navigate',{preventDefault(){}},'https://adret.invalid/'+path);
  click('dismiss');assert.equal(opened,0);assert(window.closed);
  await show();click('open');assert.equal(opened,1);assert(window.closed);
  // A link that can be dragged swallows the click as soon as the mouse moves a little.
  assert.match(window.html,/a,img\{-webkit-user-drag:none\}/);
  t.mock.timers.enable({apis:['setTimeout']});
  const lasts=async input=>{await popup({title:'a',body:'b',...input},()=>{});let s=0;while(!window.closed&&s<100){t.mock.timers.tick(1000);s++;}return s;};
  const actions=[{id:'dismiss',label:'Back to it'}];
  assert.equal(await lasts({}),15);assert.equal(await lasts({actions}),45);
  assert.equal(await lasts({actions,stay:15000}),15);
});

test('untimed leisure activity never asks for another leisure or rest break',t=>{
 const {a,now,sample,fg,settings}=coachingFixture(t);
 settings['activity.nudgeAfterMin']='10';
 sample(+now-15*60000,15,{...fg,category:'leisure'});
 assert.equal(a.reminder(now,null),undefined);
 sample(now,15,{...fg,title:'YouTube',category:'neutral'});
 assert.equal(a.reminder(new Date(+now+15*60000),null),undefined);
 sample(+now+15*60000,11,{exe:'code',title:'Parser',category:'productive'});
 assert.equal(a.reminder(new Date(+now+26*60000),null)?.type,'rest_prompt');
});

test('remote stop ignores a prior block and a response arriving after resume',()=>{
 const main=fs.readFileSync(require.resolve('../electron/main.cjs'),'utf8');
 const code=main.slice(main.indexOf('function focusStopTick()'),main.indexOf('setInterval(focusStopTick'));
 const vm=require('node:vm');let callback,stops=0;let timer={started_at:'2026-12-13T10:15:00Z'};
 let open=false;const box={db:{_db:()=>open?{}:null,getActiveTimer:()=>{assert.ok(open);return timer;},activeZenSession:()=>null},routine:{getFocusState:()=>({then:f=>{callback=f;return {catch(){}}}})},emergencyStopFocus:()=>stops++,lastHandledStopAt:''};
 vm.createContext(box);vm.runInContext(code,box);box.focusStopTick();assert.equal(callback,undefined);open=true;box.focusStopTick();callback({stop_requested_at:'2026-12-13T10:00:00Z'});assert.equal(stops,0);
 box.focusStopTick();timer={started_at:'2026-12-13T10:30:00Z'};callback({stop_requested_at:'2026-12-13T10:20:00Z'});assert.equal(stops,0);
 box.focusStopTick();callback({stop_requested_at:'2026-12-13T10:31:00Z'});assert.equal(stops,1);
});

test('activity bins conserve active and idle time across an hour and local midnight',()=>{
  const {d}=fixture();
  const a=require('../electron/services/attention.cjs');
  const day='2026-12-14';
  a.breakdown(1,day);
  const insert=d.prepare("INSERT INTO attention_samples VALUES (?,?,'brave','Coursework','productive','untimed',?,'')");
  const midnight=+new Date(day+'T00:00:00');
  for(const at of [midnight,midnight+3600000])insert.run(at-20000,at+30000,at+10000);
  const today=a.breakdown(1,day);
  assert.equal(today.edges.length,25);
  assert.deepEqual(today.items[0].topics[0].bins,{0:{active:30000,idle:20000},1:{active:10000,idle:20000}});
  for(const days of [7,30]){
    const range=a.breakdown(days,day),app=range.items[0];
    assert.equal(range.edges.length,days+1);
    assert.deepEqual(app.topics[0].bins,{[days-2]:{active:20000,idle:0},[days-1]:{active:40000,idle:40000}});
    assert.equal(app.active+app.idle,100000);
  }
});

test('foreground classification separates coursework, entertainment, and private titles in one browser',()=>{
  const {settings}=fixture();
  const file=require.resolve('../electron/services/activityTracker.cjs');
  delete require.cache[file];
  const {inferCategory}=require(file);
  const classify=title=>inferCategory('Brave.exe',title);
  assert.equal(classify('DBMS Lecture - YouTube'),'productive');
  assert.equal(classify('YouTube Shorts'),'distraction');
  assert.equal(classify('YouTube Music'),'leisure');
  assert.equal(classify('Compiler internals - arXiv'),'productive');
  assert.equal(classify('Private window - Instagram'),'distraction');
  assert.equal(classify('Private window - Bank account'),'neutral');
  assert.equal(classify('New tab'),'neutral');
  assert.equal(inferCategory('explorer','Steam'),'neutral');
  assert.equal(inferCategory('Code.exe','video.js'),'productive');
  settings['activity.overrides.brave']='productive';
  assert.equal(classify('Some page'),'productive');
  assert.equal(classify('YouTube Shorts'),'distraction');
  assert.equal(classify('Watch a film - JioHotstar - Brave'),'distraction');
  assert.equal(classify('Neural networks explained - YouTube - Brave'),'productive');
  delete require.cache[file];
});

test('Shield waits for sustained distractions and honors explicit rules and temporary exemptions',async()=>{
  fixture();
  const main=fs.readFileSync(path.join(__dirname,'../electron/main.cjs'),'utf8');
  const session={id:1,remaining_seconds:900,mode:'relaxed',allowed_apps:[],blocked_apps:[]};
  const log=[];
  let fg={app:'brave',title:'A private detail - YouTube',category:'distraction'},exempt=false,covers=0;
  const puzzle=require('../electron/services/puzzle.cjs');
  const {zenTick:tick,zenPuzzle:solve}=require('node:vm').runInNewContext(main.slice(main.indexOf('let zenPoll ='),main.indexOf('function finishZenSession('))+';({zenTick,zenPuzzle})',{
    require:n=>/zen-cover/.test(n)?{showing:()=>false,hide(){},show:()=>covers++}:/shield|close-watch/.test(n)?require('../electron/services/'+n.split('/').pop()):puzzle,Date,setTimeout,clearTimeout,activityTracker:{currentWindow:async()=>fg},attention:require('../electron/services/attention.cjs'),
    isSelf:require('../electron/brand.cjs').isSelf,accountability:{allowsApp:()=>exempt},focusMainWindow(){},emit(){},notifier:{fire(){}},mainWindow:null,
    db:{activeZenSession:()=>session,recordZenViolation:e=>{log.push(e);return session;}}
  });
  await tick();assert.equal(log.length,0);
  exempt=true;await tick();exempt=false;
  await tick();assert.equal(log.length,0);
  await tick();assert.equal(log[0].title,'YouTube');
  fg.title='Another tab - YouTube';await tick();assert.equal(log.length,1);
  exempt=true;session.blocked_apps=['brave'];
  fg.title='Private window - Gmail';await tick();
  assert.equal(log[1].reason,'blocked-app');assert.equal(log[1].title,'Window title hidden');
  fg.app='Adret.exe';session.allowed_apps=['code'];await tick();assert.equal(log.length,2);
  fg.app='brave';session.blocked_apps=[];await tick();assert.equal(log[2].reason,'outside-allowlist');
  // A solved puzzle opens that one app; a locked block has no way out.
  session.mode='locked';assert.equal(solve().expired,true);session.mode='strict';
  let q=solve();while(!q.done)q=solve({id:q.id,choice:puzzle._peek(q.id)});
  fg.title='Another page';await tick();assert.equal(log.length,3);
  assert.equal(covers,0);
  fg.app='steam';await tick();assert.equal(log.length,4);assert.equal(covers,1);
});

test('a reminder names the site, goes away when you return, and one answer opens that site only',async()=>{
  fixture();
  const main=fs.readFileSync(path.join(__dirname,'../electron/main.cjs'),'utf8');
  const session={id:7,remaining_seconds:900,mode:'relaxed',title:'Parser',allowed_apps:[],blocked_apps:[]};
  const log=[],cards=[];let fg,hidden=0,clock=1e12;
  class Now extends Date{static now(){return clock;}}
  const {zenTick,zenIsMine,zenWatch}=require('node:vm').runInNewContext(main.slice(main.indexOf('let zenPoll ='),main.indexOf('function finishZenSession('))+';({zenTick,zenIsMine,zenWatch})',{
    require:n=>/zen-cover/.test(n)?{showing:()=>false,hide(){},show(){assert.fail('a reminder never covers the screen');}}:/shield|close-watch/.test(n)?require('../electron/services/'+n.split('/').pop()):{dismiss(){hidden++;}},Date:Now,setTimeout,clearTimeout,activityTracker:{currentWindow:async()=>fg},attention:require('../electron/services/attention.cjs'),
    isSelf:require('../electron/brand.cjs').isSelf,accountability:{allowsApp:()=>false},emit(){},notifier:{fire:m=>cards.push(m)},mainWindow:null,
    db:{activeZenSession:()=>session,recordZenViolation:e=>{log.push(e);return session;}}
  });
  const see=async(title,category,times=2)=>{fg={app:'brave.exe',title:title+' - Brave',category};for(let i=0;i<times;i++){clock+=zenWatch.poll;await zenTick();}};
  await see('Funny cats - YouTube','distraction');
  assert.equal(cards.length,1);assert.match(cards[0].body,/^YouTube is not part/);assert.equal(cards[0].actions.map(a=>a.id).join(),'dismiss,mine');
  assert(zenWatch.close);const before=hidden;await see('Two Sum - LeetCode','productive',1);assert.equal(hidden,before+1);
  await see('Instagram','distraction');assert.equal(cards.length,2,'another site is a new detour');assert.equal(log[1].title,'Instagram');
  await see('More cats - YouTube','distraction',3);assert.equal(cards.length,3);
  zenIsMine(cards[2].payload);clock+=60000;
  await see('Even more cats - YouTube','distraction',4);assert.equal(cards.length,3);
  await see('Instagram','distraction',4);assert.equal(cards.length,4);
  session.id=8;await see('Cats - YouTube','distraction',3);assert.equal(cards.length,5,'the answer ends with its block');
});

test('repository comparison pins both turns to the selected local model even when a cloud model is configured',async()=>{
  const {settings}=fixture();
  settings['ollama.model']='other:cloud';
  settings['ollama.host']='http://localhost:11434';
  const ollama=require('../electron/services/ollama.cjs');
  const original=global.fetch,calls=[];
  global.fetch=async(url,opts)=>{
    calls.push({url,body:JSON.parse(opts.body)});
    return {ok:true,json:async()=>({message:{content:'sample answer'}})};
  };
  try{
    const params={target:{name:'target'},mine:{name:'mine'},model:'qwen3:4b-instruct-2507-q4_K_M'};
    assert.equal((await ollama.compareRepos(params)).content,'sample answer');
    assert.equal((await ollama.compareRepos({...params,question:'Why?',history:[{role:'assistant',content:'sample answer'}]})).ok,true);
    assert.equal((await ollama.compareRepos({...params,model:'other:cloud'})).ok,false);
    settings['ollama.host']='https://example.com';
    assert.equal((await ollama.compareRepos(params)).ok,false);
    assert.equal(calls.length,2);
    for(const call of calls){
      assert.equal(call.url,'http://localhost:11434/api/chat');
      assert.equal(call.body.model,params.model);
    }
  }finally{global.fetch=original;}
});

test('study library has two design levels, stable identities, public links and no implicit tasks',()=>{
  const {workspace,db}=fixture();
  workspace.list();
  const study=require('../electron/services/study.cjs');
  const rows=study.list();
  assert.equal(new Set(rows.map(r=>r.key)).size,rows.length);
  for(const level of ['Fresher','Experienced'])assert.equal(rows.filter(r=>r.type===level).length,20);
  assert.equal(rows.filter(r=>r.type==='Paper').length,14);
  for(const r of rows)if(r.url)assert.equal(new URL(r.url).protocol,'https:');
  assert.equal(db.listTasks().length,0);
  assert.throws(()=>study.change({action:'plan',key:'unknown'}));
  const key=rows[0].key;
  study.change({key,action:'note',note:'My design'});
  study.change({key,action:'done',checked:true});
  assert.throws(()=>study.change({key,action:'plan'}));
  study.change({key,action:'done',checked:false});
  const task=study.change({key,action:'plan'});
  assert.equal(study.change({key,action:'plan'}).id,task.id);
  assert.equal(db.listTasks().length,1);
  assert.equal(study.list()[0].note,'My design');
});

test('dated plans link the current day only, preserve past days and never overwrite notes on reimport',()=>{
  const {workspace,d,db}=fixture();
  workspace.list();
  const study=require('../electron/services/study.cjs');
  const {importPlan}=require('../electron/services/study-plan.cjs');
  const days=[1,2,3].map(n=>({key:'sample-'+n,date:'2026-12-0'+n,title:'Step '+n,steps:[[20,'Work'],[10,'Review']],minutes:30,question:'What changed?',goal:'Review'}));
  const plan={days,title:'Example',outcome:'Hand over'};
  const add=()=>d.transaction(()=>importPlan(d,plan,days[1].date,t=>db.createTask(t)))();
  const imported=add();
  const key=days[1].key;
  study.change({key,action:'note',note:'Saved report'});
  study.change({key,action:'check',index:1,checked:true});
  assert.throws(()=>study.change({key,action:'check',index:4,checked:true}));
  assert.equal(add().existing,true);
  const rows=study.list().filter(x=>x.lane===imported.lane);
  assert.deepEqual(rows.map(x=>!!x.taskId),[false,true,false]);
  assert.equal(rows[1].note,'Saved report');
  assert.deepEqual(rows[1].checks,[1]);
  assert.equal(workspace.milestones().length,1);
  d.prepare('UPDATE tasks SET completed=1 WHERE id=?').run(imported.id);
  assert(study.list().find(x=>x.key===key).done);
  study.change({key:days[2].key,action:'plan'});
  assert.equal(workspace.milestones().length,2);
  assert.equal(workspace.list().linkedTasks[0].title,'Step 3');
});

test('active projects are listed as tasks with their next step, and finishing one uses the linked task',()=>{
  const {workspace,db,d}=fixture();
  db.toggleTask=id=>d.prepare('UPDATE tasks SET completed=1-completed WHERE id=?').run(id);
  const [lane]=workspace.saveLane({title:'Compiler',kind:'project',status:'active',next_step:'Build parser',due:'2027-01-05'}).lanes;
  workspace.saveLane({title:'Old idea',kind:'project',status:'parked',next_step:'Later'});
  workspace.saveLane({title:'Reading',kind:'learning',status:'active',next_step:'Chapter 1'});
  let rows=workspace.list().projects;
  assert.deepEqual(rows.map(r=>[r.project,r.title,r.task_id,r.due]),[['Compiler','Build parser',null,'2027-01-05']]);
  assert.equal(workspace.list().tasks.length,0,'listing never creates tasks');
  assert.throws(()=>workspace.projectStep({lane:lane.id,title:'Stale'}),/changed/);
  const first=workspace.projectStep({lane:lane.id,title:'Build parser'});
  assert.equal(workspace.projectStep({lane:lane.id,title:'Build parser'}).id,first.id);
  assert.equal(workspace.list().projects[0].task_id,first.id);
  assert.equal(workspace.projectStep({lane:lane.id,title:'Build parser',done:true}).completed,true);
  rows=workspace.list().projects;
  assert.deepEqual([rows[0].title,rows[0].task_id,rows[0].started],['',null,true]);
  assert.throws(()=>workspace.projectStep({lane:lane.id,title:''}),/changed/);
  workspace.nextTask({id:lane.id,previous:'Build parser',step:'Add types'});
  assert.equal(workspace.list().projects[0].title,'Add types');
});
test('a project with a daily plan shows the day to work on, not the last linked step',()=>{
  const {workspace,d,db}=fixture();
  db.toggleTask=id=>d.prepare('UPDATE tasks SET completed=1-completed WHERE id=?').run(id);
  workspace.list();
  const study=require('../electron/services/study.cjs');
  const {importPlan}=require('../electron/services/study-plan.cjs');
  const days=[1,2,3,4,5].map(n=>({key:'p-'+n,date:'2026-12-0'+n,title:'Day '+n,steps:[[30,'Work']],minutes:30,question:'?',goal:'G'}));
  const {lane}=d.transaction(()=>importPlan(d,{days,title:'Internship',outcome:'Ship'},'2026-12-01',t=>db.createTask(t)))();
  const at=date=>workspace.projectSteps(d,date)[0];
  assert.equal(at('2026-12-01').title,'Day 1');
  study.change({key:'p-1',action:'done',checked:true});
  assert.equal(at('2026-12-01').title,'Day 2');
  assert.equal(at('2026-12-03').title,'Day 3');
  study.change({key:'p-3',action:'done',checked:true});
  study.change({key:'p-4',action:'done',checked:true});
  assert.deepEqual([at('2026-12-04').title,at('2026-12-04').due,at('2026-12-04').daily],['Day 5','2026-12-05',true]);
  assert.equal(at('2026-12-20').title,'Day 5','an unfinished last day stays until it is done');
  assert.equal(workspace.projectStep({lane,title:at(workspace.day()).title,done:true}).completed,true);
  assert.equal(study.list().find(x=>x.key==='p-5').done,true);
  assert.equal(at('2026-12-20').title,'','a skipped early day does not come back after later days are done');
  workspace.nextTask({id:lane,previous:'Day 5',step:'Write the report'});
  assert.equal(at('2026-12-20').title,'Write the report');
});

test('learning tracks reach Today in their own order, one sitting a day',()=>{
  const {workspace,d,db}=fixture();
  db.toggleTask=id=>d.prepare('UPDATE tasks SET completed=1-completed WHERE id=?').run(id);
  workspace.list();
  const {importTracks}=require('../electron/services/study-plan.cjs'),study=require('../electron/services/study.cjs');
  const every=[0,1,2,3,4,5,6];
  const make=(title,order,more={})=>({title,kind:'learning',minutes:45,weekdays:every,order,outcome:'O',
    items:[1,2].map(n=>({key:title+n,type:'T',title:title+' '+n,goal:'G',question:'?',steps:[[30,'Read'],[20,'Code']]})),...more});
  const tracks=[make('Beta',20),make('Alpha',10),make('Later',5,{status:'parked'})];
  importTracks(d,tracks);
  const rows=()=>workspace.list().projects,today=workspace.day();
  assert.deepEqual(rows().map(r=>[r.project,r.title,r.step,r.minutes]),[['Alpha','Alpha 1','Read',30],['Beta','Beta 1','Read',30]]);
  workspace.projectStep({lane:rows()[0].lane_id,title:'Alpha 1',done:true});
  assert.deepEqual(rows().map(r=>r.project),['Beta'],'finished for today');
  d.prepare("UPDATE study_items SET worked='2026-01-01'").run();
  assert.equal(rows()[0].step,'Code','the next sitting comes back another day');
  workspace.projectStep({lane:rows()[0].lane_id,title:'Alpha 1',done:true});
  assert.equal(study.list().find(x=>x.key==='Alpha1').done,true,'the last sitting finishes the item');
  d.prepare("UPDATE study_items SET worked=''").run();
  assert.equal(rows()[0].title,'Alpha 2');
  workspace.moveLane(rows()[1].lane_id,-1);
  assert.deepEqual(rows().map(r=>r.project),['Beta','Alpha'],'moves past the parked track');
  importTracks(d,tracks);
  assert.deepEqual([workspace.list().lanes.length,rows()[1].title],[3,'Alpha 2'],'loading again keeps progress');
  workspace.saveLane({title:'Exam work',kind:'project',status:'active',next_step:'Submit',due:today});
  assert.equal(rows()[0].project,'Exam work','a project due this week comes first');
  const lane=rows().find(r=>r.project==='Alpha').lane_id;
  workspace.saveLane({id:lane,weekdays:[(new Date(today+'T12:00:00').getDay()+1)%7]});
  assert.ok(!rows().some(r=>r.project==='Alpha'),'only on its planned days');
  require('../electron/services/workspace-schedule.cjs').saveBreak({title:'Reset',kind:'holiday',scope:'all',start_date:today,end_date:today});
  assert.deepEqual(rows().map(r=>r.project),['Exam work'],'time off hides every track');
});
test('contests skip division 1, show in Schedule, and remind twice',()=>{
  const {db,settings}=fixture();
  const contests=require('../electron/services/contests.cjs');
  const start=new Date(2027,0,7,20,5);
  const cf=contests.fromCodeforces([{id:1,name:'Round (Div. 1)',phase:'BEFORE',startTimeSeconds:+start/1000,durationSeconds:7200},
    {id:2,name:'Round (Div. 1 + Div. 2)',phase:'BEFORE',startTimeSeconds:+start/1000,durationSeconds:7200},{id:3,name:'Old (Div. 2)',phase:'FINISHED',startTimeSeconds:1,durationSeconds:7200}]);
  assert.deepEqual(cf.map(c=>c.id),['cf-2']);
  settings['contests.upcoming']=JSON.stringify({at:1,items:cf});
  assert.deepEqual(contests.events('2027-01-07').map(e=>[e.start_time,e.end_time]),[['20:05','22:05']]);
  const told=new Set(),ask=(...t)=>{const m=contests.due(new Date(2027,0,...t),k=>told.has(k));if(m)told.add(m.key);return m?.title;};
  assert.equal(ask(6,10),undefined);assert.equal(ask(6,21),'Register now');assert.equal(ask(7,9),undefined);
  assert.equal(ask(7,19,30),'Starts in 35 min');assert.equal(ask(7,19,40),undefined);assert.equal(ask(7,21),undefined);
});

test('contests: a site that is down keeps its list, and a round that began stays for two days',()=>{
  fixture();const {merge,justEnded}=require('../electron/services/contests.cjs');
  const now=1e12,H=3600e3,c=(id,h)=>({id,start:now+h*H,minutes:120});
  const known=[c('cf-1',-5),c('cf-old',-60),c('cf-2',4),c('lc-1',9)];
  assert.deepEqual(merge(known,{'cf-':[c('cf-3',2)],'lc-':undefined},now).map(x=>x.id),['cf-1','cf-3','lc-1']);
  assert.equal(justEnded(),false);
});
test('own coding profiles refresh after six hours, or two once a contest has ended',()=>{
  const {settings}=fixture();const {selfDue}=require('../electron/services/cp.cjs');
  const now=1e12,at=h=>new Date(now-h*3600e3).toISOString();
  assert.equal(selfDue(now),false);
  settings['cp.leetcode']='Demo';assert.equal(selfDue(now),true);
  const save=h=>settings['cp.self.cache']=JSON.stringify({leetcode:{ok:true,handle:'demo'},cached_at:at(h)});
  save(3);assert.equal(selfDue(now),false);save(7);assert.equal(selfDue(now),true);
  settings['contests.upcoming']=JSON.stringify({items:[{id:'cf-1',start:now-5*3600e3,minutes:120}]});
  save(3);assert.equal(selfDue(now),true);save(1);assert.equal(selfDue(now),false);
});
test('paused notifications stay quiet, streaks arrive as one alert, and the switch for a kind covers its relatives',t=>{
  const {settings,db}=fixture();
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-07T20:10:00')});
  delete require.cache[require.resolve('../electron/services/notifier.cjs')];
  const n=require('../electron/services/notifier.cjs');const shown=[];
  n.attach(class {static isSupported(){return true;}constructor(o){this.o=o;}on(k,f){if(k==='show')this.f=f;}show(){shown.push(this.o);this.f?.();}});
  n.setEnabled(true);
  n.pause(Date.now()+3600000);assert.equal(n.fire({title:'a',body:'b',kind:'personal'}),false);
  n.pause(0);assert.equal(n.fire({title:'a',body:'b',kind:'personal'}),true);
  n.setKindEnabled('class',false);assert.equal(n.fire({title:'a',body:'b',kind:'schedule'}),false);
  n.setKindEnabled('evening',false);
  assert.equal(n.fire({title:'a',body:'b',kind:'brief',payload:{kind:'evening'}}),false);
  assert.equal(n.fire({title:'a',body:'b',kind:'brief',payload:{kind:'morning'}}),true);
  assert.match(shown.at(-1).icon,/sun\.png$/);
  n.fire({title:'a',body:'b',kind:'contest',payload:{url:'https://codeforces.com/contests/1'}});
  assert.match(shown.at(-1).icon,/codeforces\.png$/);
});
test('drift counts across apps, and a check-in stays quiet while the block goes well',t=>{
 const {c,now,sample,db,d}=coachingFixture(t);
 const live={category:'productive',started_at:new Date(+now).toISOString(),planned_minutes:90,title:'Parser'};
 db.getActiveTimer=()=>live;
 const code={exe:'Code',title:'parser.c',category:'productive'},feed={exe:'Brave',title:'Reddit',category:'distraction'},game={exe:'steam',title:'Store',category:'neutral'};
 const a=require('../electron/services/focus-assist.cjs');a.state();
 d.prepare("INSERT INTO focus_intentions(started_at,title,outcome,checkin_minutes,checked_at) VALUES(?,?,?,?,?)").run(live.started_at,'Parser','Parser',10,live.started_at);
 sample(now,11,code,live);
 assert.equal(c.due(new Date(+now+11*60000)),null,'on task: no question');
 c.savePreferences({checkWhen:'always'});assert.equal(c.due(new Date(+now+11*60000)).type,'focus_check');c.savePreferences({checkWhen:'drift'});
 sample(+now+11*60000,1,feed,live);sample(+now+12*60000,1.5,game,live);
 const item=c.due(new Date(+now+13.5*60000));
 assert.equal(item.type,'drift_prompt');assert.match(item.message,/off this block, now in steam/);
});
test('after a detour the next look comes sooner, until the task has had five steady minutes',t=>{
 const {c,now,sample,db}=coachingFixture(t),attention=require('../electron/services/attention.cjs');
 const live={category:'productive',started_at:new Date(+now).toISOString(),planned_minutes:120,title:'Parser'};
 db.getActiveTimer=()=>live;
 const code={exe:'Code',title:'parser.c',category:'productive'},feed={exe:'Brave',title:'Reddit',category:'distraction'},at=m=>new Date(+now+m*60000);
 sample(now,4,feed,live);
 const first=c.due(at(4));assert.equal(first.type,'drift_prompt');assert(!attention.closely(at(4),live));
 c.delivered(first,at(4));c.respond({id:first.id,action:'back'},at(4));assert(attention.closely(at(4.1),live));
 sample(at(4),2,code,live);assert.equal(c.due(at(6)),null,'back on the task: quiet');assert(attention.closely(at(6),live),'and still looking');
 sample(at(6),1.5,feed,live);
 const second=c.due(at(7.5));assert.equal(second?.type,'drift_prompt','a minute is enough now');assert.notEqual(second.id,first.id);
 c.delivered(second,at(7.5));c.respond({id:second.id,action:'back'},at(7.5));
 sample(at(7.5),6,code,live);assert(!attention.closely(at(13.5),live),'calm again');
 sample(at(13.5),1.5,feed,live);assert.equal(c.due(at(15)),null,'and the usual patience is back');
});
test('finished tasks are cleared by age, and open ones are never touched',()=>{
  const {db,d}=fixture();db.deleteTask=id=>d.prepare('DELETE FROM tasks WHERE id=?').run(id);
  const tidy=require('../electron/services/tidy.cjs'),now=new Date(2026,11,28,12),ago=n=>new Date(+now-n*86400e3).toISOString();
  for(const n of [0,3,10,40]){const t=db.createTask({title:'Done '+n});d.prepare('UPDATE tasks SET completed=1,completed_at=? WHERE id=?').run(ago(n),t.id);}
  db.createTask({title:'Open'});const left=()=>d.prepare('SELECT title FROM tasks ORDER BY id').all().map(t=>t.title);
  assert.deepEqual(tidy.taskCounts(now),{all:4,week:2,month:1});
  assert.equal(tidy.clearTasks({days:30},now).count,1);assert.deepEqual(left(),['Done 0','Done 3','Done 10','Open']);
  assert.equal(tidy.clearTasks({days:0},now).count,3);assert.deepEqual(left(),['Open']);assert.throws(()=>tidy.clearTasks({days:1}),/Choose/);
});
test('deleting a project takes its open steps, and keeps the finished ones',()=>{
  const {workspace,db,d}=fixture();db.deleteTask=id=>d.prepare('DELETE FROM tasks WHERE id=?').run(id);db.toggleTask=id=>d.prepare('UPDATE tasks SET completed=1-completed WHERE id=?').run(id);
  const tidy=require('../electron/services/tidy.cjs');
  const lane=workspace.saveLane({title:'Site',kind:'project',status:'active',next_step:'Design'}).lanes[0].id,task=()=>workspace.milestones().find(m=>m.lane_id===lane&&m.current).id;
  workspace.nextTask(lane);const design=task();workspace.stepStatus({lane,task:design,done:true});
  workspace.nextTask({id:lane,previous:'Design',step:'Build'});const build=task();
  tidy.removeStep({lane,task:build});assert.equal(workspace.list().lanes[0].next_step,'');assert.throws(()=>tidy.removeStep({lane,task:build}),/already gone/);
  workspace.nextTask({id:lane,previous:'',step:'Ship'});
  assert.equal(tidy.removeLane(lane).title,'Site');assert.equal(workspace.list().lanes.length,0);
  assert.deepEqual(d.prepare('SELECT id,completed FROM tasks').all().map(t=>({...t})),[{id:design,completed:1}]);
  for(const [title,kind,status] of [['A','project','completed'],['B','project','active'],['C','learning','completed']])workspace.saveLane({title,kind,status});
  assert.equal(tidy.clearLanes('projects').count,1);assert.deepEqual(workspace.list().lanes.map(l=>l.title).sort(),['B','C']);assert.throws(()=>tidy.clearLanes('all'),/Choose/);
});
test('a track loses only the chosen item, and library items are safe',()=>{
  const {workspace,db,d}=fixture();db.deleteTask=id=>d.prepare('DELETE FROM tasks WHERE id=?').run(id);
  const tidy=require('../electron/services/tidy.cjs'),plan=require('../electron/services/study-plan.cjs');workspace.list();
  const item=(key,title)=>({key,title,goal:'g',type:'t',steps:[[25,'read']]});
  plan.importTracks(d,[{title:'Backend',kind:'learning',outcome:'',minutes:50,weekdays:[1],order:1,items:[item('b1','HTTP'),item('b2','Django')]}]);
  tidy.removeItem('b1');assert.equal(workspace.list().lanes[0].next_step,'Django');assert.throws(()=>tidy.removeItem('b1'),/library/);
  tidy.removeItem('b2');assert.equal(workspace.list().lanes[0].next_step,'');
});
test('a reminder becomes a card when Windows shows no notifications',async()=>{
  fixture();const n=require('../electron/services/notifier.cjs'),toasts=require('../electron/services/windows-toasts.cjs');
  const {EventEmitter}=require('node:events');let native=0,cards=0;
  n.attach(class extends EventEmitter{static isSupported(){return true;}show(){native++;this.emit('show');}},async()=>{cards++;return 'popup';});
  const switches=(all,own)=>toasts.refresh(async key=>key==='PushNotifications'?all:own,'win32');
  try{
    assert.equal(await switches(null,null),'on');assert.equal((await n.test()).channel,'windows');
    assert.equal(await switches(0,null),'off');assert.equal((await n.test()).channel,'popup');
    assert.equal(await switches(1,0),'app');assert.equal((await n.test()).channel,'popup');
    assert.deepEqual([native,cards],[1,2]);
    n.setMethod('windows');const refused=await n.test();
    assert.equal(refused.ok,false);assert.match(refused.error,/off in Windows/);assert.equal(native,1);
    assert.equal(await toasts.refresh(async()=>0,'linux'),'on');
  }finally{await switches(null,null);}
});
test('a break waits for a locked block to end, and "Keep going" lasts a full stretch',t=>{
  const {settings,db}=fixture();
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T15:00:00')});
  Object.assign(settings,{'activity.tracking':'1','activity.nudgeAfterMin':'45'});
  const a=require('../electron/services/attention.cjs'),c=require('../electron/services/accountability.cjs');
  const start=+new Date(),live={started_at:new Date(start).toISOString(),category:'productive',planned_minutes:240,title:'Parser'};
  db.getActiveTimer=()=>live;c.initialize();
  let at=0,session=null;db.activeZenSession=()=>session;
  const work=minutes=>{for(const until=at+minutes;at<until;at+=.5)a.sample({exe:'code',title:'Parser',category:'productive'},start+at*60000,0,60,live);return new Date(start+at*60000);};
  let now=work(50);
  session={mode:'locked',ends_at:new Date(+now+60000).toISOString()};assert.equal(c.due(now),null);
  session=null;const rest=c.due(now);assert.equal(rest.type,'rest_prompt');
  c.delivered(rest,now);c.respond({id:rest.id,action:'dismiss'},now);
  now=work(25);assert.equal(c.due(now),null);
  now=work(21);assert.equal(c.due(now)?.type,'rest_prompt');
});
