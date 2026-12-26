// Local calendar days and finished timers only. Never infer work from an
// open window. Recompute from source rows so edits and deletes are reflected.
const db=require('./db.cjs');
const {day}=require('./workspace.cjs');
const {settings}=require('./workspace-schedule.cjs');

function shift(date,n){
  const d=new Date(date+'T12:00:00');
  d.setDate(d.getDate()+n);
  return day(d);
}
const kind=d=>[0,6].includes(d.getDay())?'weekend':'weekday';
const minute=d=>60*d.getHours()+d.getMinutes();
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const median=ns=>{
  const sorted=[...ns].sort((a,b)=>a-b);
  const mid=Math.floor(sorted.length/2);
  return Math.round((sorted[mid]+sorted[sorted.length-1-mid])/2);
};
const exists=(d,name)=>d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

function history(date){
  const d=db._db(),from=shift(date,-28);
  if(!exists(d,'timer_segments'))return [];
  // Group midnight fragments back into a single block and discard partial
  // timers. Use the local start day to group weekday and weekend habits.
  return d.prepare(`SELECT m.block_start AS start,sum(m.seconds) AS seconds
    FROM timer_segments m JOIN activity_sessions a ON a.id=m.activity_id
    WHERE a.category='productive' AND a.source='timer' AND m.reason IN ('completed','expired')
      AND a.date>=? AND a.date<?
    GROUP BY m.block_start HAVING sum(m.seconds)>=300 AND sum(m.seconds)>=max(m.planned_seconds)`)
    .all(from,date).map(r=>({...r,at:new Date(r.start)})).filter(r=>Number.isFinite(+r.at)&&day(r.at)>=from&&day(r.at)<date);
}
function preferred(rows,key,pref){
  const candidates=rows.filter(r=>kind(r.at)===key&&clock(minute(r.at))>=pref[key+'_start']&&clock(minute(r.at))<pref[key+'_end']);
  let best;
  for(let left=0;left<1440;left+=15){
    const perDay=new Map();
    for(const r of candidates){
      if(minute(r.at)<left||minute(r.at)>=left+60)continue;
      const date=day(r.at);
      if(!perDay.has(date)||r.start<perDay.get(date).start)perDay.set(date,r);
    }
    if(perDay.size<3||best&&perDay.size<=best.days)continue;
    const examples=[...perDay.values()];
    const typical=median(examples.map(r=>minute(r.at)));
    best={days:perDay.size,at:clock(typical),minute:typical,
      minutes:Math.max(5,Math.min(90,5*Math.round(median(examples.map(r=>r.seconds))/300)))};
  }
  return best||null;
}
function rhythm(date=day()){
  const rows=history(date),pref=settings();
  return {from:shift(date,-28),to:shift(date,-1),blocks:rows.length,
    days:new Set(rows.map(r=>day(r.at))).size,
    weekday:preferred(rows,'weekday',pref),weekend:preferred(rows,'weekend',pref)};
}
function feedback(now){
  const d=db._db();
  if(!exists(d,'accountability_events'))return 0;
  const since=new Date(shift(day(now),-14)+'T00:00:00').toISOString();
  const responses=d.prepare(`SELECT p.at FROM accountability_events r
    JOIN accountability_events p ON p.id=json_extract(r.data,'$.eventId')
    WHERE r.type='reminder_response' AND p.type='work_prompt'
    AND json_extract(r.data,'$.action') IN ('dismiss','snooze')
    AND p.at>=? AND p.at<?`).all(since,new Date(day(now)+'T00:00:00').toISOString());
  return new Set(responses.map(r=>new Date(r.at)).filter(d=>kind(d)===kind(now)&&d.getHours()===now.getHours()).map(d=>day(d))).size;
}
function timing(now,last,interval){
  const slot=rhythm(day(now))[kind(now)],delta=slot?slot.minute-minute(now):null;
  const avoided=feedback(now);
  // Delay only ordinary work prompts. Never extend the user's working hours
  // or accelerate a reminder. Breaks, return prompts and explicit checks are separate.
  const waitForSlot=slot&&delta>0&&delta<=45;
  const backoff=avoided>=2&&last&&+now-Date.parse(last.at)<Math.min(120,interval*2)*60000;
  return {defer:!!(waitForSlot||backoff),avoided,slot:slot&&delta<=0&&delta>=-30?slot:null};
}
module.exports={shift,rhythm,timing};
