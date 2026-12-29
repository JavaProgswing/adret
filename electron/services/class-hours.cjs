// When classes were on any day, also before the timetable last changed. The app only holds the timetable of now, so
// each one is put aside with the days it was used for as soon as another takes its place.
const db=require('./db.cjs');
const KEY='timetable.kept';
const minutesOf=time=>{const [h,m]=String(time||'').split(':').map(Number);return h*60+(m||0);};
const yesterday=date=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()-1);return require('./workspace.cjs').day(d);};

/** `{from, rows, past:[{from,to,rows}]}`. Looks whether the timetable changed, so it is called every day. */
function kept(today){
  const rows=db._db().prepare('SELECT day_order,start_time,end_time,subject FROM classes ORDER BY day_order,start_time,subject').all();
  let was=null;try{was=JSON.parse(db.getSetting(KEY)||'null');}catch{/* starts over */}
  if(was&&JSON.stringify(was.rows)===JSON.stringify(rows))return was;
  // The first one ever seen counts for the days before it as well.
  const past=[...was?.past||[]];
  if(was?.rows.length&&was.from<today)past.push({from:was.from,to:yesterday(today),rows:was.rows});
  const now={from:was?today:'',rows,past:past.slice(-12)};
  db.setSetting(KEY,JSON.stringify(now));
  return now;
}
/** The classes of a date as [from, to, name], in minutes after midnight. */
function on(date,today=require('./workspace.cjs').day()){
  const timetable=require('./timetable.cjs'),all=kept(today),old=date<all.from&&all.past.findLast(p=>date>=p.from&&date<=p.to);
  if(date<all.from&&!old)return [];
  const classes=old?timetable.on(date,old.rows):timetable.on(date);
  return classes.filter(c=>c.start_time&&c.end_time).map(c=>[minutesOf(c.start_time),minutesOf(c.end_time),c.subject||'Class']).filter(([a,b])=>b>a);
}
module.exports={on,kept,minutesOf};
