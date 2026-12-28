// Chooses the next problems: not solved yet, at the right level, from the topics solved least.
const lib=require('./lc-library.cjs');
const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));
const ACCEPTED=/^(accepted|ac|ok)$/i;
const flat=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');

/** The level to aim at: the contest rating, or what the solved problems show. */
function aim(rating,rows,solved){
  if(rating>0)return {rating:Math.round(rating),from:'contests'};
  const done=rows.filter(q=>q.rating&&solved.has(q.slug)).map(q=>q.rating).sort((a,b)=>a-b);
  if(done.length>=15)return {rating:done[Math.floor(done.length*.7)],from:'solved'};
  return null;
}
/** How little of a topic is solved, 0 to 1, next to the topic solved most. */
function needs(rows,isSolved){
  const topics=new Map();
  for(const q of rows)for(const t of q.tracks){const r=topics.get(t)||{size:0,done:0};r.size++;if(isSolved(q))r.done++;topics.set(t,r);}
  const top=Math.max(...[...topics.values()].map(r=>r.done/r.size),0);
  return {topics,need:t=>{const r=topics.get(t);return r&&top?clamp(1-r.done/r.size/top):.5;}};
}
/** Best first, but never one topic five times running. */
function spread(scored,limit){
  const left=scored.sort((a,b)=>b.score-a.score).slice(0,400),out=[],used=new Map();
  while(out.length<limit&&left.length){
    let best=0;const value=i=>left[i].score-.3*(used.get(left[i].q.topic)||0);
    for(let i=1;i<left.length;i++)if(value(i)>value(best))best=i;
    const [pick]=left.splice(best,1);used.set(pick.q.topic,(used.get(pick.q.topic)||0)+1);out.push(pick);
  }
  return out;
}
function rank({rows,isSolved,isTried,tracks=[],weak=[],window,limit=12,mine=0}){
  const {topics,need}=needs(rows,isSolved),weakest=new Map(weak.map(w=>[w.topic,w.score]));
  const most=Math.log10(Math.max(10,...rows.map(q=>q.accepted||0)));
  const pool=rows.filter(q=>!isSolved(q)&&(!tracks.length||q.tracks.some(t=>tracks.includes(t)))&&(tracks.length||q.topic!=='Other')&&window.has(q));
  const scored=pool.map(q=>{
    const lack=Math.max(need(q.topic),0),tried=isTried(q),struggle=Math.min(1,(weakest.get(q.topic)||0)/4);
    return {q,tried,lack,struggle,score:.45*lack+.35*window.fit(q)+.35*(Math.log10(Math.max(1,q.accepted||1))/most)+.35*tried+.35*struggle};
  });
  if(!scored.length&&window.wider)return rank({rows,isSolved,isTried,tracks,weak,window:window.wider(),limit,mine});
  return spread(scored,limit).map(({q,tried,struggle,lack})=>{
    const t=topics.get(q.topic),name=q.topic.toLowerCase();
    return {...q,why:tried?'You tried this one before.':struggle>.2?'You struggled with '+name+' lately.':lack>.35&&t?.done?'One of your thinner topics: '+t.done+' of '+t.size+' '+name+' problems solved.':
      mine&&q.rating?'Rated '+q.rating+', you are around '+mine+'.':''};
  });
}
const LEVELS={easy:[0,1500],medium:[1350,2050],hard:[1950,9999]};
/** LeetCode. With `level` "smart" the contest rating decides, otherwise the level given. */
function leetcode({level='smart',plan='easy',tracks=[],weak=[],rating,solved=[],limit=12}={}){
  const rows=lib.rows();if(!rows.length)return {rows:[],ready:false};
  const states=lib.states(),known=new Set(solved);
  for(const [slug,s] of states)if(s==='solved')known.add(slug);
  const goal=level==='smart'?aim(rating,rows,known):null;
  const any={has:()=>true,fit:q=>goal&&q.rating?clamp(1-Math.abs(q.rating-goal.rating)/900):.3};
  const near=(low,high)=>({has:q=>q.rating?q.rating>=goal.rating-low&&q.rating<=goal.rating+high:false,fit:q=>clamp(1-Math.abs(q.rating-goal.rating-60)/260),
    wider:()=>low<700?near(low*2,high*2):any});
  const byLevel=name=>({has:q=>q.difficulty===name,fit:q=>q.rating?clamp(1-Math.max(0,LEVELS[name][0]-q.rating,q.rating-LEVELS[name][1])/400):.6});
  const out=rank({rows,isSolved:q=>known.has(q.slug),isTried:q=>states.get(q.slug)==='tried',tracks,weak,limit,mine:goal?.rating,
    window:goal?near(100,220):byLevel(level==='smart'?plan:level)});
  return {rows:out,ready:true,aim:goal,known:rows.filter(q=>known.has(q.slug)).length,size:rows.length};
}
/** Codeforces: `bank` is the public problem set around the target rating. */
function codeforces({bank,target,tracks=[],weak=[],submissions=[],solved=[],limit=12}={}){
  const known=new Set(solved),names=new Map(),tried=new Set();
  for(const s of submissions){
    const slug='cf-'+String(s.problem_id).toLowerCase().replace('_','-');
    if(ACCEPTED.test(s.verdict||'')){known.add(slug);const k=flat(s.title);names.set(k,[...(names.get(k)||[]),{round:parseInt(s.problem_id,10),rating:s.rating}]);}else tried.add(slug);
  }
  // A Division 1 and 2 round share problems under two numbers.
  const isSolved=q=>known.has(q.slug)||(names.get(flat(q.title))||[]).some(s=>s.rating===q.rating||Math.abs(s.round-parseInt(q.slug.slice(3),10))<=2);
  return {rows:rank({rows:bank,isSolved,isTried:q=>tried.has(q.slug),tracks,weak,limit,window:{has:()=>true,fit:q=>clamp(1-Math.abs(q.rating-target)/300)}}),ready:true,known:known.size};
}
module.exports={leetcode,codeforces,aim,needs};
