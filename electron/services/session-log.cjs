// A live timer is already durable in live_timer. Only finished spans belong in
// activity_sessions. Keep seconds separately so short sessions do not round away.
const db = require('./db.cjs');
const localDay = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
const initialized = new WeakSet();
function connection() {
  const d = db._db();
  if (initialized.has(d)) return d;
  d.exec(`CREATE TABLE IF NOT EXISTS timer_segments (
    activity_id INTEGER PRIMARY KEY REFERENCES activity_sessions(id) ON DELETE CASCADE,
    block_start TEXT NOT NULL, seconds INTEGER NOT NULL, planned_seconds INTEGER NOT NULL,
    reason TEXT NOT NULL, task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    lane_id INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_timer_block ON timer_segments(block_start);
  CREATE INDEX IF NOT EXISTS idx_timer_task ON timer_segments(task_id);
  CREATE INDEX IF NOT EXISTS idx_timer_start ON activity_sessions(source,started_at);`);
  initialized.add(d);
  return d;
}

function record(timer, reason, now=Date.now(), laneId=null) {
  const d=connection();
  const start=Date.parse(timer.started_at);
  const plannedSeconds=(Number(timer.planned_minutes)+Number(timer.extended_minutes||0))*60;
  if (!Number.isFinite(start)||!Number.isSafeInteger(plannedSeconds)||plannedSeconds<=0) throw Error('Invalid timer');
  const seconds=Math.min(plannedSeconds,Math.max(0,Math.floor((now-start)/1000)));
  if (!seconds) return null;
  const end=start+seconds*1000;
  const category=timer.category||db.categoryForTimerKind(timer.kind);
  const note=[timer.description, '('+reason+')'].filter(Boolean).join(' ');
  return d.transaction(()=>{
    let cursor=start,id;
    while (cursor<end) {
      const date=new Date(cursor);
      const midnight=new Date(date.getFullYear(),date.getMonth(),date.getDate()+1).getTime();
      const until=Math.min(midnight,end);
      // Split by the local calendar (including short and long DST days).
      const part=Math.floor((until-start)/1000)-Math.floor((cursor-start)/1000);
      const at=cursor===start?timer.started_at:date.toISOString();
      if (part>0) {
        const values=[localDay(date),timer.title||timer.kind||'Timer',timer.kind||null,category,at,new Date(until).toISOString(),part/60,note];
        // Upgrades may find an old partial checkpoint at this timestamp.
        id=d.prepare("SELECT id FROM activity_sessions WHERE source='timer' AND started_at=?").get(at)?.id;
        if (id) {
          d.prepare(`UPDATE activity_sessions SET date=?,app=?,window_title=?,category=?,started_at=?,ended_at=?,minutes=?,note=? WHERE id=?`).run(...values,id);
        } else {
          id=Number(d.prepare(`INSERT INTO activity_sessions(source,date,app,window_title,category,started_at,ended_at,minutes,note)
            VALUES('timer',?,?,?,?,?,?,?,?)`).run(...values).lastInsertRowid);
        }
        d.prepare(`INSERT OR REPLACE INTO timer_segments(activity_id,block_start,seconds,planned_seconds,reason,task_id,lane_id)
          VALUES(?,?,?,?,?,?,?)`).run(id,timer.started_at,part,plannedSeconds,reason,timer.task_id||null,laneId);
      }
      cursor=until;
    }
    return {id,seconds,minutes:seconds/60,ended_at:new Date(end).toISOString()};
  })();
}

function history(from,to) {
  const d=connection();
  const rows=d.prepare(`SELECT s.id,s.date,s.app AS title,s.category,s.started_at,s.ended_at,s.minutes,
    COALESCE(m.block_start,s.started_at) AS block_start, COALESCE(m.seconds,ROUND(s.minutes*60)) AS seconds,
    COALESCE((SELECT MAX(a.ended_at) FROM timer_segments b JOIN activity_sessions a ON a.id=b.activity_id WHERE b.block_start=m.block_start),s.ended_at) AS block_end,
    m.planned_seconds, m.reason, m.lane_id, COALESCE(m.task_id,f.task_id) AS task_id,
    f.outcome,f.result,f.reviewed_at,f.last_checkin,t.completed AS task_done,t.title AS task_title,t.estimated_minutes
    FROM activity_sessions s LEFT JOIN timer_segments m ON m.activity_id=s.id
    LEFT JOIN focus_intentions f ON f.started_at=COALESCE(m.block_start,s.started_at)
    LEFT JOIN tasks t ON t.id=COALESCE(m.task_id,f.task_id)
    WHERE s.source='timer' AND s.date BETWEEN ? AND ?
      AND NOT EXISTS (SELECT 1 FROM live_timer l WHERE l.started_at=s.started_at AND m.activity_id IS NULL)
    ORDER BY s.started_at DESC,s.id DESC`).all(from,to);
  require('./attention.cjs').reviews(rows);
  const completed=d.prepare(`SELECT id,title,completed_at FROM tasks WHERE completed=1
    AND date(completed_at,'localtime') BETWEEN ? AND ? ORDER BY completed_at DESC`).all(from,to);
  const totals={productive:0,rest:0,leisure:0};
  const focused=new Set();
  for (const row of rows) {
    if(Object.hasOwn(totals,row.category)) totals[row.category]+=Number(row.seconds)||0;
    if(row.category==='productive') focused.add(row.block_start);
  }
  // Where saved time begins, and the last saved day before this range, so older days are easy to reach.
  const edge=d.prepare("SELECT MIN(date) AS first,MAX(CASE WHEN date<? THEN date END) AS before FROM activity_sessions WHERE source='timer'").get(from);
  return {rows,completed,totals,minutes:totals.productive/60,blocks:focused.size,first:edge.first,before:edge.before};
}

// Do not equate a task's elapsed time with completion or progress percentage.
function taskTotals() {
  return Object.fromEntries(connection().prepare(`SELECT COALESCE(m.task_id,f.task_id) AS task,
      SUM(COALESCE(m.seconds,ROUND(s.minutes*60))) AS seconds
    FROM activity_sessions s LEFT JOIN timer_segments m ON m.activity_id=s.id
    LEFT JOIN focus_intentions f ON f.started_at=COALESCE(m.block_start,s.started_at)
    WHERE s.source='timer' AND s.category='productive' AND COALESCE(m.task_id,f.task_id) IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM live_timer l WHERE l.started_at=s.started_at AND m.activity_id IS NULL)
    GROUP BY COALESCE(m.task_id,f.task_id)`).all().map(r=>[r.task,r.seconds]));
}

function areaTotals(from,to) {
  return connection().prepare(`SELECT s.date,m.lane_id,SUM(m.seconds) AS timer_seconds
    FROM timer_segments m JOIN activity_sessions s ON s.id=m.activity_id
    WHERE m.lane_id IS NOT NULL AND s.category='productive' AND s.date BETWEEN ? AND ?
    GROUP BY s.date,m.lane_id`).all(from,to);
}
// Restrict the displayed elapsed time, but resume from the entire original block.
function lastHour(now=Date.now()){
  const cutoff=now-3600000;
  const data=history(localDay(new Date(cutoff)),localDay(new Date(now)));
  const rows=[],totals={productive:0,rest:0,leisure:0},blocks=new Set();
  for(const r of data.rows){
    const from=Date.parse(r.started_at),to=Date.parse(r.ended_at);
    if(!(from<now&&to>cutoff))continue;
    const seconds=Math.min(r.seconds,Math.ceil((Math.min(to,now)-Math.max(cutoff,from))/1000));
    if(seconds<=0)continue;
    rows.push({...r,seconds,minutes:seconds/60,clipped:seconds<r.seconds});
    if(Object.hasOwn(totals,r.category))totals[r.category]+=seconds;
    if(r.category==='productive')blocks.add(r.block_start);
  }
  const completed=data.completed.filter(t=>Date.parse(t.completed_at)>=cutoff&&Date.parse(t.completed_at)<=now);
  return {rows,completed,totals,minutes:totals.productive/60,blocks:blocks.size};
}
module.exports={lastHour,record,history,taskTotals,areaTotals};
