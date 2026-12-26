// Public, read-only catalogue. Requests contain no handle, notes or attempts.
const db=require('./db.cjs');
const cp=require('./cp.cjs');
const topics={array:'Arrays & hashing','hash-table':'Arrays & hashing',hashing:'Arrays & hashing','two-pointers':'Two pointers','sliding-window':'Sliding window','binary-search':'Binary search','linked-list':'Linked lists',tree:'Trees',trees:'Trees',graph:'Graphs',graphs:'Graphs',dp:'Dynamic programming','dynamic-programming':'Dynamic programming',greedy:'Greedy',string:'Strings',strings:'Strings',bitmasks:'Bit manipulation','bit-manipulation':'Bit manipulation','number-theory':'Number theory','shortest-paths':'Graphs','depth-first-search':'Graphs','breadth-first-search':'Graphs'};
function tags(values){
  return [...new Set(values.map(v=>topics[String(v).toLowerCase().replaceAll(' ','-')]).filter(t=>typeof t==='string'))];
}
const topicLabel=(tracks,raw)=>tracks[0]||String(raw||'Other').replaceAll('-',' ').replace(/^./,s=>s.toUpperCase());
const difficulty=r=>r<=1100?'easy':r<1800?'medium':'hard';
const toCF=(p,target)=>{
  if(!Number.isSafeInteger(p.contestId)||!/^[a-z][a-z0-9]{0,4}$/i.test(p.index)||!Number.isInteger(p.rating)||Math.abs(p.rating-target)>100||p.tags?.includes('*special'))return;
  const tracks=tags(p.tags||[]);
  return {platform:'codeforces',slug:'cf-'+p.contestId+'-'+p.index.toLowerCase(),title:p.name,topic:topicLabel(tracks,p.tags?.[0]),tracks,rating:p.rating,difficulty:difficulty(p.rating),
    url:'https://codeforces.com/problemset/problem/'+p.contestId+'/'+p.index};
};
const toLC=p=>{
  if(!/^[a-z0-9-]{1,140}$/.test(p.titleSlug)||p.paidOnly!==false||!['easy','medium','hard'].includes(p.difficulty?.toLowerCase()))return;
  const tracks=tags((p.topicTags||[]).map(t=>t.slug));
  return {platform:'leetcode',slug:p.titleSlug,title:p.title,topic:topicLabel(tracks,p.topicTags?.[0]?.slug),tracks,difficulty:p.difficulty.toLowerCase(),url:'https://leetcode.com/problems/'+p.titleSlug+'/'};
};
async function fetchList(platform,target){
  if(platform==='codeforces'){
    const res=await cp.safeFetch('https://codeforces.com/api/problemset.problems',{},{retries:0,timeoutMs:20000});
    if(!res.ok)throw Error('Codeforces returned '+res.status);
    const body=await res.json();
    if(body.status!=='OK')throw Error('Codeforces is unavailable.');
    // Keep each rating in the set even when the central band contains thousands of problems.
    const rows=body.result.problems.map(p=>toCF(p,target)).filter(Boolean);
    const groups=[target,target+100,target-100].map(r=>rows.filter(q=>q.rating===r));
    const selected=[];
    for(let i=0;selected.length<800&&i<rows.length;i++){
      for(const group of groups)if(group[i]&&selected.length<800)selected.push(group[i]);
    }
    return selected;
  }
  const res=await cp.safeFetch('https://leetcode.com/graphql/',{method:'POST',headers:{'Content-Type':'application/json',Referer:'https://leetcode.com/problemset/'},
    body:JSON.stringify({query:'query ApexProblems($filters: QuestionListFilterInput!) { questionList(categorySlug:"", limit:100, skip:0, filters:$filters) { data { title titleSlug paidOnly:isPaidOnly difficulty topicTags { slug } } } }',
      variables:{filters:{difficulty:target.toUpperCase()}}})},{retries:0,timeoutMs:15000});
  if(!res.ok)throw Error('LeetCode returned '+res.status);
  return ((await res.json()).data?.questionList?.data||[]).map(toLC).filter(Boolean);
}
const pending=new Map();
async function catalog({platform,target}={}){
  if(!(platform==='codeforces'&&Number.isInteger(target)&&target>=800&&target<=3500&&target%100===0||
    platform==='leetcode'&&['easy','medium','hard'].includes(target)))throw Error('Choose a problem source and level.');
  const key='practice.catalog.'+platform+'.'+target;
  let cached;
  try{cached=JSON.parse(db.getSetting(key)||'null');}catch{}
  if(cached?.rows?.length&&(platform!=='codeforces'||cached.balanced)&&Date.now()-cached.at<86400000)return cached;
  if(pending.has(key))return pending.get(key);
  const load=fetchList(platform,target).then(rows=>{
    if(!rows.length)throw Error('No public problems returned.');
    const data={at:Date.now(),rows,balanced:true};
    db.setSetting(key,JSON.stringify(data));
    return data;
  }).catch(e=>{
    if(cached?.rows?.length)return {...cached,stale:true};
    throw Error('Could not load '+(platform==='leetcode'?'LeetCode':'Codeforces')+' problems. '+e.message);
  }).finally(()=>pending.delete(key));
  pending.set(key,load);
  return load;
}
module.exports={catalog,fetchList};
