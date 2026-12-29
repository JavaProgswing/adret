// The window in front on macOS and Linux. Windows has its own probe, which is faster and knows full-screen apps.
// macOS names the app at once and asks its owner once before it also gives the window's title. Linux answers through
// X11. Under Wayland that covers only the apps that still use X11; the others are not visible to any program.
const {execFile}=require('node:child_process');
const run=(file,args)=>new Promise(done=>execFile(file,args,{timeout:4000,maxBuffer:256*1024,encoding:'utf8'},(error,out)=>done(error?'':String(out))));

/** Names as they are on Windows, so categories, limits and rules work the same everywhere. */
const SAME={'google-chrome':'chrome','google chrome':'chrome','chromium-browser':'chromium','microsoft edge':'msedge','microsoft-edge':'msedge','brave-browser':'brave','brave browser':'brave','firefox_firefox':'firefox','visual studio code':'code'};
const named=app=>{const name=String(app||'').trim();return SAME[name.toLowerCase()]||name;};
const quoted=(text,key)=>{const line=text.split('\n').find(l=>l.startsWith(key));return line?[...line.slice(line.indexOf('=')+1).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m=>m[1].replace(/\\(.)/g,'$1')):[];};

async function linux(ask=run){
  const id=/0x[0-9a-f]+/i.exec(await ask('xprop',['-root','_NET_ACTIVE_WINDOW']))?.[0];
  if(!id||/^0x0+$/.test(id))return null;
  const said=await ask('xprop',['-id',id,'WM_CLASS','_NET_WM_NAME','WM_NAME']),app=quoted(said,'WM_CLASS').at(-1);
  return app?{exe:named(app),title:quoted(said,'_NET_WM_NAME')[0]||quoted(said,'WM_NAME')[0]||''}:null;
}
const TITLE='tell application "System Events" to get name of front window of (first application process whose frontmost is true)';
let refused=0;
async function mac(ask=run,now=Date.now()){
  const front=(await ask('lsappinfo',['front'])).trim();if(!front)return null;
  const app=/"(?:LSDisplayName|name)"\s*=\s*"([^"]*)"/.exec(await ask('lsappinfo',['info','-only','name',front]))?.[1];
  if(!app)return null;
  // Without permission every try fails, so it is asked for again only every ten minutes.
  let title='';
  if(now>=refused){title=(await ask('osascript',['-e',TITLE])).trim();if(!title)refused=now+600e3;}
  return {exe:named(app),title};
}
/** {exe,title} of the window in front, or null when this system does not say. */
const front=(platform=process.platform)=>platform==='darwin'?mac():platform==='linux'?linux():Promise.resolve(null);
module.exports={front,linux,mac,named};
