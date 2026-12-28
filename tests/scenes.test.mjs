import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {file,text} from '../tools/export-scenes.mjs';
import {COLORS,EVERYDAY,FESTIVE,SCENES,cleanPrefs,layersOf,moonOn,nextOccasion,occasionOn,sceneFor,smartScene,weatherFor,FOR_TASK,SMART} from '../src/lib/scenes.mjs';
const day=(y,m,d)=>new Date(y,m-1,d,12);
test('the phone draws the same pictures',()=>assert.equal(readFileSync(file,'utf8'),text(),'run node tools/export-scenes.mjs'));
test('every scene can be drawn',()=>{for(const {key} of SCENES)for(const l of layersOf(key))for(const [c,d] of Array.isArray(l)?[l]:l.layers){assert.ok(COLORS[c]||/^#[\da-f]{3,6}$/i.test(c),key+' '+c);assert.ok(d.startsWith('M')&&!/NaN|undefined/.test(d),key);}});
test('occasions, own days and choices',()=>{
  assert.equal(sceneFor(day(2027,10,29)),'diwali');assert.equal(occasionOn(day(2026,12,31)).name,"New Year's Eve");
  const own=[{name:'Asha',date:'12-31',scene:'birthday'}];
  assert.equal(sceneFor(day(2026,12,31),cleanPrefs({own})),'birthday');assert.equal(sceneFor(day(2026,12,31),cleanPrefs({own,occasions:false})),'birthday');
  assert.equal(sceneFor(day(2026,12,31),cleanPrefs({mode:'one',one:'sea',occasions:false})),'sea');
  assert.equal(nextOccasion(day(2026,12,28)).name,"New Year's Eve");
  const week=cleanPrefs({mode:'week',occasions:false});assert.equal(sceneFor(day(2026,12,28),week),week.week[1]);
});
test('a new view each day, and one that fits a task',()=>{
  const p=cleanPrefs({occasions:false});
  for(let i=1;i<28;i++)assert.notEqual(sceneFor(day(2026,11,i),p),sceneFor(day(2026,11,i+1),p));
  assert.ok(new Set(Array.from({length:365},(_,i)=>sceneFor(day(2026,1,1+i),p))).size>9,'most pictures turn up in a year');
  assert.equal(sceneFor(day(2026,12,28),p,{task:'leetcode'}),'rocket');assert.equal(sceneFor(day(2026,12,28),p,{task:'rest'}),'island');
  for(const k of FESTIVE)assert.ok(['','snow'].includes(weatherFor(day(2026,12,28),p,k)),k);
});
test('an automatic day follows what is in it',()=>{
  const d=day(2026,12,28),known=facts=>({date:'2026-12-28',classes:0,...facts}),pick=facts=>smartScene(d,known(facts));
  assert.ok(SMART.contest.includes(pick({contest:true,due:'Exam'}).scene));
  assert.ok(SMART.due.rocket.includes(pick({due:'Two LeetCode problems',classes:5}).scene));assert.equal(pick({due:'Two LeetCode problems'}).why,'Due: Two LeetCode problems');
  assert.ok(SMART.classes.includes(pick({due:'Something odd',classes:5}).scene));
  assert.ok(SMART.off.includes(pick({off:true}).scene));assert.ok(SMART.calm.includes(pick({focus:300}).scene));
  assert.deepEqual(smartScene(d,{date:'2026-12-27',contest:true}),smartScene(d),'yesterday’s facts are ignored');
});
test('every pool and colour names a real picture',()=>{
  const keys=new Set(SCENES.map(s=>s.key)),pools=[SMART.contest,SMART.classes,SMART.off,SMART.calm,...SMART.seasons,...Object.values(SMART.due)];
  assert.equal(SMART.seasons.length,6);for(const k of pools.flat())assert.ok(keys.has(k),k);
  for(const v of Object.values(FOR_TASK))assert.ok(SMART.due[v],v);
});
test('bad saved choices are repaired',()=>{const p=cleanPrefs({mode:'x',one:'nope',week:['a'],own:[{date:'1',scene:'sea'},{date:'02-03',scene:'sea',name:'ok'}],weather:'lava'});assert.deepEqual([p.mode,p.one,p.week.length,p.own.length,p.weather],['daily','peak',7,1,'auto']);});
test('the moon is right',()=>{assert.ok(moonOn(day(2026,12,24)).lit>.97);assert.ok(moonOn(day(2027,1,7)).lit<.04);});
