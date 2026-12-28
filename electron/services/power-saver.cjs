// Power saver. A local model keeps several GB of graphics memory for minutes after its last
// answer, which costs battery and slows games. While saving, models leave memory soon after
// each answer, nothing is loaded ahead of time, and work nobody asked for waits.
// "Automatic" means on battery or over a full-screen app.
const db=require('./db.cjs');
const MODES=['auto','on','off'],SOON='20s';
let onBattery=()=>false,isFull=()=>false,before=null,timer=null;
const used=new Set();

const mode=()=>{const m=db.getSetting('power.saver');return MODES.includes(m)?m:'auto';};
/** Why it is saving now: 'on', 'battery', 'fullscreen', or '' when it is not. */
function why(){
  const m=mode();
  if(m!=='auto')return m==='on'?'on':'';
  return onBattery()?'battery':isFull()?'fullscreen':'';
}
const active=()=>!!why();
const state=()=>({mode:mode(),why:why()});
/** How long Ollama keeps a model after this call. Also notes that Adret is the one using it. */
function keep(model,usual){
  if(!model||/cloud/i.test(model))return {};
  used.add(model);
  const time=active()?SOON:usual;
  return time?{keep_alive:time}:{};
}
/** Frees the models Adret loaded. One that something else loaded is left alone. */
async function free(store=require('./model-store.cjs')){
  const mine=[...used];
  if(!mine.length)return 0;
  const same=(a,b)=>a===b||a===b+':latest';
  const awake=(await store.list()).filter(m=>m.awake&&mine.some(n=>same(m.name,n)));
  for(const m of awake)await store.rest(m.name);
  used.clear();
  return awake.length;
}
function check(changed){
  const now=why();
  if(now===before)return;
  const began=now&&!before;before=now;
  changed?.(state());
  if(began)free().catch(()=>{/* Ollama is not running, so nothing is loaded */});
}
function start({power,fullscreen,changed}={}){
  if(power){
    onBattery=()=>{try{return power.isOnBatteryPower();}catch{return false;}};
    for(const e of ['on-battery','on-ac'])power.on(e,()=>check(changed));
  }
  if(fullscreen)isFull=fullscreen;
  notify=()=>check(changed);
  clearInterval(timer);timer=setInterval(notify,20000);timer.unref?.();
  check(changed);
}
let notify=()=>{};
function set(value){
  if(!MODES.includes(value))throw Error('Choose automatic, on or off.');
  db.setSetting('power.saver',value);before=before??'';notify();
  return state();
}
/** On by hand, or back to automatic. For the tray and search, where one press has to do. */
const toggle=()=>set(mode()==='on'?'auto':'on');
module.exports={state,active,keep,free,start,set,toggle};
