const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('./db-fixture.cjs');
const lib=()=>import('../src/lib/practice.mjs');
test('topic counts and calendar come from the public profile; hidden ones stay empty',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const {studyFrom}=f.service('cp'),now=new Date('2027-01-10T12:00:00Z'),at=d=>String(Date.parse(d+'T00:00:00Z')/1000);
  const got=studyFrom({tagProblemCounts:{fundamental:[{tagSlug:'array',problemsSolved:40}],advanced:[{tagSlug:'dynamic-programming',problemsSolved:9}]},
    a:{submissionCalendar:JSON.stringify({[at('2027-01-09')]:3})},b:{submissionCalendar:JSON.stringify({[at('2026-12-30')]:2,[at('2026-02-01')]:5})}},now);
  assert.deepEqual(got,{topics:{array:40,'dynamic-programming':9},days:{'2026-12-30':2,'2027-01-09':3}});
  assert.deepEqual(studyFrom(null,now),{topics:null,days:null});
});
test('topics add Codeforces solves once, and fall back to the built-in set',async()=>{
  const {topicProgress}=await lib();
  const row=(id,verdict)=>({platform:'codeforces',problem_id:id,verdict,tags:['dp','greedy']});
  const subs=[row('1A','OK'),row('1A','OK'),row('2B','WRONG_ANSWER')],bank=[{slug:'a',topic:'Greedy'},{slug:'b',topic:'Greedy'}];
  assert.deepEqual(topicProgress(['Greedy','Trees'],bank,new Set(),{greedy:9,tree:5},subs).map(r=>[r.done,r.share]),[[10,1],[5,.5]]);
  assert.deepEqual(topicProgress(['Greedy'],bank,new Set(['a']),null,subs).map(r=>[r.done,r.total,r.share]),[[1,2,.5]]);
});
test('the calendar is not counted twice',async()=>{
  const {submissionDays}=await lib(),day=d=>d.toISOString().slice(0,10);
  const subs=[{platform:'leetcode',problem_id:'x',submitted_at:'2026-12-01T10:00:00Z'},{platform:'codeforces',problem_id:'1A',submitted_at:'2026-12-01T11:00:00Z'},{platform:'codeforces',problem_id:'1A',submitted_at:'2026-12-01T11:00:00.000Z'}];
  assert.equal(submissionDays(subs,[{slug:'x',day:'2026-12-01'}],{'2026-12-01':4},day).get('2026-12-01'),5);
  assert.equal(submissionDays(subs,[{slug:'y',day:'2026-12-02'}],null,day).get('2026-12-02'),1);
});
