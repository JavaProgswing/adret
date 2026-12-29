const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
function fixture(){
  const c=new DatabaseSync(':memory:'),settings={};
  c.exec("CREATE TABLE activity_sessions(date TEXT,source TEXT,app TEXT,minutes INTEGER)");
  const d={exec:s=>c.exec(s),prepare:s=>c.prepare(s)};
  const file=require.resolve('../electron/services/db.cjs');
  require.cache[file]={id:file,filename:file,loaded:true,exports:{_db:()=>d,getSetting:k=>settings[k],setSetting:(k,v)=>{settings[k]=v;},getActiveTimer:()=>null}};
  for(const m of ['limits','attention','accountability','workspace','workspace-schedule','workspace-reflection','coaching'])delete require.cache[require.resolve('../electron/services/'+m+'.cjs')];
  return {c,settings,limits:require('../electron/services/limits.cjs')};
}
const tab=title=>({exe:'brave',title:title+' - Brave',hwnd:'5'});

test('window titles map to the right group and leave work alone',()=>{
  const {limits}=fixture();
  const cases=[
    ['Instagram','social'],['(3) Instagram','social'],['someone on Instagram: "hi"','social'],['YouTube Shorts','social'],['funny cat #shorts - YouTube','social'],
    ['What is this : r/IndianGaming','social'],['Watch Captain America: Civil War - JioHotstar','movies'],['Prime Video: The Boys','movies'],['Netflix','movies'],
    ['(1407) Combining These 2 Paragons Should Be ILLEGAL... (Bloons TD 6) - YouTube','video'],['YouTube','video'],
    ['(1388) The Essential Main Ideas of Neural Networks - YouTube',null],['Compiler Design Lecture 4 - YouTube',null],['A vs. B | Analysis - Chess.com','games'],
    ['How Instagram scaled to a billion users - High Scalability',null],['DeepLearning.AI - Learning Platform',null],['WhatsApp',null],['Netflix system design explained - GitHub',null],
    ['Instagram password reset - sign in',null],
  ];
  for(const [title,group] of cases)assert.equal(limits.classify(tab(title)),group,title);
  assert.equal(limits.classify({exe:'GTA5',title:'Grand Theft Auto V'}),'games');
  assert.equal(limits.classify({exe:'Code',title:'chess.com - bot.py'}),null);
  assert.equal(limits.classify({exe:'javaw',title:'Spring Boot'}),null);
  assert.equal(limits.classify({exe:'javaw',title:'Minecraft 1.21'}),'games');
});
test('games come from the Windows list without developer tools',()=>{
  const {limits}=fixture();
  const set=limits.parseGames('HKEY\\1\r\n    MatchedExeFullPath    REG_SZ    D:\\Games\\Elden Ring\\eldenring.exe\r\n\r\nHKEY\\2\r\n    MatchedExeFullPath    REG_SZ    C:\\rt\\javaw.exe\r\n    MatchedExeFullPath    REG_SZ    D:\\G\\Schedule I\\Schedule I.exe\r\n');
  assert.deepEqual([...set],['eldenring','schedule i']);
  limits._games(set);
  assert.equal(limits.classify({exe:'Schedule I.exe',title:''}),'games');
});
test('time counts once, warns, blocks, and two extensions are the most',()=>{
  const {limits}=fixture();
  let now=new Date(2026,11,26,18,0).getTime();
  limits.save({limits:{social:10}},now);
  const run=minutes=>{let r;for(let i=0;i<minutes*12;i++){now+=5000;r=limits.step(tab('Instagram'),now,0);if(r.action!=='hide')seen.push(r.action);}return r;};
  const seen=[];
  run(4);assert.deepEqual(seen,[]);
  run(3);assert.deepEqual(seen,['warn']);
  assert.equal(run(4).action,'block');
  assert.equal(limits.step(tab('LeetCode'),now+5000,0).action,'hide');
  for(const exe of ['Adret','Adret'])assert.equal(limits.step({exe,title:'Today'},now+6000,0).action,'none');
  assert.equal(limits.extend('social',now),true);
  assert.notEqual(limits.step(tab('Instagram'),now+=5000,0).action,'block');
  assert.equal(limits.extend('social',now),true);assert.equal(limits.extend('social',now),false);
  assert.equal(limits.state(now).groups.find(g=>g.key==='social').extra,20);
  const tomorrow=now+86400000;
  assert.equal(limits.step(tab('Instagram'),tomorrow,0).action,'hide');
});
test('idle scrolling does not count but watching does',()=>{
  const {limits}=fixture();
  let now=new Date(2026,11,26,18,0).getTime();
  for(let i=0;i<24;i++){now+=5000;limits.step(tab('Instagram'),now,600);limits.step(tab('Instagram'),now,600);}
  limits.reset();
  for(let i=0;i<=24;i++){now+=5000;limits.step(tab('Netflix'),now,600);}
  const by=Object.fromEntries(limits.state(now).groups.map(g=>[g.key,g.used]));
  assert.equal(by.social,0);assert.equal(by.movies,2);
});
test('lower limits apply now, higher ones tomorrow',()=>{
  const {limits}=fixture(),now=new Date(2026,11,26,18,0).getTime();
  assert.equal(limits.save({limits:{games:15}},now).groups[0].limit,15);
  const s=limits.save({limits:{games:90}},now).groups[0];
  assert.equal(s.limit,15);assert.equal(s.tomorrow,90);
  assert.equal(limits.save({limits:{games:10}},now).groups[0].tomorrow,undefined);
  limits.save({limits:{games:null}},now);
  assert.equal(limits.state(now+86400000).groups[0].limit,null);
  assert.throws(()=>limits.save({limits:{games:7}},now),/listed/);
});
test('phone time is grouped by app name',()=>{
  const {limits,c}=fixture(),now=new Date(2026,11,26,18,0).getTime();
  const add=(date,app,m)=>c.prepare("INSERT INTO activity_sessions VALUES(?,'mobile',?,?)").run(date,app,m);
  add('2026-12-26','Brawl Stars',30);add('2026-12-25','Bloons TD 6 NETFLIX',50);add('2026-12-26','Instagram',20);add('2026-12-26','WhatsApp',99);
  const by=Object.fromEntries(limits.state(now).groups.map(g=>[g.key,g.phone]));
  assert.deepEqual(by.games,{today:30,average:40});assert.deepEqual(by.social,{today:20,average:10});assert.deepEqual(by.movies,{today:0,average:0});
});
test('extra minutes on the block screen are earned with a puzzle',()=>{
  const {limits}=fixture(),puzzle=require('../electron/services/puzzle.cjs');
  delete require.cache[require.resolve('../electron/services/limits-window.cjs')];
  const screen=require('../electron/services/limits-window.cjs'),extra=()=>limits.state().groups.find(g=>g.key==='social').extra;
  screen._show({group:'social',extensions:2});
  screen.act('more');assert.equal(extra(),0);
  let q=screen.solve();
  while(!q.done)q=screen.solve({id:q.id,choice:puzzle._peek(q.id)});
  assert.equal(extra(),10);assert.equal(screen.solve().expired,true);
  limits.save({puzzle:false});assert.equal(limits.state().puzzle,false);
  screen._show({group:'social',extensions:1});assert.equal(screen.solve().done,true);assert.equal(extra(),20);
});
test('the PC and the phone share one set of limits, and the later change wins',()=>{
  const {limits,settings}=fixture(),now=new Date(2026,11,26,18,0).getTime();let heard=0;const changed=()=>heard++;
  assert.equal(limits.config(now).at,0,'nothing chosen yet');
  limits.save({enabled:false},now);
  let r=limits.trade({at:now-1000,enabled:true,limits:{games:10}},{now,changed});
  assert.equal(r.enabled,false,'an older phone takes what the PC has');assert.equal(r.at,now);assert.equal(heard,0);
  r=limits.trade({at:now+2000,enabled:true,puzzle:false,limits:{games:20,social:null,video:7,other:5},next:{from:'2026-12-27',limits:{games:60}}},{now:now+3000,changed});
  assert.equal(r.enabled,true);assert.equal(r.puzzle,false);assert.equal(r.limits.games,20);assert.equal(r.limits.social,null);assert.equal(r.limits.video,45,'only listed lengths are taken');
  assert.equal(r.limits.other,undefined);assert.equal(r.next.limits.games,60);assert.equal(heard,1);assert.equal(limits.config(new Date(2026,11,27,9).getTime()).limits.games,60,'a raise still waits for the next day');
  limits.trade({at:now+9e9,enabled:false},{now:now+4000,changed});assert.equal(limits.config(now).enabled,true,'a clock far ahead is not believed');
  settings['limits.config']=JSON.stringify({limits:{games:30}});assert.equal(limits.config(now).at,1,'older settings count as chosen');
});
