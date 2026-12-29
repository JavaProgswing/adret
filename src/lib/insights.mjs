// What the days say when they are put side by side. Nothing is said without enough days for it, and the most useful
// comes first. `days` are the last weeks from the newest on, `work` and `away` are minutes by date, `plan` is the
// planned wake and bed time.
import {dayName,gap,long,shift,slot,span,whole} from './fitness.mjs';

const mean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:0;
const middle=v=>{const s=[...v].sort((a,b)=>a-b),i=s.length>>1;return s.length%2?s[i]:(s[i-1]+s[i])/2;};
const minutes=t=>{const [h,m]=String(t||'').split(':').map(Number);return h*60+(m||0);};
const time=min=>slot(((Math.round(min/5)*5)%1440+1440)%1440);
const STILL=80;
/** The longest run of hours with next to no steps, between the first and the last walk of a day: [from, to] in hours. */
export function still(day){
  const h=day?.hours;if(!h)return null;
  const first=h.findIndex(n=>n>=STILL),last=h.findLastIndex(n=>n>=STILL);let best=null,from=-1;
  for(let i=first+1;i<=last;i++){
    if(h[i]<STILL&&from<0)from=i;
    if(h[i]>=STILL&&from>=0){if(!best||i-from>best[1]-best[0])best=[from,i];from=-1;}
  }
  return best&&best[1]-best[0]>=3?best:null;
}
/** The hour most steps fall in, over at least five days. */
export function busiest(days){
  const all=days.filter(d=>d.hours);if(all.length<5)return -1;
  const sum=Array.from({length:24},(_,h)=>all.reduce((n,d)=>n+d.hours[h],0)),top=Math.max(...sum);
  return top>0?sum.indexOf(top):-1;
}
/** What `value` is on average on days where `test` holds, against the others. Null without five of each. */
export function against(days,test,value){
  const yes=[],no=[];
  for(const d of days){const t=test(d),v=value(d);if(t===undefined||v===undefined)continue;(t?yes:no).push(v);}
  return yes.length>=5&&no.length>=5?{yes:mean(yes),no:mean(no),gap:mean(yes)-mean(no)}:null;
}
/** Bedtimes as minutes after noon, so one after midnight comes after one before it. */
const bedtimes=days=>days.map(d=>d.sleep).filter(s=>s?.minutes>=180).map(s=>{const t=new Date(s.start);return (t.getHours()*60+t.getMinutes()+720)%1440;});
// How far a measure has to move over months before it is worth saying, and how it is said.
const SLOW=[
  {icon:'heart',name:'Resting pulse',read:d=>d.hr?.rest,by:3,say:n=>Math.round(n)+' bpm',more:'higher',less:'lower'},
  {icon:'moon',name:'Sleep',read:d=>d.sleep?.minutes,by:25,say:long,more:'longer',less:'shorter'},
  {icon:'wind',name:'Stress',read:d=>d.stress,by:6,say:n=>String(Math.round(n)),more:'higher',less:'lower'},
  {icon:'wave',name:'Variability',read:d=>d.hrv,by:8,say:n=>Math.round(n)+' ms',more:'higher',less:'lower'},
  {icon:'foot',name:'Steps',read:d=>d.steps,by:1200,say:n=>whole(Math.round(n/100)*100),more:'up',less:'down'},
];
/** The last four weeks against the same four weeks a year ago, or else those three months ago. Needs ten days on both sides. */
export function trends(all,today){
  const out=[],weeks=(m,back)=>span(all,shift(today,-1-back),28).map(m.read).filter(Boolean);
  for(const m of SLOW){
    const now=weeks(m,0);if(now.length<10)continue;
    for(const [back,when] of [[364,'a year ago'],[91,'three months ago']]){
      const then=weeks(m,back);if(then.length<10)continue;
      const move=mean(now)-mean(then);
      if(Math.abs(move)>=m.by)out.push({size:Math.abs(move)/m.by,icon:m.icon,value:`${m.name} ${move>0?m.more:m.less} than ${when}`,text:`${m.say(mean(now))} lately, ${m.say(mean(then))} then`});
      break;
    }
  }
  return out.sort((a,b)=>b.size-a.size);
}
const enough=d=>d.sleep?.minutes?d.sleep.minutes>=420:undefined;

export function insights({days,past=[],today,date=today,goal,work={},away={},plan}){
  const out=[],add=(weight,icon,value,text,about=icon)=>out.push({weight,icon,value,text,about}),day=days.find(d=>d.date===date),before=days.filter(d=>d.date<today);
  const week=span(days,today,7),nights=week.map(d=>d.sleep?.minutes).filter(Boolean),worked=d=>work[d.date]>=30?work[d.date]:undefined;

  if(nights.length>=4){
    const slept=mean(nights),wake=minutes(plan?.wake||'07:00');
    if(slept<420)add(slept<360?10:8,'moon',`${long(slept)} a night this week`,`In bed by ${time(wake-450)} leaves 7h 30m`);
    else add(2,'moon',`${long(slept)} a night this week`,'Enough for most adults');
  }
  // One odd reading is no change: the middle of three days has to move, and the newest day has to agree.
  const rest=days.map(d=>d.hr?.rest).filter(Boolean),now=rest.slice(0,3),usual=rest.slice(3,24);
  if(now.length===3&&usual.length>=7){
    const by=middle(now)-middle(usual),last=now[0]-middle(usual),up=by>0;
    if(Math.abs(by)>=4&&last*by>0&&Math.abs(last)>=4)add(up?9:4,'heart',`Resting pulse ${up?'up':'down'} ${Math.round(Math.abs(by))} bpm`,`${Math.round(middle(now))} lately, usually ${Math.round(middle(usual))}`);
  }
  const beds=bedtimes(days.filter(d=>gap(d.date,today)<14));
  if(beds.length>=6){
    const sorted=[...beds].sort((a,b)=>a-b),low=sorted[1],high=sorted.at(-2);
    if(high-low>=90)add(6,'moon',`Bedtimes ${long(Math.round((high-low)/5)*5)} apart`,`From ${time(low-720)} to ${time(high-720)} in two weeks`,'bed');
  }
  const sat=still(day);if(sat)add(5+Math.min(2,(sat[1]-sat[0]-3)/2),'timer',`${sat[1]-sat[0]} h without a walk`,`${slot(sat[0]*60)} to ${slot(sat[1]*60)}${date===today?'':', '+dayName(date,today)}`);

  const after=against(before,enough,worked);
  if(after&&Math.abs(after.gap)>=20)add(7,'chart',`${long(Math.abs(after.gap))} ${after.gap>0?'more':'less'} work`,'After 7 hours of sleep or more');
  const lost=against(before,enough,d=>work[d.date]||away[d.date]?away[d.date]||0:undefined);
  if(lost&&lost.gap<=-10)add(6.5,'phone',`${long(-lost.gap)} more on detours`,'After nights under 7 hours');
  const tense=against(before,enough,d=>d.stress);
  if(tense&&tense.gap<=-5)add(6,'wind',`Stress ${Math.round(tense.no)} after short nights`,`${Math.round(tense.yes)} after 7 hours or more`);
  const busy=Object.values(work).filter(m=>m>=30).sort((a,b)=>a-b),half=busy[busy.length>>1],walked=half&&against(before,d=>worked(d)?worked(d)>half:undefined,d=>d.steps);
  if(walked&&walked.gap<-1000)add(5,'laptop',`${whole(Math.round(-walked.gap/100)*100)} fewer steps`,`On days with over ${long(Math.round(half/30)*30)} of work`);

  const steps=(a,b)=>span(days,shift(today,-a),b).map(d=>d.steps).filter(Boolean),last=steps(1,7),prior=steps(8,7);
  if(last.length>=4&&prior.length>=4){const by=mean(last)/mean(prior)-1;if(Math.abs(by)>=.15)add(by<0?6:4,'chart',`${Math.round(Math.abs(by)*100)}% ${by>0?'more':'fewer'} steps`,`${whole(Math.round(mean(last)/100)*100)} a day, ${whole(Math.round(mean(prior)/100)*100)} the week before`);}
  const row=week.filter(d=>d.steps),met=row.filter(d=>d.steps>=goal).length;
  if(row.length>=3)add(met===row.length?4.5:3,'target',`${met} of ${row.length} days`,'Reached the goal this week');
  const by=Array.from({length:7},(_,w)=>before.filter(d=>d.steps&&new Date(d.date+'T12:00:00').getDay()===w).map(d=>d.steps));
  if(by.every(v=>v.length>=3)){
    const all=by.map(mean),low=all.indexOf(Math.min(...all)),others=mean(all.filter((_,i)=>i!==low));
    if(all[low]<others*.65)add(4,'calendar',`${new Date(2026,2,1+low,12).toLocaleDateString([],{weekday:'long'})}s are the stillest`,`${whole(Math.round(all[low]/100)*100)} steps, ${whole(Math.round(others/100)*100)} on other days`);
  }
  trends([...days,...past],today).slice(0,2).forEach((t,i)=>add(7.5-i*2,t.icon,t.value,t.text));
  const hour=busiest(days);if(hour>=0)add(1.5,'foot',`${slot(hour*60)} to ${slot(hour*60+60)}`,'Is when you walk most');
  const best=[...days].filter(d=>d.steps).sort((a,b)=>b.steps-a.steps)[0];
  if(best&&days.filter(d=>d.steps).length>=5)add(1,'medal',`${whole(best.steps)} steps`,`Your best, ${dayName(best.date,today)}`);
  // One thing about each subject says more than two about the same.
  const told=new Set();
  return out.sort((a,b)=>b.weight-a.weight).filter(f=>!told.has(f.about)&&told.add(f.about)).slice(0,4);
}

/** How far back a view may go: only those that show more than the one before. */
export function ranges(first,today){
  const n=first?gap(first,today)+1:0;
  return [['30','30 days'],...(n>35?[['90','3 months']]:[]),...(n>100?[['365','Year']]:[]),...(n>380?[['all','All']]:[])].map(([key,label])=>({key,label}));
}
/**
 * The columns of a long view, oldest first: single days up to three months, weeks for a year, months for all of it.
 * Each holds {date, to, days}, where `date` and `to` are its first and last day.
 */
export function columns(all,today,range){
  if(range!=='365'&&range!=='all')return span(all,today,Number(range)).map(d=>({date:d.date,to:d.date,days:[d]}));
  if(range==='365'){const row=span(all,today,52*7);return Array.from({length:52},(_,i)=>{const w=row.slice(i*7,i*7+7);return {date:w[0].date,to:w[6].date,days:w};});}
  const first=all.reduce((a,d)=>d.date<a?d.date:a,today),out=[],by={};
  for(const d of all)(by[d.date.slice(0,7)]||=[]).push(d);
  for(let [y,m]=first.split('-').map(Number);;m===12?(y++,m=1):m++){
    const month=`${y}-${String(m).padStart(2,'0')}`;if(month>today.slice(0,7))return out;
    const end=`${month}-${String(new Date(y,m,0).getDate()).padStart(2,'0')}`;
    out.push({date:month+'-01',to:end>today?today:end,days:by[month]||[]});
  }
}
/** The mean of a measure over a column, or nothing. */
export const value=(column,read)=>{const v=column.days.map(read).filter(Boolean);return v.length?mean(v):0;};
/** What a column is called. */
export function columnName(c,today){
  if(c.date===c.to)return dayName(c.date,today);
  if(c.date.slice(8)==='01'&&gap(c.date,c.to)>7||c.date.slice(0,7)===today.slice(0,7)&&c.to===today&&c.date.slice(8)==='01')return new Date(c.date+'T12:00:00').toLocaleDateString([],{month:'long',year:'numeric'});
  const say=(d,o)=>new Date(d+'T12:00:00').toLocaleDateString([],o);
  return `${say(c.date,{day:'numeric',month:'short'})} to ${say(c.to,{day:'numeric',month:'short'})}`;
}
