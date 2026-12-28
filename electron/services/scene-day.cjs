// What today is like, so the scenery can fit it: a contest, something due, a day off, a long day before.
const db=require('./db.cjs');
const schedule=require('./workspace-schedule.cjs');
const {day}=require('./workspace.cjs');

/** Open tasks due by the end of today, the most important first, by title. */
function dueToday(d,today){
  const on=t=>day(new Date(t.deadline.length===10?t.deadline+'T12:00:00':t.deadline));
  return d.prepare("SELECT title,deadline FROM tasks WHERE completed=0 AND COALESCE(kind,'task')='task' AND deadline IS NOT NULL ORDER BY COALESCE(priority,3),deadline").all()
    .filter(t=>on(t)<=today).slice(0,12).map(t=>t.title);
}
function sceneDay(now=new Date()){
  const d=db._db(),today=day(now),before=new Date(now);before.setDate(before.getDate()-1);
  const classes=(require('./timetable.cjs').today().classes||[]).filter(c=>c.override_status!=='cancelled').length;
  const paused=schedule.breaksOn(today).length>0;
  return {
    date:today,
    contest:require('./contests.cjs').events(today).length>0,
    due:dueToday(d,today),
    classes:paused?0:classes,
    off:paused||!classes&&[0,6].includes(now.getDay()),
    focus:Math.round(d.prepare("SELECT COALESCE(sum(minutes),0) m FROM activity_sessions WHERE source='timer' AND category='productive' AND date=?").get(day(before)).m),
  };
}
module.exports={sceneDay};
