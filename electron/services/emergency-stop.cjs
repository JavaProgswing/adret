// The way out of a locked block. A few a day, so locking keeps its meaning.
const db=require('./db.cjs');
const PER_DAY=2,KEY='focus.emergency';
const day=now=>{const d=new Date(now);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
function used(now){
  let saved={};
  try{saved=JSON.parse(db.getSetting(KEY)||'{}')||{};}catch{/* a damaged value counts as unused */}
  return saved.date===day(now)?Math.max(0,Math.min(PER_DAY,Number(saved.used)||0)):0;
}
const state=(now=Date.now())=>({max:PER_DAY,left:PER_DAY-used(now)});
/** Spends one. False when today's are gone. */
function spend(now=Date.now()){
  const n=used(now);
  if(n>=PER_DAY)return false;
  db.setSetting(KEY,JSON.stringify({date:day(now),used:n+1}));
  return true;
}
module.exports={PER_DAY,state,spend};
