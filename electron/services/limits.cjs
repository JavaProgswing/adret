// Daily limits for games, feeds, videos and movies on this PC.
// Counts foreground time per group, warns five minutes before the limit and then
// covers the screen. Lowering a limit applies at once; raising one starts tomorrow.
const db=require('./db.cjs');
const GROUPS=[
  {key:'games',label:'Games',limit:45},
  {key:'social',label:'Reels & social feeds',limit:30},
  {key:'video',label:'YouTube & streams',limit:45},
  {key:'movies',label:'Movies & series',limit:120},
];
const CHOICES=[0,10,15,20,30,45,60,90,120,180];
const EXTRA_MIN=10,EXTRA_MAX=2,WARN_MIN=5,TICK_MS=5000;
const BROWSER=/^(brave|chrome|firefox|msedge|opera|opera_gx|vivaldi|arc|zen|chromium|librewolf)$/;
const ready=new WeakSet();
function connection(){
  const d=db._db();
  if(!ready.has(d)){
    d.exec('CREATE TABLE IF NOT EXISTS limit_usage(date TEXT NOT NULL,grp TEXT NOT NULL,app TEXT NOT NULL,seconds REAL NOT NULL DEFAULT 0,PRIMARY KEY(date,grp,app))');
    ready.add(d);
  }
  return d;
}
const day=now=>{const d=new Date(now);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const read=(key,fallback)=>{try{return JSON.parse(db.getSetting(key)||'')??fallback;}catch{return fallback;}};
const valid=n=>n===null||CHOICES.includes(n);

function config(now=Date.now()){
  const saved=read('limits.config',{}),today=day(now);
  const limits=Object.fromEntries(GROUPS.map(g=>[g.key,valid(saved.limits?.[g.key])?saved.limits[g.key]:g.limit]));
  let next=saved.next;
  // A raised limit waits for the next day, so it cannot be used to skip today's.
  if(next&&next.from<=today){
    for(const g of GROUPS)if(valid(next.limits?.[g.key]))limits[g.key]=next.limits[g.key];
    next=null;
    db.setSetting('limits.config',JSON.stringify({...saved,limits,next}));
  }
  return {enabled:saved.enabled!==false,puzzle:saved.puzzle!==false,limits,next:next||null};
}
const rank=n=>n===null?Infinity:n;
function save(input={},now=Date.now()){
  const cur=config(now);
  if(typeof input.enabled==='boolean')cur.enabled=input.enabled;
  if(typeof input.puzzle==='boolean')cur.puzzle=input.puzzle;
  if(input.limits)for(const g of GROUPS){
    if(!Object.hasOwn(input.limits,g.key))continue;
    const value=input.limits[g.key];
    if(!valid(value))throw Error('Choose one of the listed limits');
    const waiting={...cur.next?.limits};
    if(rank(value)>rank(cur.limits[g.key])){
      const tomorrow=new Date(now);tomorrow.setDate(tomorrow.getDate()+1);
      cur.next={from:day(tomorrow),limits:{...waiting,[g.key]:value}};
    }else{
      cur.limits[g.key]=value;delete waiting[g.key];
      cur.next=Object.keys(waiting).length?{...cur.next,limits:waiting}:null;
    }
  }
  db.setSetting('limits.config',JSON.stringify(cur));
  return state(now);
}

// Windows records the executables it recognised as games; use that list.
let known=new Set();
const NOT_GAMES=/^(javaw?|python|electron|adret|code|devenv|blender|obs64|explorer|vlc|slicerapp-real)$/;
function parseGames(text){
  return new Set([...String(text).matchAll(/MatchedExeFullPath\s+REG_SZ\s+(.+?)\s*$/gm)]
    .map(m=>m[1].split('\\').pop().toLowerCase().replace(/\.exe$/,'')).filter(n=>n&&!NOT_GAMES.test(n)&&!BROWSER.test(n)));
}
function loadGames(){
  if(process.platform!=='win32')return;
  require('node:child_process').execFile('reg.exe',['query','HKCU\\System\\GameConfigStore\\Children','/s','/v','MatchedExeFullPath'],
    {windowsHide:true,timeout:15000,maxBuffer:4*1024*1024},(error,out)=>{if(!error)known=parseGames(out);});
}
const GAME_APPS=/^(steam|steamwebhelper|epicgameslauncher|riotclientservices|riotclientux|leagueclientux|valorant.*|minecraft.*|gta5|gtav|rdr2|cs2|fortniteclient.*|robloxplayerbeta|rockstar.*|genshinimpact|hd-player|bluestacks.*)$/;
const NATIVE={social:/^(instagram|facebook|tiktok|snapchat|threads|reddit|twitter|x)$/,movies:/^(netflix|primevideo|prime video|disneyplus|jiohotstar|hotstar)$/};
const SITES=[
  ['social',/^(instagram|facebook|snapchat|tiktok|threads|reddit|x|twitter|pinterest|9gag)$/],
  ['movies',/^(netflix|prime video|amazon prime video|jiohotstar|hotstar|disney\+( hotstar)?|crunchyroll|jiocinema|sonyliv|sony liv|zee5|mx player|hulu|max)$/],
  ['video',/^(youtube|twitch|kick)$/],
  ['games',/^(chess\.com|lichess\.org|poki|crazygames|krunker.*)$/],
];
const STUDY=/neural|machine learning|deep learning|transformer|attention|gradient|backprop|regression|classif|pytorch|tensorflow|statquest|3blue1brown|karpathy|andrew ng|system design|spring ?boot|\bjava\b|\bc\+\+|\brust\b|docker|kubernetes|postgres|redis|kafka|\bapi\b|backend|frontend|react|algorithm|data structure|segment tree|dynamic programming|graph theory|binary search|codeforces|leetcode|icpc|explained in|lecture|course|tutorial|lesson|programming|coding|dbms|operating system|computer network|compiler|parser|calculus|linear algebra|probability|statistics|nptel|gate cse|cuda|gpu computing|mri|medical imaging|nerf|gaussian splat|research paper|podcast|interview prep/i;
function siteOf(title){
  // Strip the browser name and unread counts; the site name is the last part.
  const text=String(title||'').replace(/\s[-–—]\s(brave|google chrome|mozilla firefox|microsoft\W*edge|opera|vivaldi|arc)$/i,'').replace(/^\(\d+\+?\)\s*/,'').trim();
  const parts=text.split(/\s[-–—|•·/:]\s|:\s/).map(p=>p.trim().toLowerCase()).filter(Boolean);
  return {text,last:parts.at(-1)||'',first:parts[0]||'',parts};
}
function classify(fg){
  const app=String(fg?.exe||'').toLowerCase().replace(/\.exe$/,''),title=String(fg?.title||'');
  if(!app||/^(adret|electron)$/.test(app))return null;
  if(app==='javaw'&&/^minecraft/i.test(title))return 'games';
  if(!BROWSER.test(app)){
    if(known.has(app)||GAME_APPS.test(app))return 'games';
    for(const [group,re] of Object.entries(NATIVE))if(re.test(app))return group;
    return null;
  }
  if(require('./attention.cjs').topic({exe:app,title})==='Window title hidden')return null;
  const {text,last,first}=siteOf(title);
  if(/^youtube shorts$|#shorts\b/i.test(text))return 'social';
  if(/^r\/\w+$|\s:\s*r\/\w+$/i.test(text)||/ on (instagram|threads|x):/i.test(text))return 'social';
  if(/^prime video:/i.test(text))return 'movies';
  const hit=SITES.find(([,re])=>re.test(last))||(/^(instagram|netflix|jiohotstar|prime video)$/.test(first)?SITES.find(([,re])=>re.test(first)):null);
  if(!hit)return null;
  if(hit[0]==='video'&&(STUDY.test(text)||allowed(text)))return null;
  // The bare YouTube home page is where drifting starts, so it counts too.
  return hit[0];
}
// "This is for study" keeps one exact video title out of the count for the day.
function allowed(text,now=Date.now()){const s=read('limits.study',{});return s.date===day(now)&&s.titles?.includes(text);}
function markStudy(title,now=Date.now()){
  const {text}=siteOf(title),s=read('limits.study',{}),titles=s.date===day(now)?s.titles:[];
  db.setSetting('limits.study',JSON.stringify({date:day(now),titles:[...new Set([...titles,text])].slice(-40)}));
}
function extras(now=Date.now()){const e=read('limits.extra',{});return e.date===day(now)?e.used||{}:{};}
function extend(group,now=Date.now()){
  const used=extras(now);
  if((used[group]||0)>=EXTRA_MAX)return false;
  db.setSetting('limits.extra',JSON.stringify({date:day(now),used:{...used,[group]:(used[group]||0)+1}}));
  return true;
}
function usage(now=Date.now()){
  const rows=connection().prepare('SELECT grp,sum(seconds) s FROM limit_usage WHERE date=? GROUP BY grp').all(day(now));
  return Object.fromEntries(rows.map(r=>[r.grp,r.s]));
}
function add(group,app,seconds,now){
  connection().prepare('INSERT INTO limit_usage(date,grp,app,seconds) VALUES(?,?,?,?) ON CONFLICT(date,grp,app) DO UPDATE SET seconds=seconds+excluded.seconds').run(day(now),group,app,seconds);
}
function allowance(group,now=Date.now()){
  const base=config(now).limits[group];
  return base===null?null:base+(extras(now)[group]||0)*EXTRA_MIN;
}

// Phone time arrives through wellbeing sync, by app name.
const PHONE=[
  ['social',/instagram|facebook|snapchat|tiktok|threads|reddit|twitter|^x$|pinterest/i],
  ['movies',/netflix$|prime video|hotstar|disney|crunchyroll|jiocinema|sonyliv|zee5|mx player/i],
  ['video',/^youtube$|twitch/i],
  ['games',/brawl|clash|bloons|chess|pubg|bgmi|free fire|call of duty|candy crush|subway surf|roblox|minecraft|genshin|ludo|stumble|among us|pokemon|supercell/i],
];
const phoneGroup=name=>PHONE.find(([,re])=>re.test(String(name||'')))?.[0]||null;
function phone(now=Date.now()){
  const from=new Date(now);from.setDate(from.getDate()-6);
  let rows=[];
  try{rows=connection().prepare("SELECT date,app,max(minutes) m FROM activity_sessions WHERE source='mobile' AND date BETWEEN ? AND ? GROUP BY date,app").all(day(from),day(now));}catch{}
  const out={},days=new Set(rows.map(r=>r.date));
  for(const r of rows){
    const g=/bloons/i.test(r.app)?'games':phoneGroup(r.app);
    if(!g)continue;
    const item=out[g]??={today:0,total:0};
    item.total+=r.m;if(r.date===day(now))item.today+=r.m;
  }
  return Object.fromEntries(GROUPS.map(g=>[g.key,{today:Math.round(out[g.key]?.today||0),average:days.size?Math.round((out[g.key]?.total||0)/days.size):0}]));
}
function state(now=Date.now()){
  const cfg=config(now),used=usage(now),more=extras(now),mobile=phone(now);
  return {enabled:cfg.enabled,puzzle:cfg.puzzle,choices:CHOICES,games:known.size,groups:GROUPS.map(g=>({key:g.key,label:g.label,limit:cfg.limits[g.key],
    tomorrow:cfg.next&&Object.hasOwn(cfg.next.limits,g.key)?cfg.next.limits[g.key]:undefined,
    used:Math.floor((used[g.key]||0)/60),extra:(more[g.key]||0)*EXTRA_MIN,phone:mobile[g.key]}))};
}

// One step of the watcher. Returns what the window layer should do.
let last=null,quietUntil=0;
const warned=new Set();
function step(fg,now=Date.now(),idle=0){
  const cfg=config(now);
  if(!cfg.enabled){last=null;return {action:'hide'};}
  if(!fg)return {action:'none'};
  // Adret's own window in front (including the block screen) changes nothing.
  if(/^(adret|electron)(\.exe)?$/i.test(fg.exe||'')){last=null;return {action:'none'};}
  const group=classify(fg);
  if(!group){last=null;return {action:'hide'};}
  // Watching needs no input, playing and scrolling do.
  const away=idle>(['video','movies'].includes(group)?3*3600:180);
  if(last?.group===group&&!away)add(group,String(fg.exe).toLowerCase().replace(/\.exe$/,''),Math.min(now-last.at,3*TICK_MS)/1000,now);
  last={group,at:now};
  const limit=allowance(group,now);
  if(limit===null)return {action:'hide'};
  const used=(usage(now)[group]||0)/60,label=GROUPS.find(g=>g.key===group).label;
  const left=EXTRA_MAX-(extras(now)[group]||0);
  if(used>=limit){
    if(now<quietUntil)return {action:'none'};
    try{if(require('./accountability.cjs').allowsApp(fg.exe))return {action:'hide'};}catch{}
    return {action:'block',group,label,limit,used:Math.floor(used),extensions:left,study:group==='video',hwnd:fg.hwnd,title:fg.title};
  }
  const key=day(now)+group+limit;
  if(limit>WARN_MIN&&limit-used<=WARN_MIN&&!warned.has(key)){warned.add(key);return {action:'warn',group,label,left:Math.max(1,Math.ceil(limit-used))};}
  return {action:'hide'};
}
const quiet=(ms,now=Date.now())=>{quietUntil=now+ms;};
function reset(){last=null;quietUntil=0;warned.clear();}
module.exports={GROUPS,CHOICES,TICK_MS,config,save,state,classify,parseGames,phoneGroup,step,extend,markStudy,quiet,reset,loadGames,_games:set=>{known=set;}};
