// Removing what is finished. Time spent and session history always stay.
const db=require('./db.cjs');
const workspace=require('./workspace.cjs');
const studyPlan=require('./study-plan.cjs');
const whole=n=>{if(!Number.isSafeInteger(+n)||+n<1)throw Error('Choose what to remove.');return +n;};
const agoDay=(days,now)=>{const d=new Date(now);d.setDate(d.getDate()-days);return d.toLocaleDateString('en-CA');};
const connection=()=>{workspace.list();const d=db._db();studyPlan.ensure(d);return d;};

function finished(days,now){
  return db._db().prepare("SELECT id FROM tasks WHERE completed=1 AND COALESCE(kind,'task')='task' AND date(completed_at,'localtime')<=?").all(agoDay(days,now)).map(r=>r.id);
}
/** How many finished tasks there are: all of them, and those done over a week or a month ago. */
const taskCounts=(now=new Date())=>({all:finished(0,now).length,week:finished(7,now).length,month:finished(30,now).length});
function clearTasks({days=0}={},now=new Date()){
  if(![0,7,30].includes(days))throw Error('Choose what to remove.');
  const ids=finished(days,now);
  db._db().transaction(()=>{for(const id of ids)db.deleteTask(id);})();
  return {ok:true,count:ids.length};
}
/** A project or track, its steps that were never done, and its study items. Finished steps stay as finished tasks. */
function removeLane(value){
  const id=whole(value),d=connection(),lane=d.prepare('SELECT id,title FROM workspace_lanes WHERE id=?').get(id);
  if(!lane)throw Error('That is already gone.');
  d.transaction(()=>{
    for(const t of d.prepare('SELECT t.id FROM workspace_lane_tasks m JOIN tasks t ON t.id=m.task_id WHERE m.lane_id=? AND t.completed=0').all(id))db.deleteTask(t.id);
    for(const table of ['workspace_lane_tasks','workspace_lane_finishes','workspace_plan','workspace_progress','study_items'])d.prepare(`DELETE FROM ${table} WHERE lane_id=?`).run(id);
    d.prepare('DELETE FROM workspace_lanes WHERE id=?').run(id);
  })();
  return {ok:true,title:lane.title};
}
/** Every finished project, or every finished track. */
function clearLanes(which){
  if(!['projects','tracks'].includes(which))throw Error('Choose what to remove.');
  const d=connection(),projects="kind IN ('project','hackathon')";
  const rows=d.prepare(`SELECT id FROM workspace_lanes WHERE status='completed' AND ${which==='projects'?projects:'NOT '+projects}`).all();
  for(const r of rows)removeLane(r.id);
  return {ok:true,count:rows.length};
}
/** One step of a project, done or not. */
function removeStep({lane,task}={}){
  const d=connection(),row=d.prepare('SELECT m.step,l.next_step FROM workspace_lane_tasks m JOIN workspace_lanes l ON l.id=m.lane_id WHERE m.lane_id=? AND m.task_id=?').get(whole(lane),whole(task));
  if(!row)throw Error('That step is already gone.');
  d.transaction(()=>{
    db.deleteTask(+task);d.prepare('DELETE FROM workspace_lane_tasks WHERE lane_id=? AND task_id=?').run(+lane,+task);
    if(row.next_step===row.step)d.prepare("UPDATE workspace_lanes SET next_step='' WHERE id=?").run(+lane);
  })();
  return {ok:true};
}
/** One item of a track. Items from the built-in library can only be hidden. */
function removeItem(key){
  const d=connection(),row=d.prepare('SELECT lane_id,task_id FROM study_items WHERE key=? AND lane_id IS NOT NULL AND spec IS NOT NULL').get(String(key||''));
  if(!row)throw Error('That is part of the library. Hide it in Manage tracks.');
  d.transaction(()=>{
    const open=row.task_id&&d.prepare('SELECT 1 FROM tasks WHERE id=? AND completed=0').get(row.task_id);
    if(open)db.deleteTask(row.task_id);
    d.prepare('DELETE FROM study_items WHERE key=?').run(key);
    const next=d.prepare('SELECT s.spec FROM study_items s LEFT JOIN tasks t ON t.id=s.task_id WHERE s.lane_id=? AND s.spec IS NOT NULL AND COALESCE(t.completed,s.done)=0').all(row.lane_id)
      .map(r=>JSON.parse(r.spec)).sort((a,b)=>(a.order??0)-(b.order??0))[0];
    d.prepare('UPDATE workspace_lanes SET next_step=? WHERE id=?').run(next?.title||'',row.lane_id);
  })();
  return {ok:true};
}
module.exports={taskCounts,clearTasks,removeLane,clearLanes,removeStep,removeItem};
