// Whether Windows shows notifications at all. With its own switch off it still answers "shown", so nobody would notice
// that a reminder never appeared. Read from the registry, where the switches in Windows Settings are kept.
const {execFile}=require('node:child_process');
const BASE='HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\',ID='dev.adret.app';
const read=(key,name)=>new Promise(done=>{
  execFile('reg.exe',['query',BASE+key,'/v',name],{windowsHide:true,timeout:4000},(error,out)=>{
    const hit=!error&&/REG_DWORD\s+0x([0-9a-f]+)/i.exec(String(out));
    done(hit?parseInt(hit[1],16):null); // no value: the switch was never touched, which means on
  });
});
let known='on',timer;
/** 'on', 'off' for the whole PC, or 'app' when only Adret is switched off. As of the last look. */
const state=()=>known;
async function refresh(value=read,platform=process.platform){
  if(platform!=='win32')return known='on';
  const [all,own]=await Promise.all([value('PushNotifications','ToastEnabled'),value('Notifications\\Settings\\'+ID,'Enabled')]);
  return known=all===0?'off':own===0?'app':'on';
}
/** Looks now and every minute, so a reminder never has to wait for the answer. */
function watch(){clearInterval(timer);refresh();timer=setInterval(()=>refresh(),60000);timer.unref();}
module.exports={state,refresh,watch};
