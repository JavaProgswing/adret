// The phone on the cable, through Android's own adb. Everything here runs only when the user asks for it.
const {execFile}=require('node:child_process');

const WATCH_APPS=['com.xiaomi.wearable','com.mi.health'];
function adb(args){
  const {command}=require('./wellbeing.cjs').resolveAdb();
  return new Promise((done,fail)=>execFile(command,args,{windowsHide:true,timeout:40000,maxBuffer:16*1024*1024},(error,out)=>{
    // The error of a failed command carries its output, so it goes no further.
    if(error)fail(Error(error.code==='ENOENT'?'This PC has no Android platform tools. Paste the key instead.':'The phone did not answer. Unlock it, then try again.'));else done(String(out));
  }));
}
/** Phones that are plugged in and allow this PC. */
async function phones(run=adb){
  const rows=(await run(['devices'])).split(/\r?\n/).slice(1).map(l=>l.trim().split(/\s+/)).filter(([id])=>id);
  const ready=rows.filter(([,state])=>state==='device').map(([id])=>id);
  if(!ready.length)throw Error(rows.some(([,state])=>state==='unauthorized')?'Tap Allow on the phone, then try again.':'No phone found. Plug it in and turn on USB debugging.');
  return ready;
}
const IS_ON='[ "$(settings get global bluetooth_on)" != 0 ]';
// A busy phone may kill either command, and turning on is ignored while it is still turning off. So: until it is on.
const ON=`for i in 1 2 3 4 5 6 7 8; do cmd bluetooth_manager enable >/dev/null 2>&1; svc bluetooth enable >/dev/null 2>&1; sleep 2; ${IS_ON} && break; done`;
// The phone gets its own timer first, so Bluetooth comes back even when the cable is pulled or Adret is closed.
// `svc` may report a failure although it worked, so what counts is whether Bluetooth is off a moment later. Some makers
// (OnePlus, Oppo) refuse both commands over USB. Then the timer is of no use either and goes away again.
const REST=seconds=>`{ ${WATCH_APPS.map(a=>`pm path ${a}`).join(' || ')}; } >/dev/null 2>&1 || exit 0; ${IS_ON} || exit 0; nohup sh -c 'sleep ${seconds}; ${ON}' >/dev/null 2>&1 & t=$!; n=6; svc bluetooth disable 2>&1 | grep -qi exception && n=2; for i in $(seq $n); do ${IS_ON} || break; sleep 1; done; if ${IS_ON}; then kill -9 $t; echo refused; else echo "timer $t"; fi; exit 0`;
// Android's own question to the person holding the phone.
const QUESTION=what=>`am start -a android.bluetooth.adapter.action.REQUEST_${what} >/dev/null 2>&1; exit 0`;
// The timer goes only once Bluetooth is on again.
const WAKE=timer=>`${ON}; ${IS_ON} && kill -9 ${timer} 2>/dev/null; ${IS_ON} && echo on; exit 0`;
const nap=ms=>new Promise(r=>setTimeout(r,ms));
/**
 * Turns Bluetooth off on the phone that has the watch's app, for `seconds` at most. Where the phone refuses, it shows
 * its owner Android's question and waits up to a minute; `onAsk` is told. Returns what turns Bluetooth back on, which
 * answers 'on', 'soon' (the phone's own timer does it) or 'asked' (its owner does), or null when nothing was turned off.
 */
async function restBluetooth({seconds=240,run=adb,onAsk,stop,look=700,tries=80}={}){
  const paused=[],asked=[];
  for(const id of await phones(run)){
    // The timer runs even when the answer gets lost, so a phone that did not answer comes back by itself.
    const said=await run(['-s',id,'shell',REST(seconds)]).catch(()=>''),timer=/^timer (\d+)/m.exec(said)?.[1];
    if(timer)paused.push([id,timer]);
    else if(/^refused/m.test(said)){
      onAsk?.();await run(['-s',id,'shell',QUESTION('DISABLE')]).catch(()=>{});
      let off=false;
      for(let i=0;i<tries&&!off&&!stop?.();i++){await nap(look);off=(await run(['-s',id,'shell','settings get global bluetooth_on']).catch(()=>'')).trim()==='0';}
      if(!off)throw Object.assign(Error('Bluetooth is still on on the phone, and the watch stays with it.'),{phoneOn:true});
      asked.push(id);
    }
  }
  if(!paused.length&&!asked.length)return null;
  return async()=>{
    let on='on';
    for(const [id,timer] of paused)if(!/^on\s*$/m.test(await run(['-s',id,'shell',WAKE(timer)]).catch(()=>'')))on='soon';
    for(const id of asked){await run(['-s',id,'shell',QUESTION('ENABLE')]).catch(()=>{});on='asked';}
    return on;
  };
}
module.exports={adb,phones,restBluetooth,WATCH_APPS};
