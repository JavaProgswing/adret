const db = require('./db.cjs');

const DEFAULTS = { enabled: true, weekday_start: '18:00', weekday_end: '22:00', weekend_start: '10:00', weekend_end: '18:00' };
const clock = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const toMinutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const toClock = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
function connection() {
  const d = db._db();
  d.exec(`CREATE TABLE IF NOT EXISTS workspace_breaks (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'break'
  );
  CREATE TABLE IF NOT EXISTS workspace_rhythm (
    lane_id INTEGER PRIMARY KEY REFERENCES workspace_lanes(id) ON DELETE CASCADE,
    reminder_time TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS workspace_reminder_deliveries (
    date TEXT NOT NULL, lane_id INTEGER NOT NULL REFERENCES workspace_lanes(id) ON DELETE CASCADE,
    PRIMARY KEY(date,lane_id)
  );`);
  if(!d.prepare('PRAGMA table_info(workspace_breaks)').all().some(c=>c.name==='scope'))d.exec("ALTER TABLE workspace_breaks ADD COLUMN scope TEXT NOT NULL DEFAULT 'all'");
  d.exec(`CREATE TABLE IF NOT EXISTS schedule_events (
    id INTEGER PRIMARY KEY,title TEXT NOT NULL,date TEXT NOT NULL,start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,note TEXT NOT NULL DEFAULT ''
  );`);
  if(!d.prepare('PRAGMA table_info(schedule_events)').all().some(c=>c.name==='task_id'))d.exec('ALTER TABLE schedule_events ADD COLUMN task_id INTEGER');
  return d;
}
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('Choose a valid date');
  const d = new Date(value + 'T12:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== value) throw Error('Choose a valid date');
  return value;
}
function settings() {
  let saved = {};
  try { saved = JSON.parse(db.getSetting('workspace.schedule') || '{}'); } catch {}
  return { ...DEFAULTS, ...saved };
}
function saveSettings(input = {}) {
  const next = { ...settings() };
  for (const key of Object.keys(DEFAULTS)) if (Object.hasOwn(input,key)) next[key] = input[key];
  if (typeof next.enabled !== 'boolean') throw Error('Choose whether reminders are enabled');
  for (const key of Object.keys(DEFAULTS).filter(k => k !== 'enabled')) if (!clock(next[key])) throw Error('Choose a valid reminder time');
  for (const kind of ['weekday','weekend']) if (next[kind+'_start'] >= next[kind+'_end']) throw Error('The available window must end after it starts');
  db.setSetting('workspace.schedule', JSON.stringify(next));
  return require('./workspace.cjs').list();
}
function list() {
  return { settings: settings(), breaks: connection().prepare('SELECT * FROM workspace_breaks ORDER BY start_date DESC,id DESC').all() };
}
function saveBreak(input = {}) {
  const title = String(input.title || '').trim().slice(0,120) || ({holiday:'Holiday',leave:'Leave',semester_break:'Semester break',break:'Time off'}[input.kind]||'Time off');
  const start = date(input.start_date), end = date(input.end_date || input.start_date);
  if (end < start) throw Error('A break must end on or after its first day');
  if (!['holiday','break','leave','semester_break'].includes(input.kind)) throw Error('Choose a valid kind of time off');
  const scope=input.scope??(input.kind==='semester_break'||input.kind==='leave'?'classes':'all');
  if(!['all','classes'].includes(scope))throw Error('Choose what to pause');
  connection().prepare('INSERT INTO workspace_breaks(title,start_date,end_date,kind,scope) VALUES (?,?,?,?,?)').run(title,start,end,input.kind,scope);
  return require('./workspace.cjs').list();
}
function removeBreak(value) {
  if (!Number.isSafeInteger(value) || value <= 0) throw Error('Choose a saved break');
  connection().prepare('DELETE FROM workspace_breaks WHERE id=?').run(value);
  return require('./workspace.cjs').list();
}
function breaksOn(value) {
  return connection().prepare('SELECT * FROM workspace_breaks WHERE start_date<=? AND end_date>=? ORDER BY id').all(date(value),value);
}
function reminderTimes() { return new Map(connection().prepare('SELECT * FROM workspace_rhythm').all().map(r=>[r.lane_id,r.reminder_time])); }
function saveTime(laneId, value) {
  if (value && !clock(value)) throw Error('Choose a valid reminder time');
  connection().prepare('INSERT INTO workspace_rhythm(lane_id,reminder_time) VALUES (?,?) ON CONFLICT(lane_id) DO UPDATE SET reminder_time=excluded.reminder_time').run(laneId,value || '');
}
function slots(value, lanes, classes = []) {
  const pref = settings();
  const weekend = [0,6].includes(new Date(date(value)+'T12:00:00').getDay());
  const start = toMinutes(pref[weekend ? 'weekend_start' : 'weekday_start']);
  const end = toMinutes(pref[weekend ? 'weekend_end' : 'weekday_end']);
  let cursor = start;
  const spans = classes.filter(c=>c.override_status!=='cancelled' && clock(c.start_time) && clock(c.end_time)).map(c=>({start:toMinutes(c.start_time),end:toMinutes(c.end_time)})).sort((a,b)=>a.start-b.start);
  const times = reminderTimes();
  return lanes.map(lane=>{
    let at = times.get(lane.id) ? Math.max(start,toMinutes(times.get(lane.id))) : cursor;
    for (const span of spans) if (at < span.end + 10 && at + Math.max(5,lane.target_minutes) > span.start) at = span.end + 10;
    cursor = at + Math.max(5,lane.target_minutes) + 10;
    return {lane_id:lane.id,title:lane.title,time:at+Math.max(5,lane.target_minutes)<=end?toClock(at):null,minutes:lane.target_minutes};
  });
}
function due(now = new Date(), classes = []) {
  const workspace = require('./workspace.cjs');
  const selected = workspace.day(now), pref = settings();
  if (!pref.enabled || breaksOn(selected).some(b=>b.scope==='all')) return [];
  const daily = workspace.daily(selected);
  const byId = new Map(daily.rows.map(r=>[r.lane.id,r]));
  const minute = now.getHours()*60 + now.getMinutes();
  const d = connection();
  return slots(selected,daily.rows.filter(r=>r.lane.status==='active').map(r=>r.lane),[...classes,...events(selected)]).filter(slot=>{
    if (!slot.time || byId.get(slot.lane_id).progress.status !== 'not_started') return false;
    const delta = minute - toMinutes(slot.time);
    return delta >= 0 && delta < 15 && !d.prepare('SELECT 1 FROM workspace_reminder_deliveries WHERE date=? AND lane_id=?').get(selected,slot.lane_id);
  }).slice(0,1).map(slot=>({...slot,date:selected,next_step:byId.get(slot.lane_id).lane.next_step}));
}
function delivered(item) {
  const d = connection();
  d.prepare('INSERT OR IGNORE INTO workspace_reminder_deliveries(date,lane_id) VALUES (?,?)').run(item.date,item.lane_id);
  d.prepare("DELETE FROM workspace_reminder_deliveries WHERE date < date(?,'-30 days')").run(item.date);
}
/** Time blocks of a date. One made for a task also says whether that task is done. */
function events(value) {return connection().prepare('SELECT e.*,t.completed task_done FROM schedule_events e LEFT JOIN tasks t ON t.id=e.task_id WHERE e.date=? ORDER BY e.start_time,e.id').all(date(value));}
function saveEvent(input={}) {
  const title=String(input.title||'').trim().slice(0,180);
  if(!title)throw Error('Event title is required');
  const selected=date(input.date);
  if(!clock(input.start_time)||!clock(input.end_time)||input.end_time<=input.start_time)throw Error('Choose an end time after the start');
  const note=String(input.note||'').trim().slice(0,1000),d=connection();
  if(input.id!=null){
    if(!Number.isSafeInteger(input.id)||!d.prepare('SELECT id FROM schedule_events WHERE id=?').get(input.id))throw Error('Event no longer exists');
    d.prepare('UPDATE schedule_events SET title=?,date=?,start_time=?,end_time=?,note=? WHERE id=?').run(title,selected,input.start_time,input.end_time,note,input.id);
    return {ok:true,id:input.id};
  }
  const task=Number.isSafeInteger(input.task_id)&&d.prepare('SELECT id FROM tasks WHERE id=?').get(input.task_id)?.id||null;
  return {ok:true,id:Number(d.prepare('INSERT INTO schedule_events(title,date,start_time,end_time,note,task_id) VALUES(?,?,?,?,?,?)').run(title,selected,input.start_time,input.end_time,note,task).lastInsertRowid)};
}
function removeEvent(id) {
  if(!Number.isSafeInteger(id)||id<=0)throw Error('Choose a saved event');
  connection().prepare('DELETE FROM schedule_events WHERE id=?').run(id);return {ok:true};
}
module.exports = {list,settings,saveSettings,saveBreak,removeBreak,breaksOn,reminderTimes,saveTime,slots,due,delivered,events,saveEvent,removeEvent};
