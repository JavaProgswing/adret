// Recaps that start and end with a focus timer. Light on purpose: one look at the screen a
// minute, a small set of pictures kept in memory, and one summary once the block is over.
// The app log of the same time goes with the pictures, so there is something true to say even
// when the screen never changed, the model is missing or the PC is saving power.
const EVERY_SEC=60,KEEP=24,SHOWN=6,SHORTEST=10,LEAST_MS=5*60_000;
const name=app=>{const n=String(app||'').replace(/\.exe$/i,'');return n.charAt(0).toUpperCase()+n.slice(1);};
const minutes=ms=>Math.round(ms/60_000);

/** The switch had another name before; whoever had it on keeps it on. */
function carry(db){
  if(db.getSetting('recall.focus')==null&&db.getSetting('recall.focusGuard')==='1')db.setSetting('recall.focus','1');
}
/** Options for recall.start, or null when this timer should not be recorded. */
function plan({timer,on,now=Date.now()}){
  if(!on||timer?.category!=='productive')return null;
  const whole=(+timer.planned_minutes||0)+(+timer.extended_minutes||0);
  if(whole<SHORTEST)return null;
  // After a restart only the rest of the block is left to watch.
  const left=timer.started_at?Math.ceil((Date.parse(timer.started_at)+whole*60_000-now)/60_000):whole;
  if(left<1)return null;
  return {windowMinutes:Math.min(whole,left),intervalSeconds:EVERY_SEC,focusTask:timer.title||'Focus',block:timer.started_at||null,audio:false,light:true};
}
/** Drops every second picture once there are too many, so the whole block stays covered. */
const thin=(frames,keep=KEEP)=>frames.length<=keep?frames:frames.filter((_,i)=>i%2===0||i===frames.length-1);
/** `n` pictures spread over the block, first and last included. */
const spread=(frames,n=SHOWN)=>frames.length<=n?frames:Array.from({length:n},(_,i)=>frames[Math.round(i*(frames.length-1)/(n-1))]);
/** A block stopped almost at once has nothing worth writing about. */
const worth=(startedAt,now=Date.now())=>now-Date.parse(startedAt)>=LEAST_MS;

/** What the app log says about a stretch of time: apps by minutes, window titles, time away and off task. */
function known({apps=[],off=0,strip=[]}={},titles=[]){
  const used=apps.map(a=>({app:name(a.app),ms:a.active||0})).filter(a=>a.ms>=30_000).sort((a,b)=>b.ms-a.ms);
  return {apps:used.slice(0,5),active:used.reduce((n,a)=>n+a.ms,0),away:apps.reduce((n,a)=>n+(a.idle||0),0),off,strip,
    titles:[...new Set(titles.map(t=>String(t||'').trim()).filter(Boolean))].slice(0,8)};
}
const list=k=>k.apps.map(a=>`${a.app} ${Math.max(1,minutes(a.ms))} min`);
/** The same, as notes for the model. */
const notes=k=>!k?.apps.length?'':[`Apps in front: ${list(k).join(', ')}.`,k.away>=60_000&&`Away from the PC: ${minutes(k.away)} min.`,k.off>=60_000&&`Off task: ${minutes(k.off)} min.`,
  k.titles.length>0&&`Window titles: ${k.titles.map(t=>t.slice(0,90)).join(' | ')}.`].filter(Boolean).join('\n');
/** A recap without a model. */
function plain(k){
  if(!k?.apps.length)return '';
  const [first,...rest]=list(k);
  return [`Mostly ${first}${rest.length?', then '+rest.slice(0,3).join(', '):''}.`,k.away>=60_000&&`${minutes(k.away)} min away.`,k.off>=60_000&&`${minutes(k.off)} min off task.`].filter(Boolean).join(' ');
}
/** On task or not, from the log alone. Says nothing when it saw too little. */
const judge=k=>!k||k.active<LEAST_MS/2?null:k.off>k.active*.3?'drifted':'on-track';
/** What stays of the pages that were read: names, times and a few headings. */
const kept=chapters=>chapters.map(({at,to,app,site,name,heads,feed})=>({at,to,app,site,name,heads:heads.slice(0,3),...(feed?{feed:true}:{})}));
module.exports={carry,plan,thin,spread,worth,known,notes,plain,judge,kept,EVERY_SEC,KEEP,SHOWN,SHORTEST};
