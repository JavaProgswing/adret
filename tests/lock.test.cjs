const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
let session=null;const settings={};
const db={activeZenSession:()=>session,getActiveTimer:()=>null,getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=v;}};
const load=Module._load;Module._load=function(name,...rest){return /(^|\/)db\.cjs$/.test(name)?db:load.call(this,name,...rest);};
const lock=require('../electron/services/lock.cjs'),limits=require('../electron/services/limits.cjs'),tray=require('../electron/services/tray-menu.cjs'),cover=require('../electron/services/zen-cover.cjs');
const now=Date.now(),soon=new Date(now+30*60e3).toISOString();

test('only a locked block that still runs holds anything',()=>{
  for(const s of [null,{mode:'strict',ends_at:soon},{mode:'relaxed',ends_at:soon},{mode:'locked',ends_at:new Date(now-1000).toISOString()}]){session=s;assert.equal(lock.refuse(),null);lock.check('shield.config');}
  session={mode:'locked',ends_at:soon};
  assert.equal(lock.until(),soon);assert.equal(lock.refuse().ok,false);assert.match(lock.refuse().error,/^Locked until /);
  let ran=0;assert.equal(lock.guard(()=>++ran)().ok,false);assert.equal(ran,0);
  session=null;assert.equal(lock.guard(()=>++ran)(),1);
});
test('settings that would loosen it are held, the rest stay free',()=>{
  session={mode:'locked',ends_at:soon};
  for(const k of ['shield.config','limits.config','limits.extra','focus.emergency','timer.strictGuard','activity.overrides.brave','activity.tracking','activity.idleThresholdMin','attention.drift','accountability.snoozeUntil','ui.autostart','ui.minimizeToTray'])assert.throws(()=>lock.check(k),/Locked until/,k);
  for(const k of ['ui.theme','overlay.position','recall.focus','activity.nudgeAfterMin','name.login'])lock.check(k);
});
test('the phone cannot loosen the limits of a locked block either',()=>{
  settings['limits.config']=JSON.stringify({enabled:true,limits:{social:10},at:now-60e3});
  session={mode:'locked',ends_at:soon};
  assert.equal(limits.trade({at:now,enabled:false},{now}).enabled,true);
  session=null;
  assert.equal(limits.trade({at:now,enabled:false},{now}).enabled,false);
});
test('the tray does not quit or stop a locked block',()=>{
  const timer={title:'Graphs',category:'productive',started_at:new Date(now).toISOString(),planned_minutes:30};
  const labels=locked=>tray.template({timer,now,locked},{}).filter(i=>i.label).map(i=>i.label+(i.enabled===false?' off':''));
  assert(labels(null).includes('Quit'));assert(labels(null).includes('Finish now'));
  assert(labels(soon).some(l=>/^Quit · locked until .* off$/.test(l)));assert(!labels(soon).includes('Finish now'));
});
test('the cover offers a way back, and a puzzle only when the block is not locked',()=>{
  const s={mode:'strict',title:'Graphs',planned_minutes:60,ends_at:soon},site={app:'brave.exe',place:'Instagram',site:'Instagram'},app={app:'steam.exe',place:'Steam',site:''};
  const a=cover.info(s,site,{now,windows:true});
  assert.deepEqual([a.main.act,a.other.act,a.puzzle],['close','back','Use it for 5 minutes']);assert.equal(a.why,'Instagram is not part of this block');assert.equal(a.note,'30 min left');assert.equal(a.share,.5);
  const b=cover.info({...s,mode:'locked'},app,{now,windows:true});
  assert.deepEqual([b.main.act,b.other,b.puzzle],['back',null,null]);assert.match(b.why,/^Steam opens when/);
  assert.equal(cover.info(s,site,{now,windows:false}).main.act,'back');
});
