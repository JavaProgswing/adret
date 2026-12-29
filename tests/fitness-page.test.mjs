import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../src/lib/fitness.mjs';

test('numbers are written the way the page shows them',()=>{
  assert.equal(F.long(59),'59m');assert.equal(F.long(60),'1h');assert.equal(F.long(394),'6h 34m');
  assert.equal(F.slot(0),'00:00');assert.equal(F.slot(23*60+30),'23:30');
  assert.match(F.far(2300),/^2\.3 km$/);assert.match(F.far(400),/^400 m$/);
});
test('days are stepped by the calendar, over a month and a clock change too',()=>{
  assert.equal(F.shift('2026-03-01',-1),'2026-02-28');
  assert.equal(F.shift('2026-12-31',1),'2027-01-01');
  assert.equal(F.shift('2026-03-29',1),'2026-03-30');
  assert.equal(F.dayName('2026-05-04','2026-05-04'),'Today');
  assert.equal(F.dayName('2026-05-03','2026-05-04'),'Yesterday');
});
test('a span holds every day, also the ones nothing was measured on',()=>{
  const row=F.span([{date:'2026-05-04',steps:9},{date:'2026-05-02',steps:4}],'2026-05-04',4);
  assert.deepEqual(row.map(d=>[d.date,d.steps]),[['2026-05-01',undefined],['2026-05-02',4],['2026-05-03',undefined],['2026-05-04',9]]);
});
test('a day without a measure shows the last one known, never a later one',()=>{
  const days=[{date:'2026-05-04',kcal:5},{date:'2026-05-02'},{date:'2026-05-01',kcal:7}];
  assert.deepEqual(F.lastKnown(days,'2026-05-02',d=>d.kcal),{date:'2026-05-01',value:7});assert.equal(F.lastKnown(days,'2026-05-01',d=>d.kcal),null);
  assert.equal(F.usual(days,'2026-05-02',d=>d.kcal),0,'two days are not a habit');assert.equal(F.gap('2026-05-01','2026-05-09'),8);
});
test('a walk is offered in steps of five minutes',()=>assert.deepEqual([0,40,1500,1501].map(F.walk),[0,5,15,20]));
test('an average leaves out what is missing',()=>assert.equal(F.mean([4,6,8]),6));
import {BRANDS,brandOf,cleanKey,readsHere} from '../src/lib/watches.mjs';
test('a watch nearby is recognised by its name, and other things are not',()=>{
  const names={'Redmi Watch 5 Lite 1A2B':'xiaomi','Xiaomi Smart Band 9 77AA':'xiaomi','Mi Smart Band 6':'xiaomi','Galaxy Watch6 (AB12)':'samsung','Forerunner 265':'garmin','Pixel Watch 3':'google','Charge 6':'google','Amazfit Bip 5':'zepp','CMF Watch Pro 2-99':'nothing','ScanWatch 2':'health',
    'Redmi Buds 5':'','Xiaomi 14':'','JBL Charge 5':'','Galaxy Buds2':'','Kitchen speaker':'','':''};
  for(const [name,key] of Object.entries(names))assert.equal(brandOf(name),key,name);
  assert.equal(readsHere('Redmi Watch 5 Lite 1A2B'),true);assert.equal(readsHere('Xiaomi Smart Band 9'),false);
  assert.equal(new Set(BRANDS.map(b=>b.key)).size,BRANDS.length);assert.ok(BRANDS.every(b=>b.app&&b.name));
});
test('a key is cleaned of what copying adds',()=>assert.equal(cleanKey(' 0xAB cd-12\n'),'ABcd12'));
