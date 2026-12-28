const test=require('node:test'),assert=require('node:assert/strict');
const {recentCommits}=require('../electron/services/github.cjs');
const commit={sha:'a',message:'Add search'};
test('commits in the range are shown as they are',async()=>{
  const asked=[],r=await recentCommits('sam/app',{days:7},async(_n,o)=>{asked.push(o);return [commit];});
  assert.deepEqual(r,{commits:[commit],older:false});assert.equal(asked.length,1);
  assert.ok(Math.abs(Date.now()-7*86400e3-Date.parse(asked[0].since))<5000);
});
test('a push that left the main branch alone shows its latest commits',async()=>{
  const r=await recentCommits('sam/app',{},async(_n,o)=>o.since?[]:[commit]);
  assert.deepEqual(r,{commits:[commit],older:true});
});
test('a refusal is an error, not an empty list',async()=>{
  await assert.rejects(recentCommits('sam/app',{},async(_n,o)=>{assert.equal(o.strict,true);throw Error('offline');}),/offline/);
});
