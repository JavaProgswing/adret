// LeetCode's solved list. Two ways in: from the user's own browser (lc-browser.cjs), or by
// signing in on LeetCode's own page in a window here. A cookie alone proves nothing, because
// LeetCode also sets one for visitors, so "signed in" always means LeetCode itself said so.
const {BrowserWindow,clipboard,session,shell}=require('electron');
const db=require('./db.cjs');
const lib=require('./lc-library.cjs');
const browser=require('./lc-browser.cjs');
const HOME='https://leetcode.com/';
const HOSTS=/^(?:[a-z0-9-]+\.)*(?:leetcode\.com|github\.com|linkedin\.com)$/;
// These refuse to sign anyone in inside another app's window.
const REFUSED=/^https:\/\/(?:[a-z0-9-]+\.)*(?:google|facebook|apple)\.com\/|^https:\/\/leetcode\.com\/accounts\/(?:google|facebook|apple)\b/i;
const CHECK_EVERY=10*60e3;

let part=null;
function own(){
  if(part)return part;
  part=session.fromPartition('persist:leetcode');
  part.setUserAgent(require('../brand.cjs').plainAgent(part.getUserAgent()));
  part.setPermissionRequestHandler((_w,_p,done)=>done(false));
  return part;
}
async function send(url,options={}){
  const token=(await own().cookies.get({url:HOME,name:'csrftoken'}))[0]?.value;
  return own().fetch(url,{...options,headers:{...options.headers,...(token&&url.startsWith(HOME)?{'x-csrftoken':token}:{})},signal:AbortSignal.timeout(25000)});
}
const hasCookie=async()=>(await own().cookies.get({url:HOME,name:'LEETCODE_SESSION'})).length>0;

// What LeetCode last said about this session: who, when, and since when it is over.
const saved=()=>{try{return JSON.parse(db.getSetting('lc.session')||'null');}catch{return null;}};
const keep=v=>{db.setSetting('lc.session',v?JSON.stringify(v):'');return v;};
/** Files an answer from LeetCode. A session that ended is remembered as ended, not forgotten. */
function heard(me,now=new Date()){
  const old=saved(),at=now.toISOString();
  if(me?.isSignedIn)return keep({username:me.username,at});
  return old?.username?keep({...old,at,ended:old.ended||at}):keep(null);
}
/** Asks LeetCode who is signed in. Offline, the last answer stands. */
async function check(ask,{cookie=true,now=new Date(),force=false}={}){
  if(!cookie)return heard(null,now);
  const old=saved();
  if(!force&&old&&now-Date.parse(old.at)<CHECK_EVERY)return old;
  try{return heard((await lib.post({query:'{userStatus{isSignedIn username}}'},ask)).data?.userStatus,now);}catch{return old;}
}

const solvedFrom=(list)=>list.map(q=>q.titleSlug).filter(s=>/^[a-z0-9-]{1,140}$/.test(s||''));
/** Reads the solved and tried lists. `ask` sends a request with the user's session. */
async function read(ask,{now=new Date()}={}){
  const me=(await lib.post({query:'{userStatus{isSignedIn username}}'},ask)).data?.userStatus;
  heard(me,now);
  if(!me?.isSignedIn)return {ok:false,needsLogin:true};
  const solved=solvedFrom(await lib.pages('titleSlug','{status:AC}',ask));
  const tried=solvedFrom(await lib.pages('titleSlug','{status:TRIED}',ask).catch(()=>[]));
  const recent=(await lib.post({query:'{submissionList(offset:0,limit:20){submissions{titleSlug title statusDisplay timestamp}}}'},ask).catch(()=>null))?.data?.submissionList?.submissions||[];
  const fresh=lib.setSolved({solved,tried:tried.filter(s=>!solved.includes(s)),username:me.username,now});
  const submissions=recent.filter(s=>s.titleSlug&&+s.timestamp>0).map(s=>({problem_id:s.titleSlug,title:s.title,verdict:s.statusDisplay||'Unknown',
    submitted_at:new Date(+s.timestamp*1000).toISOString(),url:HOME+'problems/'+s.titleSlug+'/'}));
  return {ok:true,username:me.username,count:solved.length,fresh,submissions};
}
let running=null;
function sync(){
  running??=(async()=>{
    if(!await hasCookie()){heard(null);return {ok:false,needsLogin:true};}
    const r=await read(send);
    if(r.ok)count(r);
    return r;
  })().catch(e=>({ok:false,error:e.message})).finally(()=>{running=null;});
  return running;
}
// What follows from a list that was just read.
function count(r){
    if(!db.getSetting('cp.leetcode'))db.setSetting('cp.leetcode',r.username);
    // A solve seen here for the first time counts for today, and ticks its Planner task.
    const by=new Map(lib.rows().map(q=>[q.slug,q])),seen=r.submissions||[],timed=new Set(seen.filter(s=>s.verdict==='Accepted').map(s=>s.problem_id));
    const extra=r.fresh.filter(s=>!timed.has(s)).map(s=>({problem_id:s,title:by.get(s)?.title||s,verdict:'Accepted',submitted_at:new Date().toISOString()}));
    try{require('./points.cjs').recordSelfSolves({leetcode:{submissions:[...seen,...(r.fresh.length<=20?extra:[])]}});}catch(e){console.warn('[leetcode]',e.message);}
    for(const s of r.fresh)try{require('./attention.cjs').markPractice(s);}catch{/* no task for it */}
}
async function state(){
  const list=lib.status(),s=await check(send,{cookie:await hasCookie().catch(()=>false)});
  return {signedIn:!!s&&!s.ended,ended:s?.ended||null,username:list?.username||s?.username||'',count:list?.count||0,at:list?.at||null,from:list?.from||null};
}
let watching=null;
/** Opens the list in the user's browser and waits for the copy. */
function fromBrowser(){
  watching?.stop();
  shell.openExternal(browser.PAGE);
  const mine=watching=browser.watch(()=>clipboard.readText(),{handle:db.getSetting('cp.leetcode')||''});
  return mine.done.then(r=>{if(watching===mine)watching=null;if(r.ok)count(r);return r;});
}
const stopBrowser=()=>{watching?.stop();watching=null;};
/** The same list from a saved file. */
function fromText(text){
  const r=browser.take(browser.parse(text),{handle:db.getSetting('cp.leetcode')||''});
  if(r.ok){stopBrowser();count(r);}
  return r;
}
let open=null;
/** Resolves once the solved list was read, or the user closed the window. */
function signIn(parent){
  if(open){open.window.focus();return open.done;}
  const window=new BrowserWindow({width:980,height:780,title:'Sign in to LeetCode',autoHideMenuBar:true,parent:parent||undefined,
    webPreferences:{session:own(),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const allowed=url=>{try{const u=new URL(url);return u.protocol==='https:'&&HOSTS.test(u.hostname);}catch{return false;}};
  window.webContents.setWindowOpenHandler(({url})=>{if(/^https:/.test(url))shell.openExternal(url);return {action:'deny'};});
  const done=new Promise(resolve=>{
    let result={ok:false,closed:true},checking=false;
    const guard=(e,url)=>{
      if(REFUSED.test(url)){
        e.preventDefault();
        result={ok:false,useBrowser:true,error:'Google, Apple and Facebook only sign you in inside a real browser. Read your list from your browser instead.'};
        setImmediate(()=>{if(!window.isDestroyed())window.close();});
      }else if(!allowed(url))e.preventDefault();
    };
    for(const event of ['will-navigate','will-redirect'])window.webContents.on(event,guard);
    const look=async()=>{
      if(checking||window.isDestroyed()||!await hasCookie())return;
      checking=true;const r=await sync();checking=false;
      if(!r.ok)return;
      result=r;if(!window.isDestroyed())window.close();
    };
    for(const event of ['did-navigate','did-navigate-in-page'])window.webContents.on(event,()=>setTimeout(look,900));
    window.on('closed',async()=>{
      open=null;
      if(!result.ok){
        const r=await hasCookie()?await sync():null;
        // Half a sign-in leaves a visitor's cookie behind. It goes, so nothing looks signed in.
        if(r?.ok)result=r;else if(r?.needsLogin)await own().clearStorageData().catch(()=>{});
      }
      resolve(result);
    });
  });
  open={window,done};
  window.loadURL(HOME+'accounts/login/').catch(()=>{});
  return done;
}
/** Ends the session here. The solved list stays; `forget` removes that. */
async function signOut(){await own().clearStorageData();keep(null);return state();}
async function forget(){lib.forget();return state();}
module.exports={signIn,signOut,forget,sync,state,read,check,fromBrowser,stopBrowser,fromText};
