const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs'),path=require('node:path');
const services=path.join(__dirname,'../electron/services');
const HOUR=3600e3,stamp=d=>[d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
function load(){
  const c=new DatabaseSync(':memory:'),settings={};
  c.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const d={exec:s=>c.exec(s),prepare:s=>{const q=c.prepare(s);return{run:(...a)=>q.run(...a),get:(...a)=>q.get(...a),all:(...a)=>q.all(...a)};},
    transaction:fn=>(...a)=>{c.exec('BEGIN');try{const r=fn(...a);c.exec('COMMIT');return r;}catch(e){c.exec('ROLLBACK');throw e;}}};
  const db={_db:()=>d,getSetting:k=>settings[k],setSetting:(k,v)=>{settings[k]=v;},listTasks:()=>d.prepare('SELECT * FROM tasks WHERE completed=0').all(),getDayNote:()=>null,hasDayNotePasscode:()=>false,dayOrderForDate:()=>null,classesForDayOrder:()=>[],listClassOverrides:()=>[]};
  for(const key of Object.keys(require.cache))if(key.startsWith(services))delete require.cache[key];
  const file=require.resolve('../electron/services/db.cjs');require.cache[file]={id:file,filename:file,loaded:true,exports:db};
  return {d,settings,get:n=>require('../electron/services/'+n+'.cjs')};
}
const contest=(id,start)=>({id,name:'Round '+id,start,minutes:120,url:'https://codeforces.com/contests/'+id});

test('contests show in Reminders, due only within a day, never after the start',()=>{
  const app=load(),now=new Date(2026,11,26,11);
  app.settings['contests.upcoming']=JSON.stringify({items:[contest('late',+now+72*HOUR),contest('past',+now-HOUR),contest('soon',+now+9*HOUR)]});
  const rows=app.get('reminders').inbox(now).filter(r=>r.kind==='contest');
  assert.deepEqual(rows.map(r=>[r.title,r.due]),[['Round soon',true],['Round late',false]]);
  assert.match(rows[0].url,/^https:/);
});
test('the phone gets the same contests, and an empty day does not fail',()=>{
  const app=load(),now=new Date();
  const {study,contests}=app.get('routine').dayForSync(now);assert.deepEqual({study,contests},{study:[],contests:[]});
  app.settings['contests.upcoming']=JSON.stringify({items:[contest('soon',+now+HOUR)]});
  const day=app.get('routine').dayForSync(now);
  assert.equal(day.contests[0].title,'Round soon');assert.equal(+new Date(day.contests[0].start),+now+HOUR);
});
test('the day plan never overlaps a contest or a class, and drops nothing silently',()=>{
  const app=load(),now=new Date(2026,11,26,11);
  app.settings['contests.upcoming']=JSON.stringify({items:[contest('soon',+now+HOUR)]});
  const add=app.d.prepare('INSERT INTO tasks(title,deadline,estimated_minutes) VALUES (?,?,?)');
  for(let i=0;i<12;i++)add.run('Task '+i,stamp(now),90);
  const plan=app.get('day-plan').plan(now,{classes:[{subject:'Compilers',start_time:'15:00',end_time:'16:00'}]});
  for(let i=1;i<plan.rows.length;i++)assert.ok(plan.rows[i].start>=plan.rows[i-1].end,plan.rows[i].title);
  assert.ok(plan.rows.some(r=>r.title==='Compilers')&&plan.rows.some(r=>r.title==='Round soon'));
  assert.equal(plan.rows.filter(r=>!r.fixed).length+plan.left.length,12);
});
test('Assistant answers the starter questions itself and leaves the rest to the model',()=>{
  const {answer,report}=load().get('insights'),now=new Date();
  for(const q of ['What am I behind on?','Where did my time go?','How much did I focus today?','How many tasks did I finish this week?'])assert.equal(typeof answer(q,now),'string',q);
  for(const q of ['Explain attention','Write an email to my guide','How much did I focus on the parser?'])assert.equal(answer(q,now),null,q);
  assert.deepEqual(report(now).totals,{timed:0,fun:0,phone:0,pc:0,tasks:0});
});
