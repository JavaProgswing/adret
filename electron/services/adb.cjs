// Android's own adb, which the user installs. This file finds it, runs it and knows which phones it reaches, by cable
// or by Wi-Fi. A phone can be there twice, once each way, and still counts as one.
const {execFile}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');

const NAME=process.platform==='win32'?'adb.exe':'adb';
const PLACES={
  win32:['%LOCALAPPDATA%\\Android\\Sdk\\platform-tools','C:\\Program Files\\Android\\platform-tools','C:\\platform-tools','C:\\Program Files (x86)\\Minimal ADB and Fastboot'],
  darwin:['~/Library/Android/sdk/platform-tools','/opt/homebrew/bin','/usr/local/bin'],
  linux:['~/Android/Sdk/platform-tools','/usr/lib/android-sdk/platform-tools','/usr/bin'],
};
const expand=p=>String(p||'').trim().replace(/^(["'])(.*)\1$/,'$2').replace(/%([^%]+)%/g,(_,n)=>process.env[n]||'').replace(/^~/,os.homedir());
/** adb itself, whether the text names the program, its folder or the folder of the whole SDK. */
function within(place,has=fs.existsSync){
  const p=expand(place);
  if(!p)return null;
  return [...(path.basename(p).toLowerCase()===NAME?[p]:[]),path.join(p,NAME),path.join(p,'platform-tools',NAME)].find(f=>has(f))||null;
}
function command(){
  let set='';
  try{set=require('./db.cjs').getSetting('wellbeing.adbPath');}catch{/* the settings are not open yet */}
  const {ADB_PATH,ANDROID_HOME,ANDROID_SDK_ROOT}=process.env;
  for(const place of [set,ADB_PATH,ANDROID_HOME,ANDROID_SDK_ROOT,...(PLACES[process.platform]||[])]){const found=within(place);if(found)return found;}
  return 'adb';
}
const MISSING='This PC has no Android platform tools.';
function run(args,{timeout=40e3,signal}={}){
  return new Promise((done,fail)=>execFile(command(),args,{windowsHide:true,timeout,signal,maxBuffer:32*1024*1024},(error,out)=>{
    // The error of a failed command carries its output, which may be private, so only what went wrong goes on.
    if(error)fail(error.code==='ENOENT'?Object.assign(Error(MISSING),{missing:true}):Error('The phone did not answer. Unlock it, then try again.'));
    else done(String(out));
  }));
}
const overWifi=serial=>/:\d+$|\._adb(-tls-connect)?\._tcp/.test(serial);
/** What `adb devices` prints. A name found on the network may hold a space, so the tab counts. */
const rows=text=>String(text||'').split(/\r?\n/).slice(1).map(l=>/^(.+?)\t\s*(\S+)/.exec(l)).filter(Boolean).map(([,serial,state])=>({serial,state,wifi:overWifi(serial)}));
// Neither an address nor every cable says whose it is. The answer stays true for as long as the connection does.
const owners=new Map();
/** The phones that can be used now, each once, by cable where there is one: [{id, serial, wifi, air}]. `air` is its
 *  name over Wi-Fi, also while the cable is in. */
async function phones(ask=run){
  const all=rows(await ask(['devices'])),ready=all.filter(r=>r.state==='device'),found=new Map();
  for(const serial of owners.keys())if(!ready.some(r=>r.serial===serial))owners.delete(serial);
  for(const r of ready){
    let id=/^adb-(.+)-\w{6}(?: \(\d+\))?\._adb/.exec(r.serial)?.[1]||owners.get(r.serial);
    if(!id){
      id=(await ask(['-s',r.serial,'shell','getprop ro.serialno']).catch(()=>'')).trim();
      if(id)owners.set(r.serial,id);else id=r.serial;
    }
    const known=found.get(id)||{id,wifi:true,air:null};
    if(r.wifi)known.air??=r.serial;
    if(!known.serial||known.wifi&&!r.wifi)Object.assign(known,{serial:r.serial,wifi:r.wifi});
    found.set(id,known);
  }
  return Object.assign([...found.values()],{locked:all.some(r=>r.state==='unauthorized')});
}
module.exports={command,run,rows,phones,within,MISSING};
