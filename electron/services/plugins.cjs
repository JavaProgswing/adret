// Plugins that bring classes, day orders and assignments from a college's own site.
// Finds them, remembers their state, and files what they return. Running one is in
// plugin-run.cjs; the rules for what they may do are in plugin-rules.cjs.
const fs=require('node:fs'),path=require('node:path');
const db=require('./db.cjs');
const rules=require('./plugin-rules.cjs');
const BUILT_IN=path.join(__dirname,'..','..','plugins');
const EVERY=12*3600e3;
const FILES={'plugin.json':50e3,'plugin.js':500e3};

let home=null;
/** Where added plugins live: a `plugins` folder beside the database. */
const setHome=folder=>{home=folder;};
function readFolder(folder){
  const read=(name)=>{
    const file=path.join(folder,name);
    if(!fs.existsSync(file))throw Error(name+' is missing.');
    if(fs.statSync(file).size>FILES[name])throw Error(name+' is too large.');
    return fs.readFileSync(file,'utf8');
  };
  let raw;try{raw=JSON.parse(read('plugin.json').replace(/^\uFEFF/,''));}catch(e){throw Error(e instanceof SyntaxError?'plugin.json is not valid JSON.':e.message);}
  return {...rules.manifest(raw),code:read('plugin.js'),folder};
}
function folders(root){
  try{return fs.readdirSync(root,{withFileTypes:true}).filter(f=>f.isDirectory()&&f.name!=='example').map(f=>path.join(root,f.name));}catch{return [];}
}
/** Every plugin there is, the ones that came with Adret first. A broken one is left out. */
function all(){
  adopt();
  const out=new Map();
  for(const [root,builtIn] of [[BUILT_IN,true],...(home?[[home,false]]:[])])for(const folder of folders(root)){
    try{const p=readFolder(folder);if(!out.has(p.id))out.set(p.id,{...p,builtIn});}
    catch(e){console.warn('[plugins]',path.basename(folder),e.message);}
  }
  return [...out.values()];
}
const find=id=>{const p=all().find(x=>x.id===id);if(!p)throw Error('That plugin is not here any more.');return p;};

// ── what Adret remembers about each ───────────────────────────────────────────
const saved=()=>{try{return JSON.parse(db.getSetting('plugins.state')||'{}');}catch{return {};}};
const of=id=>saved()[id]||{};
function keep(id,patch){
  const s=saved();s[id]={...s[id],...patch};
  db.setSetting('plugins.state',JSON.stringify(s));
  return s[id];
}
const isoDay=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function state(id,now=new Date()){
  const s=of(id);
  return {on:!!s.on,connected:!!s.syncedAt,needsLogin:s.problem==='signin',problem:s.problem&&s.problem!=='signin'?s.problem:'',syncedAt:s.syncedAt||null,label:s.label||'',
    courses:s.courses||0,tasks:s.tasks||0,until:s.until||null,daysUntil:s.daysUntil||null,ended:!!s.until&&isoDay(now)>s.until,options:s.options||{}};
}
const list=()=>all().map(({code,folder,...p})=>{const {options:chosen,...s}=state(p.id);return {...p,...s,chosen};});

// SRM Academia was part of Adret before there were plugins. Its account, classes and edits carry over.
function adopt(){
  if(db.getSetting('plugins.adopted'))return;
  db.setSetting('plugins.adopted','1');
  const old=k=>db.getSetting('srm.'+k)||'';
  if(!old('syncedAt'))return;
  let student=null;try{student=JSON.parse(old('lastStudentJson'));}catch{/* never read */}
  const codes=(student?.Courses||[]).map(c=>c['Course Code']).filter(Boolean).sort();
  keep('srm-academia',{on:true,syncedAt:old('syncedAt'),problem:old('problem'),label:student?.Semester?'Semester '+student.Semester:'',courses:codes.length,codes:codes.join(),
    until:old('termUntil')||null,daysUntil:old('plannerUntil')||null,options:old('batchChosen')?{batch:old('batchChosen')}:{},marks:{classes:old('savedClasses'),days:old('savedPlanner')}});
  column();
  db._db().prepare("UPDATE classes SET source='srm-academia' WHERE slot IS NOT NULL AND day_order BETWEEN 1 AND 5").run();
}
function column(){
  const d=db._db();
  if(!d.prepare("SELECT 1 FROM pragma_table_info('classes') WHERE name='source'").get())d.exec('ALTER TABLE classes ADD COLUMN source TEXT');
  d.exec('CREATE TABLE IF NOT EXISTS plugin_tasks(plugin TEXT NOT NULL,key TEXT NOT NULL,task_id INTEGER,due TEXT,PRIMARY KEY(plugin,key))');
  return d;
}

// ── filing what a plugin read ────────────────────────────────────────────────
// Writes only when the college's own data changed, so edits made in Adret stay.
function saveClasses(id,classes,marks){
  let period=0,day=0;
  const rows=classes.map(c=>{period=c.day_order===day?period+1:1;day=c.day_order;const {day_order,...rest}=c;return {day_order,period,...rest};});
  const mark=JSON.stringify(rows);
  if(!rows.length||mark===marks.classes)return false;
  const d=column(),add=d.prepare(`INSERT INTO classes (day_order,period,slot,subject,code,room,faculty,start_time,end_time,kind,note,source)
    VALUES (@day_order,@period,@slot,@subject,@code,@room,@faculty,@start_time,@end_time,@kind,@note,@source)`);
  d.transaction(()=>{
    d.prepare('DELETE FROM classes WHERE source=?').run(id);
    for(const r of rows)add.run({...r,source:id});
  })();
  marks.classes=mark;return true;
}
function saveDays(days,marks){
  const mark=JSON.stringify(days.map(x=>[x.date,x.day_order]));
  if(!days.length||mark===marks.days)return false;
  const d=db._db();
  // A date without a day order is a holiday, kept as an empty value.
  const put=d.prepare('INSERT INTO day_order_overrides (date, day_order) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET day_order = excluded.day_order');
  d.transaction(()=>{for(const x of days)put.run(x.date,x.day_order);})();
  marks.days=mark;return true;
}
// Each assignment becomes one task. A date moved by the college moves the task, unless you set another.
function saveTasks(id,tasks){
  if(!tasks.length)return 0;
  const d=column(),known=new Map(d.prepare('SELECT * FROM plugin_tasks WHERE plugin=?').all(id).map(r=>[r.key,r]));
  let added=0;
  for(const t of tasks){
    const row=known.get(t.key);
    if(!row){
      const made=db.createTask({title:t.title,deadline:t.due,category:'Academics',course_code:t.course,links:t.link?[t.link]:[],source:'plugin:'+id});
      d.prepare('INSERT INTO plugin_tasks(plugin,key,task_id,due) VALUES(?,?,?,?)').run(id,t.key,made.id,t.due);added++;
    }else if(row.due!==t.due){
      const task=d.prepare('SELECT * FROM tasks WHERE id=?').get(row.task_id);
      if(task&&!task.completed&&String(task.deadline||'').slice(0,10)===(row.due||''))db.updateTask(task.id,{deadline:t.due});
      d.prepare('UPDATE plugin_tasks SET due=? WHERE plugin=? AND key=?').run(t.due,id,t.key);
    }
  }
  return added;
}
function save(id,raw,now=new Date()){
  const p=find(id),r=rules.result(raw,p),before=of(id),marks={...before.marks};
  const codes=[...new Set(r.classes.map(c=>c.code||c.subject))].sort();
  const changed=[saveClasses(id,r.classes,marks),saveDays(r.days,marks)].some(Boolean),added=saveTasks(id,r.tasks);
  keep(id,{on:true,syncedAt:now.toISOString(),problem:'',label:r.label,courses:codes.length,codes:codes.join(),tasks:r.tasks.length,until:r.until,daysUntil:r.days.at(-1)?.date||before.daysUntil||null,marks});
  return {ok:true,changed:changed||added>0,added,newCourses:!!before.syncedAt&&codes.length>0&&(before.codes||'')!==codes.join(),...state(id,now)};
}

/** Runs one plugin and files the result. `run` gets the plugin and what it is told. */
const running=new Map();
function sync(id,run,now=new Date()){
  if(!running.has(id))running.set(id,(async()=>{
    const p=find(id);
    try{return save(id,await run(p,{today:isoDay(now),options:of(id).options||{}}),now);}
    catch(e){
      if(of(id).syncedAt)keep(id,{problem:e.needsLogin?'signin':String(e.message).slice(0,200)});
      return {ok:false,needsLogin:!!e.needsLogin,error:e.needsLogin?`Sign in to ${p.name} again.`:e.message};
    }
  })().finally(()=>running.delete(id)));
  return running.get(id);
}
/** Plugins that are on, signed in and not read for half a day. */
const due=(now=Date.now())=>all().filter(p=>{const s=state(p.id,new Date(now));return s.on&&s.connected&&!s.needsLogin&&now-Date.parse(s.syncedAt)>EVERY;}).map(p=>p.id);

function setOption(id,key,value){
  const p=find(id),o=p.options.find(x=>x.key===key);
  if(!o)throw Error('Unknown option.');
  if(o.choices.length&&!o.choices.some(([v])=>v===value))throw Error(`Choose one of: ${o.choices.map(([,l])=>l).join(', ')}.`);
  keep(id,{options:{...of(id).options,[key]:String(value).slice(0,100)}});
  return state(id);
}
const setOn=(id,on)=>{find(id);keep(id,{on:!!on});return state(id);};
/** Forgets the account. Classes already in the timetable stay unless `clear` is set. */
function forget(id,{clear=false}={}){
  const s=saved();delete s[id];db.setSetting('plugins.state',JSON.stringify(s));
  if(clear)column().prepare('DELETE FROM classes WHERE source=?').run(id);
  return state(id);
}

// ── adding and removing ──────────────────────────────────────────────────────
function add(folder){
  if(!home)throw Error('Plugins can not be added here.');
  const p=readFolder(folder);
  if(folders(BUILT_IN).some(f=>path.basename(f)===p.id))throw Error(`"${p.id}" is the name of a plugin that is built in.`);
  const to=path.join(home,p.id);
  if(path.resolve(folder)!==path.resolve(to)){
    fs.mkdirSync(to,{recursive:true});
    for(const name of Object.keys(FILES))fs.copyFileSync(path.join(folder,name),path.join(to,name));
  }
  return setOn(p.id,true);
}
function remove(id){
  const p=find(id);
  if(p.builtIn)throw Error('This one is built in. Turn it off instead.');
  // Only the files Adret copied; anything else in the folder is the user's.
  for(const name of Object.keys(FILES))fs.rmSync(path.join(home,id,name),{force:true});
  try{fs.rmdirSync(path.join(home,id));}catch{/* not empty */}
  return forget(id);
}

// ── for the timetable and the assistant ──────────────────────────────────────
/** Last day a source's classes run, so an old semester stops showing. */
const ends=()=>{adopt();return Object.fromEntries(Object.entries(saved()).filter(([,s])=>s.until).map(([id,s])=>[id,s.until]));};
const daysUntil=()=>{adopt();return Object.values(saved()).map(s=>s.daysUntil).filter(Boolean).sort().at(-1)||null;};
const institution=()=>{try{return all().find(p=>p.institution&&state(p.id).connected)?.institution||'';}catch{return '';}};

module.exports={setHome,readFolder,all,find,list,state,save,sync,due,setOption,setOn,forget,add,remove,ends,daysUntil,institution};
