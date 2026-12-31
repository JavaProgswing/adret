// Run with electron tools/lens-smoke.cjs [--usb]. Uses synthetic practice
// questions only. With --usb, the phone is decoded separately, never sent to AI.
const extended=process.argv.includes("--extended");
const desktop = !!process.versions.electron;
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
// Node mode replaces only the Electron shell. Input, OCR and model are real.
let frame=0,drawn,protectedBeforeShow=false;
if (!desktop) {
  const {EventEmitter} = require("node:events");
  class TestWindow extends EventEmitter {
    constructor(opts){
      super();
      assert.equal(opts.show,false);
      this.webContents=Object.assign(new EventEmitter(),{
        send:(_,data)=>{drawn=data}, setWindowOpenHandler(){}
      });
    }
    setContentProtection(flag){ protectedBeforeShow=flag }
    loadFile(){setImmediate(()=>this.webContents.emit("did-finish-load"))}
    showInactive(){assert.equal(protectedBeforeShow,true)}
    isDestroyed(){return false}
    destroy(){this.emit("closed")}
  }
  const filename = require.resolve("electron");
  require.cache[filename]={id:filename,filename,loaded:true,exports:{
    app:{setPath(){},disableHardwareAcceleration(){},whenReady:()=>Promise.resolve(),exit:code=>process.exit(code)},
    dialog:{showOpenDialog:async()=>({filePaths:[path.resolve(__dirname,extended?"lens-usb-fixture.md":"../release/Lens-study-example.md")]})},
    BrowserWindow:TestWindow,ipcMain:{handle(){},on(){}},
    screen:{getCursorScreenPoint(){},getDisplayNearestPoint:()=>({workArea:{x:0,y:0,width:1280,height:960}})},
    nativeImage:{createFromBuffer:jpeg=>({
      isEmpty:()=>!jpeg.length, getSize:()=>({width:872,height:1920}),
      resize:({width,height})=>({toBitmap:()=>Buffer.alloc(width*height*4,(frame++%2)*255),toJPEG:()=>jpeg})
    })}
  }};
}
const {app,BrowserWindow,ipcMain}=require("electron");
const scratch = desktop && fs.mkdtempSync(path.join(os.tmpdir(),"adret-lens-test-"));
if (desktop) app.setPath("userData",scratch);
app.disableHardwareAcceleration();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function stub(name,exports) {
  const filename=require.resolve("../electron/services/"+name+".cjs");
  require.cache[filename]={id:filename,filename,loaded:true,exports};
}
const phone=require("../electron/services/lens/phone.cjs");
async function usb() {
  const devices=execFileSync("adb",["devices"],{encoding:"utf8",windowsHide:true})
    .split(/\r?\n/).filter(l=>/\sdevice$/.test(l.trim()));
  assert.equal(devices.length,1);
  const times=[];
  await new Promise((resolve,reject)=>{
    const f=phone.openFeed({adb:"adb",serial:devices[0].split(/\s/)[0], seconds:8,
      onFrame(jpeg,ms){
        if (!times.length) {
          assert.equal(jpeg.readUInt16BE(0),0xffd8);
          if(desktop) {
          const img=require("electron").nativeImage.createFromBuffer(jpeg);
          assert(!img.isEmpty());
          console.log("USB decoded",img.getSize(),ms,"ms");
          } else console.log("USB decoded",ms,"ms");
        }
        times.push(ms);
        if (ms>2500) {f.stop();resolve();}
      },onEnd(e){reject(Error(JSON.stringify(e)))}});
  });
  console.log("USB frames",times.length,"mean interval",(times.at(-1)-times[0])/(times.length-1));
}
let lens,feed;
const callbacks={};
async function main() {
  if (process.argv.includes("--usb")) await usb();
  const config={"lens.enabled":"1","lens.source":"phone","lens.solver":"cloud"};
  stub("db",{getSetting:k=>config[k]});
  stub("adb",{phones:async()=>[{id:"fixture",serial:"fixture",wifi:false}],command:()=>"fixture"});
  stub("recall-model",{hasGeminiKey:()=>true,geminiKey:()=>{throw Error("Cloud is forbidden")}});
  const originalFetch=global.fetch;
  global.fetch=(url,opts)=>{
    assert.equal(new URL(url).hostname,"127.0.0.1");
    return originalFetch(url,opts);
  };
  stub("lens/markers",{...require("../electron/services/lens/markers.cjs"),bridge:()=>({update(){},stop(){}})});
  stub("lens/phone",{openFeed:opts=>{feed=opts;return {stop(){feed=null}}}});
  const register=ipcMain.handle.bind(ipcMain);
  ipcMain.handle=(name,fn)=>{callbacks[name]=fn;register(name,fn)};
  lens=require("../electron/services/lens.cjs");
  lens.register();
  const helper=desktop && new BrowserWindow({show:false,webPreferences:{sandbox:true}});
  if (desktop) await helper.loadURL("data:text/html,<html></html>");
  const questions=extended ? require("./lens-cases.cjs") : [
    ["Which layer does TCP belong to?","Network","Transport","Session",1],
    ["Which planet is closest to the Sun?","Mercury","Venus","Earth",0],
    ["Which gas do plants absorb?","Oxygen","Nitrogen","Carbon dioxide",2],
    ["Which planet has the largest mass?","Jupiter","Mars","Earth",0],
  ];
  const withStudy=!desktop && (extended || process.argv.includes("--study"));
  if (withStudy) await callbacks["lens:study"](null,false);
  callbacks["lens:toggle"]();
  const win=desktop && BrowserWindow.getAllWindows().find(w=>w!==helper);
  await sleep(1400);
  if (desktop) {
  const handle=win.getNativeWindowHandle().readUInt32LE();
  const script="Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class Check { [DllImport(\"user32.dll\")] public static extern bool GetWindowDisplayAffinity(IntPtr hwnd, out uint affinity); }';[uint32]$a=0;[Check]::GetWindowDisplayAffinity([intptr]"+handle+",[ref]$a);$a";
  const affinity=execFileSync("powershell.exe",["-NoProfile","-EncodedCommand",Buffer.from(script,"utf16le").toString("base64")],{windowsHide:true,encoding:"utf8"}).trim();
  console.log("Windows capture protection",affinity);
  assert.match(affinity,/True\s+17$/);
  }
  for(const [i,q] of questions.entries()){
    const lines=[(i===3 ? "" : (i+1)+". ")+q[0],"A) "+q[1],"B) "+q[2],"C) "+q[3]];
    let jpeg;
    if (desktop) {
    const url=await helper.webContents.executeJavaScript('(()=>{const c=document.createElement("canvas");c.width=872;c.height=1920;const g=c.getContext("2d");g.fillStyle="white";g.fillRect(0,0,872,1920);g.fillStyle="black";g.font="36px Arial";'+JSON.stringify(lines)+'.forEach((l,i)=>g.fillText(l,40,260+i*85));return c.toDataURL("image/jpeg",0.92)})()');
    jpeg=Buffer.from(url.split(",")[1],"base64");
    } else {
      const script = [
        "$ProgressPreference='SilentlyContinue'",
        'Add-Type -AssemblyName System.Drawing',
        '$bmp=[Drawing.Bitmap]::new(872,1920)',
        '$g=[Drawing.Graphics]::FromImage($bmp)',
        '$g.Clear([Drawing.Color]::White)',
        '$font=[Drawing.Font]::new("Arial",27)',
        ...lines.map((l,j)=>'$g.DrawString("'+l+'",$font,[Drawing.Brushes]::Black,40,'+(220+85*j)+')'),
        '$bmp.Save([Console]::OpenStandardOutput(),[Drawing.Imaging.ImageFormat]::Jpeg)'
      ].join("\n");
      jpeg=execFileSync("powershell.exe",["-NoProfile","-EncodedCommand",Buffer.from(script,"utf16le").toString("base64")],{windowsHide:true});
    }
    feed.onFrame(jpeg,0);
    const start=Date.now();
    while(!lens.status().marks && !lens.status().error && Date.now()-start<18000)await sleep(10);
    const status=lens.status();
    console.log("Question",i+1,status.firstMarkMs,"ms",status.marks,"marks",status.mode,status.error||"");
    assert.equal(status.marks,1);
    assert.equal(status.config.solver,"local");
    if(extended && [9,12,13].includes(i)) assert.equal(status.mode,"Cached");
    if(withStudy && i<2) assert.equal(status.mode,"Answer sheet");
    if(withStudy && i===2) assert.equal(status.mode,"Text + study file");
    await sleep(75);
    let predicted;
    if (desktop) {
    const y=await win.webContents.executeJavaScript('parseFloat(document.querySelector(".tick")?.style.top)');
    const [w,h]=win.getContentSize(),scale=Math.min(w/872,h/1920);
    predicted=Math.round(((y-(h-1920*scale)/2)/scale-240)/85)-1;
    } else predicted=Math.round((drawn.marks[0].y-220)/85)-1;
    console.log("Answer index",predicted,"expected",q[4]);
    assert.equal(predicted,q[4]);
  }
  lens.shutdown();
  assert.equal(feed,null);
}
app.whenReady().then(main).then(()=>app.exit(0)).catch(e=>{console.error(e);lens?.shutdown();app.exit(1)});
