const test=require('node:test');const assert=require('node:assert/strict');
const fixture=require('./db-fixture.cjs');
async function setup(t){
  const f=await fixture();t.after(()=>f.close());
  return {...f,phone:f.service('phone-tasks')};
}
test('a phone edit is applied once and never over newer desktop work',async t=>{
  const {db,phone}=await setup(t),task=db.createTask({title:'Lab report',category:'Personal'});
  const id='desktop-task-'+task.id,at='2026-12-24T10:00:00Z';
  const row={id,title:'Lab report 2',status:'open',due_at:'2026-12-26T18:30:00',payload:{edited_at:at,priority:1,category:'Study',steps:[{t:'Outline',d:1},{t:'Write'}],remind_minutes:60,look:{icon:'pen',hue:40}}};
  assert.equal(phone.adopt([{...row,payload:{}}]),0);
  assert.equal(phone.adopt([row]),1);
  const saved=db.rawTask(task.id);
  assert.equal(saved.title,'Lab report 2');assert.equal(saved.priority,1);assert.equal(saved.remind_minutes,60);
  assert.equal(saved.deadline,new Date('2026-12-26T18:30:00').toISOString());
  const back=phone.shape(saved);
  assert.equal(back.due_at,'2026-12-26T18:30:00');assert.deepEqual(back.payload.steps,[{t:'Outline',d:1},{t:'Write'}]);assert.deepEqual(back.payload.look,{icon:'pen',hue:40});
  db.updateTask(task.id,{title:'Renamed here'});
  assert.equal(phone.adopt([row]),0);assert.equal(db.rawTask(task.id).title,'Renamed here');
  assert.equal(phone.adopt([{...row,status:'done',payload:{edited_at:'2026-12-24T11:00:00Z'}}]),1);assert.equal(!!db.rawTask(task.id).completed,true);
  assert.equal(phone.adopt([{...row,status:'deleted',payload:{edited_at:'2026-12-24T12:00:00Z'}}]),1);assert.equal(db.rawTask(task.id)||null,null);
});
test('an older phone app cannot clear fields it does not know',async t=>{
  const {db,phone}=await setup(t),task=db.createTask({title:'Read',category:'Study',steps:[{t:'Chapter 1'}],remind_minutes:30});
  db.updateTask(task.id,phone.patchFrom({title:'Read more',due_at:'2026-12-30',payload:{priority:2}}));
  const row=phone.shape(db.rawTask(task.id));
  assert.equal(row.title,'Read more');assert.equal(row.payload.steps.length,1);assert.equal(row.payload.remind_minutes,30);assert.equal(row.payload.category,'Study');
});
test('a task made on the phone keeps its id, and suggestions name tasks by it',async t=>{
  const {db,phone}=await setup(t);
  const day=n=>{const d=new Date(Date.now()+n*864e5);return new Date(+d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);};
  const task=db.createTask({title:'Buy milk',category:'Personal',deadline:day(-2)});db.setSetting('cloudtask.map.task_abc',String(task.id));
  const [row]=phone.shapeAll([db.rawTask(task.id)]);
  assert.equal(row.id,'task_abc');assert.equal(row.source,'mobile');
  const tip=phone.tips().find(x=>x.changes);
  assert.equal(tip.changes[0].id,'task_abc');assert.ok(tip.changes[0].patch.due_at>=day(0));
});
