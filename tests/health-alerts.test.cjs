const test=require('node:test'),assert=require('node:assert/strict');
const settings={},file=require.resolve('../electron/services/db.cjs');
require.cache[file]={id:file,filename:file,loaded:true,exports:{getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=v;}}};
const health=require('../electron/services/health-alerts.cjs');
const at=(h,m=0)=>new Date(2027,0,20,h,m),iso=d=>`2027-01-${String(d).padStart(2,'0')}`;
const hours=Array.from({length:24},(_,h)=>h>=8&&h<20?500:0),days=Array.from({length:10},(_,i)=>({date:iso(19-i),steps:6000,hours,hr:{rest:60}}));
const due=(h,m,more={})=>{const now=at(h,m);return health.due({now,days,goal:8000,sent:{},...more,day:{date:iso(20),at:+now-6e5,...more.day}});};

test('a walk is offered when the day is behind and one still fits',()=>{
  const r=due(17,0,{day:{steps:2500}});
  assert.equal(r.key,'move');assert.equal(r.minutes,30);assert.match(r.title,/5,500 steps to go/);assert.match(r.body,/gets you to 5,500/);assert.equal(r.actions.at(-1).id,'walk');
  assert.equal(due(14,0,{day:{steps:500}}),null,'not before the afternoon');
  assert.equal(due(17,0,{day:{steps:5900}}),null,'not when the day is on its way');
  assert.equal(due(17,0,{day:{}}),null,'not without a count');
  assert.equal(due(17,0,{day:{steps:2500,at:+at(9)}}),null,'not from an old count');
  assert.equal(due(17,0,{day:{steps:2500},focusing:true}),null);
  assert.equal(due(17,0,{day:{steps:2500},sent:{move:+at(16)}}),null,'once a day');
  assert.match(due(17,0,{day:{steps:2500},classes:[{start:1065,end:1125,name:'Networks'}]}).body,/before Networks at 17:45/);
  assert.equal(due(17,0,{day:{steps:2500},classes:[{start:1040,end:1100,name:'Networks'}]}),null,'too close to a class');
  assert.equal(due(17,0,{day:{steps:2500},classes:[{start:1000,end:1050,name:'Networks'}]}),null,'in a class');
});
test('bed comes up half an hour before it leaves enough sleep',()=>{
  const r=due(23,5,{day:{steps:9000,sleep:{minutes:330}}});
  assert.equal(r.key,'bed');assert.match(r.title,/23:30/);assert.match(r.body,/7h 30m until 07:00\. Last night was 5h 30m/);
  assert.equal(due(22,30,{day:{steps:9000}}),null);assert.equal(due(23,5,{day:{steps:9000},plan:{wake:'07:00',sleep:'23:30',guard:true}}),null);
  assert.match(due(23,50,{day:{steps:9000},plan:{wake:'08:30',sleep:'00:15'}}).title,/00:15/,'a bedtime after midnight');
  assert.equal(due(0,10,{day:{steps:0},plan:{wake:'08:30',sleep:'00:15'},sent:{bed:+at(0,10)-20*6e4}}),null,'not again after midnight');
});
test('a high pulse counts only while sitting still',()=>{
  const still=Array(24).fill(0),beats=(bpm,steps)=>Array.from({length:40},(_,i)=>({at:+at(11)-(39-i)*15000,bpm,steps:steps*i}));
  assert.match(due(11,0,{day:{hours:still,pulse:[[630,118]]}}).title,/Pulse 118/);
  assert.equal(due(11,0,{day:{hours:still,pulse:[[630,104]]}}),null);
  assert.equal(due(11,0,{day:{hours:still.map((n,h)=>h===10?2400:n),pulse:[[630,118]]}}),null,'walking');
  assert.equal(due(11,0,{day:{hours:still,pulse:[[630,150]],workouts:[{at:+at(10,20),minutes:30}]}}),null,'exercise');
  assert.equal(due(11,0,{day:{hours:still,pulse:[[480,118]]}}),null,'hours ago');
  assert.match(due(11,0,{beats:beats(125,0),focusing:true}).title,/Pulse 125/,'also while focusing');
  assert.equal(due(11,0,{beats:beats(125,30)}),null);assert.equal(due(11,0,{beats:beats(125,NaN).map(({steps,...b})=>b)}),null,'a strap is worn for training');
  assert.equal(due(11,0,{beats:beats(125,0),sent:{pulse:+at(9)}}),null,'not again within three hours');
});
test('resting pulse, stress and oxygen have their own lines',()=>{
  assert.match(due(8,0,{day:{hr:{rest:69}}}).title,/69, usually 60/);assert.equal(due(8,0,{day:{hr:{rest:64}}}),null);assert.equal(due(15,0,{day:{hr:{rest:69}}}),null,'a morning thing');
  assert.equal(due(11,0,{day:{strain:[[630,85]]}}).key,'stress');assert.equal(due(11,0,{day:{strain:[[630,70]]}}),null);
  assert.match(due(11,0,{day:{spo2:88},focusing:true}).body,/measure again.*doctor/i);assert.equal(due(11,0,{day:{spo2:93}}),null);
  assert.equal(due(3,0,{day:{spo2:85,hr:{rest:80}}}),null,'nobody is woken up');
  const off=Object.fromEntries(Object.entries(health.DEFAULTS).map(([k,v])=>[k,typeof v==='boolean'?false:0]));
  assert.equal(due(11,0,{day:{spo2:70,strain:[[630,99]],pulse:[[630,180]]},set:off}),null);
});
test('only real choices are saved, and what the phone said counts here too',()=>{
  assert.deepEqual(health.settings(),health.DEFAULTS);
  const s=health.save({pulse:130,stress:0,oxygen:20,move:'yes',bed:false,other:1});
  assert.equal(s.pulse,130);assert.equal(s.stress,0);assert.equal(s.oxygen,90);assert.equal(s.move,true);assert.equal(s.bed,false);assert.equal(s.other,undefined);
  const t=Date.now();health.said({move:t-1000});assert.equal(health.said({move:t-9000,bed:t+9e9,nope:t}).move,t-1000);assert.deepEqual(Object.keys(health.sent()),['move']);
});
test('the PC and the phone share the switches, and the later change wins',()=>{
  const now=Date.now();health.save({pulse:120},now-5000);
  assert.equal(health.trade({pulse:130,at:now-9000},now).pulse,120,'an older change');
  const r=health.trade({pulse:130,move:'yes',at:now-1000},now);
  assert.equal(r.pulse,130);assert.equal(r.move,true,'only real choices');assert.equal(r.at,now-1000);
  assert.equal(health.trade({pulse:100,at:now+864e5},now).pulse,130,'a clock that runs ahead');
  assert.equal(health.trade(undefined,now).pulse,130);
});
test('what a phone passed on hours ago is not taken for now',()=>{
  const walked=h=>Array.from({length:24},(_,i)=>i<=h&&i>=8?250:0);
  assert.equal(due(17,0,{day:{steps:2500,from:['phone'],hours:walked(12)}}),null);
  assert.equal(due(17,0,{day:{steps:2500,from:['phone'],hours:walked(15)}}).key,'move');
  assert.equal(due(17,0,{day:{steps:2500,from:['phone','watch'],hours:walked(12)}}).key,'move','read from the watch itself');
});
