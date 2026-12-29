const test=require('node:test'),assert=require('node:assert/strict'),path=require('path');
const Database=require('node:sqlite').DatabaseSync;
const at=f=>path.resolve(__dirname,'../electron/services',f);

function fixture(settings={}){
  const d=new Database(':memory:');
  d.exec('CREATE TABLE zen_violations(id INTEGER PRIMARY KEY,session_id INTEGER,at TEXT,app TEXT,title TEXT,reason TEXT,category TEXT)');
  const live={session:null,timer:null};
  for(const f of ['shield.cjs','limits.cjs','attention.cjs','activityTracker.cjs','db.cjs'])delete require.cache[at(f)];
  require.cache[at('db.cjs')]={id:at('db.cjs'),filename:at('db.cjs'),loaded:true,exports:{_db:()=>d,getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=String(v);},
    activeZenSession:()=>live.session,getActiveTimer:()=>live.timer}};
  return {d,settings,live,shield:require(at('shield.cjs'))};
}
const page=(title,category='distraction')=>({app:'brave.exe',title:title+' - Brave',category});

test('protection starts off, takes over the older switch and keeps its rules clean',()=>{
  assert.equal(fixture().shield.config().mode,'off');
  const {shield}=fixture({'timer.strictGuard':'1'});
  assert.equal(shield.config().mode,'strict');
  assert.equal(shield.save({mode:'off'}).mode,'off');assert.equal(shield.config().mode,'off','the saved choice wins');
  const saved=shield.save({mode:'relaxed',blocked:['Discord.exe','discord',' Hacker  News ','x','Adret'],skip:['games','nonsense']});
  assert.deepEqual(saved.blocked,['discord','hacker news']);assert.deepEqual(saved.skip,['games']);
  assert.throws(()=>shield.save({mode:'forever'}),/how strict/);
  assert.deepEqual(shield.lists(),{allowed_apps:[],blocked_apps:['discord','hacker news']});
  shield.save({only:true,allowed:['code']});assert.deepEqual(shield.lists(),{allowed_apps:['code'],blocked_apps:[]});
});

test('an entry names a program or a whole word in a page title, never part of another word',()=>{
  const {shield}=fixture();
  assert.equal(shield.matches({app:'DiscordPTB.exe',title:''},'discord'),'app');
  assert.equal(shield.matches(page('Hacker News'),'hacker news'),'page');
  assert.equal(shield.matches(page('Graph theory'),'app'),null);
  assert.equal(shield.matches(page('Unredditable'),'reddit'),null);
  assert.equal(shield.matches({app:'code.exe',title:'reddit-clone - Visual Studio Code'},'reddit'),null,'only browsers show sites');
  assert.equal(shield.matches({app:'code.exe',title:''},'c++'),null);
});

test('feeds stay blocked inside an allowed browser, unless the site itself is allowed',()=>{
  const {shield}=fixture(),only=apps=>({allowed_apps:apps,blocked_apps:[]});
  assert.equal(shield.reason(only(['code']),page('Docs','neutral')),'outside-allowlist');
  assert.equal(shield.reason(only(['brave']),page('Docs','neutral')),null);
  assert.equal(shield.reason(only(['brave']),page('YouTube Shorts')),'distraction');
  assert.equal(shield.reason(only(['brave','youtube']),page('Lofi - YouTube')),null);
  assert.equal(shield.reason(only(['steam']),{app:'steam.exe',title:'Steam',category:'distraction'}),null);
});

test('a kind can be let through, and blocked apps win over everything',()=>{
  const {shield}=fixture(),open={allowed_apps:[],blocked_apps:[]};
  assert.equal(shield.groupOf(page('Dune - Netflix')),'video');assert.equal(shield.groupOf({app:'steam.exe',title:'Steam'}),'games');
  assert.equal(shield.reason(open,page('Dune - Netflix')),'distraction');
  assert.equal(shield.reason(open,page('Dune - Netflix'),{skip:['video']}),null);
  assert.equal(shield.reason(open,page('Instagram'),{skip:['video']}),'distraction');
  assert.equal(shield.reason(open,page('Instagram'),{exempt:()=>true}),null);
  assert.equal(shield.reason({allowed_apps:[],blocked_apps:['netflix']},page('Dune - Netflix','neutral'),{skip:['video'],exempt:()=>true}),'blocked-app');
});

test('the week list joins the same place and drops hidden titles, and a locked block fixes the rules',()=>{
  const {d,shield,live}=fixture(),add=d.prepare('INSERT INTO zen_violations(session_id,at,app,title) VALUES(1,?,?,?)');
  const now=Date.now(),ago=n=>new Date(now-n*86400000).toISOString();
  for(let i=0;i<3;i++)add.run(ago(1),'brave.exe','YouTube');
  add.run(ago(2),'Brave.exe','YouTube');add.run(ago(1),'steam.exe','Games');add.run(ago(3),'steam.exe','Games');add.run(ago(1),'brave.exe','Window title hidden');add.run(ago(20),'steam.exe','Games');
  assert.deepEqual(shield.pulls(7,now).map(p=>[p.app.toLowerCase(),p.site,p.times]),[['brave.exe','YouTube',4],['steam.exe','',2],['brave.exe','',1]]);
  assert.equal(shield.state().fixed,null);
  live.session={mode:'locked',ends_at:'2026-12-27T10:00:00.000Z'};live.timer={category:'productive'};
  assert.equal(shield.state().fixed,live.session.ends_at);assert.equal(shield.state().focusing,true);
});

test('every app on the allowed list is open, not only the last match',()=>{
  const {shield}=fixture(),only={allowed_apps:['code','brave','obsidian'],blocked_apps:[]};
  for(const app of ['code.exe','brave.exe','Obsidian.exe'])assert.equal(shield.reason(only,{app,title:'Notes',category:'neutral'}),null,app);
  assert.equal(shield.reason(only,{app:'notepad.exe',title:'',category:'neutral'}),'outside-allowlist');
});

test('in a browser one site is off limits, not the browser',()=>{
  const {shield}=fixture(),free={allowed_apps:[],blocked_apps:['hacker news']};
  assert.deepEqual(shield.place(free,page('Funny cats - YouTube'),'distraction'),{key:'brave|youtube',name:'YouTube',site:'YouTube'});
  assert.equal(shield.place(free,page('Instagram'),'distraction').name,'Instagram');
  assert.equal(shield.place(free,page('Ask HN | Hacker News'),'blocked-app').key,'brave|hacker news');
  assert.equal(shield.place({allowed_apps:[],blocked_apps:['brave']},page('Docs'),'blocked-app').key,'brave');
  assert.equal(shield.place(free,{app:'steam.exe',title:'Steam'},'distraction').name,'Steam');
});

test('opening one site keeps the others closed, and opening a browser keeps its feeds closed',()=>{
  const {shield}=fixture(),free={allowed_apps:[],blocked_apps:[]};
  assert.equal(shield.reasonWith(free,page('Funny cats - YouTube'),['brave|youtube']),null);
  assert.equal(shield.reasonWith(free,page('Instagram'),['brave|youtube']),'distraction');
  const only={allowed_apps:['code'],blocked_apps:[]};
  assert.equal(shield.reasonWith(only,page('Some docs','neutral'),['brave']),null);
  assert.equal(shield.reasonWith(only,page('Instagram'),['brave']),'distraction');
  assert.equal(shield.reasonWith(only,page('Instagram'),['brave','brave|instagram']),null);
  assert.equal(shield.reasonWith(only,{app:'steam.exe',title:'Steam',category:'distraction'},['brave']),'outside-allowlist');
});
