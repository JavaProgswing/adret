const test=require('node:test');const assert=require('node:assert/strict');const crypto=require('node:crypto');
const fixture=require('./db-fixture.cjs');
async function setup(t){
  const f=await fixture();t.after(()=>f.close());
  const desk=f.service('phone-desk'),device={id:'lan_1',hash:crypto.createHash('sha256').update('token').digest('hex')};
  const seen=[];const hooks={onChange:()=>seen.push('change'),onJournalEdit:d=>seen.push(d)};
  const task=id=>f.db.rawTask(Number(String(id).replace('desktop-task-','')))||null;
  return {...f,seen,device,run:(what,body)=>desk.run(what,body,{device,hooks,task})};
}
// The phone's half of the journal link.
function phone(token='token'){
  const pair=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});let key,n=0;
  const seal=v=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,c.update(JSON.stringify(v)),c.final(),c.getAuthTag()]).toString('base64');};
  return {
    meet(pub){const secret=crypto.diffieHellman({privateKey:pair.privateKey,publicKey:crypto.createPublicKey({key:Buffer.from(pub,'base64'),format:'der',type:'spki'})});
      key=Buffer.from(crypto.hkdfSync('sha256',secret,crypto.createHash('sha256').update(token).digest(),'adret journal',32));return pair.publicKey.export({format:'der',type:'spki'}).toString('base64');},
    say:v=>seal({n:++n,...v}),again:v=>seal({n,...v}),
    read(box){const b=Buffer.from(box,'base64'),d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));return JSON.parse(Buffer.concat([d.update(b.subarray(12,-16)),d.final()]));},
  };
}
async function unlock(run,passcode){
  const p=phone(),hi=await run('journal/hello',{}),pub=p.meet(hi.pub);
  const r=await run('journal/open',{id:hi.id,pub,box:p.say({passcode})});
  return {p,id:hi.id,r};
}
test('notes can be listed, opened, saved and ticked, and newer text is never overwritten',async t=>{
  const {run}=await setup(t);
  const made=await run('notes/create',{title:'Trip',body:'# Trip\n- [ ] Tickets\n- [x] Bag\n'});
  const list=await run('notes/list',{});
  assert.equal(list.notes[0].title,'Trip');assert.equal(list.notes[0].boxes,2);assert.equal(list.notes[0].done,1);assert.equal(list.notes[0].preview,'Tickets Bag');
  const ticked=await run('notes/line',{id:made.id,action:'tick',line:1,raw:'- [ ] Tickets'});
  assert.match(ticked.note.body,/- \[x\] Tickets/);
  const stale=await run('notes/save',{id:made.id,base:made.body,body:'lost'});
  assert.equal(stale.changed,true);assert.match(stale.note.body,/Tickets/);
  const saved=await run('notes/save',{id:made.id,base:stale.note.body,body:'New text'});
  assert.equal(saved.note.body,'New text');
  assert.match((await run('notes/append',{id:made.id,text:'More'})).note.body,/New text\n\nMore/);
  await assert.rejects(run('notes/open',{id:9999}),/moved or deleted/);
  await assert.rejects(run('notes/create',{title:' '}),/Write something/);
});
test('time is logged once, also for a task that is already done',async t=>{
  const {run,db,seen}=await setup(t),task=db.createTask({title:'Lab report',category:'Study'});db.toggleTask(task.id);
  const end=new Date(Date.now()-3600e3).toISOString();
  assert.equal((await run('log',{task_id:'desktop-task-'+task.id,minutes:30,end})).minutes,30);
  assert.deepEqual(seen,['change']);
  assert.equal(db._db().prepare('SELECT task_id FROM timer_segments').get().task_id,task.id);
  await assert.rejects(run('log',{title:'Again',minutes:30,end}),/overlaps/);
  const day=await run('time',{});
  assert.ok(day.rows.length<=1);
  assert.equal(typeof day.totals.productive,'number');
});
test('protection can be read and changed, and a refusal from the PC is passed on',async t=>{
  const f=await setup(t);
  const s=await f.run('shield/save',{mode:'strict',skip:['games'],blocked:['Steam']});
  assert.equal(s.mode,'strict');assert.deepEqual(s.blocked,['steam']);assert.equal(s.groups.find(g=>g.key==='games').on,false);
  await assert.rejects(f.run('shield/save',{mode:'maximum'}),/how strict/);
  const desk=f.service('phone-desk');
  await assert.rejects(desk.run('shield/save',{mode:'off'},{device:f.device,hooks:{shieldSave:()=>({ok:false,error:'The rules are fixed until this block ends.'})}}),/fixed/);
});
test('a past day names its tasks by the ids the phone knows',async t=>{
  const {run,db}=await setup(t);
  const day=n=>{const d=new Date(Date.now()+n*864e5);return new Date(+d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);};
  const task=db.createTask({title:'Essay',category:'Study',deadline:day(-1)});
  const s=await run('day',{date:day(-1)});
  assert.equal(s.open[0].task.id,'desktop-task-'+task.id);assert.equal(s.open[0].to,day(0));
  await assert.rejects(run('day',{date:'yesterday'}),/Bad date/);
  await assert.rejects(run('constructor',{}),/Update the app/);
});
test('the journal opens only with the passcode, sealed, and no message counts twice',async t=>{
  const {run,db,seen}=await setup(t);
  await assert.rejects(unlock(run,'x'),/Set a journal passcode/);
  db.setDayNotePasscode('4321');db.upsertDayNote({date:'2026-01-02',body:'A quiet day.',isPrivate:true});
  await assert.rejects(unlock(run,'1111'),/Wrong passcode/);
  const {p,id,r}=await unlock(run,'4321');
  assert.equal(p.read(r.box).ok,true);
  const ask=async v=>p.read((await run('journal/call',{id,box:p.say(v)})).box);
  const sent=await run('journal/call',{id,box:p.say({do:'day',date:'2026-01-02'})});
  assert.ok(!JSON.stringify(sent).includes('quiet'));assert.equal(p.read(sent.box).body,'A quiet day.');
  assert.equal((await ask({do:'days'})).days[0].date,'2026-01-02');
  assert.equal((await ask({do:'save',date:'2026-01-02',base:'A quiet day.',body:'A loud day.'})).body,'A loud day.');
  assert.deepEqual(seen,['2026-01-02']);
  const clash=await ask({do:'save',date:'2026-01-02',base:'A quiet day.',body:'Lost'});
  assert.equal(clash.changed,true);assert.equal(db.getDayNote('2026-01-02').body,'A loud day.');
  await assert.rejects(run('journal/call',{id,box:p.again({do:'days'})}),/intact/);
  await ask({do:'lock'});
  await assert.rejects(ask({do:'days'}),/locked/);
});
test('guessing the journal passcode is cut off after five tries',async t=>{
  const {run,db}=await setup(t);db.setDayNotePasscode('4321');
  for(let i=0;i<5;i++)await assert.rejects(unlock(run,'000'+i),/Wrong passcode/);
  await assert.rejects(unlock(run,'4321'),/Too many tries/);
});
test('task details travel both ways and an archived task stays finished',async t=>{
  const {db,service}=await setup(t),phone=service('phone-tasks'),task=db.createTask({title:'Read',category:'Study'});
  db.updateTask(task.id,phone.patchFrom({title:'Read',payload:{details:'Chapter 4 only'}}));
  assert.equal(phone.shape(db.rawTask(task.id)).payload.details,'Chapter 4 only');
  db.updateTask(task.id,phone.patchFrom({title:'Read',payload:{priority:2}}));
  assert.equal(db.rawTask(task.id).description,'Chapter 4 only');
  db.toggleTask(task.id);phone.finishedAt(task.id,{status:'done',payload:{completed_at:'2026-01-05T10:00:00Z'}});
  assert.equal(phone.shape(db.rawTask(task.id)).payload.completed_at,'2026-01-05T10:00:00.000Z');
});
