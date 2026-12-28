// node tools/lens-flash-check.cjs for the reader alone, or
// electron tools/lens-flash-check.cjs for the whole Lens service. Needs Python/Pillow and Windows OCR, no phone.
// Plays flash sums through the real decoder the way screenrecord sends them:
// one picture per change of the screen, and nothing while it stands still.
const {execFileSync,spawn}=require("node:child_process");
const {EventEmitter}=require("node:events");
const {PassThrough}=require("node:stream");
const {setTimeout:sleep}=require("node:timers/promises");
const ffmpeg=require("ffmpeg-static");
const {openFeed}=require("../electron/services/lens/phone.cjs");
const {flashReader}=require("../electron/services/lens/flash.cjs");
const {digitReader}=require("../electron/services/lens/digits.cjs");
const ocr=require("../electron/services/lens/ocr.cjs");
const W=1080,H=2376,SHOW="C:/Windows/Fonts/";
const many=(n,seed)=>Array.from({length:n},()=>10000+(seed=(seed*48271)%2147483647)%90000);
const rounds=[
  {font:"segoeuib",ms:1000,blank:200,numbers:[8,3,1,7,7,4]},
  {font:"segoeuib",ms:200,blank:40,numbers:[1,2,3,4,5,6,7,8,9,1,1,6,9,8,3]},
  {font:"arialbd",ms:300,blank:0,numbers:[47,-18,63,-5,90,11,-10,71]},
  {font:"Roboto-Regular",ms:150,blank:34,numbers:[8,3,8,3,9,6,5,6,1,7,2,4]},
  {font:"bahnschrift",ms:250,blank:50,numbers:[104,871,-300,555,-111,962]},
  {font:"verdanab",ms:400,blank:0,numbers:[5,5,3,9,2,6]}, // a repeat with no gap
  // Five digits every 600 ms for 30 seconds, straight after each other: the
  // numbers swap with and without a gap, blend for a frame, and a popup shows.
  {font:"segoeuib",ms:600,blank:0,numbers:many(50,1),blend:true},
  {font:"arialbd",ms:600,blank:60,numbers:many(50,2),popup:20},
  // The connection stalls for the first five numbers, then sends them at once.
  {font:"segoeuib",ms:200,blank:0,numbers:many(40,3),stall:5},
  {font:"segoeuib",ms:100,blank:34,numbers:[4,8,2,9,9,3,7,5,6,1]},
];
const draw=`
import sys,json
from PIL import Image,ImageChops,ImageDraw,ImageFont
import subprocess
W,H=${W},${H}
enc=subprocess.Popen(sys.argv[2:],stdin=subprocess.PIPE)
for kind,font,text in json.loads(sys.argv[1]):
  im=Image.new("RGB",(W,H),(23,23,23)); g=ImageDraw.Draw(im)
  F=lambda s,n=font: ImageFont.truetype("${SHOW}"+n+".ttf",s)
  g.text((70,58),"16:10",font=F(38),fill="white",anchor="lm"); g.text((1010,58),"96%",font=F(38),fill="white",anchor="rm")
  g.rounded_rectangle((-20,300,20,658),20,outline=(40,44,30),width=1)
  if kind=="x":
    for t in text.split("|"):
      o=Image.new("RGB",(W,H),(23,23,23)); ImageDraw.Draw(o).text((W/2,H*.536),t,font=F(230),fill=(140,140,140),anchor="mm"); im=ImageChops.lighter(im,o)
    g=ImageDraw.Draw(im)
  if kind=="p": g.rounded_rectangle((40,100,1040,330),40,fill=(70,70,75)); g.text((90,215),"New message",font=F(44),fill="white",anchor="lm")
  if kind in "np": g.text((W/2,H*.536),text,font=F(290 if len(text)<4 else 230),fill="white",anchor="mm")
  if kind=="c":
    parts=text.split("|"); rows=parts[0].split(" ")
    if len(parts)>2: g.rectangle((60,170,60+int(parts[2])*9,186),fill=(90,200,160))
    if parts[0].startswith("="): g.text((W/2,930),parts[0][1:].replace("_"," "),font=F(110),fill="white",anchor="mm"); rows=[]
    for i,t in enumerate(rows): g.text((690,560+i*170),t.replace("-","- ").replace("+","+ ").replace("×","× ").replace("÷","÷ "),font=F(120),fill="white",anchor="rs")
  if kind in "ac":
    if text and kind=="a": g.text((W/2,674),"Next Question in",font=F(48),fill=(200,200,200),anchor="mm"); g.text((W/2,808),text,font=F(110),fill=(190,190,190),anchor="mm")
    g.text((W/2,1385),"TYPE OUT YOUR ANSWER",font=F(28),fill=(120,120,120),anchor="mm")
    g.rounded_rectangle((218,1417,862,1557),30,fill=(58,58,58),outline=(0,0,0),width=3)
    if kind=="c": g.text((W/2,1487),text.split("|")[1],font=F(60),fill="white",anchor="mm")
    g.rectangle((0,1608,W,2326),fill=(38,38,38))
    for i,k in enumerate("123456789.0<"):
      x=18+(i%3)*356;y=1630+(i//3)*174
      g.rounded_rectangle((x,y,x+332,y+155),14,fill=(58,58,58)); g.text((x+166,y+77),k,font=F(54),fill="white",anchor="mm")
  g.rounded_rectangle((358,2340,720,2352),6,fill=(190,190,190))
  enc.stdin.write(im.tobytes())
enc.stdin.close(); sys.exit(enc.wait())
`;
// Split at each picture, keeping its parameter sets with it.
function pictures(stream){
  const out=[];let from=0,at=0;
  for(;;){
    const i=stream.indexOf(Buffer.from([0,0,1]),at);
    if(i<0)break;
    at=i+3;
    const type=stream[at]&31;
    if(type!==1&&type!==5)continue;
    let next=stream.indexOf(Buffer.from([0,0,1]),at);
    if(next<0)next=stream.length;else if(stream[next-1]===0)next--;
    out.push(stream.subarray(from,next));from=next;
  }
  return out;
}
function script(){
  const screens=[["a","segoeuib","2",700],["a","segoeuib","1",700]];
  for(const r of rounds){
    for(const [i,n] of r.numbers.entries()){
      const text=String(n).replace("-","- "),mix=r.blend&&i%4===3;
      if(mix)screens.push(["x",r.font,r.numbers[i-1]+"|"+n,34]);
      screens.push([i===r.popup||i===r.popup+1?"p":"n",r.font,text,r.ms-r.blank-(mix?34:0),i<(r.stall||0)&&"hold"]);
      if(r.blank)screens.push(["b",r.font,"",r.blank]);
    }
    // The maths app counts down to the next round on the answer screen itself.
    screens.push(["a",r.font,"3",1000,"end"],["a",r.font,"2",1000],["a",r.font,"1",1000]);
  }
  return screens;
}
async function encode(screens){

  const video=pictures(execFileSync("python",["-c",draw,JSON.stringify(screens.map(s=>s.slice(0,3))),ffmpeg,"-loglevel","error","-f","rawvideo","-pix_fmt","rgb24","-s",W+"x"+H,"-r","30","-i","pipe:0",
    "-pix_fmt","yuv420p","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-g","300","-x264-params","slices=1:sliced-threads=0:scenecut=0","-b:v","6000000","-f","h264","pipe:1"],{maxBuffer:2e8}));
  if(video.length!==screens.length)throw Error("Expected "+screens.length+" pictures, got "+video.length);
  return video;
}
async function reader(){
  const screens=script(),video=await encode(screens);
  const digits=digitReader(ocr.read),ends=[],results=[],cost=[];
  ocr.start();
  const flash=flashReader({digits,onTotal:r=>results.push({...r,at:performance.now()})});
  const source=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),exitCode:null,kill(){}});
  let ready;const first=new Promise(r=>ready=r);
  const feed=openFeed({adb:"fixture",serial:"usb",launch:(cmd,args,opts)=>cmd==="fixture"?source:spawn(cmd,args,opts),
    onFrame(){ready()},onGray(f,ms){const t=performance.now();const k=flash.push(f,ms);cost.push(performance.now()-t);if(process.env.LENS_DEBUG)console.log(ms,k)},
    onEnd:e=>{console.error(e);process.exitCode=1}});
  source.stdout.write(video[0]);
  await first;await sleep(300);
  const held=[];let due=performance.now();
  for(let i=1;i<screens.length;i++){
    held.push(video[i]);
    if(screens[i][4]!=="hold")source.stdout.write(Buffer.concat(held.splice(0)));
    if(screens[i][4])ends.push(performance.now());
    due+=screens[i][3];
    await sleep(Math.max(0,due-performance.now()));
  }
  await sleep(300);feed.stop();ocr.stop();
  rounds.forEach((r,i)=>{
    const want=r.numbers.reduce((a,b)=>a+b,0),got=results.find(x=>x.at>ends[i]&&x.at<(ends[i+1]??Infinity));
    const ok=got?.value===want&&got.count===r.numbers.length;
    if(!ok)process.exitCode=1;
    console.log(ok?"ok  ":"FAIL",r.font,r.ms+" ms",r.numbers.length+" numbers","want",want,"got",got?.value,"("+got?.count+")","total after",got&&Math.round(got.at-ends[i]),"ms");
  });
  cost.sort((a,b)=>a-b);
  console.log("frames",cost.length,"each",cost[cost.length>>1].toFixed(1),"ms, worst",cost.at(-1).toFixed(1));
}
// The service itself with its real image handling; only the window, settings,
// model and marker link are replaced. Every answer sent to the phone is timed.
async function service(){
  const electron=require("electron"),root="../electron/services/";
  const stub=(id,exports)=>{const f=require.resolve(id);require.cache[f]={id:f,filename:f,loaded:true,exports}};
  const scratch=require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"adret-flash-"));
  electron.app.setPath("userData",scratch);
  await electron.app.whenReady();
  const cards=[["c","segoeuib","47 -8 +36|",900],["c","segoeuib","47 -8 +36|7",400],["c","segoeuib","47 -8 +36|75",400],
    ["c","segoeuib","63 +14 -9|",900],["c","segoeuib","25 -7 +80|",900]];
  // A new question every half second while a timer bar keeps moving.
  const quick=[["47 +74",121],["12 ×7",84],["=12_×_7",84],["=84_÷_4",21],["=40_+_8_−_3",45],["91 -47",44],["144 ÷12",12],["=9_×_14_=_?",126],["74 +47 -1",120],["=7_÷_2",3.5],
    ["305 +11",316],["=44_−_74",-30],["6 ×8",48],["=1000_−_1",999],["11 +11",22],["=15_×_15",225]];
  let bar=100;
  for(const [text,want] of quick)for(let k=0;k<10;k++)cards.push(["c","segoeuib",text+"||"+(bar-=.6).toFixed(0),50,...(k?[]:["quick",want])]);
  const screens=[...script(),...cards],video=await encode(screens),posts=[],shown=[];
  const source=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),exitCode:null,kill(){}});
  const phone={...require(root+"lens/phone.cjs")};
  stub(root+"lens/phone.cjs",{...phone,openFeed:o=>phone.openFeed({...o,launch:(cmd,args,opts)=>cmd==="fixture"?source:spawn(cmd,args,opts)})});
  stub(root+"lens/markers.cjs",{...require(root+"lens/markers.cjs"),bridge:()=>({update(marks){const t=marks[0]?.text??"";if(t!==posts.at(-1)?.text)posts.push({text:t,at:performance.now()})},stop(){}})});
  stub(root+"db.cjs",{getSetting:k=>({"lens.enabled":"1","lens.source":"phone"})[k]});
  stub(root+"wellbeing.cjs",{devices:async()=>[{serial:"usb"}],resolveAdb:()=>({command:"fixture"})});
  stub(root+"foregroundProbe.cjs",{});
  stub(root+"ollama.cjs",{listModels:async()=>({models:[]}),chat:async()=>({ok:false,error:"none"}),chatStream:async()=>({ok:false})});
  class Window extends EventEmitter{constructor(){super();this.webContents=Object.assign(new EventEmitter(),{send(){},setWindowOpenHandler(){}})}
    loadFile(){setImmediate(()=>this.webContents.emit("did-finish-load"))}showInactive(){}isDestroyed(){return false}destroy(){this.emit("closed")}}
  const handlers={};
  stub("electron",{...electron,nativeImage:electron.nativeImage,screen:electron.screen,BrowserWindow:Window,ipcMain:{handle:(n,f)=>handlers[n]=f,on(){}}});
  const lens=require(root+"lens.cjs");lens.register();
  handlers["lens:toggle"]();
  await sleep(1500);
  source.stdout.write(video[0]);await sleep(1500);
  const held=[];let due=performance.now();
  for(let i=1;i<screens.length;i++){
    held.push(video[i]);
    if(screens[i][4]!=="hold")source.stdout.write(Buffer.concat(held.splice(0)));shown.push({screen:screens[i],at:performance.now()});
    due+=screens[i][3];await sleep(Math.max(0,due-performance.now()));
  }
  console.log(lens.status().mode,lens.status().error||"");
  lens.shutdown();
  const check=(name,want,from,until)=>{
    const seen=posts.filter(p=>p.at>=from&&p.at<until),hit=seen.find(p=>p.text===String(want));
    // Once shown it has to stay until the next round.
    const ok=!!hit&&seen.at(-1)===hit&&seen.every(p=>p===hit||p.at<from+90);
    if(!ok)process.exitCode=1;
    console.log(ok?"ok  ":"FAIL",name,"want",want,hit?"sent after "+Math.round(hit.at-from)+" ms":"","changes",JSON.stringify(seen.map(p=>p.text+"@"+Math.round(p.at-from))));
  };
  const ends=shown.filter(x=>x.screen[4]==="end");
  rounds.forEach((r,i)=>check("flash "+r.ms+" ms",r.numbers.reduce((a,b)=>a+b,0),ends[i].at,ends[i].at+2950));
  const c=shown.filter(x=>x.screen[0]==="c");
  const fast=c.filter(x=>x.screen[4]==="quick");
  // What the phone shows during each question, and since when.
  fast.forEach(x=>{
    const first=posts.find(p=>p.at>=x.at&&p.at<x.at+450&&p.text===String(x.screen[5]));
    const shown=posts.filter(p=>p.at<x.at+300).at(-1)?.text,ok=shown===String(x.screen[5]);
    if(!ok)process.exitCode=1;
    console.log(ok?"ok  ":"FAIL","quick",x.screen[2].split("|")[0],"want",x.screen[5],"shown",shown,first?"after "+Math.round(first.at-x.at)+" ms":"(same as before)");
  });
  check("card and typing",75,c[0].at,c[3].at);check("card",68,c[3].at,c[4].at);check("card",98,c[4].at,c[5].at);
  if(process.env.LENS_DEBUG)console.log(require("node:fs").readFileSync(scratch+"/lens-flash.json","utf8").slice(0,600));
  electron.app.exit(process.exitCode||0);
}
(process.versions.electron?service():reader()).catch(e=>{console.error(e);process.exit(1)});
