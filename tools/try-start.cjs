// Starts a built Adret with an empty folder of its own and waits until its first page is drawn. Used on every system
// before a release: node tools/try-start.cjs "release/linux-unpacked/adret". Needs Node 22 or newer.
const {spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');

const bin=process.argv[2],PORT=9417,PATIENCE=90e3;
if(!bin||!fs.existsSync(bin)){console.error('Which program? '+(bin||''));process.exit(1);}
const home=fs.mkdtempSync(path.join(os.tmpdir(),'adret-start-')),nap=ms=>new Promise(r=>setTimeout(r,ms));
const child=spawn(path.resolve(bin),[`--remote-debugging-port=${PORT}`,`--user-data-dir=${path.join(home,'app')}`,...process.platform==='linux'?['--no-sandbox']:[]],
  {env:{...process.env,ADRET_DB_DIR:path.join(home,'data'),ADRET_ISOLATED_PREVIEW:'1',ADRET_LAN_PORT:'18799'},stdio:['ignore','pipe','pipe']});
let said='',gone=null;
for(const out of [child.stdout,child.stderr])out.on('data',b=>{said=(said+b).slice(-6000);});
child.on('exit',code=>{gone=code??'a signal';});child.on('error',e=>{gone=e.message;});

/** The words on the first page, or an empty text while there are none. */
async function words(){
  const pages=await fetch(`http://127.0.0.1:${PORT}/json/list`).then(r=>r.json()).catch(()=>[]);
  const page=pages.find(p=>p.type==='page'&&/index\.html/.test(p.url)&&!/overlay|hud/.test(p.url));
  if(!page)return '';
  return new Promise(done=>{
    const ws=new WebSocket(page.webSocketDebuggerUrl),end=v=>{clearTimeout(late);ws.close();done(v);},late=setTimeout(()=>end(''),5000);
    ws.onerror=()=>end('');ws.onmessage=e=>end(JSON.parse(e.data).result?.result?.value||'');
    ws.onopen=()=>ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:"document.querySelector('.app')?.innerText||''"}}));
  });
}
(async()=>{
  let text='';const until=Date.now()+PATIENCE;
  while(text.length<60&&gone===null&&Date.now()<until){await nap(1000);text=await words();}
  const ok=text.length>=60,saved=fs.existsSync(path.join(home,'data','adret.sqlite'));
  console.log(ok?`The first page is there (${text.length} letters), the database ${saved?'was made':'is missing'}.`:gone===null?'No page after a minute and a half.':`It ended by itself: ${gone}`);
  if(!ok||!saved)console.log(said);
  child.kill();await nap(1500);if(gone===null)child.kill('SIGKILL');
  try{fs.rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:400});}catch{/* the system clears its own temporary folder */}
  process.exit(ok&&saved?0:1);
})();
