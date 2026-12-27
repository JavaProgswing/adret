import test from 'node:test';
import assert from 'node:assert/strict';
import {sprintQuestion,baseQuestion,sameAnswer,spanNumber,spanAnswer,gridRound,make24,solve24,combine,whole,showFraction,bigORound,BIG_O} from '../src/lib/drills.mjs';

const evaluate=text=>{const js=text.replace(/−/g,'-').replace(/×/g,'*').replace(/÷/g,'/').replace(/ mod /g,'%').replace(/(\d+)²/,'$1**2');assert.match(js,/^[\d\s()+\-*/%.]+$/);return Function('return '+js)();};

test('sprint questions have whole answers that match their text',()=>{
  for(const level of [1,2,3])for(let i=0;i<300;i++){
    const q=sprintQuestion(level);
    assert.equal(evaluate(q.text),Number(q.answer),q.text);
    assert.match(q.answer,/^\d+$/);
  }
});
test('base questions convert both ways and forgive case and leading zeros',()=>{
  const base={bin:2,dec:10,hex:16};
  for(const level of [1,2,3])for(let i=0;i<300;i++){
    const q=baseQuestion(level);
    assert.notEqual(q.from,q.to);
    assert.equal(parseInt(q.text,base[q.from]),parseInt(q.answer,base[q.to]));
    if(level<3)assert.ok(q.from!=='hex'&&q.to!=='hex');
  }
  assert.ok(sameAnswer('00ff','FF'));assert.ok(sameAnswer('0','0'));assert.ok(!sameAnswer('','0'));assert.ok(!sameAnswer('1','10'));
});
test('number span grows to the asked length and reverses',()=>{
  for(let n=1;n<14;n++){const s=spanNumber(n);assert.equal(s.length,n);assert.notEqual(s[0],'0');assert.ok(!/(.)\1/.test(s));}
  assert.equal(spanAnswer('1234',true),'4321');assert.equal(spanAnswer('1234',false),'1234');
});
test('grid rounds stay on the board and never fill it',()=>{
  for(let level=1;level<40;level++){
    const g=gridRound(level);
    assert.equal(new Set(g.cells).size,g.cells.length);
    assert.ok(g.cells.every(c=>c>=0&&c<g.size**2));
    assert.ok(g.cells.length<g.size**2);
  }
});
test('24: solutions are real, including ones that need fractions',()=>{
  assert.equal(evaluate(solve24([1,2,3,4])),24);
  assert.ok(Math.abs(evaluate(solve24([3,3,8,8]))-24)<1e-9);
  assert.equal(solve24([1,1,1,1]),null);
  for(let i=0;i<30;i++){const n=make24(),text=solve24(n);assert.deepEqual(text.match(/\d+/g).map(Number).sort(),[...n].sort());assert.ok(Math.abs(evaluate(text)-24)<1e-9);}
  assert.equal(combine(whole(3),whole(0),'÷'),null);
  assert.equal(showFraction(combine(whole(1),whole(3),'÷')),'1/3');
  assert.equal(showFraction(combine(whole(2),whole(5),'−')),'−3');
});
test('big O rounds offer the right answer once among four',()=>{
  assert.ok(BIG_O.every(q=>q.answer&&q.why));
  for(let i=0;i<50;i++)for(const q of bigORound()){
    assert.equal(q.choices.length,4);assert.equal(new Set(q.choices).size,4);assert.ok(q.choices.includes(q.answer));
  }
});
