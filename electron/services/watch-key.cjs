// A Xiaomi or Redmi watch only answers someone who knows its key, and its own app has that key. Mi Fitness writes it
// to its log, which the owner of the phone can read over USB: https://gadgetbridge.org/basics/pairing/huami-xiaomi-server/
// This runs only when the user connects a watch. What it finds goes to the caller: never to a log, a file or a page.
const usb=require('./phone-usb.cjs');

const APPS=usb.WATCH_APPS;
const LOGS=`$(ls -t ${APPS.map(a=>`/sdcard/Android/data/${a}/files/log/*.log`).join(' ')} 2>/dev/null)`;
const search=names=>`for f in ${LOGS}; do found=$(grep -Eho '(${names})[^[:alnum:]]{1,8}[[:xdigit:]]{32,}' $f | tail -n 40); [ -n "$found" ] && echo "$found" && exit 0; done`;
// The newest log that has a key is enough: going through all of them takes a phone most of a minute. Only when no log
// has one by its name, the ones merely called "token" are looked at.
const SCRIPT=APPS.map(a=>`pm path ${a} >/dev/null 2>&1 && echo app`).join('; ')+`; ${search('encryptKey|authKey|huamiAuthKey')}; ${search('token')}; exit 0`;

/** Keys in what the phone printed, the likeliest first: newest first, and those only called "token" last. */
function keysIn(text){
  const found=[];
  for(const line of String(text||'').split(/\r?\n/)){
    const [,name,key]=line.match(/^(\w+?)[^a-z0-9]{1,8}([0-9a-f]+)$/i)||[];
    if(key?.length===32&&!/^(.)\1+$/.test(key))found.unshift({key:key.toLowerCase(),sure:name!=='token'});
  }
  const order=[...found.filter(f=>f.sure),...found.filter(f=>!f.sure)].map(f=>f.key);
  return [...new Set(order)].slice(0,8);
}
/** The keys on the phone plugged into this PC. `onPhone` is called once there is a phone to read. */
async function find({run=usb.adb,onPhone}={}){
  const ready=await usb.phones(run);
  onPhone?.();
  let app=false;
  for(const id of ready){
    const text=await run(['-s',id,'shell',SCRIPT]),keys=keysIn(text);
    if(keys.length)return keys;
    app||=/^app\s*$/m.test(text);
  }
  throw Error(app?'Mi Fitness has not written the key down yet. Open it, let it sync the watch, then try again.':'Mi Fitness is not on that phone.');
}
module.exports={find,keysIn,SCRIPT};
