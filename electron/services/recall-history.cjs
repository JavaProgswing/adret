// What past screen recaps add up to, and clearing them out. They live only in this PC's
// database (table recall_summaries), plus the linked phone when that is switched on.
const db=require('./db.cjs');
const FAILED="(summary IS NULL OR summary='' OR summary LIKE 'Summary failed%')";
const PARTS=[['morning',5,12],['afternoon',12,17],['evening',17,21],['at night',21,29]];
const minutes=r=>Math.max(0,Math.min(12*60,(Date.parse(r.ended_at)-Date.parse(r.started_at))/60000||0));
const partOf=at=>{const h=new Date(at).getHours();return (PARTS.find(([,a,b])=>h>=a&&h<b)||PARTS.find(([,a,b])=>h+24>=a&&h+24<b))[0];};

/** The few things worth knowing, from rows alone. */
function review(rows){
  const good=rows.filter(r=>!r.failed),judged=good.filter(r=>r.verdict),drifted=judged.filter(r=>r.verdict==='drifted');
  const tasks=new Map(),parts=new Map();
  for(const r of good){
    const name=(r.focus_task||'').trim();
    if(name){const t=tasks.get(name.toLowerCase())||{name,minutes:0,times:0};t.minutes+=minutes(r);t.times++;tasks.set(name.toLowerCase(),t);}
  }
  for(const r of judged){const p=parts.get(partOf(r.started_at))||{all:0,off:0};p.all++;if(r.verdict==='drifted')p.off++;parts.set(partOf(r.started_at),p);}
  // A part of the day is named only when it was seen often enough to mean something.
  const worst=[...parts].filter(([,p])=>p.all>=3&&p.off>=2).sort((a,b)=>b[1].off/b[1].all-a[1].off/a[1].all)[0];
  return {count:good.length,failed:rows.length-good.length,minutes:Math.round(good.reduce((n,r)=>n+minutes(r),0)),judged:judged.length,onTrack:judged.length-drifted.length,
    drift:worst&&{part:worst[0],off:worst[1].off,all:worst[1].all},
    tasks:[...tasks.values()].sort((a,b)=>b.minutes-a.minutes).slice(0,3).map(t=>({...t,minutes:Math.round(t.minutes)})),
    first:good.at(-1)?.started_at||null,last:good[0]?.started_at||null,bytes:rows.reduce((n,r)=>n+(r.bytes||0),0)};
}
const has=()=>!!db._db().prepare("SELECT 1 FROM sqlite_master WHERE name='recall_summaries'").get();
const history=()=>has()?review(db._db().prepare(`SELECT started_at,ended_at,verdict,focus_task,${FAILED} failed,length(COALESCE(frames_json,''))+length(COALESCE(summary,''))+length(COALESCE(transcript,'')) bytes FROM recall_summaries ORDER BY started_at DESC`).all()):review([]);
/** A recap without the line that was only for the app. */
const words=s=>{
  const text=String(s||'').replace(/\n?\s*VERDICT:[\s\S]*$/i,'').replace(/[*_#`]+/g,'').trim();
  // Older recaps speak of "the user". It is your screen.
  if(!/\bthe user\b/i.test(text)||/\bthe user (?!is\b|was\b|has\b)\w+s\b/i.test(text))return text;
  return text.replace(/\bThe user's\b/g,'Your').replace(/\bthe user's\b/g,'your').replace(/\bThe user is\b/g,'You are').replace(/\bThe user was\b/g,'You were').replace(/\bThe user has\b/g,'You have').replace(/\bThe user\b/g,'You').replace(/\bthe user\b/g,'you')
    .replace(/\bThey\b/g,'You').replace(/\bthey\b/g,'you').replace(/\bTheir\b/g,'Your').replace(/\btheir\b/g,'your');
};
/** Recaps with words in them, newest first. */
const page=({limit=6,offset=0}={})=>has()?db._db().prepare(`SELECT id,started_at,ended_at,summary,focus_task,verdict,next_step,frames_json FROM recall_summaries WHERE NOT ${FAILED} ORDER BY started_at DESC LIMIT ? OFFSET ?`)
  .all(Math.min(50,limit),Math.max(0,offset)).map(({frames_json,...r})=>{let shot=null;try{const f=JSON.parse(frames_json||'[]');shot=f[Math.floor(f.length/2)]||null;}catch{/* no picture */}return {...r,summary:words(r.summary),shot:shot?.b64?`data:${shot.mime||'image/jpeg'};base64,${shot.b64}`:null};}):[];

/** Which rows a clean-up would take. `pictures` keeps the words and drops the screenshots. */
function chosen(what,now=new Date()){
  if(!has())return [];
  const before=days=>new Date(+now-days*86400e3).toISOString();
  const [where,...args]={failed:[FAILED],month:['started_at<?',before(30)],quarter:['started_at<?',before(90)],pictures:["length(COALESCE(frames_json,''))>2"],all:['1=1']}[what]||[];
  if(!where)throw Error('Choose what to remove.');
  return db._db().prepare(`SELECT id FROM recall_summaries WHERE ${where}`).all(...args).map(r=>r.id);
}
function clean(what,remove,now=new Date()){
  const ids=chosen(what,now);
  if(what==='pictures'){const put=db._db().prepare("UPDATE recall_summaries SET frames_json='[]' WHERE id=?");for(const id of ids)put.run(id);}
  else for(const id of ids)remove(id);
  return {ok:true,count:ids.length,...history()};
}
const counts=now=>Object.fromEntries(['failed','month','quarter','pictures','all'].map(k=>[k,chosen(k,now).length]));
/** The recap of each focus block, by when the block began. Older ones are found by their time. */
function blocks(list=[]){
  const out={};
  if(!has())return out;
  const find=db._db().prepare(`SELECT id,summary,verdict,next_step FROM recall_summaries WHERE NOT ${FAILED} AND (focus_block=? OR focus_block IS NULL AND focus_task IS NOT NULL AND started_at>=? AND started_at<?) ORDER BY started_at DESC LIMIT 1`);
  for(const b of (Array.isArray(list)?list:[]).slice(0,60)){
    if(!b?.start)continue;
    const row=find.get(b.start,b.start,b.end||b.start);
    if(row)out[b.start]={...row,summary:words(row.summary)};
  }
  return out;
}
/** Everything kept about one recap: its pictures in order and, while the app log still has them, the apps in front. */
function one(id){
  const row=has()&&db._db().prepare('SELECT * FROM recall_summaries WHERE id=?').get(+id);
  if(!row)return null;
  const {id:key,started_at,ended_at,summary,focus_task,verdict,next_step,frames_json,chapters_json}=row;
  let shots=[],log=null,chapters=null;
  try{shots=JSON.parse(frames_json||'[]').filter(f=>f?.b64).map(f=>({at:f.ts,src:`data:${f.mime||'image/jpeg'};base64,${f.b64}`}));}catch{/* no pictures */}
  try{log=require('./recall-focus.cjs').known(require('./attention.cjs').during(Date.parse(row.started_at),Date.parse(row.ended_at)));}catch{/* the words are still there */}
  try{chapters=chapters_json?JSON.parse(chapters_json):null;}catch{/* written before pages were read */}
  return {id:key,started_at,ended_at,summary:words(summary),focus_task,verdict,next_step,shots,log,chapters};
}
module.exports={review,words,history,page,one,blocks,clean,counts};
