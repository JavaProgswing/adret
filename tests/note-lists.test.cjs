const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const open=require('./db-fixture.cjs');
async function vault(){
  const got=await open(),db=got.db||got,dir=fs.mkdtempSync(path.join(os.tmpdir(),'adret-vault-'));
  db.setSetting('notes.vaultPath',dir);
  for(const k of Object.keys(require.cache))if(/services[\\/](notes|notes-vault|note-lists)\.cjs$/.test(k))delete require.cache[k];
  return {db,dir,lists:require('../electron/services/note-lists.cjs'),write:(n,t)=>fs.writeFileSync(path.join(dir,n),t),read:n=>fs.readFileSync(path.join(dir,n),'utf8')};
}
test('edits change one line and keep properties, endings and code',async()=>{
  const {lists,write,read}=await vault();
  const start='---\r\ntags: [x]\r\n---\r\n# Trip\r\n- [ ] Tickets\r\n  - [x] Compare prices\r\n```\r\n- [ ] not a task\r\n```\r\n* [ ] Pack\r\nBye';
  write('Trip.md',start);
  let v=lists.overview();
  assert.deepEqual(v.lists[0].items.map(i=>[i.text,i.done,i.depth]),[['Tickets',false,0],['Compare prices',true,1],['Pack',false,0]]);
  const at=n=>lists.overview().lists[0].items.find(i=>i.text===n);
  lists.edit({id:'Trip.md',action:'tick',...at('Tickets')});
  lists.edit({id:'Trip.md',action:'rename',...at('Pack'),text:' Pack  light '});
  lists.edit({id:'Trip.md',action:'add',text:'Book the bus'});
  assert.equal(read('Trip.md'),start.replace('[ ] Tickets','[x] Tickets').replace('* [ ] Pack\r\n','* [ ] Pack light\r\n* [ ] Book the bus\r\n'));
  const before=read('Trip.md');
  lists.edit({id:'Trip.md',action:'remove',...at('Compare prices')});
  assert.ok(!read('Trip.md').includes('Compare'));
  lists.undo();assert.equal(read('Trip.md'),before);
});
test('a line changed in Obsidian meanwhile is left alone, and so is a later undo',async()=>{
  const {lists,write,read}=await vault();
  write('A.md','- [ ] one\n- [ ] two');
  const one=lists.overview().lists[0].items[0];
  write('A.md','- [ ] zero\n- [ ] one\n- [ ] two');
  assert.equal(lists.edit({id:'A.md',action:'remove',...one}).changed,true);
  assert.equal(read('A.md'),'- [ ] zero\n- [ ] one\n- [ ] two');
  lists.edit({id:'A.md',action:'add',text:'three'});
  assert.equal(read('A.md'),'- [ ] zero\n- [ ] one\n- [ ] two\n- [ ] three');
  write('A.md','mine');assert.equal(lists.undo().changed,true);assert.equal(read('A.md'),'mine');
});
test('old and hidden lists stay out until chosen; the note itself is never touched',async()=>{
  const {lists,write,dir,read}=await vault(),old=new Date(Date.now()-90*864e5);
  write('Old.md','- [ ] a\n- [ ] b');fs.utimesSync(path.join(dir,'Old.md'),old,old);
  write('New.md','- [ ] a\n- [ ] b');
  let v=lists.overview();
  assert.deepEqual([v.lists.map(l=>l.title),v.others.map(l=>l.title)],[['New'],['Old']]);
  v=lists.show({id:'New.md',on:false});assert.equal(v.lists.length,0);assert.equal(read('New.md'),'- [ ] a\n- [ ] b');
  v=lists.show({id:'Old.md',on:true});assert.deepEqual(v.lists.map(l=>l.title),['Old']);
  const made=lists.create('Groceries');lists.edit({id:made.id,action:'add',text:'Rice'});
  assert.equal(read('Groceries.md'),'- [ ] Rice');
  assert.throws(()=>lists.edit({id:made.id,action:'add',text:'  '}),/Write something/);
});
