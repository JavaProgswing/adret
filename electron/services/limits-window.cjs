// The screen shown when a daily limit runs out, and the timer that drives it.
const path=require('node:path');
const {execFile}=require('node:child_process');
const limits=require('./limits.cjs');
const puzzle=require('./puzzle.cjs');
let win=null,shown=null,timer=null,hooks={};

// Minimise the window that hit the limit. Nothing is closed, so no work is lost.
function minimise(hwnd){
  if(!/^\d+$/.test(String(hwnd||'')))return;
  const script=`Add-Type -Name W -Namespace L -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int n);'; [L.W]::ShowWindowAsync([IntPtr]${hwnd},6) | Out-Null`;
  execFile('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:8000},()=>{});
}
function hide(){const w=win;win=null;shown=null;if(w&&!w.isDestroyed())w.destroy();}
function show(info){
  if(win&&!win.isDestroyed()){shown=info;return;}
  const {BrowserWindow,screen}=require('electron');
  const {bounds}=screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  shown=info;
  win=new BrowserWindow({...bounds,frame:false,resizable:false,movable:false,minimizable:false,skipTaskbar:true,show:false,backgroundColor:'#0b1330',
    title:'Apex limit',webPreferences:{preload:path.join(__dirname,'..','limits','preload.cjs'),contextIsolation:true,sandbox:true}});
  win.setAlwaysOnTop(true,'screen-saver');
  const w=win;
  w.loadFile(path.join(__dirname,'..','limits','block.html'));
  w.webContents.once('did-finish-load',()=>{
    if(w.isDestroyed())return;
    const ask=f=>{try{return f?.()||null;}catch{return null;}};
    w.webContents.send('limit:show',{...info,next:ask(hooks.next),day:ask(hooks.day),quotes:require('../limits/quotes.json')});
    w.show();w.focus();
  });
  w.on('closed',()=>{if(win===w){win=null;shown=null;}});
}
function act(action,solved=false){
  const info=shown;
  if(!info)return;
  if(action==='more'){if(limits.config().puzzle&&!solved)return;if(!limits.extend(info.group))return;}
  else if(action==='study'&&info.study)limits.markStudy(info.title);
  else{minimise(info.hwnd);limits.quiet(15000);if(action==='next')hooks.open?.();}
  hide();
  hooks.changed?.();
}
// Extra time costs a short puzzle: two answers in a row, three the second time that day.
function solve(input){
  const info=shown;
  if(!info||info.extensions<1)return {expired:true};
  const about='limit:'+info.group;
  if(!limits.config().puzzle){act('more');return {done:true};}
  if(!input?.id)return puzzle.begin(about,info.extensions>1?2:3);
  const r=puzzle.answer(input.id,input.choice);
  if(r.done&&r.about===about)act('more',true);
  return r.expired?puzzle.begin(about,info.extensions>1?2:3):r;
}
function tick(){
  const {powerMonitor}=require('electron');
  const fg=require('./foregroundProbe.cjs').get(4000);
  const r=limits.step(fg,Date.now(),powerMonitor.getSystemIdleTime());
  if(r.action==='block')show(r);
  else if(r.action==='hide'&&win)hide();
  else if(r.action==='warn')hooks.notify?.({title:r.label+': '+r.left+' min left today',body:'Finish what you are on. The screen is covered when time runs out.'});
}
function start(h={}){
  hooks=h;
  if(timer)return;
  limits.loadGames();
  const {ipcMain}=require('electron');
  ipcMain.on('limit:act',(event,action)=>{if(win&&!win.isDestroyed()&&event.sender===win.webContents)act(action);});
  ipcMain.handle('limit:puzzle',(event,input)=>win&&!win.isDestroyed()&&event.sender===win.webContents?solve(input):{expired:true});
  timer=setInterval(()=>{try{tick();}catch(e){console.warn('[limits]',e.message);}},limits.TICK_MS);
  // New games appear in the Windows list after their first run.
  setInterval(()=>limits.loadGames(),3600000).unref?.();
}
function shutdown(){clearInterval(timer);timer=null;hide();}
module.exports={start,shutdown,tick,show,act,solve,_window:()=>win,_show:info=>{shown=info;}};
