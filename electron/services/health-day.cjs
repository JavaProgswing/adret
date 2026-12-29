// Puts what the body did next to what the day was: asleep, in class, at work or free. From that come the pulse and
// stress each of them usually takes, and a plan for the hours that are left today. Nothing here is guessed: without
// enough readings a part stays empty.
const MINUTE=60e3,HALF=30,MONTH=30;
const {minutesOf}=require('./class-hours.cjs');
const clock=min=>{const m=((Math.round(min)%1440)+1440)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');};
const long=min=>{const m=Math.round(min),h=Math.floor(m/60);return h?h+'h'+(m%60?' '+m%60+'m':''):m+'m';};
const mean=all=>all.length?all.reduce((a,b)=>a+b,0)/all.length:0;
const shared=(a,b,[from,to])=>Math.max(0,Math.min(b,to)-Math.max(a,from));

/** Minutes after midnight of `date` a night covers. The part before midnight belongs to the day before. */
function nightOn(date,sleep){
  if(!sleep)return null;
  const zero=+new Date(date+'T00:00:00'),from=Math.max(0,(sleep.start-zero)/MINUTE),to=Math.min(1440,(sleep.end-zero)/MINUTE);
  return to>from?[from,to]:null;
}
const KINDS=[['asleep','Asleep'],['class','In class'],['work','At work'],['move','On the move'],['free','Free']];
/**
 * Pulse and stress by what was going on, over the newest `span` days. `around` gives {work, classes} of a date as
 * [from, to] in minutes. A half hour counts for whatever filled most of it. Needs five half hours of a kind.
 */
function moments(days,around,span=MONTH){
  const sums=Object.fromEntries(KINDS.map(([k])=>[k,{pulse:[],stress:[]}])),by=Object.fromEntries(days.map(d=>[d.date,d]));
  for(const day of days.slice(0,span)){
    if(!day.pulse&&!day.strain)continue;
    const {work=[],classes=[]}=around(day.date),after=new Date(day.date+'T12:00:00');after.setDate(after.getDate()+1);
    const next=by[`${after.getFullYear()}-${String(after.getMonth()+1).padStart(2,'0')}-${String(after.getDate()).padStart(2,'0')}`];
    const nights=[nightOn(day.date,day.sleep),nightOn(day.date,next?.sleep),nightOn(day.date,day.nap)].filter(Boolean),filled=(m,spans)=>spans.reduce((n,s)=>n+shared(m,m+HALF,s),0)>HALF/2;
    const kind=m=>filled(m,nights)?'asleep':(day.hours?.[Math.floor(m/60)]||0)>=1200?'move':filled(m,classes)?'class':filled(m,work)?'work':'free';
    for(const [list,name] of [[day.pulse,'pulse'],[day.strain,'stress']])for(const [m,v] of list||[])sums[kind(m)][name].push(v);
  }
  return KINDS.map(([key,name])=>({key,name,pulse:sums[key].pulse.length>=5?Math.round(mean(sums[key].pulse)):0,stress:sums[key].stress.length>=5?Math.round(mean(sums[key].stress)):0})).filter(k=>k.pulse||k.stress);
}

/** The free stretches between `from` and `to`, given what is fixed. */
function gaps(from,to,fixed){
  const out=[];let at=from;
  for(const [a,b] of fixed.filter(([a,b])=>b>from&&a<to).sort((x,y)=>x[0]-y[0])){if(a>at)out.push([at,a]);at=Math.max(at,b);}
  if(to>at)out.push([at,to]);
  return out;
}
/** How last night and this morning compare with this person's own weeks. */
function shape(day,days){
  const own=read=>{const v=days.slice(0,28).map(read).filter(Boolean);return v.length>=5?mean(v):0;};
  const slept=day.sleep?.minutes||0,nights=own(d=>d.sleep?.minutes),rest=day.hr?.rest||0,rests=own(d=>d.hr?.rest),hrv=day.hrv||0,hrvs=own(d=>d.hrv);
  const facts=[],low=[],good=[];
  if(slept){facts.push(`slept ${long(slept)}${nights&&Math.abs(slept-nights)>=20?`, usually ${long(nights)}`:''}`);if(slept<360||nights&&slept<nights-60)low.push('sleep');else if(slept>=420)good.push('sleep');}
  if(rest&&rests){facts.push(`resting pulse ${rest}${Math.abs(rest-rests)>=3?`, usually ${Math.round(rests)}`:''}`);if(rest>=rests+5)low.push('rest');else if(rest<=rests)good.push('rest');}
  if(hrv&&hrvs){if(hrv<hrvs*.75){facts.push(`variability ${hrv} ms, usually ${Math.round(hrvs)}`);low.push('hrv');}else good.push('hrv');}
  const why=facts.join(' · ');
  return {state:low.length?'easy':good.length?'good':'',why:why&&why[0].toUpperCase()+why.slice(1)};
}
/**
 * What the rest of today could look like: `title`, `why` and up to four `items` in order of time. `fixed` are classes
 * and events with start, end and name, `usual` the minute work normally starts, `due` the most pressing task.
 */
function plan({now=new Date(),day={},days=[],goal=8000,fixed=[],due=null,usual=0,routine={wake:'07:00',sleep:'23:30'},weather=null,busy=false}){
  const min=now.getHours()*60+now.getMinutes(),wake=minutesOf(routine.wake),bed=minutesOf(routine.sleep),sleep=bed<=wake?bed+1440:bed,late=min<wake-120?min+1440:min;
  const to=Math.min(sleep,wake+1440-450),{state,why}=shape(day,days),items=[],zero=+new Date(now.getFullYear(),now.getMonth(),now.getDate());
  if(late>=to)return {title:'Time for bed',why:`${long(Math.max(0,wake+1440-late))} until ${routine.wake}`,state,items:[]};
  const start=Math.ceil(Math.max(late,wake)/5)*5,open=gaps(start,to-60,fixed.map(f=>[f.start-10,f.end+10]));
  const next=fixed.filter(f=>f.start>=late).sort((a,b)=>a.start-b.start)[0];
  if(next)items.push({key:'next',at:next.start,icon:'book',name:next.name,text:`${clock(next.start)} to ${clock(next.end)}`});

  // One block of real work: near the hour it usually starts, shorter after a bad night. Late evenings are left alone.
  const length=state==='easy'?25:50,fits=open.map(([a,b])=>[a,Math.min(b,to-120)]).filter(([a,b])=>b-a>=length);
  let block=null;
  if(fits.length&&!busy){
    const near=([a,b])=>Math.min(Math.max(usual||a,a),b-length),best=fits.sort((x,y)=>Math.abs(near(x)-(usual||start))-Math.abs(near(y)-(usual||start))||x[0]-y[0])[0],at=usual>late?near(best):best[0];
    block=[at,at+length];
    items.push({key:'focus',at,minutes:length,icon:'timer',name:due?due.title:'Focus',task:due?.id,text:`${at<=late+5?'Now':clock(at)}, ${length} min${state==='easy'?', short after that night':due?.when?', '+due.when:''}`});
  }
  // A walk while it is light and dry, for the steps still missing.
  const left=goal-(day.steps||0),walk=Math.min(30,Math.max(10,Math.ceil(left/100/5)*5));
  if(day.steps!==undefined&&left>=1000){
    const set=weather?.set?(weather.set-zero)/MINUTE:0,wet=m=>{const h=weather?.hours?.find(h=>zero+m*MINUTE<h.at+60*MINUTE);return h?h.rain>=50:false;};
    const free=gaps(start,to-60,[...fixed.map(f=>[f.start-10,f.end+10]),...(block?[block]:[])]),spots=free.flatMap(([a,b])=>{const all=[];for(let m=a;m+walk<=b;m+=15)all.push(m);return all;});
    const dry=spots.filter(m=>!wet(m)),light=dry.filter(m=>set&&m>=set-75&&m+walk<=set+20),at=light[0]??dry.find(m=>m>=16*60)??dry[0];
    if(at!==undefined){
      const h=weather?.hours?.find(h=>zero+at*MINUTE<h.at+60*MINUTE);
      items.push({key:'walk',at,minutes:walk,icon:'foot',name:`${walk} min walk`,text:[at<=late+5?'Now':clock(at),`${left.toLocaleString('en-US')} steps to go`,h&&`${h.rain>=20?h.rain+'% rain':'dry'}`,light.length&&'before dark'].filter(Boolean).join(', ')});
    }
  }
  items.push({key:'bed',at:to,icon:'moon',name:`In bed by ${clock(to)}`,text:`${long(wake+1440-to)} until ${routine.wake}`});
  const title=state==='easy'?'Take it easier today':state==='good'?'A good day for hard things':'The rest of today';
  return {title,why,state,items:items.sort((a,b)=>a.at-b.at)};
}

// ── From this app's own data ───────────────────
const said=c=>({start:minutesOf(c.start_time),end:minutesOf(c.end_time),name:c.subject||c.title||'Class'});
/** What was fixed and what was worked on a day, as [from, to] in minutes after midnight. */
const around=date=>({work:require('./fitness.cjs').workOn(date),classes:require('./class-hours.cjs').on(date)});
function pressing(now){
  const db=require('./db.cjs'),day=require('./workspace.cjs').day(now);
  const t=db._db().prepare("SELECT id,title,deadline FROM tasks WHERE completed=0 AND COALESCE(kind,'task')='task' AND deadline IS NOT NULL ORDER BY deadline,priority LIMIT 1").get();
  if(!t)return null;
  const on=t.deadline.length===10?t.deadline:require('./workspace.cjs').day(new Date(t.deadline)),gap=Math.round((new Date(on+'T12:00:00')-new Date(day+'T12:00:00'))/864e5);
  return gap>7?null:{id:t.id,title:String(t.title).slice(0,80),when:gap<0?'overdue':gap===0?'due today':gap===1?'due tomorrow':`due in ${gap} days`};
}
/** Everything about today for the page, the phone and the assistant. */
function today(now=new Date()){
  const db=require('./db.cjs'),fitness=require('./fitness.cjs'),workspace=require('./workspace.cjs'),config=require('./routine.cjs').getConfig(),date=workspace.day(now);
  const days=fitness.weeks(5,now),day=days[0]?.today?days[0]:{date},events=require('./workspace-schedule.cjs').events(date).filter(e=>e.start_time&&e.end_time).map(said);
  const rhythm=require('./patterns.cjs').rhythm()[[0,6].includes(now.getDay())?'weekend':'weekday'],sky=require('./weather.cjs').last();
  return {date,plan:plan({now,day,days:days.filter(d=>d.date!==date),goal:fitness.goal(),fixed:[...around(date).classes.map(([start,end,name])=>({start,end,name})),...events],due:pressing(now),usual:rhythm?.minute||0,
    routine:{wake:config.wakeTime,sleep:config.sleepTime},weather:sky,busy:!!db.getActiveTimer?.()}),moments:moments(days,around)};
}
/** One number a day for every measure, over the weeks a phone shows as squares: {from, steps:[…], …}, oldest first. */
function squares(now=new Date(),weeks=18){
  const db=require('./db.cjs'),fitness=require('./fitness.cjs'),to=require('./workspace.cjs').day(now),shift=n=>{const d=new Date(to+'T12:00:00');d.setDate(d.getDate()-n);return require('./workspace.cjs').day(d);};
  const n=weeks*7,from=shift(n-1),days=new Map(fitness.list(from,to).map(d=>[d.date,d])),work={},dates=Array.from({length:n},(_,i)=>shift(n-1-i));
  for(const r of db.activityMinutes(from,to))if(r.category==='productive')work[r.date]=(work[r.date]||0)+r.mins;
  const all={steps:d=>d.steps,sleep:d=>d.sleep?.minutes,pulse:d=>d.hr?.rest||d.hr?.avg,stress:d=>d.stress,work:(_,on)=>work[on]},out={from};
  for(const [key,read] of Object.entries(all)){const v=dates.map(on=>Math.round(read(days.get(on)||{},on)||0));if(v.some(Boolean))out[key]=v;}
  return out;
}
module.exports={moments,plan,shape,gaps,nightOn,around,today,squares,clock,long};
