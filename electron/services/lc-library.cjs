// Every free LeetCode problem with its level, topics and contest rating, and which ones the
// user has solved. The problem list is public and asked for without a username. The solved list
// comes only from the user's own signed-in LeetCode window (lc-session.cjs).
const db=require('./db.cjs');
const WEEK=7*86400000,PAGE=100;

// The first match names a problem, so "array" never hides what it is really about.
const TOPICS=[
  ['Sliding window',['sliding-window']],
  ['Linked lists',['linked-list']],
  ['Trees',['binary-search-tree','binary-tree','tree','lowest-common-ancestor']],
  ['Binary search',['binary-search']],
  ['Graphs',['graph','graph-theory','topological-sort','shortest-path','union-find','minimum-spanning-tree','eulerian-circuit','strongly-connected-component','biconnected-component']],
  ['Dynamic programming',['dynamic-programming']],
  ['Two pointers',['two-pointers']],
  ['Graphs',['breadth-first-search','depth-first-search']],
  ['Bit manipulation',['bit-manipulation','bitmask']],
  ['Greedy',['greedy']],
  ['Number theory',['number-theory','combinatorics','math']],
  ['Strings',['string','trie','string-matching']],
  ['Arrays & hashing',['array','hash-table','prefix-sum','matrix','counting','sorting']],
];
const NOT_DSA=new Set(['database','shell','concurrency']);
const topicsOf=tags=>[...new Set(TOPICS.filter(([,list])=>list.some(t=>tags.includes(t))).map(([name])=>name))];

let ready;
function table(){
  const d=db._db();
  if(ready!==d){
    d.exec(`CREATE TABLE IF NOT EXISTS lc_problems (slug TEXT PRIMARY KEY,num INTEGER,title TEXT NOT NULL,level TEXT NOT NULL,
      tags TEXT NOT NULL,accepted INTEGER NOT NULL DEFAULT 0,rating INTEGER);
      CREATE TABLE IF NOT EXISTS lc_solved (slug TEXT PRIMARY KEY,state TEXT NOT NULL,seen_at TEXT NOT NULL);`);
    ready=d;rows.cache=null;
  }
  return d;
}
const info=()=>{try{return JSON.parse(db.getSetting('lc.library')||'{}');}catch{return {};}};

const FIELDS='questionFrontendId title titleSlug isPaidOnly difficulty stats topicTags{slug}';
const query=(fields,filters)=>`query Adret($skip:Int!){questionList(categorySlug:"",limit:${PAGE},skip:$skip,filters:${filters}){totalNum data{${fields}}}}`;
async function post(body,send){
  const res=await send('https://leetcode.com/graphql/',{method:'POST',headers:{'Content-Type':'application/json',Referer:'https://leetcode.com/problemset/'},body:JSON.stringify(body)});
  if(!res.ok)throw Error('LeetCode returned '+res.status);
  return res.json();
}
/** Every page of a problem list, three at a time. Throws when any page is missing. */
async function pages(fields,filters,send){
  const ask=async skip=>{
    for(let turn=0;;turn++)try{
      const list=(await post({query:query(fields,filters),variables:{skip}},send)).data?.questionList;
      if(!list?.data)throw Error('LeetCode sent no list');
      return list;
    }catch(e){if(turn>=2)throw e;await new Promise(r=>setTimeout(r,600*(turn+1)));}
  };
  const first=await ask(0),out=[...first.data],left=[];
  for(let skip=PAGE;skip<first.totalNum;skip+=PAGE)left.push(skip);
  await Promise.all([0,1,2].map(async()=>{while(left.length)out.push(...(await ask(left.shift())).data);}));
  const unique=[...new Map(out.map(q=>[q.titleSlug,q])).values()];
  if(unique.length<first.totalNum)throw Error('LeetCode sent '+unique.length+' of '+first.totalNum+' problems');
  return unique;
}
function toRow(q){
  const tags=(q.topicTags||[]).map(t=>t.slug),level=String(q.difficulty||'').toLowerCase();
  if(q.isPaidOnly!==false||!/^[a-z0-9-]{1,140}$/.test(q.titleSlug||'')||!['easy','medium','hard'].includes(level)||tags.some(t=>NOT_DSA.has(t)))return null;
  let accepted=0;try{accepted=JSON.parse(q.stats).totalAcceptedRaw||0;}catch{/* no count */}
  return {slug:q.titleSlug,num:parseInt(q.questionFrontendId,10)||null,title:q.title,level,tags,accepted};
}
function save(list,ratings){
  const d=table(),put=d.prepare('INSERT OR REPLACE INTO lc_problems(slug,num,title,level,tags,accepted,rating) VALUES(?,?,?,?,?,?,?)');
  const old=new Map(d.prepare('SELECT slug,rating FROM lc_problems WHERE rating IS NOT NULL').all().map(r=>[r.slug,r.rating]));
  d.exec('BEGIN');
  try{
    d.exec('DELETE FROM lc_problems');
    for(const q of list)put.run(q.slug,q.num,q.title,q.level,q.tags.join(','),q.accepted,ratings?.get(q.slug)??old.get(q.slug)??null);
    d.exec('COMMIT');
  }catch(e){d.exec('ROLLBACK');throw e;}
  rows.cache=null;
}
// Contest difficulty worked out from real standings, published by zerotrac.
async function contestRatings(send){
  const res=await send('https://raw.githubusercontent.com/zerotrac/leetcode_problem_rating/main/data.json',{});
  if(!res.ok)return null;
  return new Map((await res.json()).filter(r=>r.TitleSlug&&r.Rating>0).map(r=>[r.TitleSlug,Math.round(r.Rating)]));
}
let loading=null;
/** Loads the problem list when there is none or it is a week old. */
function refresh({force=false,now=Date.now(),send=(u,o)=>require('./cp.cjs').safeFetch(u,o,{retries:1,timeoutMs:20000})}={}){
  if(loading)return loading;
  const have=rows().length;
  if(have&&!force&&now-(info().at||0)<WEEK)return Promise.resolve(have);
  loading=(async()=>{
    const [list,ratings]=await Promise.all([pages(FIELDS,'{}',send),contestRatings(send).catch(()=>null)]);
    const kept=list.map(toRow).filter(Boolean);
    if(kept.length<100)throw Error('LeetCode sent too few problems');
    save(kept,ratings);
    db.setSetting('lc.library',JSON.stringify({at:now,count:kept.length}));
    return kept.length;
  })().finally(()=>{loading=null;});
  return loading;
}
function rows(){
  const d=table();
  if(!rows.cache)rows.cache=d.prepare('SELECT * FROM lc_problems').all().map(r=>{
    const tags=r.tags?r.tags.split(','):[],tracks=topicsOf(tags);
    return {slug:r.slug,num:r.num,title:r.title,difficulty:r.level,rating:r.rating||undefined,accepted:r.accepted,tracks,topic:tracks[0]||'Other',
      platform:'leetcode',url:'https://leetcode.com/problems/'+r.slug+'/'};
  });
  return rows.cache;
}
const status=()=>{try{return JSON.parse(db.getSetting('lc.solved')||'null');}catch{return null;}};
const states=()=>new Map(table().prepare('SELECT slug,state FROM lc_solved').all().map(r=>[r.slug,r.state]));
/** Replaces the solved list. Returns what is solved now and was not in the last list. */
function setSolved({solved,tried=[],username,now=new Date(),from='session'}){
  const d=table(),before=states(),had=!!status(),at=now.toISOString();
  const put=d.prepare('INSERT OR REPLACE INTO lc_solved(slug,state,seen_at) VALUES(?,?,?)');
  d.exec('BEGIN');
  try{
    d.exec('DELETE FROM lc_solved');
    for(const s of tried)put.run(s,'tried',at);
    for(const s of solved)put.run(s,'solved',at);
    d.exec('COMMIT');
  }catch(e){d.exec('ROLLBACK');throw e;}
  db.setSetting('lc.solved',JSON.stringify({at,username,count:solved.length,from}));
  return had?solved.filter(s=>before.get(s)!=='solved'):[];
}
function forget(){table().exec('DELETE FROM lc_solved');db.setSetting('lc.solved','');}
/** Adds solves the public profile shows, so a list read once stays current without a session. */
function addSolved(slugs){
  if(!status())return [];
  const before=states(),at=new Date().toISOString();
  const more=[...new Set(slugs)].filter(s=>/^[a-z0-9-]{1,140}$/.test(s||'')&&before.get(s)!=='solved');
  const put=table().prepare('INSERT OR REPLACE INTO lc_solved(slug,state,seen_at) VALUES(?,?,?)');
  for(const s of more)put.run(s,'solved',at);
  if(more.length)db.setSetting('lc.solved',JSON.stringify({...status(),count:[...states().values()].filter(s=>s==='solved').length}));
  return more;
}
/** Solved problems with their names, for the page. */
function solvedRows(){
  const by=new Map(rows().map(q=>[q.slug,q]));
  return [...states()].filter(([,s])=>s==='solved').map(([slug])=>by.get(slug)||{slug,title:slug.replaceAll('-',' ').replace(/\b[a-z]/g,c=>c.toUpperCase()),topic:'Other',tracks:[],difficulty:'unrated',platform:'leetcode',url:'https://leetcode.com/problems/'+slug+'/'});
}
/** Finds a problem by number, name or topic. */
function search(text,limit=40){
  const typed=String(text||'').toLowerCase().trim();if(!typed)return [];
  const num=/^#?\d+$/.test(typed)?+typed.replace('#',''):0,words=typed.split(/\s+/),flat=s=>s.toLowerCase();
  const score=q=>num&&q.num===num?1e12:flat(q.title)===typed?1e11:flat(q.title).startsWith(typed)?1e10+q.accepted:q.accepted;
  return rows().filter(q=>num&&q.num===num||words.every(w=>(flat(q.title)+' '+flat(q.topic)+' '+q.difficulty).includes(w))).sort((a,b)=>score(b)-score(a)).slice(0,limit);
}
/** Names and topics of the given problems, where the list has them. */
function lookup(slugs){const want=new Set(Array.isArray(slugs)?slugs:[]);return rows().filter(q=>want.has(q.slug));}
module.exports={refresh,rows,lookup,search,states,status,setSolved,addSolved,forget,solvedRows,topicsOf,pages,post,toRow,save};
