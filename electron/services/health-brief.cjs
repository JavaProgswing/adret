// What the assistant is told when a question is about the body: only measured numbers, already worked out, in plain
// lines a small model reads well. It goes to the model on this PC and nowhere else.
const {long,clock}=require('./health-day.cjs');
const {weekend}=require('./health-model.cjs');

const BODY=/\b(pulse|heart ?(rate|beats?)?|hr|bpm|stress(ed|ful)?|sle(ep|pt|eping)|naps?|walk(ed|ing)?|my (health|fitness)|how (active|healthy)|oxygen|spo2|hrv|tired|exhausted|sleepy|resting|chest pain|faint(ed|ing)?|bed ?time|workouts?|my watch)\b/i;
const CODE=/\bstress[- ]test|\bsleep\s*\(|\.sleep\b|heart of|heart ?beat (message|signal|interval)|walk me through|\b(threads?|process(es)?|function|python|java|javascript|c\+\+|code|api|async|server|linux|bash|tree|graph|array|algorithm|leetcode)\b/i;
const MINE=/\b(i|i'm|i’m|my|me|mine)\b/i,GENERAL=/\b(what(?:'s|’s| is| are| does)|define|explain|write|draft|summari[sz]e|remind|add|create)\b/i;
/** Whether a question is about someone's own pulse, stress, sleep or steps, and not about the next steps of a project. */
const asks=text=>{
  const t=String(text||'');if(CODE.test(t)||GENERAL.test(t)&&!MINE.test(t))return false;
  return BODY.test(t)||/\bsteps\b/i.test(t)&&/\b(my|many|a day|daily|today|yesterday|week|month|goal|count|average|usually|in \w+ (vs|and))\b/i.test(t)&&!/\b(next|following|these|which|what) steps\b/i.test(t);
};

const MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'],WEEK=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const back=(date,n)=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()-n);return iso(d);};
/** The days and months a question names: {days:[date], months:['2026-10']}. */
function named(text,today){
  const t=String(text).toLowerCase(),days=[],months=[],year=Number(today.slice(0,4)),past=(m,d)=>{const on=`${year}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;return on>today?on.replace(String(year),String(year-1)):on;};
  if(/\byesterday\b/.test(t))days.push(back(today,1));
  WEEK.forEach((name,i)=>{if(new RegExp(`\\b(last|on|this) ${name}\\b(?!s)`).test(t))days.push(back(today,((new Date(today+'T12:00:00').getDay()-i+6)%7)+1));});
  for(const [i,name] of MONTHS.entries()){
    // "may" is also a word, so it needs a day or a preposition next to it.
    const short=name.slice(0,3),m=i+1,date=new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (?:${name}|${short})\\b|\\b(?:${name}|${short}) (\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\d)`).exec(t),day=Number(date?.[1]||date?.[2]);
    if(day>=1&&day<=31)days.push(past(m,day));
    else if(new RegExp(name==='may'?'\\b(in|since|during|of|to|and|with) may\\b':`\\b(${name}|${short})\\b`).test(t))months.push(past(m,1).slice(0,7));
  }
  const month=n=>{const d=new Date(today.slice(0,7)+'-15T12:00:00');d.setMonth(d.getMonth()-n);return iso(d).slice(0,7);};
  if(/\bmonths?\b/.test(t)&&!months.length)months.push(month(0),month(1),month(2));
  return {days:[...new Set(days)],months:[...new Set(months)]};
}
const mean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:0;
const name=(date,today)=>date===today?'Today so far':date===back(today,1)?'Yesterday':new Date(date+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
const says=d=>[d.steps!==undefined&&d.steps.toLocaleString('en-US')+' steps',d.sleep&&`slept ${long(d.sleep.minutes)} (${clock(new Date(d.sleep.start).getHours()*60+new Date(d.sleep.start).getMinutes())} to ${clock(new Date(d.sleep.end).getHours()*60+new Date(d.sleep.end).getMinutes())})`,d.nap&&`nap ${long(d.nap.minutes)}`,
  d.hr?.rest&&'resting pulse '+d.hr.rest,d.hr?.avg&&'average pulse '+d.hr.avg,d.stress&&'stress '+d.stress,d.spo2&&'oxygen '+d.spo2+'%',d.hrv&&'variability '+d.hrv+' ms',d.work&&'work '+long(d.work)].filter(Boolean).join(', ');
/** Averages of a stretch of days, with how many days each rests on. */
function sum(days){
  const one=(label,read,say,least=3)=>{const v=days.map(read).filter(Boolean);return v.length>=least?`${label} ${say(mean(v))} (${v.length} days)`:'';};
  return [one('steps',d=>d.steps,n=>Math.round(n).toLocaleString('en-US')),one('sleep',d=>d.sleep?.minutes,long),one('resting pulse',d=>d.hr?.rest,n=>Math.round(n)+' bpm'),one('average pulse',d=>d.hr?.avg,n=>Math.round(n)+' bpm'),one('stress',d=>d.stress,n=>String(Math.round(n))),one('work',d=>d.work,long)].filter(Boolean).join(', ');
}
/** Pure: `days` from the newest on with their `work`, `p` from health-patterns, `plan` from health-day. */
function write(text,{today,days,p,plan,goal}){
  const t=String(text).toLowerCase(),want=named(t,today),out=[`Step goal: ${goal.toLocaleString('en-US')} a day. Stress runs from 1 to 100: to 25 relaxed, to 50 mild, to 80 medium, above that high.`],by=new Map(days.map(d=>[d.date,d]));
  for(const d of want.days)out.push(`${name(d,today)}: ${by.has(d)&&says(by.get(d))||'nothing measured'}.`);
  for(const m of want.months){const all=days.filter(d=>d.date.startsWith(m)&&d.date!==today),s=all.length&&sum(all);out.push(`${new Date(m+'-15T12:00:00').toLocaleDateString('en-GB',{month:'long',year:'numeric'})}, daily averages: ${s||'nothing measured'}.`);}
  if(!want.days.length&&!want.months.length||/\bweek|lately|recent|now\b/.test(t)){
    out.push('The last days:',...days.slice(0,7).map(d=>`- ${name(d.date,today)}: ${says(d)}`));
    out.push(`Averages of the last 7 full days: ${sum(days.filter(d=>d.date<today&&d.date>=back(today,7)))||'too few days'}.`,`Averages of the 4 weeks before: ${sum(days.filter(d=>d.date<back(today,7)&&d.date>=back(today,35)))||'too few days'}.`);
  }
  if(p&&(!want.days.length||/\busual|normal|average/.test(t))){
    const part=u=>u.parts.filter(x=>x.pulse||x.stress||x.steps).map(x=>`${x.name.toLowerCase()} (${clock(x.from*60)} to ${clock(x.to*60%1440)}) ${[x.pulse&&'pulse '+x.pulse,x.stress&&'stress '+x.stress,x.steps+' steps'].filter(Boolean).join(', ')}`).join('; ');
    out.push(`A usual weekday, over ${p.usual.weekdays.days} days: ${part(p.usual.weekdays)}.`);
    if(p.usual.weekends.days>=4)out.push(`A usual weekend day, over ${p.usual.weekends.days} days: ${part(p.usual.weekends)}.`);
    const u=weekend(today)&&p.usual.weekends.days>=4?p.usual.weekends:p.usual.weekdays;
    for(const [key,label] of [['stress','Stress'],['pulse','Pulse']]){const h=u.hours.filter(x=>x[key]).sort((a,b)=>b[key]-a[key]);if(h.length>5)out.push(`${label} is highest from ${clock(h[0].hour*60)} to ${clock(h[0].hour*60+60)} (${h[0][key]}) and lowest from ${clock(h.at(-1).hour*60)} to ${clock(h.at(-1).hour*60+60)} (${h.at(-1)[key]}).`);}
    if(p.moments.length>1)out.push(`Averages by activity: ${p.moments.map(m=>`${m.name.toLowerCase()} ${[m.pulse&&'pulse '+m.pulse,m.stress&&'stress '+m.stress].filter(Boolean).join(', ')}`).join('; ')}.${p.moments.some(m=>m.key==='class')?'':' There is no timetable for these days, so nothing is known about classes.'}`);
    for(const k of ['pulse','stress'])for(const e of p[k]?.effects||[])out.push(`${e.name}: ${k} ${Math.abs(e.value)} ${e.value>0?'higher':'lower'} than at the same hours without it.`);
    if(['pulse','stress'].some(k=>p[k]&&p[k].score<.15))out.push('Time of day, work and steps explain little of the ups and downs: never present a cause as known.');
  }
  if(plan?.items?.length&&/\b(today|now|should|plan|tonight|bed|walk|tired|help|better|improve|less|more)\b/.test(t))out.push('What fits into the rest of today: '+plan.items.map(i=>`${i.name} (${i.text})`).join('; ')+'.');
  return out;
}
/** What is known, or null when nothing was ever measured. */
function known(now=new Date()){
  const db=require('./db.cjs'),fitness=require('./fitness.cjs'),today=require('./workspace.cjs').day(now),work={};
  const days=fitness.list(back(today,400),today);if(!days.length)return null;
  for(const r of db.activityMinutes(back(today,400),today))if(r.category==='productive')work[r.date]=(work[r.date]||0)+r.mins;
  return {today,goal:fitness.goal(),days:days.map(d=>({...d,work:work[d.date]})),p:require('./health-patterns.cjs').report(now),plan:require('./health-day.cjs').today(now).plan};
}
/**
 * What a question gets: `{exact}`, an answer that is worked out, or `{lines}` for the model on this PC. Empty when it is
 * about something else. `before` is the question ahead of it, for a short "and at weekends?".
 */
function look(text,before=''){
  const asked=asks(text)?text:text.length<60&&asks(before)?before+' '+text:'',all=asked&&known();if(!all)return {};
  const exact=require('./health-answer.cjs').answer(asked,all);
  return exact?{exact}:{lines:write(asked,all)};
}
module.exports={asks,look,write,named};
