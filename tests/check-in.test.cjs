const test=require('node:test');const assert=require('node:assert/strict');const path=require('node:path');
const at=p=>path.join(__dirname,'../electron/services',p);
const {list,run}=require(at('check-actions.cjs'));
const {paint}=require(at('desktop-alert.cjs'));
require(at('db.cjs')).activeZenSession=()=>null;
function events(row){
  const said=[];
  require.cache[at('accountability.cjs')]={id:at('accountability.cjs'),filename:at('accountability.cjs'),loaded:true,
    exports:{find:id=>id===row.id?row:undefined,respond:v=>{said.push(v.action);return {ok:true};}}};
  return said;
}
function hands(){
  const calls=[];
  return {calls,stop:async s=>{calls.push(['stop',s]);return {ok:true};},focus:async v=>{calls.push(['focus',v]);return {ok:true};},open:r=>calls.push(['open',r]),stuck:v=>calls.push(['stuck',v])};
}
test('every check-in has one main answer and at most three in total',()=>{
  for(const type of ['drift_prompt','focus_check','rest_prompt','return_prompt','overrun_prompt','work_prompt','browse_prompt'])
    for(const data of [{},{started_at:'x',title:'Lab'},{title:'Lab',task_id:3,mode:'rest'}]){
      const a=list({type,data});assert(a.length>=2&&a.length<=3,type);assert.equal(a.filter(x=>x.main).length,1);
    }
  assert.deepEqual(list({type:'goal_reached',data:{}}),[]);
});
test('a break ends the block first, and stuck asks for a smaller step',async()=>{
  const row={id:'a',type:'focus_check',data:{started_at:'2026-12-27T10:00:00Z',title:'Lab',task_id:3}};
  let said=events(row),h=hands();
  await run('a','break',h);
  assert.deepEqual(h.calls.map(c=>c[0]),['stop','focus']);assert.equal(h.calls[1][1].mode,'rest');assert.deepEqual(said,['open']);
  said=events(row);h=hands();await run('a','stuck',h);
  assert.deepEqual(h.calls,[['stuck',{title:'Lab',task_id:3}]]);assert.deepEqual(said,['stuck']);
  await assert.rejects(run('a','start',hands()),/answers/);
});
test('a failed stop keeps the question open',async()=>{
  const said=events({id:'a',type:'drift_prompt',data:{started_at:'x',title:'Lab'}}),h=hands();
  h.stop=async()=>({ok:false,error:'Locked'});
  await assert.rejects(run('a','break',h),/Locked/);assert.deepEqual(said,[]);
});
test('starting from a card uses the task it named',async()=>{
  events({id:'a',type:'work_prompt',data:{title:'Lab',task_id:3,minutes:40}});const h=hands();
  await run('a','start',h);assert.equal(h.calls[0][1].planned_minutes,40);assert.equal(h.calls[0][1].task_id,3);assert.equal(h.calls[0][1].lane_id,undefined);
});
test('closing any card is an answer, so it is not asked again',async()=>{
  for(const type of ['drift_prompt','focus_check','work_prompt','browse_prompt']){
    const said=events({id:'a',type,data:{started_at:'x',title:'Lab'}}),h=hands();
    await run('a','dismiss',h);assert.deepEqual(said,['dismiss']);assert.deepEqual(h.calls,[]);
  }
});
test('card colours accept hex only',()=>{
  const c=paint(JSON.stringify({bg:'#123456',text:'red;}</style>',main:'#abc'}),true);
  assert.equal(c.bg,'#123456');assert.equal(c.main,'#abc');assert.equal(c.text,'#eef0f6');
  assert.equal(paint('nope',false).bg,'#ffffff');
});
test('a locked block offers no break it could not give',()=>{
  const db=require(at('db.cjs')),real=db.activeZenSession;
  const session={mode:'locked',ends_at:new Date(Date.now()+60000).toISOString()};
  db.activeZenSession=()=>session;
  try{
    const ids=()=>list({type:'drift_prompt',data:{}}).map(a=>a.id);
    assert.deepEqual(ids(),['back','relevant']);
    session.ends_at=new Date(Date.now()-1000).toISOString();assert.deepEqual(ids(),['back','relevant','break']);
    session.ends_at=new Date(Date.now()+60000).toISOString();session.mode='strict';assert(ids().includes('break'));
  }finally{db.activeZenSession=real;}
});
test('any check-in can be put off',async()=>{
  const said=events({id:'a',type:'rest_prompt',data:{}}),h=hands();
  await run('a','snooze',h);assert.deepEqual(said,['snooze']);assert.deepEqual(h.calls,[]);
});
