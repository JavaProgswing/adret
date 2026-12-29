// Days as the squares of a heatmap: a column for every week, a row for every weekday, and how strong a value looks.
import {gap,shift} from './fitness.mjs';

const weekday=date=>(new Date(date+'T12:00:00').getDay()+6)%7;
/** Whole weeks from Monday that end with today: at least half a year, at most a year. `names` marks where a month starts. */
export function weeks(first,today){
  const end=shift(today,6-weekday(today)),since=Math.ceil((gap(first,end)+1)/7),n=Math.min(53,Math.max(26,since));
  const from=shift(end,1-n*7),cols=Array.from({length:n},(_,i)=>Array.from({length:7},(_,d)=>shift(from,i*7+d))),names=[];
  cols.forEach((c,i)=>{
    const start=c.find(d=>d.endsWith('-01'))||(i?'':c[0]);
    if(!start||start>today)return;
    // A month that only shows its last days has no room for its name.
    if(names.length&&i-names.at(-1).at<3)names.pop();
    names.push({at:i,name:new Date(start+'T12:00:00').toLocaleDateString('en-GB',{month:'short'})});
  });
  return {cols,names};
}
export const LEVELS=5;
/** The goal, as long as one day in ten reaches it. A goal out of reach would leave every day in one weak shade. */
export const inReach=(values,goal)=>{const s=values.filter(v=>v>0);return goal&&s.filter(v=>v>=goal).length*10>=s.length?goal:0;};
/**
 * From 1 to 5, or 0 for nothing. With a `goal` the strongest means reached, counted from `from`. Without one, every
 * shade gets a fifth of the values, so a few odd days cannot push all others into one. Days that hardly differ stay alike.
 */
export function scale(values,goal=0,from=0){
  if(goal)return {level:v=>!(v>0)?0:v>=goal?LEVELS:Math.min(LEVELS-1,Math.max(1,1+Math.floor((v-from)/(goal-from)*(LEVELS-1)))),low:from,high:goal};
  const s=values.filter(v=>v>0).sort((a,b)=>a-b);if(!s.length)return {level:()=>0,low:0,high:0};
  const at=q=>s[Math.floor((s.length-1)*q)],low=at(.05),high=Math.max(at(.95),low*1.15),apart=at(.95)>=low*1.15;
  const cuts=[1,2,3,4].map(i=>apart?s[Math.ceil((s.length-1)*i/LEVELS)]:low+(high-low)*i/LEVELS);
  // A value many days share sits on several cuts: it gets the shade in their middle.
  return {level:v=>v>0?1+Math.round((cuts.filter(c=>v>c).length+cuts.filter(c=>v>=c).length)/2):0,low,high};
}
const mean=v=>v.reduce((a,b)=>a+b,0)/v.length;
/** The last thirty full days in short: their average, how it was before, the weekday that stands out, and the peak. */
export function month(days,read,today,goal=0){
  const of=(from,to)=>days.filter(d=>d.date<=shift(today,-from)&&d.date>shift(today,-to)).map(d=>({date:d.date,value:read(d)||0})).filter(d=>d.value>0);
  const now=of(1,31),was=of(31,61);if(!now.length)return null;
  const by=Array.from({length:7},(_,i)=>of(1,92).filter(d=>weekday(d.date)===i).map(d=>d.value)),means=by.map(v=>v.length>=3?mean(v):0),best=Math.max(...means);
  return {days:now.length,avg:mean(now.map(d=>d.value)),before:was.length>=5&&now.length>=5?mean(was.map(d=>d.value)):0,met:goal?now.filter(d=>d.value>=goal).length:0,
    peak:now.reduce((a,b)=>b.value>a.value?b:a),weekday:best&&means.filter(Boolean).length>=5&&best>=mean(means.filter(Boolean))*1.06?{day:means.indexOf(best),value:best}:null};
}
