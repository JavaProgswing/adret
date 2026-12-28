const test=require('node:test'),assert=require('node:assert/strict');
const {carry,plan,thin,spread,worth,known,notes,plain,judge,KEEP}=require('../electron/services/recall-focus.cjs');
const timer={category:'productive',planned_minutes:50,title:'Graphs'};

test('a focus block is recorded only when asked for, and lightly',()=>{
  const p=plan({timer,on:true});
  assert.equal(p.windowMinutes,50);assert.equal(p.intervalSeconds,60);assert.equal(p.focusTask,'Graphs');
  assert.equal(p.audio,false);assert.equal(p.light,true);
  for(const no of [{on:false},{on:true,timer:{...timer,category:'rest'}},{on:true,timer:{...timer,planned_minutes:5}},{on:true,timer:null}])
    assert.equal(plan({timer,...no}),null);
});
test('after a restart only the rest of the block is watched',()=>{
  const now=Date.parse('2027-01-04T10:00:00Z'),began=m=>({...timer,started_at:new Date(now-m*60000).toISOString()});
  assert.equal(plan({timer:began(20),on:true,now}).windowMinutes,30);
  assert.equal(plan({timer:began(20),on:true,now}).block,began(20).started_at);
  assert.equal(plan({timer:began(60),on:true,now}),null);
});
test('the older switch carries over once, and never overrules the new one',()=>{
  const made=start=>{const s={...start};return {s,getSetting:k=>s[k]??null,setSetting:(k,v)=>{s[k]=v;}};};
  const had=made({'recall.focusGuard':'1'});carry(had);assert.equal(had.s['recall.focus'],'1');
  const off=made({'recall.focusGuard':'1','recall.focus':'0'});carry(off);assert.equal(off.s['recall.focus'],'0');
  const never=made({});carry(never);assert.equal(never.s['recall.focus'],undefined);
});
test('the app log alone is enough for a true recap',()=>{
  const min=60_000,k=known({apps:[{app:'chrome.exe',active:6*min,idle:2*min},{app:'code.exe',active:20*min,idle:0},{app:'explorer.exe',active:5000}],off:0},['Graphs notes','Graphs notes','']);
  assert.equal(plain(k),'Mostly Code 20 min, then Chrome 6 min. 2 min away.');
  assert.match(notes(k),/Apps in front: Code 20 min, Chrome 6 min\./);assert.match(notes(k),/Window titles: Graphs notes\./);
  assert.equal(judge(k),'on-track');
  assert.equal(judge({...k,off:12*min}),'drifted');
  assert.equal(judge(known({apps:[{app:'code.exe',active:min}]})),null);
  assert.equal(plain(known()),'');assert.equal(notes(known()),'');
});
test('a long block keeps few pictures, from start to end',()=>{
  let frames=[];
  for(let i=0;i<240;i++)frames=thin([...frames,i]);
  assert.ok(frames.length<=KEEP&&frames.length>=KEEP/2);
  assert.equal(frames[0],0);assert.equal(frames.at(-1),239);
  const twelve=spread(frames,12);
  assert.equal(twelve.length,12);assert.equal(twelve[0],0);assert.equal(twelve.at(-1),239);
  assert.deepEqual(spread([1,2],12),[1,2]);
});
test('a block stopped at once writes nothing',()=>{
  const now=Date.parse('2027-01-04T10:00:00Z'),ago=m=>new Date(now-m*60000).toISOString();
  assert.equal(worth(ago(2),now),false);
  assert.equal(worth(ago(20),now),true);
});
