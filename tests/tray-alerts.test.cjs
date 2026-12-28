const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const {template,tooltip,left}=require('../electron/services/tray-menu.cjs');
const now=new Date(2026,11,26,10,0).getTime();
const labels=m=>m.map(i=>i.label).filter(Boolean);
const timer={title:'R&D notes',started_at:new Date(now-10*60000).toISOString(),planned_minutes:25,extended_minutes:5,category:'productive'};

test('tray menu offers a focus start with open tasks, and swaps to timer controls while one runs',()=>{
  const calls=[],act=new Proxy({},{get:(_t,k)=>(...a)=>calls.push([k,...a])});
  const idle=template({now,next:{title:'Compilers',at:'10:40',room:'TP 401'},tasks:[{id:7,title:'Parse & bind'}],due:2,pausedUntil:0},act);
  assert.equal(idle[0].label,'Compilers at 10:40 · TP 401');
  assert(labels(idle).includes('Reminders (2)'));
  const start=idle.find(i=>i.label==='Start focus').submenu;
  assert.equal(start[0].label,'Parse && bind');start[0].click();
  assert.deepEqual(calls.pop(),['start',{id:7,title:'Parse & bind'},50]);
  const running=template({now,timer,tasks:[]},act);
  assert.equal(running[0].label,'R&&D notes · 20 min left');
  assert.equal(labels(running).includes('Start focus'),false);
  running.find(i=>i.label==='Finish now').click();assert.equal(calls.pop()[0],'stop');
});
test('tray menu pauses until the next morning and offers resume while paused',()=>{
  let until;const act={pause:t=>{until=t;}};
  template({now},act).find(i=>i.label==='Pause notifications').submenu[2].click();
  assert.equal(until,new Date(2026,11,27,7,0).getTime());
  const paused=template({now,pausedUntil:until},act).find(i=>/^Resume/.test(i.label));paused.click();assert.equal(until,0);
});
test('tooltip fits the Windows limit and a finished timer never shows negative time',()=>{
  assert.equal(tooltip({now}),'Adret');
  assert(tooltip({now,timer:{...timer,title:'x'.repeat(300)}}).length<=127);
  assert.equal(left(timer,now+99*60000),0);
});
test('every alert and menu picture named in the code exists',()=>{
  const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
  const block=read('electron/services/notifier.cjs').match(/const LOOKS=\{[\s\S]*?\n\};/)[0];
  const names=new Set([...block.matchAll(/:\['([a-z]+)'/g)].map(m=>m[1]));
  for(const n of [...names,'codeforces','leetcode'])assert(fs.existsSync(path.join(__dirname,'../electron/assets/alerts',n+'.png')),n);
  for(const n of ['timer','calendar','spark','task','play','pen','window','bell','moon'])assert(fs.existsSync(path.join(__dirname,'../electron/assets/menu',n+'@2x.png')),n);
});
