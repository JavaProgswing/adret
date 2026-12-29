const test=require('node:test'),assert=require('node:assert/strict');
const {create,CALM_MS}=require('../electron/services/close-watch.cjs');

function walk(w,id,ok,ms,from,idle){let t=from;while(t<from+ms){t+=w.poll;w.look(id,ok,t,idle);}return t;}

test('each distraction tightens the watch, and steady work loosens it again',()=>{
  const w=create();let t=1e6;
  t=walk(w,1,true,20000,t);assert.equal(w.close,false);
  const calm=[w.poll,w.again];
  w.flag(1);const first=w.again;assert.equal(w.close,true);assert(w.poll<calm[0]);
  w.flag(1);assert(w.again<first);
  t=walk(w,1,true,CALM_MS-20000,t);assert.equal(w.close,true,'still watched after switching back');
  t=walk(w,1,true,25000,t);assert.equal(w.close,false);assert.deepEqual([w.poll,w.again],calm);
});

test('another detour, an empty chair or a sleeping PC does not count as steady work',()=>{
  const w=create();let t=1e6;
  w.look(1,true,t);w.flag(1);
  t=walk(w,1,true,CALM_MS-10000,t);
  w.look(1,false,t+=1000);
  t=walk(w,1,true,CALM_MS-10000,t);assert.equal(w.close,true);
  t=walk(w,1,true,60000,t,true);assert.equal(w.close,true,'idle');
  w.look(1,true,t+=3600000);assert.equal(w.close,true,'one look after an hour');
});

test('a new block starts calm',()=>{
  const w=create();
  w.look(1,true,1);w.flag(1);w.look(2,true,2);
  assert.equal(w.close,false);
});
