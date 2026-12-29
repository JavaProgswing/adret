// What someone's months of days say, for the Patterns page, the phone and the assistant: the usual day by the hour,
// what moves pulse and stress, what goes together, and each day in short for the calendar. Learning takes a moment, so
// the answer is kept until a day changes.
const db=require('./db.cjs');
const fitness=require('./fitness.cjs');
const model=require('./health-model.cjs');
const {nightOn,around,moments}=require('./health-day.cjs');
const SPAN=182;
const day=d=>require('./workspace.cjs').day(d);
const back=(date,n)=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()-n);return day(d);};

/** The nights a day is part of: the one it began with, the one it ended with, and a nap. */
function sleepOf(days){
  const by=new Map(days.map(d=>[d.date,d]));
  return d=>[nightOn(d.date,d.sleep),nightOn(d.date,by.get(back(d.date,-1))?.sleep),nightOn(d.date,d.nap)].filter(Boolean);
}
let last=null;
function report(now=new Date()){
  const today=day(now),stamp=today+JSON.stringify(db._db().prepare('SELECT COUNT(*) n,MAX(updated_at) at FROM fitness_days').get());
  // While today still fills up, the picture of half a year is not redrawn every minute.
  if(last&&(last.stamp===stamp||last.today===today&&now-last.made<30*60e3))return last.data;
  const from=back(today,SPAN),days=fitness.list(from,today).map(d=>d.date===today?{...d,today:true}:d),asleep=sleepOf(days),made=model.samples(days,around,asleep),work={},away={};
  for(const r of db.activityMinutes(from,today)){const to=r.category==='productive'?work:r.category==='distraction'?away:null;if(to)to[r.date]=(to[r.date]||0)+r.mins;}
  const whole=days.filter(d=>!d.today).map(d=>({date:d.date,steps:d.steps,sleep:d.sleep?.minutes,rest:d.hr?.rest,stress:d.stress,work:work[d.date],away:away[d.date]}));
  const pulse=model.learn(made,'pulse'),stress=model.learn(made,'stress'),odd={};
  // A day far from what its hours, work and steps usually bring, in words.
  for(const [what,found] of [['Pulse',pulse],['Stress',stress]])for(const o of found?.odd||[])(odd[o.date]||=[]).push(`${what} ${Math.abs(o.by)}${what==='Pulse'?' bpm':''} ${o.by>0?'above':'below'} what such a day usually brings`);
  const data={from:days.at(-1)?.date||today,days:days.length,usual:model.profile(days,asleep),week:model.week(days,around),moments:moments(days,around,SPAN),pulse,stress,odd:Object.entries(odd).map(([date,say])=>({date,say:say.join('. ')})),together:model.together(whole)};
  last={stamp,today,made:+now,data};
  return data;
}
module.exports={report,sleepOf,_test:{clear(){last=null;}}};
