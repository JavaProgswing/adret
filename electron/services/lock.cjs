// While a locked block runs, nothing that would loosen it can change: its rules, the daily limits,
// what counts as a distraction, and the tracking all of that rests on. It opens again when the block
// ends or an emergency stop is spent.
const db=require('./db.cjs');
// Settings a locked block depends on. Everything else, such as the theme, stays free.
const HELD=/^(shield\.|limits\.|focus\.emergency$|timer\.strictGuard$|attention\.|accountability\.|activity\.(overrides\.|tracking$|idleThresholdMin$|distractionNudgeMin$)|ui\.autostart$|ui\.minimizeToTray$|folderLock\.)/;
/** When the running locked block ends, or null when nothing is locked. */
function until(now=Date.now()){
  let session=null;
  try{session=db.activeZenSession?.();}catch{/* the database is not open yet */}
  return session?.mode==='locked'&&Date.parse(session.ends_at)>now?session.ends_at:null;
}
const words=at=>'Locked until '+new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
/** The answer to give instead of making the change, or null when the change is fine. */
function refuse(now){
  const at=until(now);
  return at?{ok:false,locked:true,until:at,error:words(at)}:null;
}
/** Runs `fn` unless a block is locked. */
const guard=fn=>(...args)=>refuse()||fn(...args);
/** Throws for a setting that a locked block depends on. */
function check(key){
  if(!HELD.test(String(key)))return;
  const no=refuse();
  if(no)throw Error(no.error);
}
module.exports={until,refuse,guard,check,words,HELD};
