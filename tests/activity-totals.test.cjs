const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
// db.cjs needs the native module Electron uses, so these functions run here on Node's own SQLite.
const source=fs.readFileSync(path.join(__dirname,'../electron/services/db.cjs'),'utf8').replace(/\r/g,'');
const body=name=>{const i=source.indexOf('function '+name+'(');assert(i>=0,name);return source.slice(i,source.indexOf('\n}\n',i)+2);};
function open(){
  const db=new DatabaseSync(':memory:'),saved={};
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const run=new Function('db','getSetting','setSetting',body('activityMinutes')+body('prepareSetup')+'return {activityMinutes,prepareSetup};')(db,k=>saved[k],(k,v)=>{saved[k]=v;});
  return {db,saved,...run};
}
test('an open background window never counts, and a timer over the same work is not added twice',()=>{
  const {db,activityMinutes}=open();
  const add=(source,category,minutes)=>db.prepare("INSERT INTO activity_sessions(date,app,category,source,started_at,ended_at,minutes) VALUES('2026-12-26','x',?,?,'2026-12-26T09:00:00','2026-12-26T10:00:00',?)").run(category,source,minutes);
  add('desktop','productive',120);add('timer','productive',90);add('desktop-open','productive',800);add('timer','rest',10);
  const got=Object.fromEntries(activityMinutes('2026-12-26','2026-12-26').map(r=>[r.category,r.mins]));
  assert.deepEqual(got,{productive:120,rest:10});
});
test('setup is offered to an empty database once, and never to one in use',()=>{
  const fresh=open();
  assert.equal(fresh.prepareSetup(),'open');
  const used=open();used.db.prepare("INSERT INTO tasks(title) VALUES('Mine')").run();
  assert.equal(used.prepareSetup(),'done');
  fresh.saved['setup.state']='done';assert.equal(fresh.prepareSetup(),'done');
});
