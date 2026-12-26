// Upcoming LeetCode and Codeforces contests: shown in Schedule, with a nudge to register in time.
const db=require('./db.cjs');
const KEY='contests.upcoming',HOUR=3600e3;
const two=n=>String(n).padStart(2,'0');
const isoDay=d=>d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate());
const clock=d=>two(d.getHours())+':'+two(d.getMinutes());

function stored(){try{return JSON.parse(db.getSetting(KEY)||'{}');}catch{return {};}}
// Division 1 rounds only accept ratings this account does not have yet.
function fromCodeforces(rows){
  return rows.filter(c=>c.phase==='BEFORE'&&c.startTimeSeconds&&c.durationSeconds<=4*3600&&(!/Div\. ?1\b/.test(c.name)||/Div\. ?2/.test(c.name)))
    .map(c=>({id:'cf-'+c.id,name:c.name,start:c.startTimeSeconds*1000,minutes:Math.round(c.durationSeconds/60),url:'https://codeforces.com/contests/'+c.id}));
}
function fromLeetCode(rows){
  return rows.map(c=>({id:'lc-'+c.titleSlug,name:'LeetCode '+c.title,start:c.startTime*1000,minutes:Math.round((c.duration||5400)/60),url:'https://leetcode.com/contest/'+c.titleSlug+'/'}));
}
async function json(url,options={}){
  const r=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('HTTP '+r.status);
  return r.json();
}
async function refresh(now=Date.now()){
  const old=stored(),known=old.items||[];
  // Start times can move on the last day, so look more often then.
  const gap=known.some(c=>c.start>now&&c.start-now<24*HOUR)?HOUR:6*HOUR;
  if(old.at&&now-old.at<gap)return known;
  const [cf,lc]=await Promise.allSettled([
    json('https://codeforces.com/api/contest.list?gym=false').then(r=>fromCodeforces(r.result)),
    json('https://leetcode.com/graphql/',{method:'POST',headers:{'Content-Type':'application/json',Referer:'https://leetcode.com/contest/'},
      body:JSON.stringify({query:'{ topTwoContests { title titleSlug startTime duration } }'})}).then(r=>fromLeetCode(r.data.topTwoContests)),
  ]);
  if(cf.status==='rejected'&&lc.status==='rejected')return known;
  const items=merge(known,{'cf-':cf.value,'lc-':lc.value},now);
  // If one site was down, ask again within the hour.
  db.setSetting(KEY,JSON.stringify({at:cf.value&&lc.value?now:now-5*HOUR,items}));
  return items;
}
/** New lists win. A site that did not answer keeps its known contests, and rounds
 *  that began in the last two days stay, so Schedule still shows them. */
function merge(known,fresh,now){
  const items=[];
  for(const [prefix,rows] of Object.entries(fresh)){
    const mine=known.filter(c=>c.id.startsWith(prefix));
    items.push(...(rows||mine).filter(c=>c.start>now),...mine.filter(c=>c.start<=now&&now-c.start<48*HOUR));
  }
  return items.sort((a,b)=>a.start-b.start);
}
/** A round finished in the last day and a half: ratings may still be changing. */
const justEnded=(now=Date.now())=>(stored().items||[]).some(c=>{const end=c.start+c.minutes*60000;return end<=now&&now-end<36*HOUR;});
/** Contests still to start, soonest first. */
const upcoming=(now=Date.now())=>(stored().items||[]).filter(c=>c.start>now).sort((a,b)=>a.start-b.start);
/** Contests of one day, shaped like the other blocks in Schedule. */
function events(day){
  return (stored().items||[]).filter(c=>isoDay(new Date(c.start))===day).map(c=>{
    const start=new Date(c.start),end=new Date(c.start+c.minutes*60000);
    return {id:c.id,contest:true,title:c.name,date:day,start_time:clock(start),end_time:isoDay(end)===day?clock(end):'23:59',note:'Contest',url:c.url};
  });
}
/** The next message to send: once within a day of the start, once in the last 45 minutes. */
function due(now=new Date(),told=()=>false){
  for(const c of stored().items||[]){
    const left=c.start-now;
    if(left<=0||left>24*HOUR)continue;
    const soon=left<=45*60000,key='contest:'+c.id+(soon?':soon':':day');
    if(told(key))continue;
    const at=new Date(c.start),day=isoDay(at)===isoDay(now)?'today':'tomorrow';
    return {key,title:soon?'Starts in '+Math.ceil(left/60000)+' min':'Register now',body:c.name+' · '+day+' '+clock(at),kind:'contest',payload:{url:c.url}};
  }
  return null;
}
module.exports={refresh,merge,justEnded,upcoming,events,due,fromCodeforces,fromLeetCode};
