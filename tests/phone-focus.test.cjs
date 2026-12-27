const test=require('node:test');const assert=require('node:assert/strict');
const fixture=require('./db-fixture.cjs');
async function setup(t){
  const f=await fixture();t.after(()=>f.close());
  const {db}=f,focus=f.service('focus-assist'),phone=f.service('phone-focus');
  const use={
    start:input=>focus.start(input,p=>db.startTimer(p)),
    extend:minutes=>db.extendTimer(minutes),
    stop:at=>{if(db.activeZenSession()?.mode==='locked')return {ok:false,error:'Locked'};assert.equal(db.getActiveTimer().started_at,at);db.clearTimer();return {ok:true};},
  };
  return {...f,phone,run:(action,more)=>phone.control({action,...more},use)};
}
test('the phone starts, extends, pauses, resumes and stops a block on the PC',async t=>{
  const {db,run,phone}=await setup(t),task=db.createTask({title:'Lab report',category:'Study'});
  assert.deepEqual(await run('state'),{running:null,paused:null});
  let s=await run('start',{title:'Lab report',task_id:task.id,minutes:45});
  assert.equal(s.running.kind,'focus');assert.equal(s.running.minutes,45);assert.equal(s.running.can_break,true);assert.equal(db.getActiveTimer().task_id,task.id);
  await assert.rejects(run('start',{title:'Other',minutes:25}),/already running/);
  s=await run('extend',{minutes:10});assert.equal(s.running.minutes,55);
  s=await run('break',{minutes:5});
  assert.equal(s.running.kind,'break');assert.equal(s.running.can_break,false);assert.deepEqual(s.paused,{title:'Lab report',minutes:55});
  s=await run('extend',{minutes:5});assert.equal(s.running.minutes,10);assert.ok(s.paused);
  s=await run('resume');
  assert.equal(s.running.title,'Lab report');assert.equal(s.running.minutes,55);assert.equal(s.paused,null);assert.equal(db.getActiveTimer().task_id,task.id);
  s=await run('stop');assert.deepEqual(s,{running:null,paused:null});
  await assert.rejects(run('stop'),/Nothing is running/);await assert.rejects(run('resume'),/no block/);
});
test('a finished break still offers the way back, for a while',async t=>{
  const {db,run,phone}=await setup(t);
  await run('start',{title:'Graphs',minutes:25});await run('break',{minutes:5});
  db.clearTimer();
  assert.equal(phone.state().paused.title,'Graphs');
  assert.equal(phone.state(Date.now()+60*60_000).paused,null);
  db.startTimer({title:'Something else',planned_minutes:25,kind:'task'});
  assert.equal(phone.state().paused,null);
});
test('protected blocks and bad input are refused',async t=>{
  const {db,run}=await setup(t);
  await assert.rejects(run('start',{title:'x',minutes:2}),/5 to 240/);await assert.rejects(run('reboot'),/Unknown/);
  await run('start',{title:'Deep',minutes:50});
  db.startZenSession({title:'Deep',mode:'locked',planned_minutes:50});
  await assert.rejects(run('break'),/protected/);await assert.rejects(run('stop'),/Locked/);
  assert.equal((await run('state')).running.locked,true);
});
