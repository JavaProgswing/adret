// electron tools/lens-usb-check.cjs. ADB, Python/Pillow, Windows OCR, local
// Ollama. No captures are stored. Only marked fixture frames are admitted.
// Replaces only Electron's window, not the solver or the way to the phone.
const {execFileSync,spawn}=require("node:child_process");
const http=require("node:http"),path=require("node:path");
const {EventEmitter,once}=require("node:events");
const {createInterface}=require("node:readline");
const {randomUUID}=require("node:crypto");
const {setTimeout:sleep}=require("node:timers/promises");
const adb=(...args)=>execFileSync("adb",args,{encoding:"utf8",windowsHide:true,timeout:6000}).trim();
const devices=adb("devices").split(/\r?\n/).filter(l=>/\sdevice$/.test(l.trim()));
// With several phones, ANDROID_SERIAL names one. An address there checks the link without the cable.
const serial=process.env.ANDROID_SERIAL||(devices.length===1&&devices[0].split(/\s/)[0]);
if(!serial||!devices.some(l=>l.split(/\s/)[0]===serial)) throw Error("Connect one phone, or name one with ANDROID_SERIAL.");
const wifi=/:\d+$|_adb-tls/.test(serial);
const device=(...args)=>adb("-s",serial,...args);
const installed=device("shell","dumpsys","package","dev.adret.mobile");
if(!(Number(installed.match(/versionCode=(\d+)/)?.[1])>=23))
  throw Error("Install Adret Mobile 0.19.1 or newer before testing automatic markers.");
if(!/allow/.test(device("shell","appops","get","dev.adret.mobile","SYSTEM_ALERT_WINDOW")))
  throw Error("Allow Adret to display over other apps first.");
const route="/"+randomUUID()+"/";
const cases=require("./lens-cases.cjs");
const limit=Number(process.env.LENS_LIMIT)||cases.length;
if(!Number.isInteger(limit)||limit<1||limit>cases.length)throw Error("Invalid LENS_LIMIT");
const page='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Adret USB check</title>'+ 
'<style>body{margin:0;background:white;color:#101418;font:18px Arial,sans-serif}main{position:fixed;top:18vh;width:100%}header{height:16px;background:linear-gradient(to right,#00ffff 0 50%,#ffff00 50%)}p{margin:0;padding:0 7%;height:10vh;display:flex;align-items:center;position:relative}b{position:absolute;left:0;width:1%;height:12px;background:#ff00ff}h2{font-size:19px;margin:0;display:flex;align-items:center;height:16vh;padding:0 7%}</style>'+
'<main>Starting local check…</main><script>const view=document.querySelector("main");'+
'async function run(){for(let i=0;;i++){const q=await (await fetch("case/"+i)).json();if(!q){view.textContent="Check complete. You can close this tab.";break}'+
'await new Promise(resolve=>requestAnimationFrame(()=>{view.style.top=(i===9?7:i===12?28:i===13?12:18)+"vh";view.innerHTML="<header><span style=float:right;width:4%;height:100%;background:rgb("+[i*16,i*16,i*16].join(",")+")></span></header><h2>"+(i+1)+". "+q[0]+"</h2>"+q.slice(1).map((a,k)=>"<p><b></b>"+"ABC"[k]+") "+a+"</p>").join("");resolve()}));'+
'const start=performance.now();await (await fetch("shown/"+i)).text();await fetch("elapsed/"+i+"/"+Math.round(performance.now()-start));await new Promise(r=>setTimeout(r,450));}}run().catch(()=>view.textContent="Test stopped.");</script>';
let live, port, lens, mapped=false, proc, stopping=false;
const results=[];
const serviceRoot="../electron/services/";
function stub(id,exports){const f=require.resolve(id);require.cache[f]={id:f,filename:f,loaded:true,exports}}
const handlers={};
class TestWindow extends EventEmitter {
  constructor(){super();this.webContents=Object.assign(new EventEmitter(),{send(){},setWindowOpenHandler(){}})}
  setContentProtection(){} loadFile(){} isDestroyed(){return false} destroy(){this.emit("closed")}
}
const electron=require("electron");
stub("electron",{...electron,BrowserWindow:TestWindow,ipcMain:{handle:(name,fn)=>handlers[name]=fn,on(){}},
  dialog:{showOpenDialog:async()=>({filePaths:[path.resolve(__dirname,"lens-usb-fixture.md")]})},
  nativeImage:electron.nativeImage,screen:electron.screen});
stub(serviceRoot+"db.cjs",{getSetting:k=>({"lens.enabled":"1","lens.source":"phone"})[k]});
stub(serviceRoot+"adb.cjs",{phones:async()=>[{id:serial,serial,wifi}],command:()=>"adb"});
const fetchLocal=global.fetch;
global.fetch=(u,o)=>{if(new URL(u).hostname!=="127.0.0.1")throw Error("Local inference only");return fetchLocal(u,o)};
const phone=require(serviceRoot+"lens/phone.cjs"),markers=require(serviceRoot+"lens/markers.cjs");
const gate=[
'from PIL import Image','import sys,io,json,struct',
'stream=sys.stdin.buffer',
'while True:',
' head=stream.read(4)',
' if not head: break',
' im=Image.open(io.BytesIO(stream.read(struct.unpack("<I",head)[0])))',
' w,h=im.size; px=im.load(); rows=[]; start=-3; banner=False',
' for y in range(h):',
'  r,g,b=px[w//200,y][:3]',
'  if r>195 and b>195 and g<65:',
'   if y>start+2: rows.append([y,y])',
'   rows[-1][1]=y; start=y',
'  if not banner:',
'   r,g,b=px[w//4,y][:3]; R,G,B=px[3*w//4,y][:3]',
'   if r<60 and g>185 and b>185 and R>185 and G>185 and B<60: banner=y',
' if not banner or len(rows)!=3: print("null",flush=True); continue',
' center=[round((a+b)*500/h) for a,b in rows]',
' if not all(55<y-x<116 for x,y in zip(center,center[1:])): print("null",flush=True);continue',
' print(json.dumps(dict(w=w,h=h,idx=round(px[98*w//100,banner+8][0]/16),rows=center)),flush=True)'
].join("\n");
stub(serviceRoot+"lens/phone.cjs",{openFeed(opts){
  // Reject buffered frames from the previous case using the corner swatch.
  const objects=[];
  let held;
  const check=frame=>{
    // The newest picture waits when the check is behind: a page that stands still sends no other.
    if(objects.length>=3){held=frame;return}
    objects.push(frame);
    const length=Buffer.alloc(4);length.writeUInt32LE(frame.jpeg.length);proc.stdin.write(length);proc.stdin.write(frame.jpeg);
  };
  const reader=createInterface({input:proc.stdout});
  reader.on("line",line=>{
    const frame=objects.shift(), info=JSON.parse(line);
    if(held){const next=held;held=null;check(next)}
    if (!frame || !info || !live || live.i!==info.idx || live!==frame.current || live.finished) return;
    if(!live.first){live.first=frame.time;live.rows=info.rows}
    opts.onFrame(frame.jpeg,frame.ms);
  });
  return phone.openFeed({...opts,onFrame(jpeg,ms){
    if(live && !live.finished)check({jpeg,ms,current:live,time:Date.now()});
  },onEnd(info){
    reader.close();
    if(stopping)return;
    // Over Wi-Fi the service starts the picture again by itself.
    if(!wifi)return end(Error(info.reason));
    console.log("Picture started again:",info.reason);opts.onEnd(info);
  }});
}});
function finish(c){
  if(c.finished)return;
  c.finished=true;clearTimeout(c.timer);
  c.response.end("done");
}
stub(serviceRoot+"lens/markers.cjs",{...markers,bridge(a,s,notify){
  const send=markers.markerSender();
  return markers.bridge(a,s,notify,(cmd,args,opts,cb)=>{
    const current=live, payload=args.at(-1),sent=Date.now();
    send(cmd,args,opts,(err,out)=>{
      const t=Date.now();cb(err,out);
      if(!current || current!==live || !current.first || sent<current.first || current.finished || !/^p_\d+$/.test(payload))return;
      const pos=Number(payload.slice(2));
      current.solve=sent-current.first;current.delivery=t-sent;current.mode=lens.status().mode;
      current.ack=/result=43\b/.test(out);
      current.hit=current.rows.findIndex(y=>Math.abs(y-pos)<23);
      current.delta=pos-current.rows[cases[current.i][4]];
      // The mark before this one stays until the new page is read, so a wrong one has until the timeout to be put right.
      if(current.hit===cases[current.i][4])finish(current);else current.late=true;
    });
  });
}});
const server=http.createServer(async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  if(!req.url.startsWith(route)){res.writeHead(404);return res.end()}
  const [op,id,elapsed]=req.url.slice(route.length).split("/"), i=+id;
  if(!op){res.setHeader("Content-Type","text/html;charset=utf-8");return res.end(page)}
  if(op==="case"){
    if(i===limit){res.end("null");setTimeout(()=>end(),600);return}
    if(!cases[i])return res.end("null");
    if(i===0) {
      await sleep(2000);
      if(process.argv.includes("--hold")){
        // Wait longer than a normal 30s phone timeout without sending input.
        await sleep(35000);
        const power=device("shell","dumpsys","power");
        const awake=/mWakefulness=Awake/.test(power);
        console.log("After 37 seconds", {awake,markers:lens.status().markers,
          screenLock:/WindowManager[^\n]*dev\.adret\.mobile|mHoldingScreenOn[^\n]*dev\.adret\.mobile/.test(power)});
        if(!awake){res.end("null");end(Error("Screen slept during idle test"));return}
      }
    }
    return res.end(JSON.stringify(cases[i].slice(0,4)));
  }
  if(op==="shown"&&cases[i]){
    const c=live={i,start:Date.now(),response:res};
    c.timer=setTimeout(()=>{console.log("timeout",lens.status().state,lens.status().mode,lens.status().marks,lens.status().error||"");finish(c)},Number(process.env.LENS_WAIT)||4000);
    return;
  }
  if(op==="elapsed"&&live?.i===i){
    const c=live,correct=c.hit===cases[i][4];
    const record={n:i+1,ms:+elapsed,capture:c.first-c.start,solve:c.solve,usb:c.delivery,mode:c.mode,ack:c.ack,correct,delta:c.delta,late:c.late};
    console.log(JSON.stringify(record));results.push(record);live=null;
  }
  res.end("ok");
});
function end(e){
  if(stopping)return;stopping=true;
  if(e)console.error(e.message);
  lens?.shutdown();proc?.kill();server.close();
  if(mapped)try{device("reverse","--remove","tcp:"+port)}catch{}
  const good=results.filter(r=>r.correct&&r.ack).map(r=>r.ms).sort((a,b)=>a-b);
  console.log("Correct and acknowledged",good.length,"of",limit,"under 1s",good.filter(n=>n<1000).length,"median",good.length?(good[Math.floor((good.length-1)/2)]+good[Math.floor(good.length/2)])/2:null);
  setTimeout(()=>process.exit(e||good.length!==limit?1:0),400);
}
async function main(){
  proc=spawn("python",["-u","-c",gate],{windowsHide:true,stdio:["pipe","pipe","inherit"]});
  proc.on("exit",()=>{if(!stopping)end(Error("Fixture validator stopped"))});
  server.listen(0,"127.0.0.1");await once(server,"listening");port=server.address().port;
  device("reverse","--no-rebind","tcp:"+port,"tcp:"+port);mapped=true;
  lens=require(serviceRoot+"lens.cjs");lens.register();
  await handlers["lens:study"](null,false);
  device("shell","am","start","-a","android.intent.action.VIEW","-d","http://127.0.0.1:"+port+route);
  handlers["lens:toggle"]();setTimeout(()=>end(Error("Fixture deadline")),process.argv.includes("--hold")?130000:90000);
}
process.on("SIGINT",()=>end(Error("Interrupted")));
electron.app.whenReady().then(main).catch(end);
