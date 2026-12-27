// Only the notification's display text enters this sandboxed window.
const visible=[];
const escape=s=>String(s||'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const PLAIN={dark:{bg:'#1c1f27',text:'#eef0f6',dim:'#a9b0bf',line:'#343945',fill:'#2b303b',main:'#4f7cff',label:'#ffffff'},
  light:{bg:'#ffffff',text:'#1b1e26',dim:'#5a6170',line:'#d9dce3',fill:'#eceff4',main:'#2657bc',label:'#ffffff'}};
// The current theme, as saved by the app window. Only plain hex colours are let into the page.
function paint(colors,dark){
  const out={...PLAIN[dark?'dark':'light']};
  try{const own=typeof colors==='string'?JSON.parse(colors):colors;for(const k of Object.keys(out))if(/^#[0-9a-f]{3,8}$/i.test(own?.[k]))out[k]=own[k];}catch{}
  return out;
}
function arrange(){
  const {x,y,width,height}=require('electron').screen.getPrimaryDisplay().workArea;
  let bottom=y+height-16;
  for(const w of visible){
    if(w.isDestroyed())continue;
    bottom-=w.tall;
    w.setBounds({x:x+width-382,y:bottom,width:366,height:w.tall});bottom-=10;
  }
}
// Close the card for something already answered elsewhere.
function dismiss(tag){for(const w of [...visible])if(tag&&w.tag===tag&&!w.isDestroyed())w.destroy();}
// With `actions` the card carries answer buttons, waits longer and stays above full-screen windows.
function popup({title,body,icon,actions=[],tag,colors},onClick){
  const {BrowserWindow,nativeTheme}=require('electron');
  const asks=actions.length>0;
  const c=paint(colors,nativeTheme.shouldUseDarkColors);
  let image='';
  try{image='data:image/png;base64,'+require('node:fs').readFileSync(icon).toString('base64');}catch{}
  return new Promise((resolve,reject)=>{
    const win=new BrowserWindow({width:366,height:asks?142:96,show:false,frame:false,skipTaskbar:true,resizable:false,
      fullscreenable:false,alwaysOnTop:true,backgroundColor:c.bg,
      webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,javascript:false}});
    let shown=false;
    win.tag=tag;win.tall=asks?142:96;
    if(asks)win.setAlwaysOnTop(true,'screen-saver');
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
      if(url==='https://apex.invalid/open')return onClick();
      // Closing a question answers it, so it does not come back inside Apex.
      if(asks&&url==='https://apex.invalid/dismiss')return onClick('dismiss');
      const picked=actions.find(a=>url==='https://apex.invalid/do/'+a.id);
      if(picked)onClick(picked.id);
    });
    win.once('ready-to-show',()=>{
      if(win.isDestroyed())return;
      clearTimeout(timeout);
      if(visible.length>=3)visible.at(-1).destroy();
      visible.unshift(win);arrange();
      win.showInactive();shown=true;resolve('popup');
      setTimeout(close,asks?45000:15000).unref();
    });
    const html=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
      <style>*{box-sizing:border-box}body{margin:0;font:13px/1.4 "Segoe UI",sans-serif;color:${c.text}}
      .open{display:flex;align-items:center;gap:14px;height:96px;padding:0 40px 0 16px;color:inherit;text-decoration:none}
      body::after{content:'';position:fixed;inset:0;border:1px solid ${c.line};pointer-events:none}
      ${asks?'':'.open:hover'}{background:${c.fill}}img{flex:none;width:44px;height:44px}div{min-width:0}
      strong{display:block;font-size:14px;font-weight:600;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
      span{color:${c.dim};display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
      .close{position:absolute;right:6px;top:4px;padding:2px 8px;font-size:18px;color:${c.dim};text-decoration:none}
      nav{display:flex;gap:7px;padding:0 14px 0 74px;margin-top:-6px}nav a{padding:7px 12px;border-radius:8px;background:${c.fill};color:inherit;font-weight:550;text-decoration:none;white-space:nowrap}
      nav a:hover{background:color-mix(in srgb,${c.dim} 30%,${c.bg})}nav .main{background:${c.main};color:${c.label}}nav .main:hover{background:color-mix(in srgb,${c.main} 86%,${c.text})}
      @keyframes in{from{opacity:0;transform:translateY(10px)}}body>*{animation:in .22s ease-out}@media(prefers-reduced-motion:reduce){body>*{animation:none}}</style>
      <a class="open" href="https://apex.invalid/open">${image?`<img alt="" src="${image}">`:''}<div><strong>${escape(title)}</strong><span>${escape(body)}</span></div></a>
      <a class="close" aria-label="Dismiss" href="https://apex.invalid/dismiss">×</a>
      ${asks?`<nav>${actions.map(a=>`<a class="${a.main?'main':''}" href="https://apex.invalid/do/${encodeURIComponent(a.id)}">${escape(a.label)}</a>`).join('')}</nav>`:''}`;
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
module.exports={windows,popup,dismiss,paint};
