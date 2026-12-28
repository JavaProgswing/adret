const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const db=require('../electron/services/db.cjs');
const {receive}=require('../electron/services/phone-notes.cjs');

function world(vault,run){
  const settings=new Map([['notes.semantic','0'],...(vault?[['notes.vaultPath',vault]]:[])]),days={},kept=[];
  const real={getSetting:db.getSetting,setSetting:db.setSetting,getDayNote:db.getDayNote,upsertDayNote:db.upsertDayNote,createNote:db.createNote,getNote:db.getNote,updateNote:db.updateNote,backlinksFor:db.backlinksFor};
  Object.assign(db,{getSetting:k=>settings.get(k)??null,setSetting:(k,v)=>settings.set(k,v),getDayNote:d=>days[d],upsertDayNote:n=>{days[n.date]={body:n.body,private:n.isPrivate?1:0};},
    backlinksFor:()=>[],createNote:n=>{const row={id:kept.length+1,...n};kept.push(row);return row;},getNote:id=>kept.find(n=>n.id===id),updateNote:(id,p)=>Object.assign(kept.find(n=>n.id===id),p)});
  try{run({settings,days,kept});}finally{Object.assign(db,real);}
}
const note={id:'n1',date:'2026-12-26',title:'Loader: idea',body:'Cache the first batch.',source:'mobile'};

test('with a vault, a phone note becomes one file and follows phone edits',()=>{
  const vault=fs.mkdtempSync(path.join(os.tmpdir(),'adret-phone-'));
  try{world(vault,({days})=>{
    assert.equal(receive(note),true);assert.equal(receive(note),false);
    const files=fs.readdirSync(path.join(vault,'Phone'));assert.equal(files.length,1);
    const file=path.join(vault,'Phone',files[0]);
    assert.equal(fs.readFileSync(file,'utf8'),'Cache the first batch.\n');
    assert.equal(receive({...note,body:'Cache two batches.'}),true);
    assert.equal(fs.readFileSync(file,'utf8'),'Cache two batches.\n');
    fs.appendFileSync(file,'Written in Obsidian.\n');
    assert.equal(receive({...note,body:'A later phone edit'}),false);
    assert.match(fs.readFileSync(file,'utf8'),/Written in Obsidian/);
    assert.deepEqual(days,{});
  });}finally{fs.rmSync(vault,{recursive:true,force:true});}
});
test('without a vault it is a note in Adret, and an old journal copy stays as it was',()=>world(null,({days,settings,kept})=>{
  assert.equal(receive(note),true);assert.equal(receive(note),false);
  assert.deepEqual(kept.map(n=>[n.title,n.body,n.folder]),[['Loader: idea','Cache the first batch.\n','Phone']]);
  assert.equal(receive({...note,body:'Cache two batches.'}),true);assert.equal(kept[0].body,'Cache two batches.\n');
  kept[0].body='Edited on the PC';
  assert.equal(receive({...note,body:'A later phone edit'}),false);assert.equal(kept[0].body,'Edited on the PC');
  settings.set('cloudnote.map.old','2026-10-01');
  assert.equal(receive({...note,id:'old',body:'edited'}),false);assert.deepEqual(days,{});
}));
test('desktop notes and empty notes are ignored',()=>world(null,({days})=>{
  assert.equal(receive({...note,source:'desktop'}),false);assert.equal(receive({...note,body:' '}),false);assert.deepEqual(days,{});
}));
test('only tasks deleted on this desktop are removed from the phone',()=>{
  const {deletedHere}=require('../electron/services/wellbeing.cjs');
  const tasks=['desktop-task-4','desktop-task-5','desktop-task-90','mobile-1',null].map(id=>id&&{id});
  assert.deepEqual(deletedHere(tasks,n=>n===4,72),['desktop-task-5']);
  assert.deepEqual(deletedHere(undefined,()=>true,72),[]);
});
