// "finish lab report tomorrow 1h p1 @class" → a task with its due day, length,
// priority and category. Anything not understood stays in the title.
const actions=require('./assistant-actions.cjs');
const CATEGORIES={dsa:'DSA',lc:'DSA',academics:'Academics',class:'Academics',project:'Project',build:'Project',social:'Social',personal:'Personal',health:'Health',gym:'Health',leisure:'Leisure',deep:'Deep work',work:'Deep work'};
const LENGTH=/(^|\s)(?:for\s+)?(\d{1,3})\s*(h|hrs?|hours?|m|mins?|minutes?)(?=\s|$)/i;

function task(raw,now=new Date()){
  let rest=' '+String(raw||'').replace(/\s+/g,' ').trim()+' ';
  const out={title:'',due:null,minutes:null,priority:3,category:'Personal',kind:'task'};
  const take=(pattern,use)=>{const m=rest.match(pattern);if(m&&use(m)!==false)rest=rest.replace(m[0],' ');};
  take(/\s(?:due\s+)?in\s+(\d{1,3})\s*(m|mins?|minutes?|h|hrs?|hours?|days?)\b/i,m=>{
    const unit=/^h/i.test(m[2])?3600000:/^d/i.test(m[2])?86400000:60000,at=new Date(+now+m[1]*unit);
    out.due=unit===86400000?require('./workspace.cjs').day(at):at.toISOString();
  });
  take(/\sp([1-5])(?=\s)/i,m=>{out.priority=+m[1];});
  take(/\s!(task|habit|interest)(?=\s)/i,m=>{out.kind=m[1].toLowerCase();});
  take(/\s@([a-z]+)(?=\s)/i,m=>{const c=CATEGORIES[m[1].toLowerCase()];if(!c)return false;out.category=c;});
  if(/\slc(?=\s)/i.test(rest))out.category='DSA';
  take(LENGTH,m=>{out.minutes=Math.min(480,/^h/i.test(m[3])?m[2]*60:+m[2])||null;});
  let title=rest.trim();
  // "Sat scores" and "sun cream" are not dates; "due sat" and "saturday" are.
  const shortDay=/(?:^|\s)(mon|tue|wed|thu|fri|sat|sun)(?=\s|$)/i.test(title)&&!/\b(?:due|by|on|this|next|every)\s+(?:mon|tue|wed|thu|fri|sat|sun)\b/i.test(title);
  if(!out.due&&title&&!shortDay){
    const read=actions.propose('add task '+title,now);
    if(read?.title&&read.due){title=read.title;out.due=read.due.length===10?read.due:new Date(read.due).toISOString();}
  }
  out.title=title||String(raw||'').trim();
  return out;
}
/** "50m Two Sum" → a focus block. Twenty-five minutes unless a length is given. */
function focus(raw){
  let rest=' '+String(raw||'').trim()+' ',minutes=25;
  const m=rest.match(LENGTH);
  if(m){minutes=/^h/i.test(m[3])?m[2]*60:+m[2];rest=rest.replace(m[0],' ');}
  return {minutes:Math.max(5,Math.min(240,minutes)),title:rest.replace(/\s+/g,' ').trim()};
}
module.exports={task,focus};
