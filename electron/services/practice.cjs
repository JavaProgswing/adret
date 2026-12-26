const db=require('./db.cjs');
const {day}=require('./workspace.cjs');
const gaps={retry:1,hint:3,solved:7};
function connection(){
  const d=db._db();
  d.exec(`CREATE TABLE IF NOT EXISTS practice_attempts (
    id INTEGER PRIMARY KEY,slug TEXT NOT NULL,attempted_at TEXT NOT NULL,
    day TEXT NOT NULL, verdict TEXT NOT NULL,note TEXT NOT NULL,review_on TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_practice_slug ON practice_attempts(slug,id);`);
  return d;
}
function list(){
  // Each problem's latest attempt sets its next review. Older entries stay in the log.
  const d=connection();
  const latest=d.prepare(`SELECT * FROM practice_attempts WHERE id IN
    (SELECT max(id) FROM practice_attempts GROUP BY slug) ORDER BY review_on,id`).all();
  const recent=d.prepare('SELECT * FROM practice_attempts ORDER BY id DESC LIMIT 60').all();
  const today=d.prepare("SELECT count(*) attempts,count(DISTINCT CASE WHEN verdict='solved' THEN slug END) solved FROM practice_attempts WHERE day=?").get(day());
  const solved=d.prepare("SELECT slug,max(day) AS day FROM practice_attempts WHERE verdict='solved' GROUP BY slug").all();
  return {latest,recent,today,solved};
}
function record(input={}){
  const {slug,verdict}=input;
  if(typeof slug!=='string'||!/^[a-z0-9-]{1,140}$/.test(slug))throw Error('Choose a practice problem');
  if(!Object.hasOwn(gaps,verdict))throw Error('Choose a result');
  const note=String(input.note??'').trim();
  if(note.length>6000)throw Error('Keep the attempt note within 6000 characters');
  const d=connection(),now=new Date(),review=new Date(now);
  review.setDate(review.getDate()+gaps[verdict]);
  d.prepare('INSERT INTO practice_attempts(slug,attempted_at,day,verdict,note,review_on) VALUES(?,?,?,?,?,?)')
    .run(slug,now.toISOString(),day(now),verdict,note,day(review));
  let completedTask=false;
  if(verdict==='solved')try{completedTask=require('./attention.cjs').markPractice(slug);}catch(e){console.warn('[practice review]',e.message);}
  return {...list(),completedTask};
}
function remove(id){
  if(!Number.isSafeInteger(id)||id<1)throw Error('Choose an attempt');
  connection().prepare('DELETE FROM practice_attempts WHERE id=?').run(id);
  return list();
}
function accepted(){
  const d=connection();
  if(!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='self_solves'").get())return [];
  return d.prepare("SELECT platform,problem_id,title,rating,solved_at AS submitted_at,'Accepted' AS verdict FROM self_solves WHERE platform IN ('leetcode','codeforces') ORDER BY solved_at").all();
}
module.exports={list,record,remove,accepted};
