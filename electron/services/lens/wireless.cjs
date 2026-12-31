// A phone without its cable, through Android's Wireless debugging. adb encrypts the link, and the phone decides which
// computers it trusts and on which networks. Pairing takes a QR code, the six digits the phone shows, or a phone that
// is on the cable and trusts this PC already.
const {randomBytes}=require('node:crypto'),os=require('node:os');
const adb=require('../adb.cjs'),db=require('../db.cjs');

const KEY='adb.wifi',OFF='settings put global adb_wifi_enabled 0';
const IDLE={step:'',qr:'',note:'',error:'',address:''};
let ask=adb.run,wait=ms=>new Promise(r=>setTimeout(r,ms)),nets=os.networkInterfaces;
let state={...IDLE},link='',missing=false,job=null,tried=0,changed=()=>{};

const status=()=>({...state,link,missing});
function set(patch){Object.assign(state,patch);changed();}
function saved(){try{return JSON.parse(db.getSetting(KEY)||'null');}catch{return null;}}

/** Phones that announce themselves: 'pairing' while they show a code, 'connect' while Wireless debugging is on. */
const services=text=>String(text||'').split(/\r?\n/).map(l=>/^(.+?)\s+_adb-tls-(pairing|connect)\._tcp\.?\s+(\S+:\d+)\s*$/.exec(l)).filter(Boolean).map(([,name,kind,address])=>({name,kind,address}));
const nearby=()=>ask(['mdns','services'],{timeout:8000}).then(services,()=>[]);
/** An address as the phone shows it, or null. It goes to adb as it is, so nothing else may pass. */
function address(text){
  const [,host,port]=/^((?:\d{1,3}\.){3}\d{1,3}):(\d{2,5})$/.exec(String(text||'').trim())||[];
  return host&&host.split('.').every(n=>+n<256)&&+port<65536?`${host}:${+port}`:null;
}
/** Whether this PC has a connection of its own to the network of that address. */
function shares(host,all=nets()){
  const n=ip=>ip.split('.').reduce((a,b)=>a*256+ +b,0)>>>0;
  return Object.values(all).flat().some(i=>i.family==='IPv4'&&!i.internal&&((n(i.address)&n(i.netmask))>>>0)===((n(host)&n(i.netmask))>>>0));
}
/** Where adb on the phone listens for encrypted links, from Android's own list of sockets. The shell may not ask for the
 *  port, but it may read that list, in which adb is user 2000. 5555 is the old way, without encryption. */
const listening=text=>[...new Set(String(text||'').split(/\r?\n/).map(l=>l.trim().split(/\s+/)).filter(c=>c[3]==='0A'&&c[7]==='2000'&&/^0+:/.test(c[1])).map(c=>parseInt(c[1].split(':')[1],16)))].filter(p=>p!==5555);
const connect=to=>ask(['connect',to],{timeout:12e3}).then(said=>/^(already )?connected to /m.test(said),()=>false);
async function look(){
  try{
    const all=await adb.phones(ask),mine=all.find(p=>p.id===saved()?.id)||all[0];
    missing=false;now(!mine?'':mine.air?'wifi':'cable');
  }catch(e){missing=!!e.missing;now('');}
}
function now(way){if(way!==link&&!job)state.note='';link=way;changed();}
/** Waits until the phone is there over Wi-Fi. adb connects a paired phone by itself when the network lets it be found. */
async function arrive(live,{id,at}={}){
  for(let i=0;i<14&&live();i++){
    const phone=(await adb.phones(ask)).find(p=>p.air&&(!id||p.id===id));
    if(phone){db.setSetting(KEY,JSON.stringify({id:phone.id,address:address(phone.air)||at||''}));return phone;}
    if(at&&i<3)await connect(at);
    else if(i>2)for(const s of await nearby())if(s.kind==='connect'&&(!id||s.name.includes(id))){at=s.address;await connect(at);}
    await wait(900);
  }
  // Otherwise adb goes on trying an address that leads nowhere.
  if(at)await ask(['disconnect',at],{timeout:8000}).catch(()=>{});
  return null;
}
async function pair(live,to,secret){
  set({step:'pairing',error:''});
  // adb says the same about a wrong code, one that has ended and an address where nobody is.
  const said=await ask(['pair',to,secret],{timeout:25e3}).catch(e=>{if(e.missing)throw e;return '';});
  if(!/Successfully paired/i.test(said))throw Error('Pairing did not work. Use a new code from the phone, with both on the same Wi-Fi.');
  const id=/guid=adb-(.+)-\w{6}\b/.exec(said)?.[1],phone=await arrive(live,{id});
  if(!live())return;
  // Some networks keep devices from finding each other. Then only the phone's own page says where to connect.
  if(!phone)return set({...IDLE,step:'address'});
  done();
}
function done(note='Connected over Wi-Fi.'){Object.assign(state,IDLE,{note});link='wifi';job=null;changed();}

const WAYS={
  async scan(live){
    const name='adret-'+randomBytes(5).toString('hex'),secret=randomBytes(6).toString('hex');
    set({step:'scan',qr:`WIFI:T:ADB;S:${name};P:${secret};;`});
    for(let i=0;i<180&&live();i++){
      const pairing=(await nearby()).filter(s=>s.kind==='pairing'),ours=pairing.find(s=>s.name===name);
      if(!live())return;
      if(ours)return pair(live,ours.address,secret);
      // A phone that shows six digits instead tells its address too, which saves typing it.
      if(pairing[0]&&pairing[0].address!==state.address)set({address:pairing[0].address});
      await wait(1000);
    }
    if(live())throw Error('No phone scanned the code.');
  },
  async code(live,{address:to,code}={}){
    const at=address(to),digits=String(code||'').replace(/\s/g,'');
    if(!at)throw Error('Type the address like 192.168.1.20:37145.');
    if(!/^\d{6}$/.test(digits))throw Error('The code has six digits.');
    return pair(live,at,digits);
  },
  async address(live,{address:to}={}){
    const at=address(to);
    if(!at)throw Error('Type the address like 192.168.1.20:37145.');
    set({step:'pairing'});
    if(await arrive(live,{at}))done();
    else if(live())throw Error('The phone did not answer at that address.');
  },
  // The cable turns Wireless debugging on and says where it listens. The phone asks its owner about a new network.
  async cable(live){
    set({step:'allow'});
    const phone=(await adb.phones(ask)).find(p=>!p.wifi);
    if(!phone)throw Error('No phone on the cable.');
    const on=cmd=>ask(['-s',phone.serial,'shell',cmd]);
    const hosts=[...(await on('ip -4 -o addr show')).matchAll(/^\d+:\s+(?:wlan|swlan|ap)\w*\s+inet ([\d.]+)/gm)].map(m=>m[1]);
    if(!hosts.length)throw Error('Connect the phone to Wi-Fi first.');
    const was=(await on('settings get global adb_wifi_enabled')).trim()==='1';
    if(!was)await on('settings put global adb_wifi_enabled 1');
    let ports=[];
    for(let i=0;i<80&&!ports.length&&live();i++){ports=listening(await on('cat /proc/net/tcp /proc/net/tcp6'));if(!ports.length)await wait(750);}
    if(!live())return was||on(OFF);
    if(!ports.length)throw Error('Wireless debugging is still off. Allow this network on the phone, then try again.');
    set({step:'pairing'});
    for(const host of hosts.sort((a,b)=>shares(b)-shares(a)))for(const port of ports)if(await connect(`${host}:${port}`)&&await arrive(live,{id:phone.id,at:`${host}:${port}`}))
      return done(shares(host)?'Connected over Wi-Fi. You can unplug the phone.':'Connected, but this PC is on another network. Join the phone’s Wi-Fi before you unplug it.');
    if(!was)await on(OFF).catch(()=>{});
    throw Error('This PC cannot reach the phone over Wi-Fi. Put both on the same network.');
  },
};
/** Ends Wireless debugging on the phone, so that no computer can use it, and forgets the phone. */
async function off(){
  for(const p of (await adb.phones(ask)).filter(p=>p.air)){
    await ask(['-s',p.serial,'shell',OFF]).catch(()=>{});
    await ask(['disconnect',p.air],{timeout:8000}).catch(()=>{});
  }
  db.setSetting(KEY,'');
}
/** The lens lost its phone, or has none yet. The port changes each time Wireless debugging starts, so it looks around. */
async function again(id,now=Date.now()){
  const known=saved();
  if(!known||id&&known.id!==id||now-tried<4000)return false;
  tried=now;
  const at=(await nearby()).find(s=>s.kind==='connect'&&s.name.includes(known.id))?.address||address(known.address);
  if(!at||!await connect(at))return false;
  db.setSetting(KEY,JSON.stringify({id:known.id,address:at}));
  return true;
}
async function act(action,data){
  if(action==='stop'||action==='off'){
    job=null;Object.assign(state,IDLE);
    if(action==='off')await off();
    return look();
  }
  if(!Object.hasOwn(WAYS,action))return look();
  const mine=job={},live=()=>job===mine;
  Object.assign(state,IDLE,{address:state.address});
  // It may take minutes, so the caller gets the state and hears of each change.
  WAYS[action](live,data).catch(e=>{
    if(!live())return;
    missing=!!e.missing;job=null;
    set({...IDLE,address:state.address,error:e.missing?'':e.message});
  });
}
module.exports={status,act,again,seen:p=>now(p.air?'wifi':'cable'),onChange:f=>{changed=f;},services,address,shares,listening,
  _test:({run,nap,networks,reset}={})=>{if(run)ask=run;if(nap)wait=nap;if(networks)nets=networks;if(reset){state={...IDLE};link='';job=null;tried=0;}}};
