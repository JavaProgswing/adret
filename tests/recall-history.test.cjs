const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const {DatabaseSync}=require('node:sqlite');
let d;const load=Module._load;
Module._load=function(name,...rest){return /db\.cjs$/.test(name)?{_db:()=>d,getSetting:()=>null,setSetting(){}}:load.call(this,name,...rest);};
const recaps=require('../electron/services/recall-history.cjs');
const now=new Date(2026,11,28,12);
function fresh(){
  d=new DatabaseSync(':memory:');
  d.exec('CREATE TABLE recall_summaries(id INTEGER PRIMARY KEY,date TEXT,started_at TEXT,ended_at TEXT,summary TEXT,transcript TEXT,frames_json TEXT,focus_task TEXT,verdict TEXT,next_step TEXT,focus_block TEXT)');
}
const add=(daysAgo,hour,min,{summary='Wrote code.',task='Graphs',verdict=null,frames='[]'}={})=>{
  const at=new Date(2026,11,28-daysAgo,hour);
  d.prepare('INSERT INTO recall_summaries(started_at,ended_at,summary,focus_task,verdict,frames_json) VALUES(?,?,?,?,?,?)').run(at.toISOString(),new Date(+at+min*60e3).toISOString(),summary,task,verdict,frames);
};
test('failed recaps are counted apart and never shown',()=>{
  fresh();add(1,10,60);add(2,10,30,{summary:'Summary failed: no model'});add(3,10,30,{summary:''});
  const h=recaps.history();assert.deepEqual([h.count,h.failed,h.minutes],[1,2,60]);
  assert.equal(recaps.page().length,1);
});
test('the drift hour is named only when it happened often enough',()=>{
  fresh();add(1,22,30,{verdict:'drifted'});add(2,22,30,{verdict:'drifted'});
  assert.equal(recaps.history().drift,undefined);
  add(3,23,30,{verdict:'on-track'});add(4,10,90,{verdict:'on-track',task:'Notes'});add(5,1,30,{verdict:'drifted'});
  const h=recaps.history();assert.deepEqual(h.drift,{part:'at night',off:3,all:4});
  assert.deepEqual([h.onTrack,h.judged],[2,5]);assert.equal(h.tasks[0].name,'Graphs');assert.equal(h.tasks[0].times,4);
});
test('each clean-up takes only what it says',()=>{
  const fill=()=>{fresh();add(1,10,30,{frames:'[{"b64":"eA==","mime":"image/png"}]'});add(40,10,30);add(100,10,30);add(2,10,30,{summary:'Summary failed: x'});};
  const remove=id=>d.prepare('DELETE FROM recall_summaries WHERE id=?').run(id),left=()=>d.prepare('SELECT COUNT(*) n FROM recall_summaries').get().n;
  fill();assert.deepEqual(recaps.counts(now),{failed:1,month:2,quarter:1,pictures:1,all:4});
  for(const [what,stay] of [['failed',3],['month',2],['quarter',3],['pictures',4],['all',0]]){fill();recaps.clean(what,remove,now);assert.equal(left(),stay,what);}
  fill();assert.match(recaps.page()[0].shot,/^data:image\/png/);recaps.clean('pictures',remove,now);assert.equal(recaps.page()[0].shot,null);
  assert.throws(()=>recaps.clean('everything',remove),/Choose/);
  d=new DatabaseSync(':memory:');assert.equal(recaps.history().count,0);assert.deepEqual(recaps.page(),[]);
});
test('a focus block finds its own recap, older ones by their time',()=>{
  fresh();add(1,10,30,{summary:'Old one.'});add(1,14,30,{summary:'New one.'});
  const at=h=>new Date(2026,11,27,h).toISOString();
  d.prepare('UPDATE recall_summaries SET focus_block=? WHERE summary=?').run(at(13),'New one.');
  const found=recaps.blocks([{start:at(10),end:at(11)},{start:at(13),end:at(15)},{start:at(14),end:at(15)},{}]);
  assert.equal(found[at(10)].summary,'Old one.');assert.equal(found[at(13)].summary,'New one.');assert.equal(found[at(14)],undefined);
  assert.deepEqual(recaps.blocks(null),{});
});
test('an opened recap has its pictures and the apps that were in front',()=>{
  fresh();add(1,10,30,{frames:'[{"b64":"eA==","ts":"2026-12-27T10:05:00.000Z"},{"ts":"no picture"}]'});
  const attention=require('../electron/services/attention.cjs'),from=+new Date(2026,11,27,10),min=60e3;attention.during(0,1);
  const put=(start,mins,app,idle=0)=>d.prepare("INSERT INTO attention_samples(start_ms,end_ms,app,topic,category,mode,idle_from,assessment) VALUES(?,?,?,'Graphs','productive','productive',?,'')")
    .run(from+start*min,from+(start+mins)*min,app,from+(start+mins-idle)*min);
  put(0,10,'code.exe');put(10,5,'obsidian.exe',2);put(40,10,'later.exe');
  const r=recaps.one(1);
  assert.deepEqual(r.shots,[{at:'2026-12-27T10:05:00.000Z',src:'data:image/jpeg;base64,eA=='}]);assert.equal(r.frames_json,undefined);
  assert.deepEqual(r.log.apps.map(a=>a.ms/min),[10,3]);assert.equal(r.log.away,2*min);
  assert.equal(recaps.one(99),null);
});
