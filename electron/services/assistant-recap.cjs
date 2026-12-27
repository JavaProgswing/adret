// Numeric answers are rendered from the same calendar ranges as Progress.
const wrapped=require('./wrapped.cjs');
const attention=require('./attention.cjs');
const day=require('./workspace.cjs').day;
function format(t){
  const n=Math.round(t||0);
  return [Math.floor(n/3600)?Math.floor(n/3600)+'h':'',Math.floor(n%3600/60)?Math.floor(n%3600/60)+'m':'',n%60?n%60+'s':''].filter(Boolean).join(' ')||'0m';
}
const label=s=>String(s).replace(/[\r\n]/g,' ').replace(/[\\*_[\]<>~\x60]/g,'\\$&').slice(0,150);
function range(text,value){
  const period=/\b(month|monthly)\b/i.test(text)?'month':/\b(week|weekly)\b/i.test(text)?'week':/\b(today|yesterday|day|daily)\b/i.test(text)?'day':value.period||'day';
  let date=/\b(today|this week|this month|yesterday)\b/i.test(text)?day():value.date;
  if(/\b(last (?:week|month)|yesterday)\b/i.test(text))date=wrapped.bounds(period,day()).prev;
  return {date,period};
}
const isRecap=text=>/^(?:(?:please|can you|could you|give me|show me|make|generate|a|my|quick|ai|daily|weekly|monthly|today['’]s) )*(?:recap|wrapped|summary|summari[sz]e (?:my |the )?(?:day|week|month|today|yesterday))\b/i.test(text)
  &&!/\b(?:note|notes|file|book|lecture|code|article|conversation|chat|paper|above|this text)\b/i.test(text)&&text.length<190;
// Only what happened. A line of zeros says nothing.
function numbers(s){
  const t=s.seconds_including_live,some=(n,text)=>n?[text]:[];
  const count=(n,one)=>some(n,n+' '+one+(n===1?'':'s'));
  const time=[...some(t.productive,format(t.productive)+' focused'),...some(t.rest,format(t.rest)+' on breaks'),...some(t.leisure,format(t.leisure)+' leisure')];
  const done=[...count(s.completed_tasks,'task').map(x=>x+' finished'),...count(s.area_checkins_done,'plan area').map(x=>x+' done'),...count(s.distinct_logged_solves,'problem').map(x=>x+' solved')];
  const lines=['**'+(s.from===s.to?s.to:s.from+' – '+s.to)+'**',...some(time.length,time.join(' · ')),...some(done.length,done.join(' · '))];
  if(lines.length===1)lines.push('No timers or finished tasks.');
  const results=[...s.recent_completed,...s.completed_projects].slice(0,3);
  if(results.length)lines.push('**Finished**  \n'+results.map(label).join(' · '));
  if(s.top_areas.length)lines.push('**Focus by area**  \n'+s.top_areas.map(a=>label(a.title)+' · '+format(a.seconds)).join('  \n'));
  return lines.join('\n\n');
}
function activityAnswer(message,value){
  if(!/\b(?:idle|screen time|how (?:long|much time)|time (?:spent|did i spend)|what (?:was i doing|did i do)|app usage|app activity)\b/i.test(message))return;
  const {period,date}=range(message,value);
  const {from,to}=wrapped.bounds(period,date);
  if(!attention.options().share||value.provider!=='local'){
    if(/\b(?:idle|screen time|app usage|app activity|brave)\b/i.test(message))return 'App summaries require a local chat and sharing in Settings → Activity tracking.';
    return;
  }
  const {items}=attention.between(from,to);
  const lower=' '+message.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu,' ')+' ';
  const app=items.find(a=>a.app&&lower.includes(' '+a.app.toLowerCase()+' '));
  if(!app&&/\bbrave\b/i.test(message))return 'No Brave samples for '+(from===to?to:from+' – '+to)+'.';
  if(!app&&!/\b(?:app usage|app activity|screen time|idle)\b/i.test(message))return;
  if(!app&&/\b(?:on|in|using)\s+\w+/i.test(message)&&!/\b(?:all apps|my (?:computer|pc)|this (?:week|month))\b/i.test(message))return;
  const list=app?[app]:items.slice(0,5);
  const total=app||items.reduce((a,i)=>({active:a.active+i.active,idle:a.idle+i.idle}),{active:0,idle:0});
  if(!list.length)return 'No activity samples for this period. Check Settings → Activity tracking.';
  const rows=app?app.topics.slice(0,5).map(t=>({...t,app:t.name})):list;
  return ['**'+(app?label(app.app):'App activity')+' · '+(from===to?to:from+' – '+to)+'**',
    format((total.active+total.idle)/1000)+' sampled · '+format(total.active/1000)+' active · '+format(total.idle/1000)+' idle',
    rows.map(t=>label(t.app)+' · '+format(t.active/1000)+' active · '+format(t.idle/1000)+' idle').join('  \n'),
    'Idle means no input. Reading or watching a lecture can count as idle.'].join('\n\n');
}
function reply(value,evidence){
  const lines=[numbers(evidence.wrapped)];
  if(value.period!=='week'&&value.period!=='month'){
    const recap=require('./day-recap.cjs'),state=recap.state(value.date),left=recap.line(state);
    if(left)lines.push(left);
    if(state.open.length)lines.push('**Still open**  \n'+state.open.slice(0,4).map(t=>label(t.title)).join('  \n'));
  }
  return {ok:true,provider:'local',model:'Recorded totals',content:lines.join('\n\n')};
}
module.exports={range,isRecap,activityAnswer,reply,numbers};
