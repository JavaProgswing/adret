// Only the notification's display text enters this sandboxed window.
const visible=[];
const escape=s=>String(s||'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function arrange(){
  const {x,y,width,height}=require('electron').screen.getPrimaryDisplay().workArea;
  visible.forEach((w,i)=>{if(!w.isDestroyed())w.setPosition(x+width-382,y+height-112-i*106);});
}
function popup({title,body,icon},onClick){
  const {BrowserWindow,nativeTheme}=require('electron');
  const dark=nativeTheme.shouldUseDarkColors;
  let image='';
  try{image='data:image/png;base64,'+require('node:fs').readFileSync(icon).toString('base64');}catch{}
  return new Promise((resolve,reject)=>{
    const win=new BrowserWindow({width:366,height:96,show:false,frame:false,skipTaskbar:true,resizable:false,
      fullscreenable:false,alwaysOnTop:true,backgroundColor:dark?'#1c1f27':'#ffffff',
      webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,javascript:false}});
    let shown=false;
    const close=()=>{if(!win.isDestroyed())win.destroy();};
    const timeout=setTimeout(close,6000);
    win.once('closed',()=>{
      clearTimeout(timeout);
      const i=visible.indexOf(win);if(i>=0)visible.splice(i,1);
      arrange();
      if(!shown)reject(Error('Could not display the Apex popup.'));
    });
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',(event,url)=>{
      event.preventDefault();close();
      if(url==='https://apex.invalid/open')onClick();
    });
    win.once('ready-to-show',()=>{
      if(win.isDestroyed())return;
      clearTimeout(timeout);
      if(visible.length>=3)visible.at(-1).destroy();
      visible.unshift(win);arrange();
      win.showInactive();shown=true;resolve('popup');
      setTimeout(close,15000).unref();
    });
    const html=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
      <style>*{box-sizing:border-box}body{margin:0;font:13px/1.4 "Segoe UI",sans-serif;color:${dark?'#eef0f6':'#1b1e26'}}
      .open{display:flex;align-items:center;gap:14px;height:100vh;padding:0 40px 0 16px;color:inherit;text-decoration:none;border:1px solid ${dark?'#343945':'#d9dce3'}}
      .open:hover{background:${dark?'#242832':'#f4f6fa'}}img{flex:none;width:44px;height:44px}div{min-width:0}
      strong{display:block;font-size:14px;font-weight:600;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
      span{color:${dark?'#a9b0bf':'#5a6170'};display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
      .close{position:absolute;right:6px;top:4px;padding:2px 8px;font-size:18px;color:${dark?'#8b93a4':'#7b8394'};text-decoration:none}</style>
      <a class="open" href="https://apex.invalid/open">${image?`<img alt="" src="${image}">`:''}<div><strong>${escape(title)}</strong><span>${escape(body)}</span></div></a>
      <a class="close" aria-label="Dismiss" href="https://apex.invalid/dismiss">×</a>`;
    win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html)).catch(close);
  });
}
const active=new Set();
function windows(Notification,display,clicked){
  return new Promise((resolve,reject)=>{
    if(!Notification?.isSupported?.())return reject(Error('Windows notifications unavailable.'));
    const toast=new Notification({...display,silent:false});
    active.add(toast);
    let done=false;
    const release=()=>{active.delete(toast);clearTimeout(expire);};
    const expire=setTimeout(release,3600000);expire.unref?.();
    const accept=()=>{if(!done){done=true;clearTimeout(timer);resolve('windows');}};
    const fail=()=>{release();if(done)return;done=true;clearTimeout(timer);reject(Error('Windows did not acknowledge this notification.'));};
    const timer=setTimeout(()=>{fail();try{toast.close();}catch{}},5000);
    timer.unref?.();
    toast.on('show',accept);
    toast.on('failed',fail);
    toast.on('close',()=>{if(!done)fail();else release();});
    toast.on('click',()=>{accept();release();clicked();});
    try{toast.show();}catch{fail();}
  });
}
module.exports={windows,popup};
