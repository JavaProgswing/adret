// The rules that protect a focus timer: how strict, and what counts as a distraction.
// One set for every timer, whether it starts here, in the quick bar or on the phone.
const {isSelf}=require('../brand.cjs');
const db=require('./db.cjs');
const limits=require('./limits.cjs');
const attention=require('./attention.cjs');
const pages=require('./pages.cjs');

const MODES=['off','relaxed','strict','locked'];
const GROUPS=[{key:'social',label:'Social feeds'},{key:'video',label:'Video and films'},{key:'games',label:'Games'}];
const TOPICS={'Social feeds':'social',Reddit:'social',Streaming:'video',YouTube:'video',Games:'games'};
const token=v=>String(v||'').toLowerCase().replace(/\.exe$/i,'').replace(/\s+/g,' ').trim().slice(0,60);
const list=v=>[...new Set((Array.isArray(v)?v:[]).map(token).filter(t=>t.length>1&&!isSelf(t)))].slice(0,40);
const words=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

function config(){
  let saved={};
  try{saved=JSON.parse(db.getSetting('shield.config')||'{}');}catch{/* start from the defaults */}
  // The older "bring Adret forward" switch did the same job for plain timers.
  const mode=MODES.includes(saved.mode)?saved.mode:db.getSetting('timer.strictGuard')==='1'?'strict':'off';
  return {mode,only:saved.only===true,skip:GROUPS.map(g=>g.key).filter(k=>saved.skip?.includes?.(k)),blocked:list(saved.blocked),allowed:list(saved.allowed)};
}
function save(input={}){
  const cur=config();
  if(input.mode!==undefined){if(!MODES.includes(input.mode))throw Error('Choose how strict it should be');cur.mode=input.mode;}
  if(typeof input.only==='boolean')cur.only=input.only;
  if(Array.isArray(input.skip))cur.skip=GROUPS.map(g=>g.key).filter(k=>input.skip.includes(k));
  if(input.blocked)cur.blocked=list(input.blocked);
  if(input.allowed)cur.allowed=list(input.allowed);
  db.setSetting('shield.config',JSON.stringify(cur));
  return cur;
}
/** The app lists a session is saved with. An empty "only these" list would block everything. */
const lists=(c=config())=>({allowed_apps:c.only?c.allowed:[],blocked_apps:c.only?[]:c.blocked});

/** 'app' when the entry names the program, 'page' when it names a site open in a browser. */
function matches(fg,entry){
  const t=token(entry),app=token(fg?.app);
  if(!t||!app)return null;
  if(app===t||t.length>=4&&app.startsWith(t))return 'app';
  return pages.isBrowser(app)&&new RegExp('(^|[^\\p{L}\\p{N}])'+words(t)+'($|[^\\p{L}\\p{N}])','iu').test(pages.strip(fg.title))?'page':null;
}
function groupOf(fg){
  const found=limits.classify({exe:fg.app,title:fg.title});
  return found?(found==='movies'?'video':found):TOPICS[attention.topic({exe:fg.app,title:fg.title})]||null;
}
/** Why this window is not part of the block, or null. */
function reason(session,fg,{skip=[],exempt=()=>false}={}){
  const blocked=session.blocked_apps||[],allowed=session.allowed_apps||[];
  if(blocked.some(e=>matches(fg,e)))return 'blocked-app';
  if(allowed.length){
    const how=allowed.map(e=>matches(fg,e));
    if(how.includes('page'))return null;
    if(!how.includes('app'))return 'outside-allowlist';
    // Allowing a browser does not allow every feed inside it.
    if(!pages.isBrowser(fg.app))return null;
  }
  if(fg.category!=='distraction'||exempt(fg.app))return null;
  const group=groupOf(fg);
  return group&&skip.includes(group)?null:'distraction';
}
const appLabel=app=>{const n=token(app);return n.charAt(0).toUpperCase()+n.slice(1);};
/** What exactly is off limits: one site in a browser, or the whole program. {key,name,site} */
function place(session,fg,why){
  const app=token(fg.app),whole={key:app,name:appLabel(app),site:''};
  if(!pages.isBrowser(app)||why==='outside-allowlist')return whole;
  if(why==='blocked-app'){
    const entries=(session.blocked_apps||[]).filter(e=>matches(fg,e));
    if(entries.some(e=>matches(fg,e)==='app'))return whole;
    return {key:app+'|'+token(entries[0]),name:appLabel(entries[0]),site:appLabel(entries[0])};
  }
  const topic=attention.topic({exe:fg.app,title:fg.title}),site=pages.site(fg.title)?.name||(['Other activity','Window title hidden'].includes(topic)?'':topic);
  return site?{key:app+'|'+site.toLowerCase(),name:site,site}:whole;
}
/** The reason once some places have been opened. Opening a browser does not open the feeds in it. */
function reasonWith(session,fg,open,opts){
  const why=reason(session,fg,opts);
  if(!why||!open.includes(place(session,fg,why).key))return why;
  if(why!=='outside-allowlist'||!pages.isBrowser(fg.app))return null;
  return reasonWith({...session,allowed_apps:[...session.allowed_apps,token(fg.app)]},fg,open,opts);
}
/** What pulled you away during focus timers, most often first. */
function pulls(days=7,now=Date.now()){
  const rows=db._db().prepare('SELECT app,title,count(*) n FROM zen_violations WHERE at>=? AND app IS NOT NULL GROUP BY app,title ORDER BY n DESC LIMIT 60').all(new Date(now-days*86400000).toISOString());
  const out=new Map();
  for(const r of rows){
    const site=pages.isBrowser(r.app)&&r.title&&!['Other activity','Window title hidden'].includes(r.title)?r.title:'';
    const key=token(r.app)+'|'+site,row=out.get(key)||{app:r.app,site,times:0};
    row.times+=r.n;out.set(key,row);
  }
  return [...out.values()].sort((a,b)=>b.times-a.times).slice(0,5);
}
function state(){
  const c=config(),session=db.activeZenSession?.()||null,timer=db.getActiveTimer?.()||null;
  return {...c,groups:GROUPS.map(g=>({...g,on:!c.skip.includes(g.key)})),session,
    fixed:session?.mode==='locked'?session.ends_at:null,focusing:timer?.category==='productive',pulls:pulls(),stops:require('./emergency-stop.cjs').state()};
}
module.exports={MODES,config,save,lists,matches,groupOf,reason,reasonWith,place,pulls,state};
