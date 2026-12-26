const db=require('./db.cjs');
const {ensure,taskFields}=require('./study-plan.cjs');
const catalog=require('./study-library.json');

const today=()=>new Date().toLocaleDateString('en-CA');
function list(){
  const d=db._db();
  ensure(d);
  const rows=d.prepare(`SELECT s.*,t.completed,t.title AS task_title,w.title AS project,w.status AS project_status
    FROM study_items s LEFT JOIN tasks t ON t.id=s.task_id LEFT JOIN workspace_lanes w ON w.id=s.lane_id ORDER BY s.key`).all()
    .sort((a,b)=>(a.lane_id||0)-(b.lane_id||0)||(a.spec&&b.spec?(JSON.parse(a.spec).order??0)-(JSON.parse(b.spec).order??0):0));
  const saved=new Map(rows.map(r=>[r.key,r]));
  return [...rows.filter(r=>r.spec).map(r=>JSON.parse(r.spec)),...catalog].map(item=>{
    const r=saved.get(item.key);
    return {...item,project:r?.project,lane:r?.lane_id,status:r?.project_status,
      taskId:r?.task_id,taskTitle:r?.task_title,done:!!(r?.task_id?r.completed:r?.done),
      checks:JSON.parse(r?.checks||'[]'),note:r?.note||''};
  });
}

function change({key,action,index,checked,note}={}){
  const d=db._db();
  return d.transaction(()=>{
    const item=list().find(x=>x.key===key);
    if(!item)throw Error('Study item not found');
    d.prepare('INSERT OR IGNORE INTO study_items(key) VALUES (?)').run(key);
    let taskId=item.taskId;
    const finish=checked=>{
      if(taskId && item.done!==checked)db.toggleTask(taskId);
      d.prepare('UPDATE study_items SET done=? WHERE key=?').run(+checked,key);
      if(item.lane&&!item.date){
        d.prepare('UPDATE study_items SET worked=? WHERE key=?').run(checked?today():'',key);
        const next=list().find(x=>x.lane===item.lane&&!x.done);
        d.prepare('UPDATE workspace_lanes SET next_step=? WHERE id=?').run(next?.title||'',item.lane);
      }
    };
    if(action==='note'){
      if(typeof note!=='string'||note.length>12000)throw Error('Notes can contain up to 12,000 characters.');
      d.prepare('UPDATE study_items SET note=? WHERE key=?').run(note,key);
    }else if(action==='check'){
      if(!Number.isInteger(index)||!item.steps?.[index]||typeof checked!=='boolean')throw Error('Invalid checklist step');
      const checks=new Set(item.checks);
      if(checked)checks.add(index);else checks.delete(index);
      d.prepare('UPDATE study_items SET checks=?,worked=? WHERE key=?').run(JSON.stringify([...checks]),checked?today():'',key);
      // The last sitting of a track finishes the item, so the next one is ready.
      if(item.lane&&!item.date&&!item.done&&checks.size===item.steps.length)finish(true);
    }else if(action==='done'){
      if(typeof checked!=='boolean')throw Error('Choose a completion state');
      finish(checked);
    }else if(action==='plan'){
      if(item.done)throw Error('Reopen this item before scheduling it.');
      if(item.lane && item.status!=='active')throw Error('Resume the project first.');
      if(!taskId){
        taskId=db.createTask(taskFields(item)).id;
        d.prepare('UPDATE study_items SET task_id=? WHERE key=?').run(taskId,key);
        if(item.lane)d.prepare('INSERT INTO workspace_lane_tasks(lane_id,step,task_id) VALUES (?,?,?)').run(item.lane,item.title,taskId);
      }
      if(item.lane)d.prepare('UPDATE workspace_lanes SET next_step=? WHERE id=?').run(item.title,item.lane);
    }else throw Error('Unknown study action');
    return {ok:true,id:taskId,title:item.title,completed:action==='done'?checked:undefined};
  })();
}
module.exports={list,change};
