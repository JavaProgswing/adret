// Personal workspace. Additive tables only; existing tasks remain the source of truth.
const database = require('./db.cjs');
const crypto = require('node:crypto');
const schedule = require('./workspace-schedule.cjs');
const kinds = ['academics', 'learning', 'project', 'hackathon', 'practice', 'research', 'life'];
function day(now = new Date()) { return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; }
function text(value, max = 2000) { return String(value ?? '').trim().slice(0, max); }
function required(value, label, max = 2000) { const v = text(value, max); if (!v) throw Error(`${label} is required`); return v; }
function date(value) { if (!value) return ''; const v = text(value, 10); const parsed = new Date(v+'T12:00:00Z'); if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== v) throw Error('Choose a valid date'); return v; }
function id(value) { const n = Number(value); if (!Number.isSafeInteger(n) || n <= 0) throw Error('Invalid item'); return n; }
const defaultOrder = kind => ({academics:0,learning:10,practice:20,project:30,hackathon:30,research:40,life:50})[kind] ?? 60;
function minutes(value, max = 1440) { const n = Number(value); if (!Number.isInteger(n) || n < 0 || n > max) throw Error(`Minutes must be a whole number from 0 to ${max}`); return n; }
function weekdays(value) { if (!Array.isArray(value) || value.some(n=>!Number.isInteger(n)||n<0||n>6)) throw Error('Choose valid days of the week'); return [...new Set(value)].sort(); }
function withPlan(row, plan) { return {...row,target_minutes:plan?.target_minutes??25,weekdays:plan?JSON.parse(plan.weekdays):[1,2,3,4,5,6],plan_order:plan?.sort_order??defaultOrder(row.kind)}; }
function safeUrl(value) {
  if (!text(value)) return '';
  let url; try { url = new URL(text(value, 4000)); } catch { throw Error('Use a complete https:// link'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Use an http(s) link without credentials');
  for (const key of [...url.searchParams.keys()]) {
    if (/token|password|secret|auth|^code$|^b$|^key$|session/i.test(key)) throw Error('This link may contain a private sign-in token. Save the public page instead.');
    if (/^utm_|^rcm$|^igsh$|^fbclid$/.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}
function connection() {
  const d = database._db();
  d.exec(`
    CREATE TABLE IF NOT EXISTS workspace_lanes (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'parked', outcome TEXT NOT NULL DEFAULT '',
      next_step TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '',
      primary_track INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS workspace_lane_finishes (
      lane_id INTEGER PRIMARY KEY REFERENCES workspace_lanes(id) ON DELETE CASCADE, date TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspace_lane_tasks (
      lane_id INTEGER NOT NULL REFERENCES workspace_lanes(id) ON DELETE CASCADE,
      step TEXT NOT NULL, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      PRIMARY KEY(lane_id,step)
    );
    CREATE TABLE IF NOT EXISTS workspace_resources (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'learning', source TEXT NOT NULL DEFAULT 'Manual',
      status TEXT NOT NULL DEFAULT 'inbox', note TEXT NOT NULL DEFAULT '',
      task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS workspace_resource_url ON workspace_resources(url) WHERE url <> '';
    CREATE TABLE IF NOT EXISTS workspace_picks (
      date TEXT NOT NULL, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      PRIMARY KEY(date, task_id)
    );
    CREATE TABLE IF NOT EXISTS workspace_people (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, context TEXT NOT NULL DEFAULT '',
      next_step TEXT NOT NULL DEFAULT '', follow_up TEXT NOT NULL DEFAULT '',
      last_contact TEXT NOT NULL DEFAULT '', skills TEXT NOT NULL DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS workspace_contact_links (
      contact_id INTEGER PRIMARY KEY REFERENCES workspace_people(id) ON DELETE CASCADE,
      profile_id INTEGER UNIQUE REFERENCES people(id) ON DELETE SET NULL,
      task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS workspace_plan (
      lane_id INTEGER PRIMARY KEY REFERENCES workspace_lanes(id) ON DELETE CASCADE,
      target_minutes INTEGER NOT NULL DEFAULT 25, weekdays TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 50
    );
    CREATE TABLE IF NOT EXISTS workspace_progress (
      date TEXT NOT NULL, lane_id INTEGER NOT NULL REFERENCES workspace_lanes(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'not_started', minutes INTEGER NOT NULL DEFAULT 0,
      target_minutes INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY(date,lane_id)
    );
    CREATE TABLE IF NOT EXISTS workspace_recaps (
      id TEXT PRIMARY KEY, date TEXT NOT NULL, kind TEXT NOT NULL,
      content TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return d;
}
function list() {
  const d = connection();
  // Pins are today's working set, not a second task history. Once done, a
  // task must be chosen again if it is later reopened in the full planner.
  d.prepare('DELETE FROM workspace_picks WHERE date=? AND task_id IN (SELECT id FROM tasks WHERE completed=1)').run(day());
  const plans = new Map(d.prepare('SELECT * FROM workspace_plan').all().map(p=>[p.lane_id,p]));
  const rhythm = schedule.reminderTimes();
  return {
    studyLanes:d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='study_items'").get()?
      d.prepare('SELECT DISTINCT lane_id FROM study_items WHERE lane_id IS NOT NULL').all().map(r=>r.lane_id):[],
    lanes: d.prepare('SELECT * FROM workspace_lanes ORDER BY primary_track DESC, id').all().map(r=>({...withPlan(r,plans.get(r.id)),reminder_time:rhythm.get(r.id)||''})),
    linkedTasks:d.prepare("SELECT l.lane_id,l.step,t.id,t.title,t.completed FROM workspace_lane_tasks l JOIN tasks t ON t.id=l.task_id JOIN workspace_lanes w ON w.id=l.lane_id AND w.next_step=l.step").all(),
    projects: projectSteps(d),
    resources: d.prepare('SELECT * FROM workspace_resources ORDER BY id DESC').all(),
    people: d.prepare('SELECT p.*,l.profile_id,t.id AS open_task FROM workspace_people p LEFT JOIN workspace_contact_links l ON l.contact_id=p.id LEFT JOIN tasks t ON t.id=l.task_id AND t.completed=0 ORDER BY p.archived, CASE WHEN follow_up = \'\' THEN 1 ELSE 0 END, follow_up, name').all(),
    picks: d.prepare('SELECT p.task_id FROM workspace_picks p JOIN tasks t ON t.id=p.task_id WHERE p.date=? AND t.completed=0 ORDER BY p.rowid').all(day()).map(r => r.task_id),
    tasks: database.listTasks({ kind: 'all', completed: false }),
    recaps: d.prepare('SELECT * FROM workspace_recaps ORDER BY date DESC,created_at DESC,rowid DESC LIMIT 5').all(),
    schedule: schedule.list(),
  };
}
// One row for each active project: the step to do now. A project with a dated
// daily plan follows the calendar, so a day finished late or skipped never leaves
// an old step on screen. Learning tracks join the list, in the order the user gave
// them, on their planned days. One finished sitting is enough for a day.
function projectSteps(d, today = day()) {
  const hasStudy = d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='study_items'").get();
  const dated = hasStudy && d.prepare('SELECT s.key,s.spec,s.task_id,s.done,t.completed FROM study_items s LEFT JOIN tasks t ON t.id=s.task_id WHERE s.lane_id=? AND s.spec IS NOT NULL');
  const linked = d.prepare('SELECT t.id,t.title,t.completed,t.deadline FROM workspace_lane_tasks m JOIN tasks t ON t.id=m.task_id WHERE m.lane_id=? AND m.step=?');
  const projects = d.prepare(`SELECT * FROM workspace_lanes WHERE status='active' AND kind IN ('project','hackathon')
    ORDER BY CASE WHEN due='' THEN 1 ELSE 0 END,due,id`).all();
  const soon = new Date(today+'T12:00:00'); soon.setDate(soon.getDate()+7);
  const urgent = projects.filter(p=>p.due && p.due<=day(soon));
  return [...urgent,...trackLanes(d,today,hasStudy),...projects.filter(p=>!urgent.includes(p))].map(lane=>{
    if (lane.track) return lane.track;
    const plan = dated ? dated.all(lane.id).map(r=>({...JSON.parse(r.spec),task_id:r.task_id,done:!!(r.task_id?r.completed:r.done)}))
      .sort((a,b)=>a.date.localeCompare(b.date)) : [];
    const left = plan.filter(item=>!item.done), lastDone = plan.filter(item=>item.done).at(-1)?.date||'';
    const task = lane.next_step ? linked.get(lane.id,lane.next_step) : null;
    const current = lane.next_step && !task?.completed && !plan.some(item=>item.done&&item.title===lane.next_step);
    const item = left.find(item=>item.date===today) || (current ? left.find(item=>item.title===lane.next_step) : left.find(item=>item.date>today||item.date>lastDone));
    const row = {lane_id:lane.id,project:lane.title,daily:plan.length>0,key:null,task_id:null,title:'',due:lane.due,started:!!task};
    if (item) return {...row,key:item.key,task_id:item.task_id||null,title:item.title,due:item.date};
    if (current) return {...row,task_id:task?.id||null,title:task?.title||lane.next_step,due:task?.deadline?.slice(0,10)||lane.due};
    return row;
  });
}
function trackLanes(d, today, hasStudy) {
  if (hasStudy) require('./study-plan.cjs').ensure(d);
  if (!hasStudy || schedule.breaksOn(today).some(b=>b.scope==='all')) return [];
  const weekday = new Date(today+'T12:00:00').getDay();
  const items = d.prepare('SELECT s.key,s.spec,s.task_id,s.done,s.checks,s.worked,t.completed FROM study_items s LEFT JOIN tasks t ON t.id=s.task_id WHERE s.lane_id=? AND s.spec IS NOT NULL');
  return d.prepare(`SELECT l.*,p.weekdays,p.target_minutes FROM workspace_lanes l JOIN workspace_plan p ON p.lane_id=l.id
    WHERE l.status='active' AND l.kind NOT IN ('project','hackathon') ORDER BY p.sort_order,l.id`).all()
    .filter(lane=>JSON.parse(lane.weekdays).includes(weekday)).flatMap(lane=>{
      const rows = items.all(lane.id).map(r=>({...JSON.parse(r.spec),...r,finished:!!(r.task_id?r.completed:r.done)})).sort((a,b)=>(a.order??0)-(b.order??0));
      const left = rows.filter(r=>!r.finished);
      if (!left.length || rows.some(r=>r.worked===today)) return [];
      const item = left.find(r=>r.title===lane.next_step) || left[0], checks = JSON.parse(item.checks||'[]');
      const at = item.steps.findIndex((_,i)=>!checks.includes(i)), step = item.steps[at];
      return [{track:{lane_id:lane.id,project:lane.title,track:true,daily:false,key:item.key,task_id:item.task_id||null,title:item.title,due:'',
        started:checks.length>0,minutes:step?.[0]||lane.target_minutes,step:step?.[1]||'',at,left:'sitting '+(at+1)+' of '+item.steps.length}}];
    });
}
// Turn the step shown on Today into a real task, and finish it when asked.
function projectStep(input = {}) {
  const laneId = id(input.lane);
  const row = projectSteps(connection()).find(r=>r.lane_id===laneId);
  if (!row?.title || row.title !== input.title) throw Error('This project changed. Check its next step and try again.');
  let taskId = row.task_id;
  if (row.key) {
    const study = require('./study.cjs');
    if (!taskId) taskId = study.change({key:row.key,action:'plan'}).id;
    if (input.done === true) study.change(row.track&&row.at>=0?{key:row.key,action:'check',index:row.at,checked:true}:{key:row.key,action:'done',checked:true});
  } else {
    if (!taskId) taskId = nextTask(laneId).linkedTasks.find(t=>t.lane_id===laneId).id;
    if (input.done === true) stepStatus({lane:laneId,task:taskId,done:true});
  }
  return {ok:true,id:taskId,title:row.title,completed:input.done===true};
}
function saveLane(input = {}) {
  const d = connection(); const current = input.id ? d.prepare('SELECT * FROM workspace_lanes WHERE id = ?').get(id(input.id)) : null;
  if (input.id && !current) throw Error('Track no longer exists');
  const p = { ...(current ? withPlan(current,d.prepare('SELECT * FROM workspace_plan WHERE lane_id=?').get(current.id)) : {}), ...input };
  if (!kinds.includes(p.kind)) throw Error('Choose a workspace type');
  if (!['active','parked','completed'].includes(p.status)) throw Error('Choose a valid state');
  const primary = p.primary_track && p.kind === 'learning' && p.status === 'active' ? 1 : 0;
  return d.transaction(() => {
    if (primary) d.prepare('UPDATE workspace_lanes SET primary_track = 0').run();
    const args = [required(p.title, 'Title', 180), p.kind, p.status, text(p.outcome), text(p.next_step), date(p.due), primary];
    let laneId = current?.id;
    if (current) d.prepare('UPDATE workspace_lanes SET title=?,kind=?,status=?,outcome=?,next_step=?,due=?,primary_track=? WHERE id=?').run(...args, current.id);
    else laneId = Number(d.prepare('INSERT INTO workspace_lanes (title,kind,status,outcome,next_step,due,primary_track) VALUES (?,?,?,?,?,?,?)').run(...args).lastInsertRowid);
    if(p.status==='completed'&&current?.status!=='completed')
      d.prepare('INSERT OR REPLACE INTO workspace_lane_finishes(lane_id,date) VALUES (?,?)').run(laneId,day());
    else if(p.status!=='completed')d.prepare('DELETE FROM workspace_lane_finishes WHERE lane_id=?').run(laneId);
    const order = p.plan_order ?? defaultOrder(p.kind);
    if (!Number.isInteger(order) || order < 0 || order > 1000) throw Error('Plan order must be from 0 to 1000');
    d.prepare('INSERT INTO workspace_plan(lane_id,target_minutes,weekdays,sort_order) VALUES (?,?,?,?) ON CONFLICT(lane_id) DO UPDATE SET target_minutes=excluded.target_minutes,weekdays=excluded.weekdays,sort_order=excluded.sort_order').run(laneId,minutes(p.target_minutes??25,720),JSON.stringify(weekdays(p.weekdays??[1,2,3,4,5,6])),order);
    if (Object.hasOwn(input,'reminder_time')) schedule.saveTime(laneId,input.reminder_time);
    return list();
  })();
}
function saveResource(input = {}) {
  const d = connection(); const current = input.id ? d.prepare('SELECT * FROM workspace_resources WHERE id = ?').get(id(input.id)) : null;
  if (input.id && !current) throw Error('Resource no longer exists');
  const p = { kind: 'learning', source: 'Manual', status: 'inbox', ...current, ...input };
  if (!kinds.includes(p.kind) || !['inbox','next','later','archived'].includes(p.status)) throw Error('Choose a valid resource category and state');
  const url = safeUrl(p.url);
  const existing = url && d.prepare('SELECT id FROM workspace_resources WHERE url = ?').get(url);
  if (existing && existing.id !== current?.id) throw Error('This link is already in your inbox');
  const args = [required(p.title, 'Title', 180), url, p.kind, text(p.source, 80), p.status, text(p.note)];
  if (current) d.prepare('UPDATE workspace_resources SET title=?,url=?,kind=?,source=?,status=?,note=? WHERE id=?').run(...args, current.id);
  else d.prepare('INSERT INTO workspace_resources (title,url,kind,source,status,note) VALUES (?,?,?,?,?,?)').run(...args);
  return list();
}
// Step history is derived from linked Planner tasks. A renamed task stays
// linked by id, and only an explicit completion contributes a finished step.
function milestones(){
  const d=connection();
  const hasTimers=d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='timer_segments'").get();
  const timed=hasTimers?d.prepare(`SELECT m.task_id AS id,sum(m.seconds) AS seconds,max(a.ended_at) AS last
    FROM timer_segments m JOIN activity_sessions a ON a.id=m.activity_id
    WHERE a.category='productive' AND a.source='timer' AND m.task_id IN (SELECT task_id FROM workspace_lane_tasks)
    GROUP BY m.task_id`).all():[];
  const times=new Map(timed.map(t=>[t.id,t]));
  return d.prepare(`SELECT l.id AS lane_id,l.title AS project,m.step,t.id,t.title,t.completed,t.completed_at,
    l.next_step=m.step AS current FROM workspace_lane_tasks m
    JOIN tasks t ON t.id=m.task_id JOIN workspace_lanes l ON l.id=m.lane_id
    WHERE l.kind IN ('project','hackathon','learning','research')
    ORDER BY current DESC,m.rowid DESC`).all().map(row=>({...row,seconds:times.get(row.id)?.seconds||0,last:times.get(row.id)?.last||null}));
}
function stepStatus(input={}){
  const d=connection();
  if(typeof input.done!=='boolean')throw Error('Choose a step status');
  return d.transaction(()=>{
    const step=d.prepare(`SELECT t.id,t.completed FROM workspace_lane_tasks m JOIN tasks t ON t.id=m.task_id
      JOIN workspace_lanes l ON l.id=m.lane_id WHERE m.lane_id=? AND t.id=? AND l.status='active' AND t.kind='task'`)
      .get(id(input.lane),id(input.task));
    if(!step)throw Error('This step is no longer linked to an active project or track');
    if(!!step.completed!==input.done)database.toggleTask(step.id);
    return {ok:true,id:step.id,completed:input.done};
  })();
}
function nextTask(value){
  const d=connection();
  return d.transaction(()=>{
    const laneId=id(typeof value==='object'?value.id:value);
    if(typeof value==='object'){
      const step=required(value.step,'Next step',180);
      const existing=d.prepare("SELECT next_step FROM workspace_lanes WHERE id=? AND status='active'").get(laneId);
      if(!existing||existing.next_step!==value.previous)throw Error('This project changed. Reopen it and try again.');
      const linked=d.prepare('SELECT t.completed FROM workspace_lane_tasks m JOIN tasks t ON m.task_id=t.id WHERE m.lane_id=? AND m.step=?').get(laneId,step);
      if(linked?.completed)throw Error('That step is complete. Reopen it or choose a new step.');
      d.prepare('UPDATE workspace_lanes SET next_step=? WHERE id=?').run(step,laneId);
    }
    const lane=d.prepare('SELECT l.*,p.target_minutes FROM workspace_lanes l LEFT JOIN workspace_plan p ON p.lane_id=l.id WHERE l.id=?').get(laneId);
    if(!lane?.next_step || lane.status!=='active') throw Error('Choose an active project or track with a next step.');
    const old=d.prepare('SELECT t.id FROM workspace_lane_tasks m JOIN tasks t ON t.id=m.task_id WHERE m.lane_id=? AND m.step=?').get(lane.id,lane.next_step);
    if(!old){
      const task=database.createTask({title:lane.next_step.slice(0,180),description:[lane.title,lane.next_step.length>180?lane.next_step:'',lane.outcome].filter(Boolean).join('\n'),
        category:['project','hackathon'].includes(lane.kind)?'Project':'Learning',
        estimated_minutes:lane.target_minutes||25,source:'workspace',deadline:lane.due?lane.due+'T18:00:00':null});
      d.prepare('INSERT OR REPLACE INTO workspace_lane_tasks(lane_id,step,task_id) VALUES (?,?,?)').run(lane.id,lane.next_step,task.id);
    }
    return list();
  })();
}
function resourceToTask(value) {
  const d = connection(); const r = d.prepare('SELECT * FROM workspace_resources WHERE id=?').get(id(value));
  if (!r) throw Error('Resource no longer exists');
  return d.transaction(() => {
    // Conversion is idempotent, even if the existing task has been completed.
    if (!r.task_id) {
      const task = database.createTask({ title: r.note || `Review: ${r.title}`, description: r.title, category: r.kind === 'learning' ? 'Learning' : 'Project', links: r.url ? [r.url] : [], estimated_minutes: 25, source: 'workspace' });
      d.prepare("UPDATE workspace_resources SET task_id=?,status='next' WHERE id=?").run(task.id, r.id);
    }
    return list();
  })();
}
function pick(value, on) {
  const d = connection(); const taskId = id(value);
  if (!on) { d.prepare('DELETE FROM workspace_picks WHERE date=? AND task_id=?').run(day(), taskId); return list(); }
  const task = d.prepare('SELECT id,completed FROM tasks WHERE id=?').get(taskId);
  if (!task || task.completed) throw Error('Choose an open task');
  return d.transaction(() => {
    const count = d.prepare('SELECT COUNT(*) AS n FROM workspace_picks p JOIN tasks t ON t.id=p.task_id WHERE p.date=? AND t.completed=0').get(day()).n;
    const exists = d.prepare('SELECT 1 FROM workspace_picks WHERE date=? AND task_id=?').get(day(), taskId);
    if (!exists && count >= 3) throw Error('Three priorities are enough. Unpin one before adding another.');
    d.prepare('INSERT OR IGNORE INTO workspace_picks (date,task_id) VALUES (?,?)').run(day(), taskId);
    return list();
  })();
}
function savePerson(input = {}) {
  const d = connection(); const current = input.id ? d.prepare('SELECT * FROM workspace_people WHERE id=?').get(id(input.id)) : null;
  if (input.id && !current) throw Error('Person no longer exists');
  const p = { ...current, ...input };
  const args = [required(p.name, 'Name', 100), text(p.context), text(p.next_step), date(p.follow_up), date(p.last_contact), text(p.skills,300), p.archived ? 1 : 0];
  return d.transaction(()=>{
    let contactId=current?.id;
    if(current)d.prepare('UPDATE workspace_people SET name=?,context=?,next_step=?,follow_up=?,last_contact=?,skills=?,archived=? WHERE id=?').run(...args,current.id);
    else contactId=Number(d.prepare('INSERT INTO workspace_people (name,context,next_step,follow_up,last_contact,skills,archived) VALUES (?,?,?,?,?,?,?)').run(...args).lastInsertRowid);
    d.prepare('INSERT OR IGNORE INTO workspace_contact_links(contact_id) VALUES(?)').run(contactId);
    if(input.profile_id!=null){
      const profile=id(input.profile_id);
      if(!d.prepare('SELECT id FROM people WHERE id=?').get(profile))throw Error('Profile no longer exists');
      const existing=d.prepare('SELECT contact_id FROM workspace_contact_links WHERE profile_id=?').get(profile);
      if(existing&&existing.contact_id!==contactId)throw Error('This profile already has a follow-up. Edit it in Follow-ups.');
      d.prepare('UPDATE workspace_contact_links SET profile_id=? WHERE contact_id=?').run(profile,contactId);
    }
    const linked=d.prepare('SELECT t.id FROM tasks t JOIN workspace_contact_links l ON t.id=l.task_id WHERE l.contact_id=? AND t.completed=0').get(contactId);
    const deadline=args[3]?new Date(args[3]+'T18:00:00').toISOString():null;
    if(linked&&input.connected===true)database.toggleTask(linked.id);
    else if(linked&&current?.follow_up!==args[3])database.updateTask(linked.id,{deadline});
    else if(!linked&&input.plan===true){
      const task=database.createTask({title:'Follow up with '+args[0],category:'Social',priority:3,estimated_minutes:10,deadline,tags:['people'],source:'network'});
      d.prepare('UPDATE workspace_contact_links SET task_id=? WHERE contact_id=?').run(task.id,contactId);
    }
    return list();
  })();
}
function review(value = day()) {
  const end = date(value||day()); const d = connection(); const now = new Date(end+'T12:00:00'); now.setDate(now.getDate()-6); const since = day(now);
  const completed = d.prepare("SELECT id,title,category,completed_at FROM tasks WHERE completed=1 AND date(completed_at,'localtime')>=? AND date(completed_at,'localtime')<=? ORDER BY completed_at DESC").all(since, end);
  const current = list();
  return { since, date: end, completed, active: current.lanes.filter(r=>r.status==='active'), inbox: current.resources.filter(r=>r.status==='inbox').length, followups: current.people.filter(r=>!r.archived && r.follow_up && r.follow_up<=end),
    prompts: ['What did I actually finish or learn?', 'What pulled my attention away, and what would make starting easier?', 'What can I park? What is one kind, concrete next step?'] };
}
function starterPlan(options = {}) {
  const d = connection();
  return d.transaction(() => {
    const lanes = [
      ['Coursework and notes','academics','Keep up with current material and real deadlines.','Review the current topic; complete the next due exercise.',0,30,[1,2,3,4,5]],
      ['ML foundations','learning','Explain validation, train one baseline, and evaluate unseen data.','Continue one lesson in the ML Specialization; reproduce its exercise independently. Use Kaggle or DataCamp for this same topic.',1,60,[1,2,3,4,5,6]],
      ['Java DSA practice','practice','Solve and explain a problem without looking at the solution.','One arrays or hashing problem; record the mistake and revisit it.',0,30,[1,2,3,4,5,6]],
      ['Build something small','project','Ship a useful, runnable improvement with a README.','Define a tiny feature and its finish condition before opening the IDE.',0,45,[1,3,5,6]],
      ['Research with a question','research','Answer one concrete question and keep a source-backed note.','Read one relevant section or run a small experiment; write what it changes.',0,30,[2,4]],
      ['Personal reset and connections','life','End the day with a clearer head and room for real connection.','Write a short recap; consider one due follow-up, then step away.',0,15,[0,1,2,3,4,5,6]],
    ];
    for (const [title,kind,outcome,next,primary,target,days] of lanes) {
      let laneId = d.prepare('SELECT id FROM workspace_lanes WHERE title=?').get(title)?.id;
      if (!laneId) {
        const alreadyPrimary = d.prepare('SELECT id FROM workspace_lanes WHERE primary_track=1').get();
        laneId = Number(d.prepare("INSERT INTO workspace_lanes (title,kind,status,outcome,next_step,primary_track) VALUES (?,?,'active',?,?,?)").run(title,kind,outcome,next,primary && !alreadyPrimary ? 1 : 0).lastInsertRowid);
      }
      const scale = options.budget === 'light' ? .6 : options.budget === 'extended' ? 1.5 : 1;
      d.prepare('INSERT OR IGNORE INTO workspace_plan(lane_id,target_minutes,weekdays,sort_order) VALUES (?,?,?,?)').run(laneId,Math.max(5,Math.round(target*scale/5)*5),JSON.stringify(days),defaultOrder(kind));
    }
    const resources = [
      ['Machine Learning Specialization','https://www.deeplearning.ai/specializations/machine-learning','One main theory course'],
      ['Kaggle Learn','https://www.kaggle.com/learn','Apply the current topic in a notebook'],
      ['DataCamp: Supervised Learning','https://www.datacamp.com/courses/supervised-learning-with-scikit-learn','Short practice alongside the main course'],
    ];
    for (const [title,url,note] of resources) if (!d.prepare('SELECT id FROM workspace_resources WHERE url=?').get(url)) d.prepare("INSERT INTO workspace_resources (title,url,kind,source,status,note) VALUES (?,?,'learning','Starter plan','later',?)").run(title,url,note);
    return list();
  })();
}
function daily(value = day()) {
  const selected = date(value||day()); const d = connection(); const state = list();
  const start=new Date(selected+'T12:00:00');start.setDate(start.getDate()-6);
  const days=Array.from({length:7},(_,i)=>{const d=new Date(start);d.setDate(d.getDate()+i);return day(d);});
  const logs=d.prepare('SELECT * FROM workspace_progress WHERE date>=? AND date<=?').all(days[0],selected);
  // Timer effort is derived from the saved spans. Editing a note or checking a
  // box never copies those minutes into the manual log.
  for(const span of require('./session-log.cjs').areaTotals(days[0],selected)){
    let entry=logs.find(p=>p.date===span.date && p.lane_id===span.lane_id);
    if(!entry){entry={date:span.date,lane_id:span.lane_id,status:'in_progress',minutes:0,note:''};logs.push(entry);}
    entry.timer_seconds=span.timer_seconds;
    if(entry.status==='not_started')entry.status='in_progress';
  }
  const byId = new Map(logs.filter(p=>p.date===selected).map(p=>[p.lane_id,p]));
  const weekday = new Date(selected+'T12:00:00').getDay();
  const rows = state.lanes.filter(l=>(l.status==='active'&&l.weekdays.includes(weekday))||byId.has(l.id)).sort((a,b)=>a.plan_order-b.plan_order||a.id-b.id).map(l=>({lane:l,progress:byId.get(l.id)||{date:selected,lane_id:l.id,status:'not_started',minutes:0,note:''}}));
  const history=state.lanes.filter(l=>l.status==='active'||logs.some(p=>p.lane_id===l.id)).sort((a,b)=>a.plan_order-b.plan_order||a.id-b.id).map(l=>({id:l.id,title:l.title,days:days.map(date=>logs.find(p=>p.lane_id===l.id&&p.date===date)||null)}));
  const breaks = schedule.breaksOn(selected);
  const paused=breaks.some(b=>b.scope==='all');
  return {date:selected,rows,breaks,paused,slots:paused?[]:schedule.slots(selected,rows.filter(r=>r.lane.status==='active').map(r=>r.lane)),done:rows.filter(r=>r.progress.status==='done').length,rest:rows.filter(r=>r.progress.status==='rest').length,total:rows.length,minutes:rows.reduce((n,r)=>n+r.progress.minutes,0),timer_seconds:rows.reduce((n,r)=>n+(r.progress.timer_seconds||0),0),target:paused?0:rows.reduce((n,r)=>n+(r.progress.target_minutes??r.lane.target_minutes),0),history:{days,rows:history,breaks:days.filter(date=>schedule.breaksOn(date).some(b=>b.scope==='all'))}};
}
function saveProgress(input = {}) {
  const d = connection(); const selected = date(input.date||day());
  if (selected>day()) throw Error('Record progress for today or an earlier date.');
  const laneId=id(input.lane_id);
  if (!d.prepare('SELECT id FROM workspace_lanes WHERE id=?').get(laneId)) throw Error('Plan area no longer exists');
  const current=d.prepare('SELECT * FROM workspace_progress WHERE date=? AND lane_id=?').get(selected,laneId);
  const lane = list().lanes.find(l=>l.id===laneId);
  const p={status:'not_started',minutes:0,note:'',...current,...input};
  if(!['not_started','in_progress','done','rest'].includes(p.status))throw Error('Choose a valid progress state');
  d.prepare("INSERT INTO workspace_progress(date,lane_id,status,minutes,note,target_minutes) VALUES (?,?,?,?,?,?) ON CONFLICT(date,lane_id) DO UPDATE SET status=excluded.status,minutes=excluded.minutes,note=excluded.note,updated_at=datetime('now')").run(selected,laneId,p.status,minutes(p.minutes),text(p.note,2000),current?.target_minutes??lane.target_minutes);
  return list();
}
function reflectionContext(value = day(), includeHistory = true) {
  const d=connection();const rv=review(value);const state=list();
  const progress=d.prepare('SELECT p.*,l.title AS area,l.kind AS sector FROM workspace_progress p JOIN workspace_lanes l ON l.id=p.lane_id WHERE p.date>=? AND p.date<=? ORDER BY p.date DESC,l.id LIMIT 100').all(rv.since,rv.date);
  return {window:{from:rv.since,to:rv.date},schedule:{...state.schedule.settings,breaks:state.schedule.breaks.filter(b=>b.start_date<=rv.date&&b.end_date>=rv.since)},plan:state.lanes.map(l=>({id:l.id,area:l.title,sector:l.kind,status:l.status,outcome:l.outcome,next_step:l.next_step,target_minutes:l.target_minutes,weekdays:l.weekdays,order:l.plan_order})),daily_progress:progress.map(({date,area,sector,status,minutes,target_minutes,note})=>({date,area,sector,status,minutes,target_minutes,note})),completed_tasks:rv.completed.slice(0,20).map(t=>({title:t.title,category:t.category,date:t.completed_at})),earlier_saved_recaps:includeHistory?d.prepare('SELECT date,kind,content FROM workspace_recaps WHERE date<=? ORDER BY date DESC,created_at DESC,rowid DESC LIMIT 3').all(rv.date).map(r=>({...r,content:r.content.slice(0,1600)})):[]};
}
function saveRecap(input = {}) {
  const d=connection();const selected=date(input.date||day());
  if(selected>day())throw Error('Save a recap for today or an earlier date.');
  if(String(input.content||'').trim().length>30000)throw Error('This recap is too long. Keep it under 30,000 characters.');
  const content=required(input.content,'Recap',30000);const kind=input.kind==='ai'?'ai':'review';
  const key=crypto.createHash('sha256').update(`${selected}\n${kind}\n${content}`).digest('hex');
  return d.transaction(()=>{
    if(!d.prepare('SELECT id FROM workspace_recaps WHERE id=?').get(key)) {
      d.prepare('INSERT INTO workspace_recaps(id,date,kind,content) VALUES (?,?,?,?)').run(key,selected,kind,content);
      database.appendDayNoteMoment(selected,content,{label:kind==='ai'?'AI review draft':'Workspace review'});
    }
    return list();
  })();
}
function recapHistory(input={}){
  const d=connection();
  const limit=6;
  const total=d.prepare('SELECT count(*) AS n FROM workspace_recaps').get().n;
  const pages=Math.max(1,Math.ceil(total/limit)),page=Math.max(1,Math.min(pages,Number.isSafeInteger(input.page)?input.page:1));
  const rows=d.prepare('SELECT id,date,kind,content FROM workspace_recaps ORDER BY date DESC,created_at DESC,rowid DESC LIMIT ? OFFSET ?').all(limit,(page-1)*limit);
  return {rows,page,pages,total};
}
function forgetRecap(value) {const d=connection();d.prepare('DELETE FROM workspace_recaps WHERE id=?').run(required(value,'Recap',64));return list();}
function moveLane(value, direction) {
  const d=connection();if(![-1,1].includes(direction))throw Error('Choose up or down');
  const lanes=list().lanes.sort((a,b)=>a.plan_order-b.plan_order||a.id-b.id);const at=lanes.findIndex(l=>l.id===id(value));
  if(at<0)throw Error('Plan area no longer exists');
  // Step over parked areas and projects the user cannot see beside this one.
  const same=l=>l.status===lanes[at].status&&['project','hackathon'].includes(l.kind)===['project','hackathon'].includes(lanes[at].kind);
  let next=at+direction;while(lanes[next]&&!same(lanes[next]))next+=direction;
  if(next<0||next>=lanes.length)return list();
  [lanes[at],lanes[next]]=[lanes[next],lanes[at]];
  return d.transaction(()=>{lanes.forEach((l,i)=>d.prepare('INSERT INTO workspace_plan(lane_id,target_minutes,weekdays,sort_order) VALUES (?,?,?,?) ON CONFLICT(lane_id) DO UPDATE SET sort_order=excluded.sort_order').run(l.id,l.target_minutes,JSON.stringify(l.weekdays),i*10));return list();})();
}
function initializePlan(options = {}) {
  if(database.getSetting('workspace.plan.initialized')==='1')return list();
  const result=starterPlan(options);
  database.setSetting('workspace.plan.initialized','1');
  return result;
}
module.exports = { list, milestones, projectSteps, projectStep, stepStatus, nextTask, saveLane, saveResource, resourceToTask, pick, savePerson, review, starterPlan, safeUrl, day, daily, saveProgress, reflectionContext, recapHistory, saveRecap, forgetRecap, moveLane, initializePlan };
