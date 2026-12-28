const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const load=Module._load;
Module._load=function(name,...rest){return /db\.cjs$/.test(name)?{getSetting:()=>'',setSetting(){}}:load.call(this,name,...rest);};
const models=require('../electron/services/local-models.cjs'),setup=require('../electron/services/ai-setup.cjs');
const names=(vram,ram=16)=>Object.fromEntries(models.plan(models.roomFor({vram,ram})).map(p=>[p.task,p.name]));

test('the graphics card is read from the driver, or from Windows for other makers',()=>{
  assert.deepEqual(setup.readNvidia('NVIDIA GeForce GT 710, 2048\r\nNVIDIA GeForce RTX 3050 6GB Laptop GPU, 6144\r\n'),{name:'NVIDIA GeForce RTX 3050 6GB Laptop GPU',vram:6});
  assert.equal(setup.readNvidia(''),null);
  const reg='HKEY_LOCAL_MACHINE\\A\\0000\r\n    DriverDesc    REG_SZ    Intel(R) UHD\r\n\r\nHKEY_LOCAL_MACHINE\\A\\0001\r\n    DriverDesc    REG_SZ    AMD Radeon RX 7600\r\n    HardwareInformation.qwMemorySize    REG_QWORD    0x200000000\r\n';
  assert.deepEqual(setup.readRegistry(reg),{name:'AMD Radeon RX 7600',vram:8});
});
test('bigger cards get bigger models and every choice fits the card',()=>{
  assert.deepEqual(names(6),{chat:'qwen3:4b-instruct',code:'qwen2.5-coder:7b',picture:'qwen3.5:4b'});
  assert.deepEqual(names(8),{chat:'qwen3:8b',code:'qwen2.5-coder:7b',picture:'qwen3.5:4b'});
  assert.deepEqual(names(12),{chat:'qwen3:14b',code:'qwen2.5-coder:14b',picture:'qwen3.5:9b'});
  assert.equal(names(24).chat,'qwen3:30b');
  assert.deepEqual(names(4),{chat:'qwen3:4b-instruct',code:'qwen2.5-coder:3b',picture:'qwen3.5:2b'});
  for(const v of [4,6,8,12,16,24])for(const p of models.plan(models.roomFor({vram:v})))assert.ok(!p.tight&&p.gb<v,v+' '+p.name);
});
test('without a graphics card the models stay small, and very little memory is said to be tight',()=>{
  assert.equal(names(0,16).chat,'qwen3:4b-instruct');assert.equal(names(0,64).chat,'qwen3:4b-instruct');
  assert.equal(names(0,8).chat,'qwen3:1.7b');assert.equal(names(2,8).chat,'qwen3:1.7b');
  assert.ok(models.plan(models.roomFor({ram:4})).every(p=>p.tight));
});
test('what is installed is used, and the better model is only offered',()=>{
  models.learn({room:models.roomFor({vram:8})});
  const rows=setup.review({room:models.roomFor({vram:8})},['qwen3:4b-instruct-2507-q4_K_M','qwen2.5-coder:7b','nomic-embed-text:latest']);
  const by=Object.fromEntries(rows.map(r=>[r.task,r]));
  assert.deepEqual([by.chat.have,by.chat.using],[false,'qwen3:4b-instruct-2507-q4_K_M']);
  assert.equal(by.code.have,true);assert.equal(by.search.have,true);assert.equal(by.picture.using,null);
  assert.equal(models.pick(['qwen3:4b-instruct','qwen3:8b']),'qwen3:8b');
  models.learn({room:models.roomFor({vram:6})});
  assert.equal(models.pick(['qwen3:8b','qwen3:4b-instruct']),'qwen3:4b-instruct');
  models.learn({models:[{name:'llama3.1:70b',size:40e9},{name:'mistral:7b',size:4.1e9}]});
  assert.equal(models.pick(['llama3.1:70b','mistral:7b']),'mistral:7b','a model far too big is not chosen when another fits');
  models.learn({room:null});
});
test('download progress adds up the parts of one model',()=>{
  const add=setup.progress();
  add({status:'pulling manifest'});add({digest:'a',total:100,completed:40});
  assert.deepEqual(add({digest:'b',total:50}),{done:40,total:150});
  assert.deepEqual(add({digest:'a',total:100,completed:100}),{done:100,total:150});
});
