const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
// Nothing here may see the models of the PC it runs on: every place Ollama could be is an empty folder.
const nowhere=fs.mkdtempSync(path.join(os.tmpdir(),'adret-none-'));
Object.assign(process.env,{LOCALAPPDATA:nowhere,USERPROFILE:nowhere,HOME:nowhere,OLLAMA_MODELS:path.join(nowhere,'models')});
test.after(()=>fs.rmSync(nowhere,{recursive:true,force:true}));
const load=Module._load;
// better-sqlite3 is built for Electron, so Node's own one stands in for it.
class Database{constructor(file,o={}){return new (require('node:sqlite').DatabaseSync)(file,{readOnly:!!o.readonly});}}
Module._load=function(name,...rest){return name==='better-sqlite3'?Database:/db\.cjs$/.test(name)?{getSetting:()=>'',setSetting(){}}:load.call(this,name,...rest);};
const own=require('../electron/services/ollama-own.cjs');
const store=require('../electron/services/model-store.cjs'),setup=require('../electron/services/ai-setup.cjs');
const room=t=>{const at=fs.mkdtempSync(path.join(os.tmpdir(),'adret-models-'));t.after(()=>fs.rmSync(at,{recursive:true,force:true}));return at;};
function make(at){
  fs.mkdirSync(path.join(at,'blobs'),{recursive:true});fs.mkdirSync(path.join(at,'manifests','lib','a'),{recursive:true});
  fs.writeFileSync(path.join(at,'blobs','sha256-1'),'x'.repeat(5000));fs.writeFileSync(path.join(at,'blobs','sha256-2-partial'),'half');
  fs.writeFileSync(path.join(at,'manifests','lib','a','4b'),'{}');fs.writeFileSync(path.join(at,'mine.txt'),'keep');
}
const steps=(from,log,over={})=>({folder:()=>from,halt:async()=>{log.push('halt');},remember:async at=>{log.push(at);process.env.OLLAMA_MODELS=at;},start:async()=>({ok:true}),names:async()=>'a:4b',...over});

test('a move brings every model over and removes only what it moved',async t=>{
  const had=process.env.OLLAMA_MODELS;t.after(()=>{if(had===undefined)delete process.env.OLLAMA_MODELS;else process.env.OLLAMA_MODELS=had;});
  const from=room(t),to=room(t),log=[];make(from);process.env.OLLAMA_MODELS=from;
  let last;assert.equal(await store.move(to,{seen:p=>{last=p;}},steps(from,log)),to);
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
  await assert.rejects(store.move(to,{},steps(from,log,{names:async()=>asked++?'':'a:4b'})),/still in the old folder/);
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
test('the tests only see folders of their own',()=>{
  for(const p of [...own.places(),...own.earlier(),store.folder()])assert.ok(p.startsWith(nowhere),p);
});
test('the folder in use is the one that holds the models, whatever the settings say',t=>{
  const a=room(t),b=room(t),c=room(t);
  const put=(at,...rel)=>{fs.mkdirSync(path.join(at,'manifests',...rel.slice(0,-1)),{recursive:true});fs.writeFileSync(path.join(at,'manifests',...rel),'{}');};
  put(b,'registry.ollama.ai','library','qwen3','4b');put(b,'registry.ollama.ai','someone','model','q4');put(b,'hf.co','x','y','Q4');
  put(c,'registry.ollama.ai','library','other','1b');
  assert.deepEqual(own.held(b).sort(),['hf.co/x/y:Q4','qwen3:4b','someone/model:q4']);
  assert.equal(own.folder([],[a,b]),b);assert.equal(own.folder(['other:1b'],[b],()=>[c]),c);
  assert.equal(own.folder(['gone:1b'],[a,b],()=>[]),b);assert.equal(own.folder([],[a]),a);
});
test("Ollama's own setting is read and changed, and nothing else in its file",t=>{
  const at=room(t),file=path.join(at,'db.sqlite'),{DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(file);db.exec("CREATE TABLE settings(id INTEGER,models TEXT,expose BOOLEAN);INSERT INTO settings VALUES(1,'/one',0)");db.close();
  assert.equal(own.saved(file),'/one');assert.equal(own.save('/two',file),true);assert.equal(own.saved(file),'/two');
  const again=new DatabaseSync(file);assert.deepEqual({...again.prepare('SELECT * FROM settings').get()},{id:1,models:'/two',expose:0});again.close();
  assert.equal(own.saved(path.join(at,'none')),'');assert.equal(own.save('/x',path.join(at,'none')),false);assert.ok(!fs.existsSync(path.join(at,'none')));
});
test('a spare folder is found, says what only it has, and is cleared without touching other files',async t=>{
  const used=room(t),old=room(t);make(used);make(old);
  fs.writeFileSync(path.join(old,'blobs','sha256-1'),'x'.repeat(2e6));
  fs.mkdirSync(path.join(old,'manifests','registry.ollama.ai','library','solo'),{recursive:true});fs.writeFileSync(path.join(old,'manifests','registry.ollama.ai','library','solo','1b'),'{}');
  const [row,...more]=await store.spare(used,[used,old]);
  assert.equal(more.length,0);assert.equal(row.at,old);assert.ok(row.only.includes('solo:1b'));
  await assert.rejects(store.clear(used,used,[used,old]),/uses that folder/);
  await store.clear(old,used,[used,old]);
  assert.ok(!fs.existsSync(path.join(old,'blobs','sha256-1'))&&fs.existsSync(path.join(old,'mine.txt'))&&fs.existsSync(path.join(used,'blobs','sha256-1')));
});
test('model names from ollama.com are taken, anything else is not',()=>{
  for(const n of ['qwen3:8b','nomic-embed-text','someone/model:q4_K_M'])assert.ok(setup.real(n),n);
  for(const n of ['','../x','a b','http://x/y/z','-x',null,'a'.repeat(99)])assert.ok(!setup.real(n),String(n));
});
test('each installed model says which jobs it does',()=>{
  const rows=setup.used([{name:'qwen3:4b-instruct',gb:2.5},{name:'qwen2.5-coder:7b',gb:4.7},{name:'nomic-embed-text:latest',gb:.3},{name:'llama3.1:8b',gb:4.9}]);
  assert.deepEqual(rows.map(r=>r.jobs),[['chat'],['code'],['search'],[]]);
});
