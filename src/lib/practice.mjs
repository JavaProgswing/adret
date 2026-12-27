const accepted=row=>/^(accepted|ac|ok)$/i.test(String(row.verdict||'').trim());
const key=text=>String(text||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function solvedCount(submissions,today,localDate){
  return new Set(submissions.filter(row=>accepted(row)&&row.submitted_at&&localDate(new Date(row.submitted_at))===today)
    .filter(row=>row.problem_id||row.title||row.url)
    .map(row=>row.platform+':'+(row.problem_id||row.title||row.url))).size;
}
/** The LeetCode tag that counts a topic. */
export const lcTopics={
  'Arrays & hashing':'array','Two pointers':'two-pointers','Sliding window':'sliding-window','Binary search':'binary-search',
  'Linked lists':'linked-list',Trees:'tree',Graphs:'graph','Dynamic programming':'dynamic-programming',
  Greedy:'greedy',Strings:'string','Bit manipulation':'bit-manipulation','Number theory':'math'
};
const cfTopics={
  dp:'Dynamic programming',greedy:'Greedy','binary search':'Binary search',
  'two pointers':'Two pointers',trees:'Trees',graphs:'Graphs',strings:'Strings',
  bitmasks:'Bit manipulation','number theory':'Number theory',hashing:'Arrays & hashing',
  'shortest paths':'Graphs','dfs and similar':'Graphs'
};
/** Solved problems per topic: LeetCode's own counts plus Codeforces solves. Without the
 *  LeetCode counts it falls back to how much of the built-in set is done. */
export function topicProgress(topics,bank,known,counts,submissions=[]){
  const cf=new Map();
  for(const r of submissions)if(r.platform==='codeforces'&&accepted(r))for(const t of new Set((r.tags||[]).map(x=>cfTopics[x]).filter(Boolean))){
    if(!cf.has(t))cf.set(t,new Set());cf.get(t).add(r.problem_id||r.url);
  }
  const rows=topics.map(topic=>{
    const set=bank.filter(q=>q.topic===topic);
    return counts?{topic,label:topic==='Number theory'?'Math':topic,done:(counts[lcTopics[topic]]||0)+(cf.get(topic)?.size||0)}:{topic,done:set.filter(q=>known.has(q.slug)).length,total:set.length};
  });
  const top=Math.max(1,...rows.map(r=>r.done));
  return rows.map(r=>({...r,share:r.done/(r.total||top)}));
}
/** Submissions per day. The LeetCode calendar covers every one, so its rows are not added again. */
export function submissionDays(submissions,attempts,calendar,localDate){
  const days=new Map(Object.entries(calendar||{})),seen=new Set();
  const add=(day,id)=>{if(!day||seen.has(day+id))return;seen.add(day+id);days.set(day,(days.get(day)||0)+1);};
  for(const r of submissions)if(r.submitted_at&&!(calendar&&r.platform==='leetcode'))add(localDate(new Date(r.submitted_at)),r.platform+(r.problem_id||r.title)+Date.parse(r.submitted_at));
  if(!calendar)for(const a of attempts)add(a.day,'log'+a.slug);
  return days;
}
const levels=['easy','medium','hard'];
// Count distinct problems. Ten failed submissions on one problem are one signal.
// A later solve removes the signal. Never treat missing public history as failure.
export function practicePlan(bank,{tracks=[],rating,submissions=[],latest=[],today}){
  const stats=new Map(),bySlug=new Map(bank.map(q=>[q.slug,q]));
  const cutoff=new Date(today+'T12:00:00Z');cutoff.setUTCDate(cutoff.getUTCDate()-29);
  const from=cutoff.toISOString().slice(0,10);
  const inRange=day=>day>=from&&day<=today;
  function group(topic){
    if(!stats.has(topic))stats.set(topic,{topic,retry:0,hint:0,solved:0,cf:0,remote:0});
    return stats.get(topic);
  }
  const cf=new Map(),lc=new Map();
  const byTitle=new Map(bank.map(q=>[key(q.title),q]));
  for(const row of submissions){
    const dt=new Date(row.submitted_at);
    if(!Number.isFinite(+dt))continue;
    const date=[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-');
    if(!inRange(date))continue;
    if(row.platform==='codeforces'){
      const id=row.problem_id||row.url;
      if(!id)continue;
      const tags=new Set((row.tags||[]).map(t=>cfTopics[t]).filter(t=>typeof t==='string'));
      const prev=cf.get(id)||{tags,solved:false,failed:false};
      for(const t of tags)prev.tags.add(t);
      prev.solved||=accepted(row);
      prev.failed||=/^(WRONG_ANSWER|TIME_LIMIT_EXCEEDED|RUNTIME_ERROR|MEMORY_LIMIT_EXCEEDED|PARTIAL)$/i.test(row.verdict);
      cf.set(id,prev);
    }else if(row.platform==='leetcode'){
      const q=bySlug.get(row.problem_id)||byTitle.get(key(row.title));
      if(!q)continue;
      const prev=lc.get(q.slug)||{topic:q.topic,solved:false,failed:false};
      prev.solved||=accepted(row);
      prev.failed||=/wrong answer|time limit exceeded|runtime error|memory limit exceeded/i.test(row.verdict);
      if(accepted(row)&&(!prev.acceptedAt||prev.acceptedAt<+dt)){
        prev.acceptedAt=+dt;
        prev.acceptedDay=date;
      }
      lc.set(q.slug,prev);
    }
  }
  const recent=[],logged=new Set();
  for(const a of latest){
    const q=bySlug.get(a.slug);
    if(!q||!inRange(a.day)||logged.has(a.slug)||!['retry','hint','solved'].includes(a.verdict))continue;
    logged.add(a.slug);
    const online=lc.get(q.slug);
    // A public AC resolves an earlier retry. It doesn't prove an independent
    // solve, change the local log or cancel the next spaced review.
    if(a.verdict!=='solved'&&online?.solved&&
       (a.attempted_at?online.acceptedAt>Date.parse(a.attempted_at):online.acceptedDay>a.day))continue;
    group(q.topic)[a.verdict]++;
    if(!tracks.length||tracks.includes(q.topic))recent.push({...a,level:levels.indexOf(q.difficulty)});
  }
  for(const item of cf.values())if(item.failed&&!item.solved)for(const t of item.tags)group(t).cf++;
  for(const [slug,item] of lc)if(!logged.has(slug)&&item.failed&&!item.solved)group(item.topic).remote++;
  const topics=[...stats.values()].map(r=>{
    const count=r.retry+r.hint+r.remote+r.cf;
    return {...r,count,score:count?(r.retry*3+r.hint*2+r.remote*2+Math.min(4,r.cf))/(1+r.solved/2):0};
  }).filter(t=>t.count&&(!tracks.length||tracks.includes(t.topic))).sort((a,b)=>b.score-a.score||a.topic.localeCompare(b.topic));
  let level=rating>=1750?2:rating>=1250?1:0;
  const last=recent.sort((a,b)=>b.day.localeCompare(a.day)||(b.id||0)-(a.id||0)).slice(0,5);
  let reason=rating?'Based on your LeetCode rating':'Starting level';
  if(last.length>=3){
    const struggled=last.filter(a=>a.verdict!=='solved'&&a.level<=level).length;
    const solved=last.filter(a=>a.verdict==='solved'&&a.level>=level).length;
    if(struggled>=3&&level>0){level--;reason='One level easier after '+struggled+' recent hints or retries';}
    else if(solved>=3&&level<2){level++;reason='One level up after '+solved+' recent independent solves';}
  }
  return {topics,level:levels[level],reason};
}
export function rankProblems(bank,{tracks,difficulty,submissions,latest,today,plan}){
  const selected=bank.filter(q=>!tracks.length||tracks.includes(q.topic));
  const matches=selected.filter(q=>q.difficulty===difficulty);
  const due=new Set(latest.filter(a=>a.review_on<=today).map(a=>a.slug));
  const pool=matches.length?(plan?selected.filter(q=>q.difficulty===difficulty||due.has(q.slug)):matches):selected.length?selected:bank;
  const weight=new Map(plan?.topics.map(t=>[t.topic,t.score])||[]);
  const seen=new Set(submissions.filter(s=>s.platform==='leetcode'&&accepted(s))
    .flatMap(s=>[key(s.title),key(s.problem_id)]).filter(Boolean));
  const bySlug=new Map(latest.map(a=>[a.slug,a]));
  const rank=q=>{
    const a=bySlug.get(q.slug);
    if(a)return (a.review_on<=today?'0':'3')+a.review_on;
    return seen.has(key(q.slug))||seen.has(key(q.title))?'2':'1';
  };
  return [...pool].sort((a,b)=>rank(a).localeCompare(rank(b))||(weight.get(b.topic)||0)-(weight.get(a.topic)||0));
}

export function profileAnalysis(profile={}){
  const problems=new Map(),tags=new Map(),bands=new Map();
  for(const row of [...(profile.submissions||[])].sort((a,b)=>Date.parse(b.submitted_at)-Date.parse(a.submitted_at))){
    const id=row.problem_id||row.title||row.url;if(!id)continue;
    const seen=problems.get(id);
    const ac=accepted(row);
    if(!seen)problems.set(id,{...row,solved:ac,tries:1});
    else{seen.tries++;seen.solved||=ac;}
  }
  const all=[...problems.values()];
  for(const item of all) {
    if(item.rating&&item.solved)bands.set(item.rating,(bands.get(item.rating)||0)+1);
    for(const tag of item.tags||[]){
      const info=tags.get(tag)||{name:tag,solved:0,total:0};
      info.total++;if(item.solved)info.solved++;tags.set(tag,info);
    }
  }
  const ratings=[...bands.keys()].sort((a,b)=>a-b);
  const cfTarget=Math.max(800,Math.round((profile.rating||700)/100)*100+100);
  const attempts=all.filter(r=>!r.solved&&r.verdict&&r.verdict!=='Unknown');
  const retry=attempts.filter(r=>r.rating).sort((a,b)=>Math.abs(a.rating-cfTarget)-Math.abs(b.rating-cfTarget))[0]||attempts[0];
  return {all,cfTarget,retry,solved:all.filter(p=>p.solved).length,
    bands:ratings.map(n=>[n,bands.get(n)]),tags:[...tags.values()].sort((a,b)=>b.total-a.total||b.solved-a.solved)};
}
