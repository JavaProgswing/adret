// What a recap is made from, who judges it, and what the phone gets to see of it.
const test=require('node:test'),assert=require('node:assert/strict');
const open=require('./db-fixture.cjs');
const MIN=60_000,T0=Date.parse('2026-12-30T08:00:00Z'),at=m=>new Date(T0+m*MIN).toISOString();
async function app(t){
  const f=await open();t.after(f.close);
  f.service('recall').recentSummaries(1);
  f.service('attention').during(0,1);
  const put=f.db._db().prepare('INSERT INTO attention_samples(start_ms,end_ms,app,topic,category,mode,idle_from,assessment) VALUES(?,?,?,?,?,?,?,?)');
  /** Samples of half a minute; `kind` is on, off or away. */
  const log=(from,to,kind,name='code')=>{for(let a=T0+from*MIN;a<T0+to*MIN;a+=MIN/2)put.run(a,a+MIN/2,name,kind==='off'?'YouTube':'Graphs',kind==='off'?'distraction':'productive','productive',kind==='away'?a:a+MIN/2,'');};
  const recap=(from,to,more={})=>f.db._db().prepare('INSERT INTO recall_summaries(date,started_at,ended_at,frame_count,summary,source,created_at,frames_json,focus_task,verdict,next_step) VALUES(?,?,?,3,?,?,?,?,?,?,?)')
    .run('2026-12-30',at(from),at(to),more.summary??'You wrote code.','desktop',at(to),more.frames||'[]',more.task===undefined?'Graphs':more.task,more.verdict||null,more.next||null).lastInsertRowid;
  return {...f,log,recap};
}
const chapter={at:at(1),to:at(9),app:'brave.exe',site:'a.org',name:'Shortest paths',heads:['Shortest paths','Relaxation'],text:['Relaxation lowers the distance of a vertex','Every edge is relaxed once per round','The queue holds vertices by distance'],looks:3};

test('the time of a block is one line without gaps between equal parts',async t=>{
  const {service,log}=await app(t);
  log(0,10,'on');log(10,12,'off','brave');log(12,20,'away');log(20,30,'on');
  const d=service('attention').during(T0,T0+30*MIN);
  assert.deepEqual(d.strip.map(s=>[s.kind,(s.to-s.from)/MIN]),[['on',10],['off',2],['away',8],['on',10]]);
  assert.equal(d.off,2*MIN);
});
test('a recap says what was read, and a sentence about nothing seen is dropped',async t=>{
  const {service}=await app(t),model=service('recall-model');let asked;
  model.write=async q=>{asked=q;return {ok:true,model:'local',summary:'You read about shortest paths and relaxation. You also booked a flight to Lisbon.'};};
  const r=await service('recall-write').write({chapters:[chapter],known:null,task:'Graphs',canRead:true});
  assert.match(asked.notes,/Relaxation lowers the distance/);
  assert.match(r.text,/shortest paths/);assert.doesNotMatch(r.text,/Lisbon/);assert.equal(r.model,'local');
});
test('without a model the pages and the app log still make a recap',async t=>{
  const {service,log}=await app(t),model=service('recall-model');
  model.write=async()=>({ok:false,summary:'Summary failed: not running'});
  log(0,20,'on');
  const w=service('recall-write'),r=await w.write({chapters:[chapter],known:w.logOf(at(0),at(20)),task:'Graphs',canRead:true});
  assert.equal(r.model,null);assert.doesNotMatch(r.text,/failed/);assert.match(r.text,/Shortest paths/);
  assert.equal((await w.write({})).text,'The screen did not change.');
});
test('older verdicts are judged once by the log, and kept where the log is gone',async t=>{
  const {service,log,recap,db}=await app(t);
  log(0,28,'on');log(28,30,'off','brave');log(100,110,'on');log(110,125,'off','brave');
  const good=recap(0,30,{verdict:'drifted',next:'Stay focused!'}),bad=recap(100,125,{verdict:'on-track'}),old=recap(-9000,-8970,{verdict:'drifted'});
  const again=service('recall-again');again.judgeOld();
  const get=id=>db._db().prepare('SELECT verdict,next_step FROM recall_summaries WHERE id=?').get(id);
  assert.deepEqual([good,bad,old].map(id=>get(id).verdict),['on-track','drifted','drifted']);
  assert.equal(get(good).next_step,null,'advice from the model is gone');
  db._db().prepare("UPDATE recall_summaries SET verdict='drifted' WHERE id=?").run(good);again.judgeOld();
  assert.equal(get(good).verdict,'drifted','only once');
});
test('a recap can be written again from the log, and says so when nothing is left',async t=>{
  const {service,log,recap,db}=await app(t);
  service('recall-model').write=async()=>({ok:false,summary:'Summary failed: not running'});
  log(0,30,'on');
  const id=recap(0,30,{summary:'Something wrong',verdict:'drifted'}),gone=recap(-9000,-8970);
  const again=service('recall-again');
  assert.deepEqual(await again.again(id),{ok:true});
  const row=db._db().prepare('SELECT summary,verdict FROM recall_summaries WHERE id=?').get(id);
  assert.match(row.summary,/Mostly/);assert.equal(row.verdict,'on-track');
  assert.equal((await again.again(gone)).ok,false);assert.equal((await again.again(9999)).ok,false);
});
test('the phone sees recaps only while that is switched on, and can delete them',async t=>{
  const {service,log,recap,db}=await app(t),desk=service('phone-desk'),run=(what,body={})=>desk.run(what,body,{device:{id:'p'},hooks:{}});
  service('recall-pictures').pick=f=>f;
  log(0,20,'on');log(20,30,'off','brave');
  const id=recap(0,30,{summary:'The user wrote **code**.\nVERDICT: on-track',verdict:'on-track',next:'Heaps',frames:JSON.stringify([{ts:at(1),b64:'QUJD'}])});
  const {recaps,live}=await run('recaps/list');
  assert.equal(live,null);assert.deepEqual([recaps[0].id,recaps[0].title,recaps[0].line,recaps[0].verdict],[id,'Graphs','You wrote code.','on-track']);
  const one=await run('recaps/open',{id});
  assert.deepEqual(one.strip.map(s=>[s.kind,Math.round(s.at*100),Math.round(s.size*100)]),[['on',0,67],['off',67,33]]);
  assert.equal(one.next,'Heaps');assert.deepEqual(one.pictures,[{ts:at(1),b64:'QUJD'}]);
  db.setSetting('recall.sync','0');
  assert.deepEqual(await run('recaps/list'),{off:true,recaps:[]});await assert.rejects(run('recaps/open',{id}),/deleted/);
  db.setSetting('recall.sync','1');
  await run('recaps/remove',{id});assert.equal((await run('recaps/list')).recaps.length,0);
});
test('watching a video counts as being here, a page left open does not',async t=>{
  const {service}=await app(t),{watching}=service('activityTracker');
  assert.equal(watching({exe:'brave.exe',awake:true},600),true);assert.equal(watching({exe:'vlc.exe',awake:true},600),true);
  assert.equal(watching({exe:'brave.exe',awake:false},600),false);assert.equal(watching({exe:'code.exe',awake:true},600),false);
  assert.equal(watching({exe:'brave.exe',awake:true},46*60),false,'not for hours');
});
