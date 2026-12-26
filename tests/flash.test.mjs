import test from 'node:test';
import assert from 'node:assert/strict';
import {countFor,pointsFor,stepMs,cleanSettings,makeRound,total,frameAt,blankFor,onTime,explainMiss,nextSpeed,DEFAULTS} from '../src/lib/flash.mjs';

test('rounds have the right length and digits, and never go below zero',()=>{
  for(let digits=1;digits<=5;digits++)for(let k=0;k<200;k++){
    const numbers=makeRound({digits,seconds:12,ms:1000,subtract:true});
    assert.equal(numbers.length,12);
    let sum=0;
    for(const n of numbers){assert.equal(String(Math.abs(n)).length,digits);sum+=n;assert.ok(sum>=0);}
    assert.equal(sum,total(numbers));
  }
  assert.ok(makeRound({digits:5,seconds:15,ms:500,subtract:false}).every(n=>n>0));
});
test('every number is shown and followed by a blank, at 200 ms on a 60 Hz screen',()=>{
  const seen=new Map();let blanks=0;
  for(let t=0;t<1000;t+=1000/60){const f=frameAt(t,200,5);if(f.on)seen.set(f.index,(seen.get(f.index)||0)+1);else if(!f.done)blanks++;}
  assert.equal(seen.size,5);
  assert.ok([...seen.values()].every(n=>n>=9));
  assert.ok(blanks>=10);
  assert.ok(frameAt(1000,200,5).done);
  assert.ok(blankFor(100)>=34);
});
test('a round with a late or missing number is caught',()=>{
  assert.ok(onTime([0,200,401,600],200,4));
  assert.ok(!onTime([0,200,460,600],200,4));
  assert.ok(!onTime([0,200,,600],200,4));
  assert.ok(!onTime([0,200,400],200,4));
});
test('common mistakes are named',()=>{
  const n=[41237,50891,-20444,18306];const sum=total(n);
  assert.match(explainMiss(n,sum-50891),/short by exactly number 2/);
  assert.match(explainMiss(n,sum+20444),/over by exactly number 3/);
  assert.match(explainMiss(n,sum+40888),/adding number 3/);
  assert.match(explainMiss(n,sum+18306),/number 4 \(18306\) twice/);
  assert.match(explainMiss(n,sum-100),/hundreds are off, by 1/);
  assert.match(explainMiss([12,57],96),/swapped/);
  assert.equal(explainMiss(n,sum),null);
  assert.match(explainMiss(n,sum+1234),/off by 1234/);
  assert.match(explainMiss([8,3,8,5],16),/Missing one 8/);
  assert.match(explainMiss([8,3,8,5],22),/off by 2\.$/);
});
test('speed follows results and stays in range',()=>{
  assert.equal(nextSpeed(200,[true,true,true]).ms,180);
  assert.equal(nextSpeed(200,[true,false,false]).ms,250);
  assert.deepEqual(nextSpeed(200,[true,true]),{ms:200,changed:false});
  assert.equal(nextSpeed(100,[true,true,true]).ms,100);
  assert.deepEqual(cleanSettings({digits:9,seconds:'x',ms:5}),{...DEFAULTS,digits:5,ms:100});
  assert.deepEqual(cleanSettings(null),DEFAULTS);
});
test('a 15 second round at 200 ms has 75 numbers and is worth 750 points',()=>{
  const s={digits:1,seconds:15,ms:200,subtract:false};
  assert.equal(countFor(s),75);assert.equal(pointsFor(s),750);assert.equal(makeRound(s).length,75);
  assert.equal(stepMs(200,1),220);assert.equal(stepMs(200,-1),180);assert.equal(stepMs(100,-1),100);assert.equal(stepMs(500,-1),400);assert.equal(stepMs(400,1),500);assert.equal(stepMs(2000,1),2000);
});
