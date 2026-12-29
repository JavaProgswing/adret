// Draws the pictures used in Windows alerts and the tray menu from the icons in Art.jsx.
// Run after changing an icon: npx electron tools/alert-icons.cjs
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),out=path.join(root,'electron/assets');
const art=fs.readFileSync(path.join(root,'src/components/ui/Art.jsx'),'utf8');
const css=fs.readFileSync(path.join(root,'src/styles/lively.css'),'utf8');
const shape=name=>{
  const line=art.split('\n').find(l=>l.startsWith(`  ${name}:`));
  if(!line)throw Error('No icon called '+name);
  return line.slice(name.length+3).replace(/<\/?>/g,'').replace(/,\s*$/,'').replace(/strokeWidth/g,'stroke-width').replace(/strokeLinecap/g,'stroke-linecap').replace(/strokeLinejoin/g,'stroke-linejoin');
};
const hue=name=>Number(css.match(new RegExp(`data-kind=${name}\\][^{]*\\{--h:(\\d+)`))?.[1]??220);
const ALERTS=['bell','calendar','task','timer','sun','moon','flame','pen','dsa','cube','net','shield','medal','laptop','chart','play','phone','book','bulb','heart','foot','wind','drop'];
const BRANDS=['codeforces','leetcode'];
const MENU=['timer','play','bell','calendar','window','pen','task','sun','moon','spark'];
const line=(size,colour,body,x=0)=>`<svg x="${x}" y="${x}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const alert=name=>{
  const brand=BRANDS.includes(name),h=hue(name);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${h} 72% 62%)"/><stop offset="1" stop-color="hsl(${h} 68% 46%)"/></linearGradient></defs>
    <rect width="96" height="96" rx="22" fill="${brand?'#fff':'url(#g)'}"/>${line(56,'#fff',shape(name),20)}</svg>`;
};
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true}});
  await win.loadURL('data:text/html,<title>icons</title>');
  async function save(svg,size,file){
    const url=await win.webContents.executeJavaScript(`new Promise((ok,no)=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=${size};c.getContext('2d').drawImage(i,0,0,${size},${size});ok(c.toDataURL());};i.onerror=()=>no(Error('bad svg'));i.src='data:image/svg+xml,'+encodeURIComponent(${JSON.stringify(svg)});})`);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,Buffer.from(url.split(',')[1],'base64'));
  }
  for(const name of [...ALERTS,...BRANDS])await save(alert(name),96,path.join(out,'alerts',name+'.png'));
  // One mid tone reads on both the light and the dark Windows menu.
  for(const name of MENU)for(const [scale,tag] of [[1,''],[1.5,'@1.5x'],[2,'@2x']])
    await save(line(96,`hsl(${hue(name)} 62% 55%)`,shape(name)).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" '),16*scale,path.join(out,'menu',name+tag+'.png'));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
