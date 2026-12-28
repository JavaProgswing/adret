const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const {DatabaseSync}=require('node:sqlite');
let d,classes=[],breaks=[],contests=[];
const load=Module._load;
Module._load=function(name,...rest){
  if(/\/db\.cjs$/.test(name))return {_db:()=>d};
  if(/workspace-schedule\.cjs$/.test(name))return {breaksOn:()=>breaks};
  if(/\/workspace\.cjs$/.test(name))return {day:t=>new Date(t).toLocaleDateString('en-CA')};
  if(/timetable\.cjs$/.test(name))return {today:()=>({classes})};
  if(/contests\.cjs$/.test(name))return {events:()=>contests};
  return load.call(this,name,...rest);
};
const {sceneDay}=require('../electron/services/scene-day.cjs');
const monday=new Date(2026,11,28,9),saturday=new Date(2026,11,26,9);
function fresh(){
  classes=[];breaks=[];contests=[];
  d=new DatabaseSync(':memory:');
  d.exec("CREATE TABLE tasks(title TEXT,deadline TEXT,priority INTEGER,completed INTEGER DEFAULT 0,kind TEXT);CREATE TABLE activity_sessions(date TEXT,minutes REAL,source TEXT,category TEXT)");
}
const task=(title,deadline,priority=3,completed=0,kind=null)=>d.prepare('INSERT INTO tasks VALUES(?,?,?,?,?)').run(title,deadline,priority,completed,kind);

test('due holds open tasks up to tonight, the most important first',()=>{
  fresh();
  task('Later tonight','2026-12-28T23:30:00',3);task('Exam form','2026-12-28',1);task('Overdue essay','2026-12-20',2);
  task('Tomorrow','2026-12-29',1);task('Finished','2026-12-28',1,1);task('No date',null,1);task('A project','2026-12-28',1,0,'project');
  assert.deepEqual(sceneDay(monday).due,['Exam form','Overdue essay','Later tonight']);
});
test('a time stored in UTC counts on the local day',()=>{
  fresh();task('Late one',new Date(2026,11,28,23,0).toISOString());task('Early one',new Date(2026,11,29,0,30).toISOString());
  assert.deepEqual(sceneDay(monday).due,['Late one']);
});
test('days off are weekends without classes and breaks',()=>{
  fresh();assert.equal(sceneDay(monday).off,false);assert.equal(sceneDay(saturday).off,true);
  classes=[{},{override_status:'cancelled'}];
  assert.deepEqual([sceneDay(saturday).off,sceneDay(saturday).classes],[false,1]);
  breaks=[{}];assert.deepEqual([sceneDay(monday).off,sceneDay(monday).classes],[true,0]);
});
test('focus is yesterday’s timed focus only',()=>{
  fresh();
  for(const row of [['2026-12-27',200,'timer','productive'],['2026-12-27',60,'timer','productive'],['2026-12-27',90,'timer','break'],['2026-12-28',50,'timer','productive'],['2026-12-27',70,'tracker','productive']])d.prepare('INSERT INTO activity_sessions VALUES(?,?,?,?)').run(...row);
  contests=[{}];const day=sceneDay(monday);assert.deepEqual([day.focus,day.contest,day.date],[260,true,'2026-12-28']);
});
