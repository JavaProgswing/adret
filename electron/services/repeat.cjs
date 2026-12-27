// Repeat rules, joined with "|": daily, weekdays, every:3 (days), weekly:mon,
// biweekly:sat, monthly:15, and day:2 for a college day order.
const DAYS=['sun','mon','tue','wed','thu','fri','sat'];
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const noon=date=>new Date(date+'T12:00:00');
const plus=(date,n)=>{const d=noon(date);d.setDate(d.getDate()+n);return iso(d);};
function clean(rule){
  const parts=[...new Set(String(rule||'').toLowerCase().split('|').map(s=>s.trim()))].filter(p=>{
    if(p==='daily'||p==='weekdays')return true;
    const [kind,value]=p.split(':'),n=Number(value);
    if(kind==='weekly'||kind==='biweekly')return DAYS.includes(value);
    if(!Number.isInteger(n)||n<1)return false;
    return kind==='every'?n<=365:kind==='monthly'?n<=31:kind==='day'?n<=7:false;
  });
  return parts.join('|')||null;
}
/** The next matching date after `after` (YYYY-MM-DD), or null. `orderOf(date)` gives the college day order. */
function next(rule,after,orderOf){
  const parts=clean(rule)?.split('|')||[];
  let best=null;
  const take=date=>{if(date&&(!best||date<best))best=date;};
  for(const part of parts){
    const [kind,value]=part.split(':');
    if(kind==='daily')take(plus(after,1));
    else if(kind==='every')take(plus(after,+value));
    else if(kind==='monthly'){
      const from=noon(after);
      for(let m=0;m<3;m++){
        const last=new Date(from.getFullYear(),from.getMonth()+m+1,0,12).getDate();
        const date=iso(new Date(from.getFullYear(),from.getMonth()+m,Math.min(+value,last),12));
        if(date>after){take(date);break;}
      }
    }else for(let n=1;n<=40;n++){
      const date=plus(after,n),wd=noon(date).getDay();
      const hit=kind==='weekdays'?wd%6!==0:kind==='day'?orderOf?.(date)===+value:DAYS[wd]===value;
      if(!hit)continue;
      take(kind==='biweekly'&&DAYS[noon(after).getDay()]===value?plus(date,7):date);
      break;
    }
  }
  return best;
}
/** Same time of day on a new date. A date without a time stays without one. */
function moveTo(deadline,date){
  if(!deadline||String(deadline).length===10)return date;
  const d=new Date(deadline),[y,m,n]=date.split('-').map(Number);
  if(!Number.isFinite(+d))return date;
  d.setFullYear(y,m-1,n);
  return d.toISOString();
}
module.exports={DAYS,clean,next,moveTo,iso,plus};
