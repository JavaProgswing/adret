// One search over tasks, projects, tracks, topics, notes, people and classes.
// Runs on every keystroke, so it only reads saved rows. The journal is left out:
// it has its own lock.
const db=require('./db.cjs');
const workspace=require('./workspace.cjs');

const FILLER=new Set('a an and are about at can could did do does find for from give how i in is it me my of on or please show that the there to was were what when where which who why will with you your'.split(' '));
const words=text=>String(text||'').toLowerCase().replace(/[^\p{L}\p{N}+#.\- ]+/gu,' ').split(/\s+/).map(w=>w.replace(/^[.\-]+|[.\-]+$/g,'')).filter(Boolean);
/** The words that carry the meaning, or all of them when nothing else is left. */
function terms(text){
  const all=words(text).slice(0,12),kept=all.filter(w=>!FILLER.has(w));
  return kept.length?kept:all;
}
/** "bookings" and "booking" both find "book". */
const root=w=>w.length>5?w.replace(/(?:ings?|ies|ed|es|s)$/,''):w.length>3?w.replace(/s$/,''):w;
/** 0 when a word is missing. Titles beat details, and starts of words beat middles. */
function score(list,title,extra=''){
  const name=String(title||'').toLowerCase(),rest=String(extra||'').toLowerCase();
  let total=0;
  for(const term of list){
    const at=name.indexOf(term);
    if(at===0)total+=12;
    else if(at>0)total+=/[\p{L}\p{N}]/u.test(name[at-1])?4:9;
    else if(rest.includes(term))total+=2;
    else return 0;
  }
  if(name===list.join(' '))total+=20;
  return total/list.length;
}
const lookOf=t=>{try{return typeof t.look==='string'?JSON.parse(t.look):t.look||undefined;}catch{return undefined;}};
const hasTable=(d,name)=>!!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const snippet=(body,list)=>{
  const flat=String(body||'').replace(/[#*_`>[\]]+/g,'').replace(/\s+/g,' ').trim(),low=flat.toLowerCase();
  const hit=Math.min(...list.map(t=>low.indexOf(t)).filter(n=>n>=0).concat(low.length));
  const at=hit<low.length&&hit>40?flat.indexOf(' ',hit-24)+1:0;
  return (at?'…':'')+flat.slice(at,at+110);
};
function local(list){
  const d=db._db(),rows=[];
  const add=(kind,id,title,detail,extra,more={})=>{
    const n=score(list,title,extra);
    // Finished work that only mentions the word in its description is noise.
    if(n&&!(more.done&&n<4))rows.push({kind,id,title,detail,score:n+(more.lift||0),...more});
  };
  for(const t of d.prepare("SELECT id,look,title,description,category,deadline,course_code,completed,COALESCE(kind,'task') kind FROM tasks WHERE completed=0 OR date(completed_at)>=date('now','-30 days')").all())
    add('task',t.id,t.title,t.completed?'Done':t.kind==='habit'?'Habit':t.category||'',[t.description,t.category,t.course_code].join(' '),{look:lookOf(t),done:!!t.completed,due:t.completed?null:t.deadline,lift:t.completed?-3:1});
  for(const l of workspace.list().lanes){
    const project=['project','hackathon'].includes(l.kind);
    add(project?'project':'track',l.id,l.title,l.next_step||(project?'Project':'Track'),[l.outcome,l.next_step].join(' '),{lift:l.status==='active'?1:-2});
  }
  if(hasTable(d,'study_items'))for(const i of d.prepare('SELECT s.key,s.spec,s.done,l.title track FROM study_items s JOIN workspace_lanes l ON l.id=s.lane_id').all()){
    let spec={};try{spec=JSON.parse(i.spec||'{}');}catch{/* a broken row is not worth failing a search */}
    if(spec.title)add('topic',i.key,spec.title,i.track,spec.goal||'',{track:i.track,lift:-1});
  }
  for(const p of db.listPeople())add('person',p.id,p.name,p.github_username?'@'+p.github_username:'Person',p.github_username||'',{picture:p.avatar_url||''});
  const seen=new Set();
  for(const c of db.listClasses()){
    if(seen.has(c.subject))continue;
    seen.add(c.subject);
    add('class',c.id,c.subject,[c.day_order?'Day order '+c.day_order:'',c.start_time,c.room].filter(Boolean).join(' · '),[c.code,c.faculty].join(' '));
  }
  return rows;
}
async function notes(list){
  const source=require('./notes.cjs');
  // Whole phrase first, then the longest word, so "note on attention" still lands.
  const longest=[...list].sort((a,b)=>b.length-a.length)[0];
  const found=new Map();
  for(const q of new Set([list.join(' '),longest])){
    for(const n of await source.search(q,{limit:30,quick:true}))found.set(n.id,n);
    if(found.size>=8)break;
  }
  return [...found.values()].map(n=>({kind:'note',id:n.id,title:n.title||'Untitled',detail:snippet(n.body,list),score:score(list,n.title||'',n.body||''),body:n.body||''})).filter(n=>n.score);
}
async function search(text,{limit=8,withBody=false}={}){
  const list=terms(text);
  if(!list.length||list.join('').length<2)return [];
  const rows=local(list);
  try{rows.push(...await notes(list));}catch(e){console.warn('[quick-search] notes:',e.message);}
  const kept={},out=[];
  for(const r of rows.sort((a,b)=>b.score-a.score)){
    kept[r.kind]=(kept[r.kind]||0)+1;
    if(kept[r.kind]>4)continue;
    const {body,...row}=r;
    out.push(withBody?r:row);
    if(out.length>=limit)break;
  }
  return out;
}
/** Before anything is typed: what was picked for today, then what is due soonest. */
function start(){
  const {tasks,picks}=workspace.list();
  return tasks.filter(t=>(!t.kind||t.kind==='task')&&(picks.includes(t.id)||t.deadline))
    .sort((a,b)=>picks.includes(b.id)-picks.includes(a.id)||String(a.deadline||'9999').localeCompare(String(b.deadline||'9999')))
    .slice(0,3).map(t=>({kind:'task',id:t.id,title:t.title,detail:picks.includes(t.id)?'Picked for today':'',due:t.deadline,look:lookOf(t)}));
}
/** Everything the quick bar needs for one line of text. */
async function find(text){
  const clean=String(text||'').trim().slice(0,300);
  const safe=(name,fn,or)=>{try{return fn();}catch(e){console.warn('[quick-search] '+name+':',e.message);return or;}};
  const edit=safe('edits',()=>require('./task-edit.cjs'));
  if(!clean)return {rows:start(),draft:null,tips:safe('tips',()=>require('./suggest.cjs').list(),[]).slice(0,3),undo:edit?.canUndo()||null};
  const parse=require('./quick-parse.cjs');
  let draft=null;
  try{draft=require('./assistant-actions.cjs').propose(clean);}catch(e){console.warn('[quick-search] draft:',e.message);}
  const guide=safe('guide',()=>require('./task-guide.cjs'));
  return {rows:await search(clean),draft,edits:safe('edits',()=>edit.propose(clean),[]),guide:safe('guide',()=>guide.breakdown(clean),null),plan:!!guide?.wants(clean),
    task:parse.task(clean),focus:parse.focus(clean.replace(/^(?:f|focus):\s*/i,''))};
}
/** Matching rows for a question, loosened word by word until something fits. */
async function evidence(question,{noteText=false}={}){
  const list=[...new Set(terms(question).filter(w=>w.length>2).map(root))].slice(0,8);
  let rows=list.length?await search(list.join(' '),{limit:6,withBody:true}):[];
  if(!rows.length&&list.length){
    // No row has every word. Take each word alone; a word few rows have says more.
    const seen=new Map();
    for(const word of list){
      const hits=await search(word,{limit:12,withBody:true});
      for(const row of hits){
        const key=row.kind+':'+row.id,old=seen.get(key)||{...row,score:0};
        old.score+=(1+Math.min(row.score,12)/24)/Math.sqrt(hits.length);seen.set(key,old);
      }
    }
    rows=[...seen.values()].sort((a,b)=>b.score-a.score);
    rows=rows.filter(x=>x.score>=rows[0].score*.45).slice(0,5);
  }
  return rows.map(r=>({type:r.kind,title:String(r.title).slice(0,120),detail:String(r.detail||'').slice(0,160),...(r.due?{due:r.due}:{}),
    ...(r.done?{done:true}:{}),...(noteText&&r.body?{text:r.body.slice(0,900)}:{})}));
}
module.exports={find,search,evidence,terms,score,root};
