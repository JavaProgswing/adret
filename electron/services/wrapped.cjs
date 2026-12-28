// Calendar periods use the same local date boundaries as timer segments.
const db=require('./db.cjs');
const workspace=require('./workspace.cjs');
const {day}=workspace;
const kinds=['productive','rest','leisure'];
function shift(date,n){
  const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+n);return day(d);
}
function bounds(period='day',date=day(),now=new Date()){
  if(!['day','week','month'].includes(period)||typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||
      day(new Date(date+'T12:00:00'))!==date||date>day(now))throw Error('Choose a valid period ending today or earlier.');
  const start=new Date(date+'T12:00:00');
  if(period==='week')start.setDate(start.getDate()-(start.getDay()+6)%7);
  if(period==='month')start.setDate(1);
  const end=new Date(start);
  if(period==='month')end.setMonth(start.getMonth()+1,0);
  if(period==='week')end.setDate(start.getDate()+6);
  const from=day(start),to=day(end)>day(now)?day(now):day(end);
  return {period,from,to,prev:shift(from,-1),next:to<day(now)?shift(to,1):null};
}
function zero(){return {productive:0,rest:0,leisure:0};}
function liveOn(timer,date,now=new Date()){
  if(!timer||!kinds.includes(timer.category))return 0;
  const start=Date.parse(timer.started_at),end=start+(Number(timer.planned_minutes)+Number(timer.extended_minutes||0))*60000;
  const midnight=new Date(date+'T00:00:00'),until=new Date(midnight);
  until.setDate(until.getDate()+1);
  const elapsedAt=at=>Math.max(0,Math.floor((Math.min(at,end,+now)-start)/1000));
  return (elapsedAt(+until)-elapsedAt(+midnight))||0;
}
function snapshot(input={},now=new Date()){
  const range=bounds(input.period,input.date??day(now),now);
  const {from,to}=range,d=db._db();
  const exists=name=>!!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const days=new Map();
  for(let date=from;date<=to;date=shift(date,1))days.set(date,{date,...zero(),tasks:0,solved:0});
  const totals=zero(),blocks=new Map(),areas=new Map();
  const timer=db.getActiveTimer?.();
  const links=exists('timer_segments');
  const rows=d.prepare("SELECT s.date,s.category,s.started_at,"+(links?"m.block_start,m.lane_id,COALESCE(m.seconds,round(s.minutes*60))":"NULL block_start,NULL lane_id,round(s.minutes*60)")+
    " AS seconds FROM activity_sessions s "+(links?"LEFT JOIN timer_segments m ON m.activity_id=s.id ":"")+
    "WHERE s.source='timer' AND s.date BETWEEN ? AND ?").all(from,to);
  for(const r of rows){
    if(!kinds.includes(r.category)||!days.has(r.date)||((r.block_start||r.started_at)===timer?.started_at))continue;
    days.get(r.date)[r.category]+=r.seconds;
    if(r.category==='productive'){
      const block=r.block_start||r.started_at;
      blocks.set(block,(blocks.get(block)||0)+r.seconds);
      if(r.lane_id)areas.set(r.lane_id,(areas.get(r.lane_id)||0)+r.seconds);
    }
  }
  const liveSeconds=timer?liveOn(timer,day(now),now):0;
  const running=liveSeconds>0&&to===day(now);
  if(timer)for(const row of days.values()){
    const seconds=liveOn(timer,row.date,now);
    if(seconds)row[timer.category]+=seconds;
  }
  for(const row of days.values())for(const k of kinds)totals[k]+=row[k];
  const completed=d.prepare("SELECT title,date(completed_at,'localtime') AS date FROM tasks WHERE completed=1 AND date(completed_at,'localtime') BETWEEN ? AND ? ORDER BY completed_at DESC").all(from,to);
  for(const t of completed)days.get(t.date).tasks++;
  const attempts=exists('practice_attempts')?d.prepare("SELECT day,slug,verdict FROM practice_attempts WHERE day BETWEEN ? AND ? ORDER BY attempted_at").all(from,to):[];
  const solved=new Set();
  for(const a of attempts)if(a.verdict==='solved'&&!solved.has(a.slug)){solved.add(a.slug);days.get(a.day).solved++;}
  const goals=exists('workspace_progress')?d.prepare("SELECT count(*) AS n FROM workspace_progress WHERE date BETWEEN ? AND ? AND status='done'").get(from,to).n:0;
  const projects=exists('workspace_lane_finishes')?d.prepare("SELECT l.title,f.date FROM workspace_lane_finishes f JOIN workspace_lanes l ON l.id=f.lane_id WHERE f.date BETWEEN ? AND ? AND l.status='completed' AND l.kind IN ('project','hackathon') ORDER BY f.date DESC").all(from,to):[];
  const areasById=exists('workspace_lanes')?new Map(d.prepare('SELECT id,title FROM workspace_lanes').all().map(l=>[l.id,l.title])):new Map();
  if(timer?.category==='productive'&&exists('focus_intentions')&&d.prepare('PRAGMA table_info(focus_intentions)').all().some(c=>c.name==='lane_id')){
    const id=d.prepare('SELECT lane_id FROM focus_intentions WHERE started_at=?').get(timer.started_at)?.lane_id;
    const elapsed=[...days.values()].reduce((n,d)=>n+liveOn(timer,d.date,now),0);
    if(id&&elapsed)areas.set(id,(areas.get(id)||0)+elapsed);
  }
  const topAreas=[...areas].filter(([id])=>areasById.has(id)).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([id,seconds])=>({title:areasById.get(id),seconds}));
  const focusDays=[...days.values()].filter(d=>d.productive>0);
  const best=focusDays.slice().sort((a,b)=>b.productive-a.productive)[0]||null;
  // The period before, up to the same day, so a week still running is compared fairly.
  const past=bounds(input.period,range.prev,now),until=shift(past.from,days.size-1),pastTo=until<past.to?until:past.to;
  const before={from:past.from,to:pastTo,seconds:d.prepare("SELECT COALESCE(sum("+(links?"COALESCE(m.seconds,round(s.minutes*60))":"round(s.minutes*60)")+"),0) AS n FROM activity_sessions s "+
    (links?"LEFT JOIN timer_segments m ON m.activity_id=s.id ":"")+"WHERE s.source='timer' AND s.category='productive' AND s.date BETWEEN ? AND ?").get(past.from,pastTo).n,
    tasks:d.prepare("SELECT count(*) AS n FROM tasks WHERE completed=1 AND date(completed_at,'localtime') BETWEEN ? AND ?").get(past.from,pastTo).n};
  const activity={active:0,idle:0},apps=[];
  if(exists('attention_samples')){
    const start=+new Date(from+'T00:00:00'),end=+new Date(shift(to,1)+'T00:00:00');
    const samples=d.prepare('SELECT app AS name,sum(max(0,min(idle_from,?)-max(start_ms,?))) AS active,sum(max(0,min(end_ms,?)-max(idle_from,?))) AS idle FROM attention_samples WHERE end_ms>? AND start_ms<? GROUP BY app ORDER BY active DESC').all(end,start,end,start,start,end);
    for(const row of samples){
      activity.active+=row.active;activity.idle+=row.idle;
      apps.push({name:row.name,active:Math.round(row.active/1000),idle:Math.round(row.idle/1000)});
    }
    activity.active=Math.round(activity.active/1000);activity.idle=Math.round(activity.idle/1000);
  }
  const routine={wake:[],windDown:[],opened:[],closed:[],hidden:[],suspended:[],resumed:[],firstInput:[]};
  if(exists('routine_events')){
    const types={wake_done:'wake',sleep_done:'windDown',app_open:'opened',app_close:'closed',window_hidden_to_tray:'hidden',desktop_resume:'resumed',desktop_suspend:'suspended',first_activity:'firstInput'};
    for(const e of d.prepare("SELECT date,kind,at,CASE WHEN json_valid(payload) THEN json_extract(payload,'$.automatic') END AS automatic FROM routine_events WHERE date BETWEEN ? AND ? ORDER BY at").all(from,to)){
      const k=e.kind==='wake_done'&&e.automatic?'firstInput':types[e.kind];
      if(!Object.hasOwn(routine,k)||!Number.isFinite(Date.parse(e.at)))continue;
      if(['wake','windDown','firstInput'].includes(k)&&routine[k].some(v=>v.date===e.date))continue;
      routine[k].push({date:e.date,at:e.at});
    }
  }
  return {...range,...(range.to===day(now)&&input.withRhythm?{rhythm:require('./patterns.cjs').rhythm(day(now))}:{}),days:[...days.values()],totals,before,longest:Math.max(0,...blocks.values()),blocks:blocks.size,focusDays:focusDays.length,best,
    projects,tasks:completed.length,finished:completed.slice(0,5).map(t=>t.title),goals,solved:solved.size,attempts:attempts.length,
    goalMinutes:Math.max(0,Number(db.getSetting('home.focusGoal'))||0),topAreas,apps,activity,routine,live:running?{category:timer.category,seconds:liveSeconds}:null};
}
function context(s,withActivity=false){
  const durations=Object.fromEntries(kinds.map(k=>[k,Math.floor(s.totals[k]/3600)+'h '+Math.floor(s.totals[k]%3600/60)+'m '+s.totals[k]%60+'s']));
  return {period:s.period,from:s.from,to:s.to,seconds_including_live:s.totals,durations,focus_days:s.focusDays,
    projects_finished:s.projects.length,completed_projects:s.projects.slice(0,4).map(p=>p.title.slice(0,90)),
    recent_completed:s.finished.map(t=>t.slice(0,100)),top_areas:s.topAreas.map(a=>({title:a.title.slice(0,100),seconds:a.seconds})),
    finished_focus_sessions:s.blocks,completed_tasks:s.tasks,area_checkins_done:s.goals,
    practice_attempts:s.attempts,distinct_logged_solves:s.solved,best_focus_day:s.best?.date||null,
    ...(s.goalMinutes?{current_goal_minutes:s.goalMinutes,days_at_current_goal:s.days.filter(d=>d.productive>=s.goalMinutes*60).length}:{}),
    ...(withActivity?{sampled_seconds:s.activity,top_apps_seconds:s.apps.slice(0,4),app_opens:s.routine.opened.length,app_closes:s.routine.closed.length,hidden_to_tray:s.routine.hidden.length,pc_suspends:s.routine.suspended.length,pc_resumes:s.routine.resumed.length}:{})};
}
module.exports={bounds,snapshot,context,liveOn};
