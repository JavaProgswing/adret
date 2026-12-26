// A private dated syllabus stays in the user's SQLite database.
function ensure(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS study_items(
    key TEXT PRIMARY KEY, lane_id INTEGER REFERENCES workspace_lanes(id) ON DELETE CASCADE,
    spec TEXT, task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    checks TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0
  )`);
  // The last day a sitting was finished: a track is done for that day.
  if(!d.prepare('PRAGMA table_info(study_items)').all().some(c=>c.name==='worked'))
    d.exec("ALTER TABLE study_items ADD COLUMN worked TEXT NOT NULL DEFAULT ''");
}

function taskFields(item) {
  const description = item.date
    ? [item.goal, ...item.steps.map(([min,text])=>min+' min · '+text), 'Report question', item.question].join('\n')
    : [item.goal,item.question].filter(Boolean).join('\n');
  return { title:item.title, description, deadline:item.date?item.date+'T23:59:00':null,
    category:item.date?'Project':'Learning', priority:item.date?2:3, links:item.url?[item.url]:[],
    estimated_minutes:item.minutes, source:'learning' };
}

// Called inside a transaction. Never replace an existing task or reset a checklist.
function importPlan(d,plan,today,create) {
  ensure(d);
  const first=plan.days[0], last=plan.days.at(-1);
  if(!first || plan.days.some(item=>!item.key || !item.date || !item.title || !item.steps.length ||
    item.steps.reduce((n,[m])=>n+m,0)!==item.minutes)) throw Error('Invalid daily plan');
  const found=d.prepare('SELECT lane_id FROM study_items WHERE key=?').get(first.key);
  if(found)return {lane:found.lane_id,existing:true};
  const current=plan.days.find(item=>item.date>=today)||last;
  const lane=Number(d.prepare("INSERT INTO workspace_lanes(title,kind,status,outcome,next_step,due) VALUES (?,'project','active',?,?,?)")
    .run(plan.title,plan.outcome,current.title,last.date).lastInsertRowid);
  // Dates live in the syllabus. Do not add an indefinite recurring habit.
  d.prepare("INSERT INTO workspace_plan(lane_id,target_minutes,weekdays,sort_order) VALUES (?,50,'[]',0)").run(lane);
  const insert=d.prepare('INSERT INTO study_items(key,lane_id,spec) VALUES (?,?,?)');
  for(const item of plan.days)insert.run(item.key,lane,JSON.stringify(item));
  const task=create(taskFields(current));
  d.prepare('UPDATE study_items SET task_id=? WHERE key=?').run(task.id,current.key);
  d.prepare('INSERT INTO workspace_lane_tasks(lane_id,step,task_id) VALUES (?,?,?)').run(lane,current.title,task.id);
  return {lane,id:task.id,title:current.title};
}
// Undated tracks: one lane each, worked in order on the days the lane is planned for.
// Safe to run again. New items are added; progress, notes and edited schedules stay.
function importTracks(d,tracks) {
  ensure(d);
  const insert=d.prepare('INSERT INTO study_items(key,lane_id,spec) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET spec=excluded.spec');
  return d.transaction(()=>tracks.map(track=>{
    if(!track.items?.length||new Set(track.items.map(i=>i.title)).size!==track.items.length||
      track.items.some(i=>!i.key||!i.title||!i.goal||!i.steps?.length))throw Error('Invalid track: '+track.title);
    let lane=d.prepare('SELECT lane_id FROM study_items WHERE key=? AND lane_id IS NOT NULL').get(track.items[0].key)?.lane_id;
    if(!lane){
      lane=Number(d.prepare('INSERT INTO workspace_lanes(title,kind,status,outcome,next_step) VALUES (?,?,?,?,?)')
        .run(track.title,track.kind,track.status||'active',track.outcome,track.items[0].title).lastInsertRowid);
      d.prepare('INSERT INTO workspace_plan(lane_id,target_minutes,weekdays,sort_order) VALUES (?,?,?,?)').run(lane,track.minutes,JSON.stringify(track.weekdays),track.order);
    }
    track.items.forEach((item,order)=>insert.run(item.key,lane,JSON.stringify({...item,order,group:item.type,minutes:item.steps.reduce((n,[m])=>n+m,0)})));
    return {lane,title:track.title};
  }))();
}
module.exports={ensure,taskFields,importPlan,importTracks};
