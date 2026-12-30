// What to press after an answer. Each line is one the assistant carries out itself, and it is
// only offered when it would change something.
const workspace=require('./workspace.cjs');
const db=require('./db.cjs');

function open(now){
  const today=workspace.day(now);
  const due=t=>t.deadline?workspace.day(new Date(t.deadline.length===10?t.deadline+'T12:00:00':t.deadline)):null;
  const tasks=workspace.list().tasks.filter(t=>!t.kind||t.kind==='task').map(t=>({...t,on:due(t)}));
  return {late:tasks.filter(t=>t.on&&t.on<today),soon:tasks.filter(t=>t.on&&t.on>=today&&t.on<=workspace.day(new Date(+now+2*86400000)))};
}
const short=s=>s.length>48?s.slice(0,46).trim()+'…':s;
/** Up to three lines, for the question that was asked and the kind of reply it got. */
function after(message,{exact,now=new Date()}={}){
  if(!exact)return [];
  const text=String(message).toLowerCase(),{late,soon}=open(now),out=[];
  const shown=[...String(exact).matchAll(/^\*\*(.+?)\*\*/gm)][0]?.[1]?.replace(/\\/g,'');
  const named=[...late,...soon].find(t=>t.title===shown);
  if(named&&!db.getActiveTimer?.())out.push({label:'Start '+Math.min(50,named.estimated_minutes||25)+' min',send:'Focus on '+named.title+' for '+Math.min(50,Math.max(5,named.estimated_minutes||25))+' min'},{label:'Break it down',send:'Break down '+named.title});
  if(/\b(?:behind|overdue|late|missed|due|off track)\b/.test(text)&&late.length)out.push({label:late.length===1?'Move '+short(late[0].title)+' to a day with room':'Give '+late.length+' overdue tasks new days',send:'Reschedule overdue tasks'});
  if(!named&&/\b(?:behind|overdue|due|free|calendar|schedule|have|time go)\b/.test(text)&&late.length+soon.length)out.push(/\btomorrow\b/.test(text)?{label:'Plan tomorrow',send:'Plan tomorrow'}:{label:'Plan the rest of my day',send:'Plan the rest of my day'});
  if(/\bwhere (?:did|does|is)\b/.test(text))out.push({label:'What am I behind on?',send:'What am I behind on?'});
  return out.slice(0,3);
}
module.exports={after};
