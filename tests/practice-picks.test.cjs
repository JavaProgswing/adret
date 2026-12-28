const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
let d=new DatabaseSync(':memory:'),settings={};
const shim={_db:()=>d,getSetting:k=>settings[k]||'',setSetting:(k,v)=>{settings[k]=v;}};
const load=Module._load;
Module._load=function(name,parent,...rest){return /(^|[\\/])db\.cjs$/.test(name)?shim:name==='electron'?{}:load.call(this,name,parent,...rest);};
const lib=require('../electron/services/lc-library.cjs'),picks=require('../electron/services/practice-picks.cjs'),{read,check}=require('../electron/services/lc-session.cjs'),browser=require('../electron/services/lc-browser.cjs');
const fresh=()=>{d=new DatabaseSync(':memory:');settings={};};
const problem=(slug,level,tags,rating,accepted=50000,extra={})=>({row:{questionFrontendId:'7',title:slug.replaceAll('-',' '),titleSlug:slug,isPaidOnly:false,difficulty:level,stats:JSON.stringify({totalAcceptedRaw:accepted}),topicTags:tags.map(s=>({slug:s})),...extra},rating});
function fill(list){fresh();lib.save(list.map(p=>lib.toRow(p.row)).filter(Boolean),new Map(list.filter(p=>p.rating).map(p=>[p.row.titleSlug,p.rating])));}
const many=(n,make)=>Array.from({length:n},(_,i)=>make(i));

test('a problem is named after what it is really about, and paid or SQL ones are left out',()=>{
  assert.equal(lib.topicsOf(['array','hash-table','dynamic-programming'])[0],'Dynamic programming');
  assert.equal(lib.topicsOf(['array','depth-first-search','matrix'])[0],'Graphs');
  assert.equal(lib.topicsOf(['tree','depth-first-search','binary-tree'])[0],'Trees');
  assert.equal(lib.topicsOf(['array','hash-table'])[0],'Arrays & hashing');
  assert.equal(lib.toRow(problem('a','Easy',['database']).row),null);
  assert.equal(lib.toRow(problem('a','Easy',['array'],0,0,{isPaidOnly:true}).row),null);
});
test('a solved problem is never picked, whatever says it is solved',()=>{
  fill(many(40,i=>problem('p-'+i,'Medium',[i%2?'graph':'greedy'],1500+i)));
  lib.setSolved({solved:many(20,i=>'p-'+i),tried:['p-30'],username:'x'});
  const r=picks.leetcode({rating:1500,solved:['p-25'],limit:12});
  assert.equal(r.rows.length,12);
  assert.ok(r.rows.every(q=>+q.slug.slice(2)>=20&&q.slug!=='p-25'));
  assert.equal(r.rows[0].slug,'p-30');assert.match(r.rows[0].why,/tried/);
  assert.equal(r.known,21);
});
test('picks stay near the contest rating, then widen when that range runs out',()=>{
  fill([...many(30,i=>problem('near-'+i,'Medium',['greedy'],1480+i*5)),...many(30,i=>problem('far-'+i,'Hard',['greedy'],2600+i))]);
  assert.ok(picks.leetcode({rating:1500}).rows.every(q=>q.slug.startsWith('near')));
  assert.ok(picks.leetcode({rating:2300}).rows.every(q=>q.slug.startsWith('far')));
  assert.ok(picks.leetcode({level:'hard',rating:1500}).rows.every(q=>q.difficulty==='hard'));
  lib.setSolved({solved:many(30,i=>'near-'+i),username:'x'});
  assert.equal(picks.leetcode({rating:1500}).rows.length,12);
});
test('without a rating the solved problems set the level, and thin topics come first',()=>{
  fill([...many(40,i=>problem('dp-'+i,'Medium',['dynamic-programming'],1700+i)),...many(40,i=>problem('graph-'+i,'Medium',['graph'],1700+i))]);
  lib.setSolved({solved:many(30,i=>'dp-'+i),username:'x'});
  const r=picks.leetcode({});
  assert.equal(r.aim.from,'solved');assert.ok(r.aim.rating>=1700&&r.aim.rating<1740);
  assert.equal(r.rows[0].topic,'Graphs');
  assert.ok(new Set(r.rows.slice(0,6).map(q=>q.topic)).size===2);
  assert.ok(picks.leetcode({tracks:['Dynamic programming']}).rows.every(q=>q.topic==='Dynamic programming'));
});
test('Codeforces leaves out solves and the same problem from the other division',()=>{
  const q=(slug,title,rating)=>({slug,title,rating,topic:'Graphs',tracks:['Graphs'],accepted:10,platform:'codeforces'});
  const bank=[q('cf-1500-a','Going Home',1800),q('cf-1501-c','Going Home',1800),q('cf-900-b','Going Home',1700),q('cf-10-a','New',1800)];
  const r=picks.codeforces({bank,target:1800,submissions:[{problem_id:'1500_A',title:'Going Home',rating:1800,verdict:'OK'},{problem_id:'10_A',title:'New',rating:1800,verdict:'WRONG_ANSWER'}]});
  assert.deepEqual(r.rows.map(x=>x.slug),['cf-10-a','cf-900-b']);
});
test('search finds a problem by number, start of name and topic',()=>{
  fill([problem('two-sum','Easy',['array'],0,9e6),problem('two-sum-ii','Easy',['two-pointers'],0,1e6,{questionFrontendId:'167'}),problem('add-two-sums','Hard',['graph'],0,9e7)]);
  assert.equal(lib.search('167')[0].slug,'two-sum-ii');
  assert.equal(lib.search('two sum')[0].slug,'two-sum');
  assert.deepEqual(lib.search('hard graphs').map(q=>q.slug),['add-two-sums']);
  assert.deepEqual(lib.search(''),[]);
});
test('the signed-in list is read in pages, and only later solves count as new',async()=>{
  fresh();let signedIn=true,solved=many(230,i=>'s-'+i);
  const ask=async(_u,o)=>{
    const {query,variables}=JSON.parse(o.body);let data;
    if(query.includes('userStatus'))data={userStatus:{isSignedIn:signedIn,username:'x'}};
    else if(query.includes('submissionList'))data={submissionList:{submissions:[{titleSlug:'s-1',title:'S',statusDisplay:'Accepted',timestamp:'1790000000'}]}};
    else{const list=query.includes('TRIED')?['t-1','s-1']:solved;data={questionList:{totalNum:list.length,data:list.slice(variables.skip,variables.skip+100).map(s=>({titleSlug:s}))}};}
    return {ok:true,json:async()=>({data})};
  };
  const first=await read(ask);
  assert.equal(first.count,230);assert.deepEqual(first.fresh,[]);assert.equal(lib.states().get('t-1'),'tried');assert.equal(lib.states().get('s-1'),'solved');
  solved=[...solved,'s-new'];
  assert.deepEqual((await read(ask)).fresh,['s-new']);
  signedIn=false;assert.deepEqual(await read(ask),{ok:false,needsLogin:true});assert.equal(lib.states().get('s-new'),'solved');
});
test('a short answer from LeetCode keeps the old list',async()=>{
  fill([problem('keep','Easy',['array'])]);lib.setSolved({solved:['keep'],username:'x'});
  const ask=async()=>({ok:true,json:async()=>({data:{questionList:{totalNum:300,data:[{titleSlug:'one'}]}}})});
  await assert.rejects(lib.pages('titleSlug','{}',ask),/sent 1 of 300/);
  await assert.rejects(lib.refresh({force:true,send:ask}));
  assert.equal(lib.rows().length,1);assert.equal(lib.states().get('keep'),'solved');
});
const page=(name,marks)=>JSON.stringify({user_name:name,num_total:marks.length,stat_status_pairs:marks.map(([slug,status])=>({stat:{question__title_slug:slug},status}))});
test('a LeetCode cookie alone is not a sign-in, and an ended session is remembered as ended',async()=>{
  fresh();let me={isSignedIn:false};const ask=async()=>({ok:true,json:async()=>({data:{userStatus:me}})});
  const at=n=>new Date(Date.UTC(2026,11,28,10,n));
  assert.equal(await check(ask,{now:at(0)}),null);
  me={isSignedIn:true,username:'x'};
  assert.equal((await check(ask,{now:at(1)})).username,'x');
  lib.setSolved({solved:['a'],username:'x'});
  me={isSignedIn:false};
  assert.ok(!(await check(ask,{now:at(5)})).ended,'asked again only after ten minutes');
  const over=await check(ask,{now:at(30)});assert.ok(over.ended);
  assert.equal((await check(ask,{now:at(50)})).ended,over.ended,'keeps the first time it ended');
  assert.equal(lib.states().get('a'),'solved');
  const offline=async()=>{throw Error('offline');};
  me={isSignedIn:true,username:'x'};await check(ask,{now:at(59),force:true});
  assert.ok(!(await check(offline,{now:new Date(Date.UTC(2026,11,29))})).ended,'offline keeps the last answer');
});
test('the list copied from a browser is taken only when it is whole, signed in and yours',()=>{
  fresh();const text=page('Me',[['two-sum','ac'],['add-two','notac'],['none',null],['Bad Slug!','ac']]);
  assert.equal(browser.parse('hello'),null);
  assert.match(browser.take(browser.parse(text.slice(0,-20))).error,/Only part/);
  assert.equal(browser.take(browser.parse(page('',[['two-sum',null]]))).signedOut,true);
  assert.match(browser.take(browser.parse(text),{handle:'someone'}).error,/belongs to Me/);
  assert.equal(lib.status(),null);
  const r=browser.take(browser.parse('Pretty-print\n'+text+'\n'),{handle:'me'});
  assert.deepEqual([r.ok,r.count,r.username],[true,1,'Me']);
  assert.equal(lib.states().get('add-two'),'tried');
  assert.deepEqual(lib.addSolved(['two-sum','three-sum','add-two']),['three-sum','add-two']);
  assert.equal(lib.status().count,3);
});
test('waiting for the copy ignores other clipboard text and can be stopped',async()=>{
  fresh();let clip='a password or anything else';
  const w=browser.watch(()=>clip,{every:5});setTimeout(()=>{clip=page('me',[['two-sum','ac']]);},30);
  assert.equal((await w.done).count,1);
  const idle=browser.watch(()=>'',{every:5});idle.stop();assert.equal((await idle.done).closed,true);
  assert.match((await browser.watch(()=>'',{every:5,limit:20}).done).error,/Nothing was copied/);
});
