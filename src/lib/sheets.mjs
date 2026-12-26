// Only save canonical problem links. Unrelated columns in a sheet are ignored.
export function parseSheet(text){
  const rows=new Map();
  const links=/https?:\/\/(?:www\.)?(?:leetcode\.com\/problems\/([a-z0-9-]{1,140})|codeforces\.com\/(?:problemset\/problem\/(\d+)\/|contest\/(\d+)\/problem\/)([a-z][a-z0-9]{0,4}))(?=\/|[?#\s,;"')\]]|$)/gi;
  for(const match of String(text).matchAll(links)){
    const lc=match[1]?.toLowerCase(),contest=match[2]||match[3],index=match[4]?.toUpperCase();
    const slug=lc||'cf-'+contest+'-'+index.toLowerCase();
    if(rows.has(slug))continue;
    if(rows.size>=1000)throw Error('Import up to 1,000 problems per sheet.');
    rows.set(slug,{slug,platform:lc?'leetcode':'codeforces',title:lc?slug.replaceAll('-',' ').replace(/\b[a-z]/g,c=>c.toUpperCase()):'Codeforces '+contest+index,
      topic:'My sheet',difficulty:'unrated',url:lc?'https://leetcode.com/problems/'+slug+'/':'https://codeforces.com/problemset/problem/'+contest+'/'+index});
  }
  return [...rows.values()];
}
export function solvedSlugs(submissions,latest){
  const known=new Set(latest.filter(a=>a.verdict==='solved').map(a=>a.slug));
  for(const row of submissions){
    if(!/^(accepted|ac|ok)$/i.test(row.verdict||''))continue;
    if(row.platform==='leetcode'&&row.problem_id)known.add(row.problem_id);
    else if(row.platform==='codeforces'&&row.problem_id)known.add('cf-'+String(row.problem_id).toLowerCase().replace('_','-'));
  }
  return known;
}
export function cfLevel(rating){
  return Math.min(3500,Math.max(800,Math.round((Number(rating)||700)/100)*100+100));
}
export function nextInSheet(rows,known){
  const left=rows.filter(q=>!known.has(q.slug));
  return left.length?left:rows;
}

export function acceptedBank(rows){
  const out=new Map();
  for(const row of rows){
    if(!/^(accepted|ac|ok)$/i.test(row.verdict||''))continue;
    const cf=row.platform==='codeforces'&&String(row.problem_id).match(/^(\d+)_([a-z][a-z0-9]{0,4})$/i);
    if(!cf&&(row.platform!=='leetcode'||!row.problem_id||!/^[a-z0-9-]{1,140}$/.test(row.problem_id)))continue;
    const url=cf?'https://codeforces.com/problemset/problem/'+cf[1]+'/'+cf[2]:'https://leetcode.com/problems/'+row.problem_id+'/';
    const q=parseSheet(url)[0];
    if(!q)continue;
    out.set(q.slug,{...q,title:row.title||q.title,topic:'Accepted',rating:row.rating,solvedAt:row.submitted_at});
  }
  return [...out.values()];
}
export function revisitOrder(problems,known,latest,today){
  const log=new Map(latest.map(a=>[a.slug,a]));
  const key=q=>{
    const a=log.get(q.slug);
    if(a?.review_on<=today)return '0'+a.review_on;
    return '1'+(a?.day||q.solvedAt||'');
  };
  return problems.filter(q=>known.has(q.slug)).sort((a,b)=>key(a).localeCompare(key(b)));
}
