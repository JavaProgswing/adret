// Decides when a recap is worth a notification. The recap itself is read live on the
// Progress page, so nothing is written down and no model is involved.
const db=require('./db.cjs');
const workspace=require('./workspace.cjs');
const schedule=require('./workspace-schedule.cjs');
const wrapped=require('./wrapped.cjs');
const recap=require('./day-recap.cjs');
const reminders=require('./accountability.cjs');
const {plus}=require('./repeat.cjs');
const key='accountability.lastRecap';
const marker=period=>period==='day'?key:key+'.'+period;
const off=name=>['0','false'].includes(db.getSetting(name));

function enabled(prefs=reminders.preferences()){
  return prefs.enabled&&prefs.nightly&&!off('notifications.kind.evening')&&!off('notifications.kind.accountability');
}
function quiet(prefs,now,ctx){
  return !enabled(prefs)||ctx.idle||ctx.idleSeconds>120||db.getActiveTimer?.()||!reminders.permitted(now)||
    // Never a second notification right after a coaching card.
    reminders.recentPrompt(now)||reminders.blocked(now,ctx);
}
function due(now,ctx={}){
  const prefs=reminders.preferences();
  if(!prefs.daily||quiet(prefs,now,ctx))return;
  const clock=now.toTimeString().slice(0,5),today=workspace.day(now);
  // Recover a missed evening once the following morning.
  const date=clock>=prefs.recapAt?today:clock>='06:00'&&clock<'12:00'?plus(today,-1):null;
  if(!date||date<=String(db.getSetting(key)||'')||schedule.breaksOn(date).some(b=>b.scope==='all'))return;
  return date;
}
function calendarDue(period,now,ctx={}){
  const prefs=reminders.preferences();
  if(!['week','month'].includes(period)||!prefs[period+'ly']||now.getHours()<6||quiet(prefs,now,ctx))return;
  const today=workspace.day(now),range=wrapped.bounds(period,today,now);
  if(today>plus(range.from,2)||range.prev<=String(db.getSetting(marker(period))||''))return;
  return range.prev;
}
function totals(period,date){
  const now=wrapped.snapshot({period,date}),before=wrapped.snapshot({period,date:now.prev});
  const minutes=s=>Math.floor(s.totals.productive/60),change=minutes(now)-minutes(before);
  const said=[minutes(now)&&recap.span(minutes(now))+' focused',now.tasks&&now.tasks+(now.tasks===1?' task':' tasks')+' done',now.solved&&now.solved+' solved'].filter(Boolean).join(', ');
  return said?said+(minutes(before)&&Math.abs(change)>=5?'. '+recap.span(Math.abs(change))+(change>0?' more':' less')+' focus than the '+period+' before':'')+'.':'';
}
function tick(now=new Date(),ctx={},period='day'){
  const date=period==='day'?due(now,ctx):calendarDue(period,now,ctx);
  if(!date)return;
  const body=period==='day'?recap.line(recap.state(date,now)):totals(period,date);
  db.setSetting(marker(period),date);
  // A day with nothing left to do about it is not worth a notification.
  if(!body)return;
  const title=period!=='day'?'Your '+period:date===workspace.day(now)?'Close the day':'Yesterday';
  return {date,period,title,body};
}
/** One notification even when the month, week and day close together. */
function cycle(now=new Date(),ctx={}){
  return ['day','week','month'].map(period=>tick(now,ctx,period)).filter(Boolean).at(-1);
}
module.exports={enabled,due,calendarDue,tick,cycle};
