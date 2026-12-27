const db = require('./db.cjs');
const log = require('./session-log.cjs');
const initialized = new WeakSet();
function connection() {
  const d=db._db();
  if(initialized.has(d))return d;
  d.exec(`CREATE TABLE IF NOT EXISTS focus_intentions (
    started_at TEXT PRIMARY KEY, task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    title TEXT NOT NULL, outcome TEXT NOT NULL, checkin_minutes INTEGER NOT NULL DEFAULT 10,
    checked_at TEXT NOT NULL, last_checkin TEXT NOT NULL DEFAULT '',
    reviewed_at TEXT, result TEXT NOT NULL DEFAULT ''
  );`);
  if(!d.prepare('PRAGMA table_info(focus_intentions)').all().some(col=>col.name==='lane_id'))
    d.exec('ALTER TABLE focus_intentions ADD COLUMN lane_id INTEGER');
  initialized.add(d);
  return d;
}
function state() {
  const d=connection(),timer=db.getActiveTimer();
  const intention=timer?d.prepare('SELECT * FROM focus_intentions WHERE started_at=?').get(timer.started_at)||null:null;
  const pending=d.prepare('SELECT f.*,t.completed AS task_done FROM focus_intentions f LEFT JOIN tasks t ON t.id=f.task_id WHERE f.reviewed_at IS NULL AND f.started_at=(SELECT MAX(started_at) FROM focus_intentions WHERE started_at<>?)').get(timer?.started_at||'')||null;
  if(pending&&d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='timer_segments'").get()){
    const end=d.prepare("SELECT max(a.ended_at) until FROM activity_sessions a JOIN timer_segments s ON s.activity_id=a.id WHERE s.block_start=?").get(pending.started_at)?.until;
    if(end)pending.activity_review=require('./attention.cjs').summarize(require('./attention.cjs').spans(Date.parse(pending.started_at),Date.parse(end))).text;
  }
  return {timer,intention,pending};
}
function validate(input={}) {
  const mode=input.mode||'focus';
  if(!['focus','rest','leisure'].includes(mode))throw Error('Choose work, a break or leisure');
  const outcome=String(input.outcome||'').trim().slice(0,500);
  const title=String(input.title||'').trim().slice(0,180);
  if(!title||(mode==='focus'&&!outcome))throw Error('Choose a task and a clear finish condition');
  if(!Number.isInteger(input.planned_minutes)||input.planned_minutes<5||input.planned_minutes>240)throw Error('Choose a focus length between 5 and 240 minutes');
  if(![0,5,10,15,20].includes(input.checkin_minutes??10))throw Error('Choose a supported check-in interval');
  let task=null;
  if(input.task_id!=null){
    if(mode!=='focus')throw Error('Only work blocks can link a task');
    if(!Number.isSafeInteger(input.task_id))throw Error('Choose a valid task');
    task=connection().prepare('SELECT id,title,completed FROM tasks WHERE id=?').get(input.task_id);
    if(!task||task.completed)throw Error('Choose an open task');
  }
  let lane=null;
  // A task made from a project step has one owner. Count the same span toward
  // both, without creating another timer or marking the project finished.
  if(task){
    const d=connection();
    if(d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_lane_tasks'").get())
      lane=d.prepare("SELECT l.id FROM workspace_lane_tasks m JOIN workspace_lanes l ON l.id=m.lane_id WHERE m.task_id=? AND l.status='active'").get(task.id);
  }
  if(input.lane_id!=null){
    if(mode!=='focus'||task||!Number.isSafeInteger(input.lane_id))throw Error('Choose one task or plan area');
    lane=require('./workspace.cjs').list().lanes.find(l=>l.id===input.lane_id&&l.status==='active');
    if(!lane)throw Error('Choose an active plan area');
  }
  return {mode,lane_id:lane?.id||null,title:task?.title||lane?.title||title,outcome,task_id:task?.id||null,planned_minutes:input.planned_minutes,checkin_minutes:mode==='focus'&&require('./accountability.cjs').checksEnabled()?(input.checkin_minutes??10):0};
}
async function start(input,startTimer) {
  const data=validate(input);
  if(db.getActiveTimer())return {ok:false,error:'A timer is already running. Finish it before starting a new block.'};
  const shield=['off','relaxed','strict','locked'].includes(input.shield)?input.shield:undefined;
  const timer=await startTimer({...data,...(shield?{shield}:{}),kind:data.mode==='focus'?'task':data.mode,category:data.mode==='focus'?'productive':data.mode,description:data.outcome,preserveExisting:true});
  if(timer?.ok===false)return timer;
  if(!timer?.started_at)throw Error('Focus timer could not be started');
  if(data.mode==='focus')connection().prepare('INSERT INTO focus_intentions(started_at,task_id,title,outcome,checkin_minutes,checked_at,lane_id) VALUES(?,?,?,?,?,?,?)').run(timer.started_at,data.task_id,data.title,data.outcome,data.checkin_minutes,timer.started_at,data.lane_id);
  return {ok:true,...state()};
}
function checkIn(input={}) {
  const current=state();
  if(!current.intention||current.timer.started_at!==input.started_at)throw Error('This focus block is no longer active');
  if(!['on_track','stuck','reset'].includes(input.verdict))throw Error('Choose a check-in response');
  connection().prepare('UPDATE focus_intentions SET checked_at=?,last_checkin=? WHERE started_at=?').run(new Date().toISOString(),input.verdict,input.started_at);
  require('./accountability.cjs').noteCheckIn(input);
  return state();
}
function review(input={}) {
  const d=connection();const row=d.prepare('SELECT * FROM focus_intentions WHERE started_at=?').get(String(input.started_at||''));
  if(!row)throw Error('Focus block no longer exists');
  if(db.getActiveTimer()?.started_at===row.started_at)throw Error('Finish this timer before saving its review');
  const result=String(input.result||'').trim().slice(0,1500);
  if(!result&&input.skip!==true&&input.complete!==true)throw Error('Write a result or next step before saving');
  d.transaction(()=>{
    if(input.complete===true && !row.reviewed_at){
      const task=d.prepare('SELECT completed FROM tasks WHERE id=?').get(row.task_id);
      if(!task)throw Error('Linked task no longer available');
      if(!task.completed)db.toggleTask(row.task_id);
    }
    d.prepare("UPDATE focus_intentions SET reviewed_at=?,result=? WHERE started_at=? AND reviewed_at IS NULL")
      .run(new Date().toISOString(),result||(input.complete===true?'Task completed':''),row.started_at);
  })();
  return state();
}
function history(input={}) {
  const days=input.days??7;
  if(![1,7,30,'hour'].includes(days))throw Error('Choose a day, week or month');
  const localDay=value=>`${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
  const today=localDay(new Date()),end=input.date||today;
  if(typeof end!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(end)||!Number.isFinite(new Date(end+'T12:00:00Z').getTime())||new Date(end+'T12:00:00Z').toISOString().slice(0,10)!==end||end>today)throw Error('Choose today or an earlier valid history date');
  if(days==='hour'){
    connection();
    return {...log.lastHour(),days};
  }
  const now=new Date(end+'T12:00:00'),since=new Date(now);since.setDate(since.getDate()-days+1);
  connection();
  return {...log.history(localDay(since),end),days,...(input.withTasks?{taskSeconds:log.taskTotals()}:{})};
}
function finish(timer, reason, now=Date.now()){
  const d=connection();
  const lane=d.prepare('SELECT lane_id FROM focus_intentions WHERE started_at=?').get(timer.started_at)?.lane_id;
  const saved=log.record(timer,reason,now,lane);
  if(!saved)discard(timer);
  if(saved&&lane&&reason!=='cancelled'){
    try{
      const days=d.prepare('SELECT DISTINCT a.date FROM activity_sessions a JOIN timer_segments s ON s.activity_id=a.id WHERE s.block_start=?').all(timer.started_at);
      for(const {date} of days)require('./attention.cjs').markArea(lane,date);
    }catch(e){console.warn('[plan review]',e.message);}
  }
  return saved;
}
function discard(timer){
  connection().prepare('DELETE FROM focus_intentions WHERE started_at=? AND reviewed_at IS NULL').run(timer.started_at);
}
function manual(input={}){
  const minutes=input.planned_minutes;
  if(!Number.isInteger(minutes)||minutes<1||minutes>240)throw Error('Enter 1 to 240 minutes');
  const data=validate({...input,planned_minutes:Math.max(5,minutes),checkin_minutes:0});
  const end=Date.parse(input.end),start=end-minutes*60000;
  if(!Number.isFinite(end)||end>Date.now())throw Error('Choose an end time in the past');
  if(db.getActiveTimer?.())throw Error('Finish your running timer first');
  const started_at=new Date(start).toISOString();
  const overlap=connection().prepare("SELECT 1 FROM activity_sessions WHERE source='timer' AND started_at<? AND (ended_at>? OR ended_at IS NULL AND started_at>=?) LIMIT 1").get(new Date(end).toISOString(),started_at,started_at);
  if(overlap)throw Error('That time overlaps a saved session. Adjust the end time or duration.');
  const work=data.mode==='focus';
  const saved=log.record({...data,started_at,planned_minutes:minutes,description:data.outcome,kind:work?'task':data.mode,category:work?'productive':data.mode},'manual',end,data.lane_id);
  return {ok:true,saved};
}
module.exports={manual,state,start,checkIn,review,validate,history,finish,discard};
