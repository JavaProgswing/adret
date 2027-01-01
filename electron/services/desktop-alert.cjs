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
const WIDE=344,EDGE=12; // the card, and the clear border its shadow falls on
function arrange(){
  const {x,y,width,height}=require('electron').screen.getPrimaryDisplay().workArea;
  let bottom=y+height-16+EDGE;
  for(const w of visible){
    if(w.isDestroyed())continue;
    bottom-=w.tall;
    w.setBounds({x:x+width-WIDE-EDGE-16,y:bottom,width:WIDE+EDGE*2,height:w.tall});bottom-=10-EDGE*2;
  }
}
// The font Adret uses, so a card reads like the timer it sits next to.
let font;
function typeface(){
  if(font!==undefined)return font;
  font='';
  try{
    const fs=require('node:fs'),dir=require('node:path').join(__dirname,'..','..','dist','assets');
    const file=fs.readdirSync(dir).find(f=>/^inter-latin-wght-normal.*\.woff2$/.test(f));
    if(file)font='data:font/woff2;base64,'+fs.readFileSync(require('node:path').join(dir,file)).toString('base64');
  }catch{}
  return font;
}
/** Card height for its text: one or two lines, with or without buttons. */
const tallFor=(body,asks)=>(String(body||'').length>44?78:62)+(asks?42:0);
/** The page itself. `ring` draws the timer's ring, `time` its clock. */
function page({title,body,image,actions=[],ring=false,time='',tall},c){
  const asks=actions.length>0;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
    <style>${typeface()?`@font-face{font-family:Inter;font-weight:100 900;src:url(${typeface()})}`:''}
    *{box-sizing:border-box}a,img{-webkit-user-drag:none}html,body{height:100%;margin:0;overflow:hidden;background:transparent;user-select:none}
    body{padding:${EDGE}px;font:12px/1.4 Inter,"Segoe UI",sans-serif;color:${c.text}}
    main{position:relative;height:${tall}px;border:1px solid ${c.line};border-radius:16px;background:${c.bg};box-shadow:0 3px 12px rgb(0 0 0/.26);overflow:hidden}
    .open{display:flex;align-items:center;gap:11px;height:${tall-(asks?42:0)-2}px;padding:0 34px 0 10px;color:inherit;text-decoration:none}
    .open:hover{background:color-mix(in srgb,${c.text} 5%,transparent)}
    .mark{position:relative;flex:none;display:grid;place-items:center;width:40px;height:40px}.mark img{width:38px;height:38px}
    .ring img{width:22px;height:22px}.ring svg{position:absolute;inset:0;transform:rotate(-90deg);fill:none;stroke:${c.fill};stroke-width:3.4}
    .ring circle+circle{stroke:hsl(155 55% 52%);stroke-linecap:round}
    div{flex:1;min-width:0}strong{display:block;font-size:13.5px;font-weight:550;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
    span{color:${c.dim};display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
    time{flex:none;font-size:20px;font-weight:600;letter-spacing:-.4px;font-variant-numeric:tabular-nums}
    .close{position:absolute;right:5px;top:4px;width:24px;height:24px;border-radius:8px;text-align:center;font-size:16px;line-height:23px;color:${c.dim};text-decoration:none}.close::after{content:'';position:absolute;inset:-4px -5px -8px -6px}
    .close:hover{background:${c.fill};color:${c.text}}
    nav{display:flex;gap:6px;padding:0 10px}nav a{flex:1;padding:6px;border-radius:9px;background:color-mix(in srgb,${c.text} 9%,transparent);color:inherit;font-weight:500;font-size:12.5px;text-align:center;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    nav a:hover{background:color-mix(in srgb,${c.text} 16%,transparent)}nav .main{background:${c.main};color:${c.label}}nav .main:hover{background:color-mix(in srgb,${c.main} 86%,${c.text})}
    @keyframes in{from{opacity:0;transform:translateY(14px)}}@keyframes fill{from{stroke-dashoffset:100}}@keyframes pop{0%{transform:scale(.3) rotate(-30deg);opacity:0}65%{transform:scale(1.18)}}
    main{animation:in .34s cubic-bezier(.2,1.25,.4,1)}.mark img{animation:pop .42s cubic-bezier(.2,.9,.3,1) .1s backwards}.ring circle+circle{animation:fill .9s ease-out .1s backwards}
    @media(prefers-reduced-motion:reduce){*{animation:none!important}}</style>
    <main><a class="open" href="https://adret.invalid/open"><i class="mark${ring?' ring':''}">${ring?'<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18"/><circle cx="20" cy="20" r="18" pathLength="100" stroke-dasharray="100"/></svg>':''}${image?`<img alt="" src="${image}">`:''}</i>
      <div><strong>${escape(title)}</strong><span>${escape(body)}</span></div>${time?`<time>${escape(time)}</time>`:''}</a>
    <a class="close" aria-label="Dismiss" href="https://adret.invalid/dismiss">×</a>
    ${asks?`<nav>${actions.map(a=>`<a class="${a.main?'main':''}" href="https://adret.invalid/do/${encodeURIComponent(a.id)}">${escape(a.label)}</a>`).join('')}</nav>`:''}</main>`;
}
// Close the card for something already answered elsewhere.
function dismiss(tag){for(const w of [...visible])if(tag&&w.tag===tag&&!w.isDestroyed())w.destroy();}
// With `actions` the card carries answer buttons, waits longer and stays above full-screen windows.
// `stay`: how long it is up, for a card that comes back by itself.
function popup({title,body,icon,actions=[],tag,colors,ring,time,stay},onClick){
  const {BrowserWindow,nativeTheme}=require('electron');
  const asks=actions.length>0,tall=tallFor(body,asks);
  const c=paint(colors,nativeTheme.shouldUseDarkColors);
  let image='';
  try{image='data:image/png;base64,'+require('node:fs').readFileSync(icon).toString('base64');}catch{}
  return new Promise((resolve,reject)=>{
    const win=new BrowserWindow({width:WIDE+EDGE*2,height:tall+EDGE*2,show:false,frame:false,transparent:true,hasShadow:false,skipTaskbar:true,resizable:false,
      fullscreenable:false,alwaysOnTop:true,focusable:false,backgroundColor:'#00000000', // a click must not take the keyboard from your work
      webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,javascript:false}});
    let shown=false;
    win.tag=tag;win.tall=tall+EDGE*2;
    if(asks)win.setAlwaysOnTop(true,'screen-saver');
    const close=()=>{if(!win.isDestroyed())win.destroy();};
    const timeout=setTimeout(close,6000);
    win.once('closed',()=>{
      clearTimeout(timeout);
      const i=visible.indexOf(win);if(i>=0)visible.splice(i,1);
      arrange();
      if(!shown)reject(Error('Could not show the card.'));
    });
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',(event,url)=>{
      event.preventDefault();close();
      if(url==='https://adret.invalid/open')return onClick();
      // Closing a question answers it, so it does not come back inside Adret.
      if(asks&&url==='https://adret.invalid/dismiss')return onClick('dismiss');
      const picked=actions.find(a=>url==='https://adret.invalid/do/'+a.id);
      if(picked)onClick(picked.id);
    });
    win.once('ready-to-show',()=>{
      if(win.isDestroyed())return;
      clearTimeout(timeout);
      if(visible.length>=3)visible.at(-1).destroy();
      visible.unshift(win);arrange();
      win.showInactive();shown=true;resolve('popup');
      setTimeout(close,stay||(asks?45000:15000)).unref();
    });
    const html=page({title,body,image,actions,ring,time,tall},c);
    win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html)).catch(close);
  });
}
const active=new Set();
function windows(Notification,display,clicked){
  return new Promise((resolve,reject)=>{
    if(!Notification?.isSupported?.())return reject(Error('Notifications are unavailable.'));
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
module.exports={windows,popup,dismiss,paint,page,tallFor};
