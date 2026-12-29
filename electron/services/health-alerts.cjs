// Says something about the body only when there is something to do about it: a walk while there is still time for one,
// bed before it gets late, or a reading that is worth a second look. Each has its own switch and is said once.
const db=require('./db.cjs');

const SET='fitness.alerts',SENT='fitness.alerted',MINUTE=60e3,HOUR=3600e3;
/** What can be announced. A number is the reading from which on it is said, 0 is off. */
const DEFAULTS={move:true,bed:true,rest:true,pulse:110,stress:81,oxygen:90};
const CHOICES={pulse:[100,110,120,130,140],stress:[51,66,81],oxygen:[90,92,94]};
const read=key=>{try{return JSON.parse(db.getSetting(key)||'null')||{};}catch{return {};}};
const settings=()=>chosen(read(SET));
function chosen(s){return Object.fromEntries(Object.entries(DEFAULTS).map(([k,v])=>[k,typeof v==='boolean'?typeof s[k]==='boolean'?s[k]:v:s[k]===0||CHOICES[k].includes(s[k])?s[k]:v]));}
function save(patch={},at=Date.now()){
  const good=Object.entries(patch).filter(([k,v])=>k in DEFAULTS&&chosen({[k]:v})[k]===v),next={...settings(),...Object.fromEntries(good)};
  db.setSetting(SET,JSON.stringify({...next,at}));return next;
}
/** One choice for the PC and the phone: the later change wins, unless its clock runs ahead. */
function trade(theirs,now=Date.now()){
  const at=Number(theirs?.at)||0;
  if(at>(read(SET).at||0)&&at<now+10*MINUTE)save(theirs,at);
  return {...settings(),at:read(SET).at||0};
}

const minutesOf=time=>{const [h,m]=String(time||'').split(':').map(Number);return h*60+(m||0);};
const clock=min=>{const m=((Math.round(min)%1440)+1440)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');};
const long=min=>{const m=Math.round(min),h=Math.floor(m/60);return h?h+'h'+(m%60?' '+m%60+'m':''):m+' minutes';};
const mean=all=>all.reduce((a,b)=>a+b,0)/all.length;
const walked=(day,h)=>day.hours?.[h]||0;
const moving=(day,m)=>(day.workouts||[]).some(w=>{const a=(w.at-new Date(day.date+'T00:00:00'))/MINUTE;return m+30>a&&m<a+w.minutes;});
/** Whether the half hour from `m` on was spent still. Only then does a high reading mean something. */
const calm=(day,m)=>walked(day,Math.floor(m/60))<300&&!moving(day,m);
/** The planned day in minutes. Bed is whichever comes first: the planned time, or what leaves seven and a half hours. */
function times(plan){
  const wake=minutesOf(plan.wake),bed=minutesOf(plan.sleep),sleep=bed<=wake?bed+1440:bed;
  return {wake,sleep,to:Math.min(sleep,wake+1440-450)};
}
/** The usual resting pulse out of two weeks, once there are five mornings. */
const MORNINGS=5,ABOVE=7,rests=days=>days.slice(0,14).map(d=>d.hr?.rest).filter(Boolean);
/** The share of a day's steps that is usually walked by now. Without days to learn from, evenly from waking to bed. */
function share(days,min,wake,sleep){
  const known=days.filter(d=>d.hours&&d.steps>500),h=Math.floor(min/60);
  if(known.length<5)return Math.min(1,Math.max(0,(min-wake)/Math.max(60,sleep-wake)));
  return mean(known.map(d=>{const all=d.hours.reduce((a,b)=>a+b,0)||1;return (d.hours.slice(0,h).reduce((a,b)=>a+b,0)+(d.hours[h]||0)*(min%60)/60)/all;}));
}
/**
 * The one thing to say now, or null. `day` is today, `days` the ones before it. `beats` are live readings of the last
 * minutes, `classes` have `start` and `end` in minutes, `sent` is when each kind was last said.
 */
function due({now=new Date(),day={},days=[],goal=8000,beats=[],classes=[],plan={wake:'07:00',sleep:'23:30'},focusing=false,set=DEFAULTS,sent={}}){
  const at=+now,min=now.getHours()*60+now.getMinutes(),{wake,sleep,to}=times(plan),late=min<wake?min+1440:min;
  const before=(key,hours)=>at-(sent[key]||0)>=hours*HOUR,today=key=>{const s=new Date(sent[key]||0);return s.toDateString()===now.toDateString();};
  // Asleep, or trying to: a reading can wait until morning.
  if(late>sleep+60)return null;
  /** The newest half hour, if it is fresh and was spent still. */
  const still=list=>{const s=(list||[]).at(-1);return s&&min-s[0]<90&&min>=s[0]&&calm(day,s[0])?s[1]:0;};

  // A phone passes on what the watch's own app last gave it, which can be hours old.
  const direct=!day.from||day.from.some(f=>!['phone','file'].includes(f)),last=Math.max((day.pulse?.at(-1)?.[0]??-999)+30,((day.hours||[]).findLastIndex(n=>n>0)+1)*60);
  const fresh=at-(day.at||0)<3*HOUR&&(direct||min-last<180);

  if(set.oxygen&&day.spo2&&day.spo2<set.oxygen&&fresh&&!today('oxygen'))
    return {key:'oxygen',title:`Oxygen ${day.spo2}%`,body:'Sit still, warm your hand and measure again on the watch. If it stays low, or you are short of breath, call a doctor.'};
  if(set.pulse&&before('pulse',3)){
    const recent=beats.filter(b=>at-b.at<=10*MINUTE),steps=recent.filter(b=>b.steps!==undefined),went=steps.length?steps.at(-1).steps-steps[0].steps:0;
    // A strap does not count steps, and whoever wears one is training. Its pulse says nothing here.
    const live=steps.length&&recent.length>=20&&at-recent[0].at>=8*MINUTE&&recent.every(b=>b.bpm>=set.pulse)&&went<150?Math.round(mean(recent.map(b=>b.bpm))):0,slot=still(day.pulse),bpm=live||(slot>=set.pulse?slot:0);
    if(bpm)return {key:'pulse',title:`Pulse ${bpm} while still`,body:'Sit back and breathe out slowly for a few minutes. See a doctor if it keeps happening, or now if you feel unwell.'};
  }
  if(focusing)return null;
  const mornings=rests(days),usual=mornings.length>=MORNINGS?mean(mornings):0;
  if(set.rest&&usual&&day.hr?.rest>=usual+ABOVE&&min>=wake&&min<wake+300&&!today('rest'))
    return {key:'rest',title:`Resting pulse ${day.hr.rest}, usually ${Math.round(usual)}`,body:'Stress, hormones or medicine can do that. Plan an easier day.'};
  const strain=still(day.strain);
  if(set.stress&&strain>=set.stress&&before('stress',3))
    return {key:'stress',title:`Stress ${strain}`,body:'It has stayed up for half an hour. Five minutes away from the screen helps.',actions:[{id:'dismiss',label:'Not now'},{id:'pause',label:'5 min break',main:true}]};
  const slept=day.sleep?.minutes;
  if(set.bed&&!plan.guard&&late>=to-30&&late<to+15&&before('bed',6))
    return {key:'bed',title:`In bed by ${clock(to)}`,body:`That leaves ${long(wake+1440-to)} until ${plan.wake}.${slept&&slept<420?` Last night was ${long(slept)}.`:''}`};
  if(set.move&&day.steps!==undefined&&fresh&&min>=15*60+30&&late<sleep-75&&!today('move')){
    const left=goal-day.steps,next=classes.filter(c=>c.start>min).sort((a,b)=>a.start-b.start)[0],inClass=classes.some(c=>c.start<=min&&c.end>min),walk=Math.min(30,Math.max(10,Math.ceil(left/100/5)*5));
    if(left>=1000&&day.steps<goal*share(days,min,wake,sleep)*.75&&!inClass&&(!next||next.start-min>=walk+10))
      return {key:'move',minutes:walk,title:`${left.toLocaleString('en-US')} steps to go`,body:next?`A ${walk} minute walk still fits before ${next.name} at ${clock(next.start)}.`:`A ${walk} minute walk now gets you to ${(day.steps+walk*100).toLocaleString('en-US')}.`,actions:[{id:'dismiss',label:'Not now'},{id:'walk',label:`Walk ${walk} min`,main:true}]};
  }
  return null;
}

/**
 * What each alert is about right now: today's value, and for a reading the furthest it went on the last thirty days
 * and on how many of them each limit would have been passed.
 */
function facts({day={},days=[],goal=8000,plan={wake:'07:00',sleep:'23:30'},sent={}}){
  const month=[day,...days].filter(d=>d.date).slice(0,30),mornings=rests(days);
  const reading=(key,values,worst,past)=>{
    const all=month.map(values).filter(v=>v.length).map(v=>worst(...v));
    return {days:all.length,worst:all.length?worst(...all):0,hits:Object.fromEntries(CHOICES[key].map(n=>[n,all.filter(v=>past(v,n)).length])),said:sent[key]||0};
  };
  const still=list=>d=>(d[list]||[]).filter(([m])=>calm(d,m)).map(([,v])=>v);
  return {
    move:{steps:day.steps||0,goal,said:sent.move||0},
    bed:{from:clock(times(plan).to-30),at:clock(times(plan).to),guard:!!plan.guard,said:sent.bed||0},
    rest:{now:day.hr?.rest||0,usual:mornings.length>=MORNINGS?Math.round(mean(mornings)):0,from:mornings.length>=MORNINGS?Math.ceil(mean(mornings)+ABOVE):0,mornings:mornings.length,needs:MORNINGS,said:sent.rest||0},
    pulse:reading('pulse',still('pulse'),Math.max,(v,n)=>v>=n),
    stress:reading('stress',still('strain'),Math.max,(v,n)=>v>=n),
    oxygen:reading('oxygen',d=>d.spo2?[d.spo2]:[],Math.min,(v,n)=>v<n),
  };
}

/** Remembers what was said. The phone tells what it said itself, so nothing comes twice. */
const sent=()=>read(SENT);
function said(more){const all=sent();for(const [k,at] of Object.entries(more||{}))if(k in DEFAULTS&&Number(at)>(all[k]||0)&&Number(at)<=Date.now()+MINUTE)all[k]=Number(at);db.setSetting(SENT,JSON.stringify(all));return all;}
/** The days, the plan and what was said, as `due` and `facts` want them. */
function known(now,weeks){
  const fitness=require('./fitness.cjs'),routine=require('./routine.cjs'),plan=routine.getConfig(),days=fitness.weeks(weeks,now),day=days[0]?.today?days.shift():{};
  // The evening check-in already asks at bedtime.
  return {day,days,goal:fitness.goal(),sent:sent(),plan:{wake:plan.wakeTime,sleep:plan.sleepTime,guard:!!routine.desktopTimes().evening}};
}
const outlook=(now=new Date())=>facts(known(now,5));
/** Looks at everything there is right now. */
function check(now=new Date(),{classes=[],focusing=false}={}){
  const set=settings();if(!Object.values(set).some(Boolean))return null;
  return due({...known(now,3),now,set,focusing,beats:require('./fitness.cjs').recent(),classes:lessons(classes)});
}
const lessons=all=>(all||[]).filter(c=>c.start_time&&c.end_time&&c.override_status!=='cancelled').map(c=>({start:minutesOf(c.start_time),end:minutesOf(c.end_time),name:c.subject||'class'}));
/** One line on the night, for the morning brief. Empty when nothing was measured. */
function night(now=new Date()){
  const days=require('./fitness.cjs').weeks(3,now),d=days[0]?.today?days.shift():{},usual=read=>{const all=days.map(read).filter(Boolean);return all.length>=4?mean(all):0;};
  const slept=d.sleep?.minutes,nights=usual(x=>x.sleep?.minutes),rest=d.hr?.rest,rests=usual(x=>x.hr?.rest);
  return [slept&&`Slept ${long(slept)}${nights?`, usually ${long(nights)}`:''}`,rest&&rests&&Math.abs(rest-rests)>=4&&`Resting pulse ${rest}, usually ${Math.round(rests)}`].filter(Boolean).join('. ');
}
module.exports={DEFAULTS,CHOICES,settings,save,trade,lessons,due,facts,outlook,share,check,night,sent,said};
