// Planning from the phone: the day, one slot, and what an answer proposed.
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const open=require('./db-fixture.cjs');
const iso=n=>{const d=new Date();d.setDate(d.getDate()+n);return new Date(+d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);};
async function hub(t){
  const f=await open(),{db}=f;
  db._db().exec('DELETE FROM tasks');
  const service=f.service('lan-hub'),did=[];
  const focus={start:p=>db.startTimer(p),extend:m=>{did.push(m);return db.extendTimer(m)||{ok:true};},stop:()=>{did.push('stop');db.clearTimer();return {ok:true};}};
  service._hooks({focus,onChange:()=>{}});
  const server=http.createServer((q,s)=>service._handle(q,s));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>{server.close();f.close();});
  const base='http://127.0.0.1:'+server.address().port;let token='';
  const post=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
  token=(await post('/pair',{code:(await service.newCode()).code.code,device_name:'Phone'})).token;
  const add=(title,deadline)=>db.createTask({title,deadline,estimated_minutes:30,kind:'task',category:'Personal',priority:3});
  return {...f,post,add,did};
}
test('a day planned from the phone is saved without what was left out, and can be undone',async t=>{
  const {post,add}=await hub(t),day=iso(1);
  add('Lab report',day);add('Read chapter 4',day);
  const plan=await post('/desk/plan/day',{date:day}),mine=plan.rows.filter(r=>!r.fixed);
  assert.deepEqual(mine.map(r=>r.title).sort(),['Lab report','Read chapter 4']);
  const saved=await post('/desk/plan/save',{out:[mine[0].start]});
  assert.equal(saved.ids.length,1);
  assert.deepEqual(saved.blocks.map(b=>[b.date,b.title]),[[day,mine[1].title]]);
  assert.match(saved.blocks[0].task_id,/^desktop-task-\d+$/,'the phone can start the task itself');
  assert.deepEqual((await post('/desk/plan/undo',{ids:saved.ids})).blocks,[]);
  assert.ok((await post('/desk/plan/save',{})).status>=400,'a plan is saved once');
});
test('typing a time on the phone offers a slot, and a plain task does not',async t=>{
  const {post}=await hub(t);
  const read=await post('/quick/read',{text:'gym tomorrow 7am to 8am'});
  assert.deepEqual(read.slot,{title:'Gym',detail:'Tomorrow, 07:00 to 08:00'});
  assert.equal((await post('/quick/read',{text:'buy milk'})).slot,undefined);
  assert.equal((await post('/quick/read',{text:'plan my day tomorrow'})).day,iso(1));
  const saved=await post('/quick/slot',{text:'gym tomorrow 7am to 8am'});
  assert.equal(saved.label,'Gym: Tomorrow, 07:00 to 08:00');assert.equal(saved.blocks[0].start,'07:00');
  assert.equal((await post('/quick/slot',{text:'buy milk'})).status,422);
});
test('what an answer proposed is carried out once, and only for that answer',async t=>{
  const {post,db,did}=await hub(t);
  const asked=await post('/quick/ask',{text:'remind me tomorrow at 9 to call the bank'});
  assert.deepEqual([asked.draft.kind,asked.draft.title,asked.draft.tile],['do','call the bank','bell']);
  assert.equal((await post('/quick/do',{reply:'something else'})).status,409);
  assert.ok((await post('/quick/do',{reply:asked.reply})).label);
  assert.equal((await post('/quick/do',{reply:asked.reply})).status,409);
  db.startTimer({title:'Lab report',planned_minutes:30});
  const more=await post('/quick/ask',{text:'10 more minutes'});
  assert.equal(more.draft.action,'Extend');
  assert.ok((await post('/quick/do',{reply:more.reply})).label);assert.deepEqual(did,[10]);
});
