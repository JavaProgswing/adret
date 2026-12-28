// Runs a plugin's code. It gets a hidden page of its own with no files, no Node, no network and
// no access to Adret. The one door out is `adret.get`, which Adret itself carries out, only for the
// sites named in plugin.json and with the session of that plugin alone.
const path=require('node:path');
const {BrowserWindow,ipcMain,session,shell}=require('electron');
const plugins=require('./plugins.cjs');
const {mayReach}=require('./plugin-rules.cjs');
const LIMIT=90e3,PAGE_MAX=6e6;
const SEND=['accept','accept-language','content-type','referer','x-requested-with','x-csrf-token'];
// Kept from before there were plugins, so nobody has to sign in again.
const partition=id=>id==='srm-academia'?'persist:srm':'persist:plugin-'+id;

const parts=new Map();
function own(id){
  if(parts.has(id))return parts.get(id);
  const part=session.fromPartition(partition(id));
  part.setUserAgent(require('../brand.cjs').plainAgent(part.getUserAgent()));
  part.setPermissionRequestHandler((_w,_p,done)=>done(false));
  parts.set(id,part);
  return part;
}
async function get(p,address,options={}){
  if(!mayReach(p.hosts,address))throw Error(`${p.name} may not open ${String(address).slice(0,80)}. Add its site to "hosts".`);
  const headers=Object.fromEntries(Object.entries(options.headers||{}).filter(([k,v])=>SEND.includes(k.toLowerCase())&&typeof v==='string'));
  const post=options.method==='POST';
  const res=await own(p.id).fetch(address,{method:post?'POST':'GET',headers,body:post?String(options.body||'').slice(0,1e6):undefined,signal:AbortSignal.timeout(30e3)});
  if(res.url&&!mayReach(p.hosts,res.url))throw Error(`${p.name} was sent to another site.`);
  const text=await res.text();
  if(text.length>PAGE_MAX)throw Error('That page is too large to read.');
  return {status:res.status,url:res.url||address,text};
}

const running=new Map();
ipcMain.handle('plugin-page:get',(e,address,options)=>{
  const p=running.get(e.sender.id);
  if(!p)throw Error('Not a plugin.');
  return p.get(address,options);
});
// Runs inside the page. `page()` is the same small reader the checker uses (plugin-page.cjs).
const wrapper=(code,told)=>`(async()=>{
  const wrap=el=>({get text(){return el.textContent.replace(/\\s+/g,' ').trim();},attr:n=>el.getAttribute(n),all:s=>[...el.querySelectorAll(s)].map(wrap),first:s=>{const x=el.querySelector(s);return x&&wrap(x);}});
  class SignedOut extends Error{}
  const told=${JSON.stringify(told)};
  const adret={...told,get:async(u,o)=>{const r=await window.adretPlugin.get(String(u),o?JSON.parse(JSON.stringify(o)):{});if(r.error)throw Error(r.error);return r;},
    page:html=>wrap(new DOMParser().parseFromString(String(html),'text/html').documentElement),signedOut(){throw new SignedOut('Signed out');}};
  try{
    const module={exports:{}};
    (function(module,exports){${code}\n})(module,module.exports);
    if(typeof module.exports.read!=='function')throw Error('plugin.js has no "read" function.');
    return JSON.stringify({ok:true,value:await module.exports.read(adret)});
  }catch(e){return JSON.stringify({ok:false,signedOut:e instanceof SignedOut,error:String(e&&e.message||e).slice(0,300)});}
})()`;
const BLANK='data:text/html;charset=utf-8,'+encodeURIComponent(`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'">`);
/** Runs `read` once and returns what it returned. `fetch` replaces the network in tests. */
async function run(p,told,{fetch=get}={}){
  const room=session.fromPartition('plugin-room-'+p.id);
  room.webRequest.onBeforeRequest((d,done)=>done({cancel:!d.url.startsWith('data:')}));
  room.setPermissionRequestHandler((_w,_p,done)=>done(false));
  const window=new BrowserWindow({show:false,webPreferences:{session:room,preload:path.join(__dirname,'..','plugin-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webgl:false,spellcheck:false}});
  const id=window.webContents.id;
  running.set(id,{get:(a,o)=>fetch(p,a,o).catch(e=>({error:e.message}))});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  let clock;
  try{
    await window.loadURL(BLANK);
    window.webContents.on('will-navigate',e=>e.preventDefault());
    const late=new Promise((_r,fail)=>{clock=setTimeout(()=>fail(Error(`${p.name} took too long.`)),LIMIT);});
    const text=await Promise.race([window.webContents.executeJavaScript(wrapper(p.code,told)),late]);
    if(typeof text!=='string'||text.length>4e6)throw Error('The plugin returned too much.');
    const said=JSON.parse(text);
    if(!said.ok)throw Object.assign(Error(said.error),{needsLogin:said.signedOut});
    return said.value;
  }finally{clearTimeout(clock);running.delete(id);if(!window.isDestroyed())window.destroy();}
}
const sync=id=>plugins.sync(id,run);

const open=new Map();
/** The college's own sign-in page. Adret keeps the session it sets and never sees the password. */
function signIn(id,parent){
  if(open.has(id)){open.get(id).window.focus();return open.get(id).done;}
  const p=plugins.find(id);
  if(!p.signIn)return sync(id);
  const window=new BrowserWindow({width:980,height:760,title:'Sign in to '+p.name,autoHideMenuBar:true,parent:parent||undefined,
    webPreferences:{session:own(id),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  window.webContents.setWindowOpenHandler(({url})=>{if(/^https:/.test(url))shell.openExternal(url);return {action:'deny'};});
  window.webContents.on('will-navigate',(e,url)=>{if(!mayReach(p.hosts,url))e.preventDefault();});
  const done=new Promise(resolve=>{
    let result={ok:false,closed:true},checking=false;
    const check=async()=>{
      if(checking||window.isDestroyed())return;
      checking=true;const r=await sync(id);checking=false;
      // Still on the way in: leave the window to the user.
      if(r.needsLogin)return;
      result=r;if(!window.isDestroyed())window.close();
    };
    // Past the sign-in pages means the site let the user in.
    window.webContents.on('did-navigate',(_e,url)=>{
      const u=new URL(url);
      if(u.hostname===p.signIn.home&&!p.signIn.pages.some(x=>u.pathname.startsWith(x)))setTimeout(check,1200);
    });
    window.on('closed',async()=>{
      open.delete(id);
      // Closed by hand after signing in still counts.
      if(result.closed){const r=await sync(id);if(!r.needsLogin)result=r;}
      resolve(result);
    });
  });
  open.set(id,{window,done});
  window.loadURL(p.signIn.url).catch(()=>{});
  return done;
}
async function signOut(id,options){await own(id).clearStorageData();return plugins.forget(id,options);}
module.exports={run,sync,signIn,signOut};
