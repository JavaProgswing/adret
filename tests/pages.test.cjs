const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const pages=require('../electron/services/pages.cjs');
const at=f=>path.resolve(__dirname,'../electron/services',f);

function tracker(timer=null,settings={}){
  for(const f of ['activityTracker.cjs','limits.cjs','attention.cjs','db.cjs','routine.cjs','foregroundProbe.cjs'])delete require.cache[at(f)];
  const stub=(f,exports)=>{require.cache[at(f)]={id:at(f),filename:at(f),loaded:true,exports};};
  stub('db.cjs',{getSetting:k=>settings[k]??null,setSetting(){},getActiveTimer:()=>timer});stub('routine.cjs',{});stub('foregroundProbe.cjs',{});
  const Module=require('node:module'),load=Module._load;
  Module._load=function(name,...rest){return name==='electron'?{}:load.call(this,name,...rest);};
  try{return require(at('activityTracker.cjs')).inferCategory;}finally{Module._load=load;}
}

test('every browser signs its titles differently, and the site is found in all of them',()=>{
  for(const t of ['Cats - YouTube - Brave','(3) Cats - YouTube - Google Chrome','Cats - YouTube — Mozilla Firefox','Cats - YouTube - Opera GX','Cats - YouTube',
    'Cats - YouTube and 3 more pages - Personal - Microsoft\u200b Edge','Cats - YouTube - Profile 1 - Microsoft Edge','Cats - YouTube - Google Chrome – Second'])
    assert.equal(pages.site(t)?.name,'YouTube',t);
  assert.equal(pages.siteOf('Two Sum - LeetCode - Microsoft Edge').last,'leetcode');
  for(const app of ['Brave.exe','msedge','firefox','Comet.exe','vivaldi'])assert(pages.isBrowser(app),app);
  for(const app of ['code','','bravest'])assert(!pages.isBrowser(app),app);
});

test('a site is judged by its own name, not by words in a headline',()=>{
  for(const t of ['How Instagram scaled to a billion users - High Scalability','Java threads - Stack Overflow','Instagram - Wikipedia','Amazon interview questions - GeeksforGeeks','Netflix system design - GitHub','Signal processing notes'])
    assert.equal(pages.site(t),null,t);
  assert.equal(pages.site('Home / X').name,'X');
  assert.equal(pages.site('Prime Video: The Boys').group,'movies');
  assert.equal(pages.site('What is this : r/IndianGaming').name,'Reddit');
});

test('a feed in a private window or behind a sign-in page is still that feed',()=>{
  const judge=tracker();
  for(const t of ['Instagram - Google Chrome (Incognito)','Instagram - [InPrivate] - Microsoft\u200b Edge','Instagram \u2014 Mozilla Firefox Private Browsing','Instagram - Brave (Private)','Log in \u2022 Instagram - Brave','Hades on Steam - Brave','Game - Roblox - Brave','WhatsApp - Brave','Live scores | Cricbuzz.com - Brave'])
    assert.equal(judge('brave.exe',t),'distraction',t);
  for(const t of ['Sign in - Google Accounts - Brave','Inbox - Gmail - Brave','New Incognito tab - Google Chrome (Incognito)','Two Sum - LeetCode - Google Chrome (Incognito)','Untitled Diagram - draw.io - Brave','How steam engines work - Brave'])
    assert.notEqual(judge('chrome.exe',t),'distraction',t);
  assert.equal(tracker(null,{'activity.overrides.brave':'productive'})('brave.exe','Quora - Brave'),'distraction','calling the browser work does not cover its feeds');
});

test('study words count as whole ideas, not as pieces of other words',()=>{
  for(const t of ['Rust in 100 seconds - tutorial - YouTube','React hooks explained - YouTube','MRI reconstruction - YouTube','Self-attention from scratch - YouTube','Maths for ML - YouTube'])assert(pages.study(t),t);
  for(const t of ['I react to old videos - YouTube','Of course he won - YouTube','Transformers trailer - YouTube','Nerf war - YouTube','Rust raid base - YouTube','Minecraft Java Edition speedrun - YouTube','Amrit live - YouTube'])assert(!pages.study(t),t);
});

test('a page about the task belongs to it, a feed or a front page never does',()=>{
  assert(pages.fits('Segment Tree range queries - YouTube - Brave','Practice segment trees'));
  assert(pages.fits('Best way to learn topological sort? : r/csMajors','Topological sort'));
  assert(!pages.fits('Tree house build - YouTube','Practice segment trees'),'one shared word of two is not enough');
  assert(!pages.fits('YouTube','YouTube'));
  assert(!pages.fits('Instagram','Instagram'));
  assert(!pages.fits('someone on Instagram: "segment trees"','Segment trees'));
  assert(!pages.fits('Funny cats - YouTube','Study'),'a task named only "Study" says nothing');
});

test('categories follow the page, the task and your own choice',()=>{
  const plain=tracker();
  for(const [t,cat] of [['Funny cats - YouTube','distraction'],['Neural networks - YouTube','productive'],['Java threads - Stack Overflow','productive'],['Signals and systems notes','neutral'],
    ['Quora','distraction'],['Your Orders - Amazon.in','distraction'],['#general | Server - Discord','distraction'],['New tab','neutral'],['localhost:5173','productive'],['Crossword puzzles online','neutral']])
    assert.equal(plain('brave.exe',t+' - Brave'),cat,t);
  const about=tracker({category:'productive',title:'Fourier series'});
  assert.equal(about('brave.exe','Fourier series, visually - YouTube - Brave'),'productive');
  assert.equal(about('brave.exe','Funny cats - YouTube - Brave'),'distraction');
  assert.equal(tracker({category:'leisure',title:'Fourier series'})('brave.exe','Fourier series, visually - YouTube'),'distraction');
  const own=tracker(null,{'activity.overrides.brave':'neutral'});
  assert.equal(own('brave.exe','Instagram - Brave'),'distraction');assert.equal(own('brave.exe','A page - Brave'),'neutral');
});

test('a desktop program is judged by what it is, not by a word in its title',()=>{
  const plain=tracker();
  assert.equal(plain('Discord.exe','#general'),'distraction');
  assert.equal(plain('notepad.exe','signal processing.txt'),'neutral');
  assert.equal(plain('WINWORD.EXE','Threads and amazon rivers - Word'),'productive');
  assert.equal(plain('vlc.exe','lecture 4.mp4'),'productive');
});
