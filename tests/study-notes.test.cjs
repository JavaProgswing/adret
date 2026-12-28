const test=require('node:test'),assert=require('node:assert/strict');
const {createExplainer}=require('../electron/services/study-ahead.cjs');
const n=require('../electron/services/notes-ask.cjs');
const {named,about}=require('../electron/services/repo-study.cjs');
const tick=(ms=5)=>new Promise(r=>setTimeout(r,ms));

// A model that writes two chunks, then finishes unless it was stopped.
function model(){
  const calls=[];
  return {calls,run:async(prompt,{signal,onDelta})=>{
    calls.push(prompt);
    for(const part of [prompt+' one',' two']){await tick(10);if(signal.aborted)return {ok:true,aborted:true};onDelta(part);}
    return {ok:true,content:prompt+' one two'};
  }};
}
test('a section written ahead is shown at once and never written twice',async()=>{
  const m=model(),e=createExplainer(m.run);
  await e.ahead('b',async()=>'B');
  assert.deepEqual(await e.get('b',async()=>'B',()=>{}),{text:'B one two'});
  assert.equal(m.calls.length,1);
});
test('arriving while the next section is being written joins it from the start',async()=>{
  const m=model(),e=createExplainer(m.run);let heard='';
  e.ahead('b',async()=>'B');await tick(14);
  const r=await e.get('b',async()=>'B',t=>{heard+=t;});
  assert.equal(r.text,'B one two');assert.equal(heard,'B one two');assert.equal(m.calls.length,1);
});
test('what the reader asks for goes before what is written ahead',async()=>{
  const m=model(),e=createExplainer(m.run);
  const early=e.ahead('b',async()=>'B');await tick();
  assert.equal((await e.get('a',async()=>'A',()=>{})).text,'A one two');
  await early;assert.deepEqual(m.calls,['B','A']);
  const open=e.get('c',async()=>'C',()=>{});await tick(2);e.stop();
  assert.deepEqual(await open,{stopped:true});
});

const notes=[
  {id:'w',title:'WEBDEV',folder:'TO-DO',body:'- [x] Learn HTML\n- [ ] Understand Promises and Async/Await'},
  {id:'r',title:'RAG Basics',folder:'RAG',body:'# Chunking\nSplit documents into passages.\n\n# Embeddings\nA vector for each passage.'},
  {id:'s',title:'SSL',folder:'Misc',body:'openssl req -new makes a certificate request.'},
];
test('a question finds the right note by text, heading or folder',()=>{
  const list=n.passages(notes);
  assert.equal(n.match('how are embeddings made',list)[0].heading,'Embeddings');
  assert.equal(n.match('what is still open in my to-do',list)[0].id,'w');
  assert.equal(n.match('certificate request',list)[0].id,'s');
  assert.deepEqual(n.match('zebra',list),[]);
});
test('answers point at the notes they used',()=>{
  const p=n.askPrompt('what are embeddings',notes);
  assert.equal(p.sources[0].id,'r');
  assert.deepEqual(n.cited('Vectors [1].',p.sources).map(s=>s.id),['r']);
  assert.deepEqual(n.cited('Not in your notes: general answer.',p.sources),[]);
  assert.throws(()=>n.askPrompt('anything',[]),/empty/);
  assert.throws(()=>n.taskPrompt('quiz',{title:'x',body:'short'}),/too short/);
});
test('text added to a note keeps what was there and its line endings',()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const vault=fs.mkdtempSync(path.join(os.tmpdir(),'adret-vault-'));
  const v=require('../electron/services/notes-vault.cjs'),db=require('../electron/services/db.cjs'),get=db.getSetting;
  db.getSetting=k=>k==='notes.vaultPath'?vault:null;
  try{
    fs.writeFileSync(path.join(vault,'a.md'),'# A\r\nfirst');
    const id=v.list({limit:5})[0].id;v.append(id,'## More\nsecond\n');
    assert.equal(fs.readFileSync(path.join(vault,'a.md'),'utf8'),'# A\r\nfirst\r\n\r\n## More\r\nsecond\r\n');
    assert.equal(v.append('missing','x'),null);
  }finally{db.getSetting=get;fs.rmSync(vault,{recursive:true,force:true});}
});
test('a question that names files gets those files',()=>{
  const paths=['src/old/app.py','app.py','utils/models.py',{path:'README.md'}];
  assert.deepEqual(named('How do app.py and models.py work together?',paths),['app.py','utils/models.py']);
  assert.deepEqual(named('Explain src/old/app.py',paths),['src/old/app.py']);
  assert.deepEqual(named('How do I run it?',paths),[]);
  assert.equal(typeof about('# X\n\nA small tool that logs in to campus Wi-Fi.\n'),'string');
});
