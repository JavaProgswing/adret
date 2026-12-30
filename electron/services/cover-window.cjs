// The page that covers the whole screen. Daily limits and protected blocks both use it, one at a time.
//   info: {why, task, note, share, main:{act,label}, other:{act,label}|null, puzzle:'label'|null}
//   on:   {act(name), solve(input)}   `solve` answers the puzzle that earns more time
const path=require('node:path');
let win=null,current=null,ready=false;
const from=event=>win&&!win.isDestroyed()&&event.sender===win.webContents;
function listen(){
  if(ready)return;
  ready=true;
  const {ipcMain}=require('electron');
  ipcMain.on('cover:act',(event,name)=>{if(from(event))current?.on.act(name);});
  ipcMain.handle('cover:puzzle',(event,input)=>from(event)&&current?current.on.solve(input):{expired:true});
}
/** Puts the cover up for `owner`. While another owner's is up, that one stays. */
function show(owner,info,on){
  if(current)return current.owner===owner;
  listen();
  const {BrowserWindow,screen}=require('electron');
  const {bounds}=screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  current={owner,info,on};
  const w=win=new BrowserWindow({...bounds,frame:false,resizable:false,movable:false,minimizable:false,skipTaskbar:true,show:false,backgroundColor:'#0b1330',
    title:'Adret',webPreferences:{preload:path.join(__dirname,'..','limits','preload.cjs'),contextIsolation:true,sandbox:true}});
  w.setAlwaysOnTop(true,'screen-saver');
  w.loadFile(path.join(__dirname,'..','limits','block.html'));
  w.webContents.once('did-finish-load',()=>{
    if(w.isDestroyed())return;
    w.webContents.send('cover:show',{...info,quotes:require('../limits/quotes.json')});
    w.show();w.focus();
  });
  w.on('closed',()=>{if(win===w){win=null;current=null;}});
  return true;
}
function hide(owner){
  if(current?.owner!==owner)return;
  const w=win;win=null;current=null;
  if(w&&!w.isDestroyed())w.destroy();
}
const showing=owner=>current?.owner===owner;
module.exports={show,hide,showing,_window:()=>win};
