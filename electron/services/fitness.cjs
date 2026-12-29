// Steps, pulse and sleep by day. They come from the phone (Health Connect, which most watch apps write to),
// straight from a Xiaomi or Redmi watch over Bluetooth, from a heart rate sensor, or out of an export file. Every source keeps its own
// copy of a day, and a page sees the best of them. All of it stays in this app's own database.
const db=require('./db.cjs');
const files=require('./watch-files.cjs');

const DAY=/^\d{4}-\d\d-\d\d$/,SOURCES=['phone','watch','sensor','file'],WATCH='fitness.watch',SEEN='fitness.seen',GOAL='fitness.goal';
const HOUR=3600e3;
const read=key=>{try{return JSON.parse(db.getSetting(key)||'null');}catch{return null;}};
const write=(key,value)=>db.setSetting(key,JSON.stringify(value));
const iso=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const back=(date,n)=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()-n);return iso(d);};
function table(){
  const d=db._db();
  d.exec('CREATE TABLE IF NOT EXISTS fitness_days(date TEXT NOT NULL, source TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(date,source))');
  return d;
}

// ── One day ────────────────────────────────────
const num=(v,min,max)=>{const n=Number(v);return v!==null&&v!==''&&Number.isFinite(n)&&n>=min&&n<=max?Math.round(n):undefined;};
const kept=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined&&v!==null));
const orNone=o=>{const k=kept(o);return Object.keys(k).length?k:undefined;};
/** Values through a day, as [minutes after midnight, value]. */
const slots=(list,min,max)=>Array.isArray(list)?list.filter(p=>num(p?.[0],0,1439)!==undefined&&num(p[1],min,max)).slice(0,96).map(p=>[Math.round(p[0]),Math.round(p[1])]).sort((a,b)=>a[0]-b[0]):undefined;
/** A sleep with its stages, or nothing when it cannot be one. */
function rested(s){
  const night=s&&num(s.start,1e12,4e12)&&s.end>s.start&&s.end-s.start<20*HOUR?kept({start:num(s.start,1e12,4e12),end:num(s.end,1e12,4e12),minutes:num(s.minutes,1,1200),deep:num(s.deep,0,1200),light:num(s.light,0,1200),rem:num(s.rem,0,1200),awake:num(s.awake,0,1200),
    stages:Array.isArray(s.stages)?s.stages.filter(x=>['deep','light','rem','awake'].includes(x?.[0])&&x[2]>x[1]).slice(0,200).map(([k,a,b])=>[k,Math.round(a),Math.round(b)]):undefined}):undefined;
  if(night&&!night.minutes)night.minutes=Math.max(1,Math.round((night.end-night.start)/60e3)-(night.awake||0));
  return night;
}
/** Under three hours, begun in the day. It would pull every average of the nights down, so it is kept apart. */
const isNap=s=>s.minutes<180&&new Date(s.start).getHours()>=9&&new Date(s.start).getHours()<20;
/** Only known fields with believable values are kept, whoever sent them. */
function tidy(d={}){
  return kept({
    steps:num(d.steps,0,200000),meters:num(d.meters,0,300000),kcal:num(d.kcal,0,20000),spo2:num(d.spo2,50,100),stress:num(d.stress,1,100),hrv:num(d.hrv,5,300),breath:num(d.breath,4,60),
    hr:d.hr?orNone({rest:num(d.hr.rest,25,230),min:num(d.hr.min,25,230),max:num(d.hr.max,25,230),avg:num(d.hr.avg,25,230),last:num(d.hr.last,25,230)}):undefined,
    sleep:rested(d.sleep),nap:rested(d.nap),
    hours:Array.isArray(d.hours)&&d.hours.length===24?d.hours.map(n=>num(n,0,30000)||0):undefined,
    pulse:slots(d.pulse,25,230),strain:slots(d.strain,1,100),
    workouts:Array.isArray(d.workouts)?d.workouts.slice(0,12).map(w=>kept({at:num(w.at,1e12,4e12),name:String(w.name||'Workout').slice(0,40),minutes:num(w.minutes,1,1440),kcal:num(w.kcal,1,20000),meters:num(w.meters,1,300000)})).filter(w=>w.at&&w.minutes):undefined,
  });
}
const most=(all,key)=>{const v=all.map(d=>d[key]).filter(n=>n!==undefined);return v.length?Math.max(...v):undefined;};
/** The best of what every source says about one day. The same steps are never added twice. */
function merge(all){
  const steps=[...all].sort((a,b)=>(b.steps||0)-(a.steps||0)),hr=all.map(d=>d.hr).filter(Boolean),pick=(key,fn)=>{const v=hr.map(h=>h[key]).filter(Boolean);return v.length?fn(v):undefined;};
  const longest=key=>{const l=all.map(d=>d[key]||[]).sort((a,b)=>b.length-a.length)[0];return l?.length?l:undefined;};
  const slept=all.flatMap(d=>[d.sleep,d.nap]).filter(Boolean).sort((a,b)=>b.minutes-a.minutes);
  return kept({
    steps:steps[0]?.steps,hours:steps.find(d=>d.hours)?.hours,meters:most(all,'meters'),kcal:most(all,'kcal'),
    spo2:all.find(d=>d.spo2)?.spo2,stress:all.find(d=>d.stress)?.stress,hrv:all.find(d=>d.hrv)?.hrv,breath:all.find(d=>d.breath)?.breath,
    hr:hr.length?orNone({rest:pick('rest',v=>v[0]),min:pick('min',v=>Math.min(...v)),max:pick('max',v=>Math.max(...v)),avg:pick('avg',v=>v[0]),last:pick('last',v=>v[0])}):undefined,
    pulse:longest('pulse'),strain:longest('strain'),workouts:longest('workouts'),
    sleep:slept.find(s=>!isNap(s)),nap:slept.find(isNap),
  });
}
/** Saves what a source knows. A day it sends again replaces its old copy, except that steps never go down.
 * With `fill` only what is missing in the old copy is taken. */
function save(source,days,now=Date.now(),{fill=false}={}){
  if(!SOURCES.includes(source))throw Error('Unknown source');
  const d=table(),old=d.prepare('SELECT data FROM fitness_days WHERE date=? AND source=?'),put=d.prepare('INSERT INTO fitness_days(date,source,data,updated_at) VALUES(?,?,?,?) ON CONFLICT(date,source) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at');
  let saved=0;
  // Years of days in one go take a moment instead of minutes.
  d.exec('BEGIN');
  try{for(const [date,raw] of Object.entries(days||{})){
    if(!DAY.test(date)||date>back(iso(new Date(now)),-1))continue;
    const next=tidy(raw);if(!Object.keys(next).length)continue;
    const row=old.get(date,source),was=row?JSON.parse(row.data):{};
    const day=fill?{...next,...was}:{...was,...next};
    // Old minutes leave the watch after its own app took them, so an hour keeps its highest count.
    if(!fill&&was.hours&&next.hours)day.hours=next.hours.map((n,i)=>Math.max(n,was.hours[i]||0));
    if(was.steps||next.steps)day.steps=Math.max(was.steps||0,next.steps||0);
    if(!fill)for(const key of ['pulse','strain'])if(was[key]&&next[key])day[key]=[...new Map([...was[key],...next[key]])].sort((a,b)=>a[0]-b[0]);
    put.run(date,source,JSON.stringify(day),now);saved++;
  }}finally{d.exec('COMMIT');}
  return saved;
}
/** Merged days from the newest to the oldest, only the ones with something in them. */
function list(from,to,{except}={}){
  const by={};
  for(const r of table().prepare('SELECT * FROM fitness_days WHERE date BETWEEN ? AND ? ORDER BY date DESC').all(from,to)){
    if(r.source===except)continue;
    (by[r.date]||={date:r.date,all:[],from:[],at:0});const d=by[r.date];
    // What was measured on the wrist comes before what a phone counted.
    d.all[['phone','file'].includes(r.source)?'push':'unshift'](JSON.parse(r.data));d.from.push(r.source);d.at=Math.max(d.at,r.updated_at);
  }
  return Object.values(by).map(({all,...d})=>({...d,...merge(all)}));
}

// ── What it means ──────────────────────────────
const goal=()=>{const n=Number(db.getSetting(GOAL));return n>=1000&&n<=60000?n:8000;};
function setGoal(n){const v=num(n,1000,60000);if(!v)throw Error('Choose between 1,000 and 60,000 steps.');db.setSetting(GOAL,String(v));return v;}
/** When work was done on one day, as [from, to] in minutes after midnight. Pauses under ten minutes are part of it. */
function workOn(date){
  if(!DAY.test(date||''))return [];
  const zero=+new Date(date+'T00:00:00'),out=[];
  const spans=db.activitySessionsRange(date,date).filter(r=>r.category==='productive'&&['desktop','timer'].includes(r.source)&&r.minutes>0)
    .map(r=>{const from=(Date.parse(r.started_at)-zero)/60e3;return [Math.max(0,from),Math.min(1440,from+r.minutes)];}).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);
  for(const [a,b] of spans){const last=out.at(-1);if(last&&a-last[1]<10)last[1]=Math.max(last[1],b);else out.push([a,b]);}
  return out.map(([a,b])=>[Math.round(a),Math.round(b)]).filter(([a,b])=>b-a>=5);
}
/** What a long view needs of a day. The rest comes with `one` when that day is opened. */
const lean=({date,from,steps,meters,kcal,spo2,stress,hrv,breath,hr,sleep:s})=>kept({date,from,steps,meters,kcal,spo2,stress,hrv,breath,hr,sleep:s&&{start:s.start,end:s.end,minutes:s.minutes}});
const FULL=35;
/** Everything the page shows: the last weeks in full as `days`, all before them as `past`, both from the newest on. */
function overview({now=new Date()}={}){
  const today=iso(now),rows=list('2000-01-01',today),recent=back(today,FULL-1),first=[rows.at(-1)?.date||today,back(today,89)].sort()[0],work={},away={};
  for(const r of db.activityMinutes([first,back(today,1100)].sort()[1],today)){const to=r.category==='productive'?work:r.category==='distraction'?away:null;if(to)to[r.date]=(to[r.date]||0)+r.mins;}
  const w=watch(),plan=require('./routine.cjs').getConfig();
  const from=Object.fromEntries(table().prepare('SELECT source,COUNT(*) days,MIN(date) first,MAX(updated_at) at FROM fitness_days GROUP BY source').all().map(({source,...r})=>[source,r]));
  return {today,goal:goal(),days:rows.filter(d=>d.date>=recent),past:rows.filter(d=>d.date<recent).map(lean),work,away,plan:{wake:plan.wakeTime,sleep:plan.sleepTime},from,
    watch:w&&{name:w.name,address:w.address,ready:!!w.key,at:w.at||0,took:w.took||null,set:w.set||null,battery:w.battery??null,pause:w.pause!==false,auto:w.auto||'gaps',away:!!w.away,error:w.error||'',busy:!!busy},windows:process.platform==='win32'};
}
/** The last weeks from the newest day on. Today is marked. */
const weeks=(n,now=new Date())=>{const today=iso(now);return list(back(today,n*7),today).map(d=>d.date===today?{...d,today:true}:d);};
const one=(date=iso())=>DAY.test(date||'')&&list(date,date)[0]||{date};

/** Days out of an export file. The page hears how far it is as `{share}`. */
let importing=false;
async function importFile(file,{password}={}){
  if(importing)throw Error('Still reading the last file.');
  importing=true;
  try{
    const source=require('./health-import.cjs'),days=await source.read(file,{password,onShare:share=>tell({share})}),all=Object.keys(days).sort();
    // A table holds one number a day. What Xiaomi's export says about the same day is finer and stays.
    const saved=save('file',days,Date.now(),{fill:source.isTable(file)});
    if(!saved)throw Error('There were no days in this file.');
    return {saved,from:all[0],to:all.at(-1)};
  }finally{importing=false;tell({busy:!!busy});}
}

// ── A watch on this PC ─────────────────────────
const vault={
  lock(text){const box=require('electron').safeStorage;if(!box?.isEncryptionAvailable())throw Error('This system has no safe place for keys right now');return box.encryptString(text).toString('base64');},
  unlock(text){return require('electron').safeStorage.decryptString(Buffer.from(text,'base64'));},
};
let link=require('./bluetooth-serial.cjs'),finder=require('./watch-key.cjs'),usb=require('./phone-usb.cjs'),busy=null,open=null,at=null,halt=null,freeing=null,tell=()=>{},patience=45e3;
const watch=()=>{const w=read(WATCH);return w?.address?w:null;};
const devices=look=>link.list({look:!!look});
/** Its name without the end of its address, which Xiaomi puts behind it. */
const plain=(name,mac)=>String(name||'').replace(new RegExp(` ${mac.replaceAll(':','').slice(-4)}$`,'i'),'').slice(0,60);
function setWatch({address,name,key}={}){
  const mac=link.shown(address),old=watch();if(!mac)throw Error('That is not a Bluetooth address.');
  const {secretOf}=require('./watch-xiaomi.cjs');
  if(key&&!secretOf(key))throw Error('The watch key should be 32 letters and numbers.');
  const same=old?.address===mac;
  write(WATCH,{address:mac,name:plain(name,mac)||(same&&old.name)||'Watch',key:key?vault.lock(secretOf(key).toString('hex')):same?old.key:undefined,at:same?old.at:0,battery:same?old.battery:undefined,pause:same?old.pause:undefined,auto:same?old.auto:undefined});
  if(!same)db.deleteSetting(SEEN);
  return overview();
}
/**
 * How the watch is shared with the phone. `pause`: Bluetooth on the phone may rest while the watch is read here.
 * `auto`: when it is read unasked, in the `gaps` the phone leaves, `hourly`, or `off`.
 */
function share({pause,auto}={}){
  const w=watch();
  if(w)write(WATCH,{...w,...typeof pause==='boolean'?{pause}:{},...['gaps','hourly','off'].includes(auto)?{auto}:{}});
  return overview();
}
/** Whether the phone already passes on what only a watch can know, so there is no need to take the watch from it. */
function phoneHasIt(now=Date.now()){
  return table().prepare("SELECT data,updated_at FROM fitness_days WHERE source='phone' AND date>=? AND updated_at>?").all(back(iso(new Date(now)),1),now-3*HOUR)
    .some(r=>{const d=JSON.parse(r.data);return !!(d.pulse||d.hr||d.sleep||d.strain);});
}
/** Ends a session and whatever link Windows keeps after it, so the phone finds the watch free. */
function letGo(s){
  s?.close();if(at===s)at=null;
  const mac=watch()?.address;
  if(mac&&link.drop)freeing=Promise.resolve(link.drop(mac)).catch(()=>{}).then(()=>{freeing=null;});
  return freeing;
}
/** The watch goes back to the phone at once, also in the middle of a reading, and is only read again when asked. */
async function disconnect(){
  const w=watch();if(!w)return overview();
  write(WATCH,{...w,away:true,error:undefined});
  stopLive();halt?.();at?.close();
  if(busy)await busy.catch(()=>{});
  await letGo(at);
  return overview();
}
// Which part of connecting a step belongs to. Waiting for a tap on the phone is nobody's fault, so it is not timed.
const PART={phone:'key',key:'key',hand:'watch',watch:'watch',read:'read'};
let clock=null;
/** Tells the page how far it is, since when, and how long the parts before took. `by` is what the watch is wanted for. */
function say(step){
  const now=Date.now(),part=PART[step];
  if(clock&&clock.part!==part){
    if(clock.part)clock.took[clock.part]=now-clock.since;
    clock.part=part;clock.since=now-(clock.took[part]||0);
  }
  tell(clock?{step,by:clock.by,took:{...clock.took},since:part?clock.since:0}:{step});
}
/**
 * The watch talks to one device at a time, and that is the phone. With `pause`, Bluetooth rests on the phone on the
 * cable while `work` has the watch. Without a phone on the cable, `work` goes ahead and may find the watch taken.
 */
async function alone(pause,work){
  let resting=true;
  const wake=pause?await usb.restBluetooth({onAsk:()=>say('ask'),stop:()=>!!watch()?.away}).catch(e=>{if(e.phoneOn)throw e;resting=false;return null;}):null;
  // No phone on the cable: its owner can still do it by hand, and the watch is tried for as long as that takes.
  if(pause)say(resting?'watch':'hand');
  try{return await work();}finally{const on=wake&&await wake();if(on&&on!=='on')tell({asleep:on});}
}
/**
 * From a chosen watch to one whose days are read. With no key given, the saved one is tried and then those the phone
 * has. `fitness:changed` tells the page how far it is: phone, key, ask (the phone's owner
 * has to tap), hand (or has to do it alone), watch, read, done.
 */
let spare=[];
async function connect({address,name,key,pause=false}={}){
  const mac=link.shown(address),before=watch();
  if(!mac)throw Error('Choose a watch first.');
  stopLive();if(busy)await busy.catch(()=>{});
  const phone=async()=>{
    say('phone');
    // The phone may be unplugged by the second try. What it said a moment ago still holds.
    try{return spare=await finder.find({onPhone:()=>say('key')});}catch(e){if(spare.length)return spare;throw e;}
  };
  clock={by:'connect',took:{}};
  const saved=before?.address===mac&&before.key,sources=key?[async()=>[key]]:saved?[async()=>[''],phone]:[phone];
  try{
    let last;
    for(const from of sources){
      const keys=await from();say('watch');
      const found=await alone(pause,async()=>{
        for(const k of keys){
          setWatch({address:mac,name,key:k});let s;
          try{s=await session({},pause);}catch(e){last=e;if(e.wrongKey)continue;throw e;}
          // The phone may take the watch back at any moment, so the days are read over this same link.
          spare=[];write(WATCH,{...watch(),pause:!!pause});say('read');
          busy=take(s).catch(()=>{}).finally(()=>{letGo(s);busy=null;});await busy;
          return true;
        }
      });
      if(found){say('done');write(WATCH,{...watch(),took:clock.took});return overview();}
    }
    throw last;
  }catch(e){
    // A typed key is kept while the watch is silent. Anything else goes back to what worked, or to the bare choice.
    if(!key||e.wrongKey)write(WATCH,before||{address:mac,name:plain(name,mac)||'Watch',at:0});
    throw e;
  }finally{clock=null;}
}
function forget(){spare=[];stopLive();if(watch()?.key)letGo(at);db.deleteSetting(WATCH);db.deleteSetting(SEEN);return overview();}
async function session(extra={},patient=false){
  const w=watch();if(!w)throw Error('Choose a watch first.');if(!w.key)throw Error('Add the watch key first.');
  if(freeing)await freeing;
  const {Watch}=require('./watch-xiaomi.cjs');let s,key;
  // It was locked with this Windows account. A copy of the database on another PC cannot open it.
  try{key=vault.unlock(w.key);}catch{throw Object.assign(Error('Paste the watch key again.'),{wrongKey:true});}
  // It takes the watch some seconds to notice that the phone let go.
  let port;
  try{port=await link.connect(w.address,{data:b=>s?.heard(b),close:()=>s?.closed(),stop:give=>{halt=give;}},patient?patience:0);}finally{halt=null;}
  at=s=new Watch(port,{key,...extra});
  try{return await s.start();}catch(e){letGo(s);throw e;}
}
/** Does `work` with the watch. It may be free already, so the phone is only asked to let go when it is not. */
async function reach(pause,work,extra={}){
  const run=async patient=>{const s=await session(extra,patient);try{return await work(s);}finally{letGo(s);}};
  if(pause)try{return await run(false);}catch(e){if(!e.silent)throw e;}
  return alone(pause,()=>run(pause));
}
/** Saves the days the watch still has, and how it is set. Nothing is taken off it, so its own app keeps working. */
async function take(s,now=Date.now()){
  const battery=await s.battery().catch(()=>null),{now:set}=await require('./watch-settings.cjs').read(s),seen=new Set(read(SEEN)||[]);
  const today=await s.names(),past=(await s.names(true).catch(()=>[])).filter(id=>!seen.has(id.toString('hex')));
  const wanted=[...today,...past.sort((a,b)=>b.readInt32LE(0)-a.readInt32LE(0))].filter((id,i,all)=>all.findIndex(x=>x.equals(id))===i&&['day','sleep','stages'].includes(files.name(id).kind)).slice(0,80);
  const got=await s.files(wanted);
  if(wanted.length&&!got.length)throw Error(s.over||'The watch stopped sending.');
  for(const f of got){const id=f.subarray(0,7);if(past.some(p=>p.equals(id)))seen.add(id.toString('hex'));}
  const saved=save('watch',files.days(got),now);
  write(SEEN,[...seen].slice(-400));write(WATCH,{...watch(),at:now,battery,set,error:undefined});
  return {saved,files:got.length};
}
/** Reads the watch. `auto` is the unasked try: it leaves the phone alone, and a watch that is with the phone is no error. */
function sync({now=Date.now(),wait,auto=false}={}){
  busy||=(async()=>{
    tell({busy:true});
    // While the pulse is shown live, the link is already there.
    if(open)try{return await take(open,now);}finally{busy=null;tell({busy:false});}
    const pause=!auto&&!!watch()?.pause;if(!auto&&watch()?.away)write(WATCH,{...watch(),away:undefined});
    const mine=auto?null:clock={by:'sync',took:{}};if(mine)say('watch');
    try{return await reach(pause,s=>{say('read');return take(s,now);},wait?{wait}:{});}
    catch(e){const w=watch(),calm=w?.away||auto&&e.silent;if(w)write(WATCH,{...w,error:calm?undefined:e.message,tried:now});if(w?.away)return {saved:0,files:0};throw e;}
    finally{busy=null;if(mine&&clock===mine)clock=null;tell({busy:false});}
  })();
  return busy;
}
/** Switches settings on the watch. What is asked for while it is still being reached goes along. */
let wish=null;
function setOnWatch(patch={}){
  const mine=wish||={patch:{}};Object.assign(mine.patch,patch);
  return mine.work||=(async()=>{
    const settings=require('./watch-settings.cjs'),send=s=>{wish=null;return settings.change(s,mine.patch);};
    const keep=set=>write(WATCH,{...watch(),set});
    try{
      if(busy)await busy.catch(()=>{});
      if(open)keep(await send(open));
      else{
        const mine=clock={by:'set',took:{}};say('watch');
        busy=reach(!!watch()?.pause,async s=>keep(await send(s)));
        try{await busy;}finally{busy=null;if(clock===mine)clock=null;}
      }
    }catch(e){if(e.now)keep(e.now);throw e;}finally{if(wish===mine)wish=null;}
    return overview();
  })();
}
/** Pulse and steps as they happen, until `stopLive`, or for half an hour: it costs the watch battery. */
let wanted=0,limit=null;
async function startLive({wait}={}){
  const turn=++wanted;
  if(open)return;if(busy)await busy.catch(()=>{});
  const s=await session({onLive:m=>{if(m.bpm)note(m.bpm,new Date(),m.steps);tell({live:m});},...wait?{wait}:{}});
  // The page was left, or asked again, while the watch was still answering.
  if(turn!==wanted||open){letGo(s);return;}
  open=s;
  const over=s.closed.bind(s);s.closed=why=>{over(why);clearTimeout(limit);if(open===s)open=null;tell({live:null});};
  s.live(true);
  limit=setTimeout(stopLive,30*60e3);limit.unref?.();
}
function stopLive(){wanted++;clearTimeout(limit);if(!open)return;const s=open;try{s.live(false);}catch{/* already gone */}setTimeout(()=>letGo(s),300);}

// Pulse from any Bluetooth heart rate sensor, or live from the watch, kept as half-hour averages.
let half=null,beats=[];
function note(bpm,now=new Date(),steps){
  const n=num(bpm,25,230);if(!n)return;
  // The last quarter of an hour stays at hand, for the alert on a pulse that is high while sitting still.
  beats=beats.filter(b=>+now-b.at<15*60e3);beats.push({at:+now,bpm:n,steps});
  const slot=Math.floor((now.getHours()*60+now.getMinutes())/30)*30,date=iso(now);
  if(half?.slot!==slot||half.date!==date)half={slot,date,sum:0,count:0,kept:0};
  half.sum+=n;half.count++;
  if(+now-half.kept<20000)return;
  half.kept=+now;save('sensor',{[date]:{pulse:[[slot,half.sum/half.count]],hr:{last:n}}},+now);
}

/** Whether it is time to read the watch without being asked. */
function wants(w,now=Date.now()){
  if(w.away||w.auto==='off'||now-Math.max(w.at||0,w.tried||0)<=HOUR)return false;
  return w.auto==='hourly'||!phoneHasIt(now);
}
/** Reads the watch once an hour while Adret is open, unless the phone has it. A failure is tried again next time. */
function start({emit,quiet=()=>false}={}){
  tell=change=>emit?.('fitness:changed',change);
  const due=()=>{const w=watch();if(w?.key&&!clock&&!quiet()&&wants(w))sync({auto:true}).catch(()=>{});};
  // Looking is enough to notice that the timetable changed, before the old one is lost.
  const classes=()=>{try{require('./class-hours.cjs').kept(iso());}catch{/* no timetable yet */}};
  classes();setInterval(classes,6*HOUR).unref?.();
  setTimeout(due,90e3).unref?.();setInterval(due,10*60e3).unref?.();
}
/** What the phone needs to know to have the watch to itself, or null without one here. */
const shared=()=>{const w=watch();return w?.key?{name:w.name,away:!!w.away}:null;};
/** The phone lets this PC read the watch again, or takes it back. Reading takes longer than the phone waits. */
async function handOver({on}={}){if(on)sync().catch(()=>{});else await disconnect();return {watch:on?{...shared(),away:false}:shared()};}
/** What the phone read, and what it changed. It gets back the days of the last weeks and what its own alerts need. */
function fromPhone({days,goal:wanted,said,alerts:set}={},{classes}={}){
  if(days&&typeof days==='object')save('phone',days);
  if(wanted)try{setGoal(wanted);}catch{/* the PC's goal stays */}
  tell({busy:!!busy});
  const today=iso(),alerts=require('./health-alerts.cjs');
  // The days matter more than the plan: without one the phone still gets them.
  const rest=()=>{try{const body=require('./health-day.cjs');return {...body.today(),squares:body.squares()};}catch(e){console.error('No plan for the phone:',e.message);return null;}};
  return {goal:goal(),watch:shared(),alerts:alerts.trade(set),said:alerts.said(said),classes:alerts.lessons(classes),days:list(back(today,29),today,{except:'phone'}),today:rest()};
}
module.exports={save,list,merge,tidy,overview,weeks,one,importFile,recent:()=>beats,workOn,setGoal,goal,devices,setWatch,share,connect,disconnect,forget,sync,setOnWatch,startLive,stopLive,note,start,fromPhone,handOver,
  _test:{vault,wants,use(l){link=l;},link:()=>link,phone(f){finder=f;},usb(u,wait){usb=u;patience=wait;}}};
