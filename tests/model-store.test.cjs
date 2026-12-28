const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const load=Module._load;
Module._load=function(name,...rest){return /db\.cjs$/.test(name)?{getSetting:()=>'',setSetting(){}}:load.call(this,name,...rest);};
const store=require('../electron/services/model-store.cjs'),setup=require('../electron/services/ai-setup.cjs');
const room=t=>{const at=fs.mkdtempSync(path.join(os.tmpdir(),'adret-models-'));t.after(()=>fs.rmSync(at,{recursive:true,force:true}));return at;};
function make(at){
  fs.mkdirSync(path.join(at,'blobs'),{recursive:true});fs.mkdirSync(path.join(at,'manifests','lib','a'),{recursive:true});
  fs.writeFileSync(path.join(at,'blobs','sha256-1'),'x'.repeat(5000));fs.writeFileSync(path.join(at,'blobs','sha256-2-partial'),'half');
  fs.writeFileSync(path.join(at,'manifests','lib','a','4b'),'{}');fs.writeFileSync(path.join(at,'mine.txt'),'keep');
}
const steps=(log,over={})=>({halt:async()=>{log.push('halt');},remember:async at=>{log.push(at);process.env.OLLAMA_MODELS=at;},start:async()=>({ok:true}),names:async()=>'a:4b',...over});

test('a move brings every model over and removes only what it moved',async t=>{
  const had=process.env.OLLAMA_MODELS;t.after(()=>{if(had===undefined)delete process.env.OLLAMA_MODELS;else process.env.OLLAMA_MODELS=had;});
  const from=room(t),to=room(t),log=[];make(from);process.env.OLLAMA_MODELS=from;
  let last;assert.equal(await store.move(to,{seen:p=>{last=p;}},steps(log)),to);
  assert.deepEqual(last,{done:5002,total:5002});
  assert.equal(fs.readFileSync(path.join(to,'blobs','sha256-1'),'utf8').length,5000);
  assert.ok(!fs.existsSync(path.join(from,'blobs','sha256-1'))&&!fs.existsSync(path.join(from,'manifests')));
  assert.ok(fs.existsSync(path.join(from,'mine.txt'))&&fs.existsSync(path.join(from,'blobs','sha256-2-partial')));
  assert.deepEqual(log,['halt',to]);
});
test('when Ollama misses a model after the move, everything goes back',async t=>{
  const had=process.env.OLLAMA_MODELS;t.after(()=>{if(had===undefined)delete process.env.OLLAMA_MODELS;else process.env.OLLAMA_MODELS=had;});
  const from=room(t),to=room(t),log=[];make(from);process.env.OLLAMA_MODELS=from;
  let asked=0;
  await assert.rejects(store.move(to,{},steps(log,{names:async()=>asked++?'':'a:4b'})),/still in the old folder/);
  assert.ok(fs.existsSync(path.join(from,'blobs','sha256-1')));
  assert.deepEqual(fs.readdirSync(to),[]);assert.equal(process.env.OLLAMA_MODELS,from);
});
test('stopping a copy leaves nothing behind, and a folder inside the store is refused',async t=>{
  const from=room(t),to=room(t);make(from);
  await assert.rejects(store.copy(from,to,{signal:AbortSignal.abort()}));
  assert.deepEqual(fs.readdirSync(to),[]);
  await assert.rejects(store.copy(from,path.join(from,'new')),/outside/);
});
test('a folder with other files gets a folder of its own for the models',t=>{
  const at=room(t);assert.equal(store.target(at),at);
  fs.writeFileSync(path.join(at,'photo.png'),'');assert.equal(store.target(at),path.join(at,'OllamaModels'));
});
test('model names from ollama.com are taken, anything else is not',()=>{
  for(const n of ['qwen3:8b','nomic-embed-text','someone/model:q4_K_M'])assert.ok(setup.real(n),n);
  for(const n of ['','../x','a b','http://x/y/z','-x',null,'a'.repeat(99)])assert.ok(!setup.real(n),String(n));
});
test('each installed model says which jobs it does',()=>{
  const rows=setup.used([{name:'qwen3:4b-instruct',gb:2.5},{name:'qwen2.5-coder:7b',gb:4.7},{name:'nomic-embed-text:latest',gb:.3},{name:'llama3.1:8b',gb:4.9}]);
  assert.deepEqual(rows.map(r=>r.jobs),[['chat'],['code'],['search'],[]]);
});
