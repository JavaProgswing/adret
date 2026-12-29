import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {file,text} from '../tools/export-scenes.mjs';
import * as art from '../src/lib/scene-art.mjs';
import {faults} from '../tools/scenes/faults.mjs';
import {COLORS,DRAW,EVERYDAY,FESTIVE,GROUPS,MOVES,SCENES,cleanPrefs,moonOn,moonPath,nextOccasion,occasionOn,sceneFor,smartScene,weatherFor,FOR_TASK,SMART} from '../src/lib/scenes.mjs';
const day=(y,m,d)=>new Date(y,m-1,d,12);
test('the phone draws the same pictures',()=>assert.equal(readFileSync(file,'utf8'),text(),'run npm run scenes:export'));
test('every scene is drawn without a mistake',()=>{for(const [key,entry] of Object.entries(DRAW))assert.deepEqual(faults(entry),[],key);});
test('mistakes are named',()=>{
  const wrong=faults({name:'X',fits:'calm sunday',on:{'13-40':'Never'},draw:()=>[['sand','M0 0h9',{glow:1}],['#fff','0 0',{move:['turn',0]}],{from:[0,0],layers:[]}]});
  for(const word of ['"sunday"','"13-40"','"sand"','"glow"','start with M','needs mid','to:[x,y]'])assert.ok(wrong.some(w=>w.includes(word)),word);
  assert.match(faults({name:'X',draw:()=>nope()})[0],/nope/);
});
test('the example in the guide works',()=>{
  const code=readFileSync(new URL('../docs/SCENES.md',import.meta.url),'utf8').match(/```js\n(windmill:\{[\s\S]+?)```/)[1];
  const {windmill}=new Function(...Object.keys(art),'return {'+code+'}')(...Object.values(art));
  assert.deepEqual(faults(windmill),[]);assert.ok(windmill.draw().length>6);
});
test('the guide names every word you can use',()=>{
  const guide=readFileSync(new URL('../docs/SCENES.md',import.meta.url),'utf8');
  for(const word of [...GROUPS,...MOVES,...new Set(Object.keys(COLORS).map(c=>c.replace(/\d$/,'')))])assert.ok(guide.includes('`'+word),word);
});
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
test('a new moon is still a thin crescent',()=>assert.ok(!moonPath(day(2027,1,7)).includes('NaN')&&moonPath(day(2027,1,7))!==moonPath(day(2026,12,24))));
test('a festival shows on its day, moving ones too',()=>{for(const [d,k] of [[day(2027,3,22),'holi'],[day(2028,2,27),'eid'],[day(2027,10,31),'halloween'],[day(2027,8,23),'rocket']])assert.equal(occasionOn(d).scene,k);assert.ok(!EVERYDAY.some(k=>FESTIVE.includes(k)));});

test('the real sky shows in outdoor scenes, and a weather you chose wins over it',()=>{
  const now=new Date(2026,5,10,12),rainy={weather:'auto',sky:{sky:'rain'}};
  assert.equal(weatherFor(now,rainy,'plain'),'rain');
  assert.equal(weatherFor(now,{weather:'auto',sky:{sky:'partly'}},'plain'),'');
  assert.notEqual(weatherFor(now,{weather:'snow',sky:{sky:'rain'}},'mountains'),'rain');
});
