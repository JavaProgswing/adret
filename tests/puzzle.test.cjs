const test=require('node:test');const assert=require('node:assert/strict');
const puzzle=require('../electron/services/puzzle.cjs');
const random=seed=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
test('every puzzle has four different answers and one is right',()=>{
  for(let kind=0;kind<puzzle.KINDS;kind++)for(let i=0;i<300;i++){
    const p=puzzle.make(random(i*7+kind),kind);
    assert.equal(p.choices.length,4,p.ask);assert.equal(new Set(p.choices).size,4,p.ask);assert.ok(p.choices.includes(p.answer),p.ask);
    const sum=/^(\d+) × (\d+) − (\d+)$/.exec(p.ask);if(sum)assert.equal(+p.answer,sum[1]*sum[2]-sum[3]);
    const mod=/(\d+) is divided by (\d+)/.exec(p.ask);if(mod)assert.equal(+p.answer,mod[1]%mod[2]);
  }
});
test('a wrong answer starts over and has to wait; the answer is never sent out',()=>{
  let q=puzzle.begin('limit:games',2,1000);
  assert.deepEqual(Object.keys(q).sort(),['ask','choices','id','of','step']);
  q=puzzle.answer(q.id,puzzle._peek(q.id),2000);assert.equal(q.step,2);
  const wrong=q.choices.find(c=>c!==puzzle._peek(q.id));
  q=puzzle.answer(q.id,wrong,3000);assert.equal(q.right,false);assert.equal(q.step,1);
  assert.ok(puzzle.answer(q.id,puzzle._peek(q.id),4000).wait>0);
  q=puzzle.answer(q.id,puzzle._peek(q.id),8000);assert.equal(q.step,2);
  const id=q.id;q=puzzle.answer(id,puzzle._peek(id),9000);
  assert.deepEqual({done:q.done,about:q.about},{done:true,about:'limit:games'});
  assert.equal(puzzle.answer(id,'1',9500).expired,true);
});
