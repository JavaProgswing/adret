const test=require('node:test');const assert=require('node:assert/strict');const path=require('node:path');
const at=p=>path.join(__dirname,'../electron/services',p);
function load(){
  const tasks=[{id:1,title:'Finish attention notes',category:'Learning',deadline:'2026-12-26',completed:0,kind:'task'},{id:2,title:'Old attention quiz',completed:1,kind:'task'},{id:3,title:'Buy lamp',completed:0,kind:'task'},{id:6,title:'Data loader',description:'attention masks',completed:1,kind:'task'}];
  const stub=(file,exports)=>{require.cache[at(file)]={id:at(file),filename:at(file),loaded:true,exports};};
  for(const f of ['quick-search.cjs','db.cjs','workspace.cjs','notes.cjs'])delete require.cache[at(f)];
  stub('db.cjs',{_db:()=>({prepare:sql=>({all:()=>/FROM tasks/.test(sql)?tasks:[],get:()=>undefined})}),listPeople:()=>[{id:9,name:'Asha Rao',github_username:'asha'}],listClasses:()=>[{id:4,subject:'Compiler Design',code:'CS301'}]});
  stub('workspace.cjs',{list:()=>({lanes:[{id:5,kind:'learning',status:'active',title:'Machine learning',next_step:'Multi-head attention'}],tasks:tasks.filter(t=>!t.completed),picks:[3]})});
  stub('notes.cjs',{search:async(q,o)=>{assert.equal(o.quick,true);return /attention/.test(q)?[{id:'a.md',title:'Attention',body:'Every token looks at every other token.'}]:[];}});
  return require(at('quick-search.cjs'));
}
test('one search covers tasks, tracks, notes, people and classes, best title first',async()=>{
  const s=load(),found=await s.search('attention');
  assert.equal(found[0].kind,'note');
  assert.deepEqual(new Set(found.map(r=>r.kind)),new Set(['note','task','track']));
  assert(found.findIndex(r=>r.id===1)<found.findIndex(r=>r.id===2),'open work comes before finished work');
  assert(!found.some(r=>r.id===6),'finished work that only mentions the word stays out');
  assert(found.every(r=>!('body' in r)));
  assert.equal((await s.search('asha'))[0].kind,'person');
  assert.equal((await s.search('compiler'))[0].kind,'class');
});
test('a question finds rows even when most of its words match nothing, and note text needs permission',async()=>{
  const s=load();
  const shut=await s.evidence('can you explain my attention homework please');
  assert(shut.length>0);assert(shut.every(r=>!r.text));
  const open=await s.evidence('attention',{noteText:true});
  assert(open.some(r=>r.text));
});
test('an empty box offers picked and due tasks',async()=>{
  const s=load(),{rows}=await s.find('');
  assert.deepEqual(rows.map(r=>r.id),[3,1]);
});
