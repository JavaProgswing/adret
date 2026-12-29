// The answers a check-in offers. The card over other apps and the one inside Adret share this list.
const START=25;
// While a locked block runs it cannot be stopped, so a break is not offered.
const locked=()=>{const z=require('./db.cjs').activeZenSession?.();return z?.mode==='locked'&&Date.parse(z.ends_at)>Date.now();};
function actionsFor(item){
  const running=!!item?.data?.started_at;
  switch(item?.type){
    case 'drift_prompt':return [['back','Back to it',true],['relevant','It’s for this'],['break','Take 5']];
    case 'focus_check':return [['on_track','On track',true],['stuck','I’m stuck'],['break','Take 5']];
    case 'rest_prompt':return [['break','Take 5',true],['dismiss','Keep going']];
    case 'return_prompt':return running?[['dismiss','Carry on',true],['break','Take 5']]:[['start','Start '+minutes(item)+' min',true],['snooze','Later']];
    case 'overrun_prompt':return [...canStart(item)?[['start','Start '+minutes(item)+' min',true]]:[['open','Choose focus',true]],['more',item.data.mode==='leisure'?'10 more min':'5 more min']];
    case 'work_prompt':case 'browse_prompt':return [['start','Start '+minutes(item)+' min',true],['snooze','Later']];
    default:return [];
  }
}
const canStart=item=>!!(item.data.task_id||item.data.lane_id||item.data.title);
const minutes=item=>{const n=Number(item?.data?.minutes);return item?.type==='work_prompt'&&n>=5&&n<=240?n:START;};
const list=item=>actionsFor(item).filter(([id])=>id!=='break'||!locked()).map(([id,label,main])=>({id,label,main:!!main}));

// Runs one answer. `use` holds the parts main.cjs owns: the timer, the windows and the event bus.
async function run(id,action,use){
  const accountability=require('./accountability.cjs');
  const row=accountability.find(id);
  if(!row||row.handled_at)return {ok:true};
  if(!['dismiss','snooze'].includes(action)&&!actionsFor(row).some(([a])=>a===action))throw Error('Choose one of the answers.');
  const rest=async(mode,planned_minutes)=>{
    if(row.data.started_at){
      const stopped=await use.stop(row.data.started_at);
      if(!stopped?.ok)throw Error(stopped?.error||'Check your current timer.');
    }
    const r=await use.focus({mode,title:mode==='leisure'?'Leisure':'Break',planned_minutes});
    if(!r?.ok)throw Error(r?.error||'Could not start a timer.');
  };
  if(action==='break')await rest('rest',5);
  if(action==='more')await rest(row.data.mode==='leisure'?'leisure':'rest',row.data.mode==='leisure'?10:5);
  if(action==='start'){
    const {title,task_id,lane_id,step}=row.data;
    const r=await use.focus({title,task_id:task_id||undefined,lane_id:task_id?undefined:lane_id||undefined,outcome:step||title,planned_minutes:minutes(row)});
    if(!r?.ok)throw Error(r?.error||'Could not start a timer.');
  }
  const answer={back:'back',on_track:'on_track',stuck:'stuck',relevant:'relevant',snooze:'snooze',dismiss:'dismiss'}[action]||'open';
  const result=accountability.respond({id,action:answer});
  if(action==='open')use.open('focus');
  if(action==='stuck')use.stuck({title:row.data.title,task_id:row.data.task_id});
  return {ok:true,...result};
}
module.exports={list,run};
