// How fitness numbers read on a page. Kept apart from React so it can be tested.
export const whole=n=>Math.round(n||0).toLocaleString();
export const long=min=>{const m=Math.round(min||0),h=Math.floor(m/60);return h?h+'h'+(m%60?' '+m%60+'m':''):m+'m';};
export const far=m=>m>=1000?(m/1000).toFixed(m>=20000?0:1)+' km':Math.round(m)+' m';
export const clock=at=>new Date(at).toTimeString().slice(0,5);
export const slot=min=>String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');
export function shift(date,n){const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
export function dayName(date,today,long=false){
  if(date===today)return 'Today';if(date===shift(today,-1))return 'Yesterday';
  return new Date(date+'T12:00:00').toLocaleDateString([],long?{weekday:'long',day:'numeric',month:'long'}:{weekday:'short',day:'numeric',month:'short'});
}
/** The last `n` days up to today, oldest first, with gaps where nothing was measured. */
export function span(days,today,n){const by=Object.fromEntries(days.map(d=>[d.date,d]));return Array.from({length:n},(_,i)=>{const date=shift(today,i-n+1);return by[date]||{date};});}
/** The stages of a night in the four lanes they are drawn in, as shares of its width. */
export function lanes(sleep){
  if(!sleep?.stages?.length)return [];
  const from=Math.min(sleep.start,sleep.stages[0][1]),to=Math.max(sleep.end,sleep.stages.at(-1)[2]),all=to-from||1;
  return sleep.stages.map(([kind,a,b])=>({kind,from:a,to:b,x:(a-from)/all,w:Math.max((b-a)/all,.004)}));
}
/** How long ago something was, in as few words as fit. */
export function ago(at,now=Date.now()){
  const m=Math.round((now-at)/60e3);
  return m<1?'just now':m<60?`${m} min ago`:m<1440?`${Math.round(m/60)} h ago`:new Date(at).toLocaleDateString([],{day:'numeric',month:'short'});
}
/** The pulse while asleep: its points as [share of the night, bpm], and the average and lowest. `before` is the day before. */
export function asleep(day,before){
  const s=day?.sleep,at=(d,m)=>+new Date(d+'T00:00:00')+m*60e3;if(!s)return null;
  const all=[...(before?.pulse||[]).map(([m,b])=>[at(before.date,m),b]),...(day.pulse||[]).map(([m,b])=>[at(day.date,m),b])].filter(([t])=>t>=s.start-9e5&&t+9e5<=s.end);
  if(all.length<3)return null;
  const b=all.map(p=>p[1]);
  return {points:all.map(([t,n])=>[Math.min(1,Math.max(0,(t+9e5-s.start)/(s.end-s.start))),n]),avg:Math.round(mean(b)),low:Math.min(...b)};
}
/** "19 days since 30 November", for one place days come from. */
export function since({days,first},today){
  const year=first.slice(0,4)===today.slice(0,4)?{}:{year:'numeric'};
  return `${whole(days)} ${days===1?'day':'days'} since ${new Date(first+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'long',...year})}`;
}
/** What a reading of the watch brought, in one line. */
export function news(before,after){
  const today=o=>o.days.find(d=>d.date===after.today)||{},a=today(before),b=today(after),steps=(b.steps||0)-(a.steps||0);
  if(steps>0)return `${whole(steps)} more steps`;
  if(b.sleep&&!a.sleep)return `Slept ${long(b.sleep.minutes)}`;
  return b.hr?.last&&b.hr.last!==a.hr?.last?`Pulse ${b.hr.last} bpm`:'Nothing new';
}
const mean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:0;
/** Whole days from one date to a later one. */
export const gap=(date,later)=>Math.round((new Date(later+'T12:00:00')-new Date(date+'T12:00:00'))/864e5);
/** The newest value before a day, for a measure that is not taken every day. */
export function lastKnown(days,date,value){const d=days.filter(d=>d.date<date&&value(d)).sort((a,b)=>a.date<b.date?1:-1)[0];return d?{date:d.date,value:value(d)}:null;}
/** What is usual, from the other days. Needs four of them. */
export function usual(days,date,value){const v=days.filter(d=>d.date!==date).map(value).filter(Boolean);return v.length<4?0:mean(v);}
/** A walk for the steps still missing, at a hundred steps a minute, in steps of five minutes. */
export const walk=left=>left>0?Math.max(5,Math.ceil(left/100/5)*5):0;

export {mean};
