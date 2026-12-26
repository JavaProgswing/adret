export function sessionChoice(row){
  const planned=Number(row.planned_seconds)||0;
  const used=Math.max(0,Math.round((Date.parse(row.block_end||row.ended_at)-Date.parse(row.block_start))/1000))||row.seconds;
  const left=planned-used;
  const resume=left>0&&!row.task_done&&['stopped','interrupted','cancelled'].includes(row.reason);
  const minutes=Math.min(240,Math.max(5,Math.ceil((resume?left:planned||used)/60)));
  return {minutes,resume,used};
}

export function sessionPayload(row,minutes,interval){
  const work=row.category==='productive', linked=work&&!row.task_done;
  return {
    mode:work?'focus':row.category,title:row.title,
    outcome:work?row.outcome||row.title:'',
    task_id:linked?row.task_id||null:null,
    lane_id:linked&&!row.task_id?row.lane_id||null:null,
    planned_minutes:minutes,checkin_minutes:work&&[0,5,10,15,20].includes(interval)?interval:0
  };
}
