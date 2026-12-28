import test from 'node:test';import assert from 'node:assert/strict';
import {split,join,open,openNew,write,follow,isEmpty} from '../src/lib/journal-blocks.mjs';
const DAY='Loose words\n\n#### 09:05\nFirst\n\nSecond line\n\n#### 9:40 · Voice note\n🎙 note · 0:12\n#### 11:00\n#### 25:00\nnot a time\n\n';
test('splitting and joining keeps every character',()=>{
  for(const body of [DAY,'','\n','\n\n#### 10:00','#### 10:00\r\nwindows\r\n#### 11:00\r\n','no stamps\n','#### 10:00\n\n\n#### 10:01\n'])assert.equal(join(split(body)),body);
  assert.deepEqual(split(DAY).map(b=>[b.time,b.label]),[['',''],['09:05',''],['09:40','Voice note'],['11:00','']]);
  assert.ok(isEmpty(split('\n#### 10:00\nx')[0]));
});
test('editing one moment leaves the others alone',()=>{
  const e=open(DAY,1);assert.equal(e.value,'First\n\nSecond line');assert.equal(write(e),DAY);
  assert.equal(write(e,'Changed\n'),DAY.replace('First\n\nSecond line','Changed\n'));
  assert.deepEqual(split(write(e,'')).map(b=>b.time),['','09:40','11:00']);
  for(let i=0;i<4;i++)assert.equal(write(open(DAY,i)),i===3?DAY:DAY);
  assert.equal(open(DAY,9),null);
});
test('a new moment appears with its first words and goes again when emptied',()=>{
  const e=openNew('Morning\n','12:30');
  assert.equal(write(e),'Morning\n');assert.equal(write(e,'Hi'),'Morning\n\n#### 12:30\nHi');assert.equal(write(e,'  '),'Morning\n');
  assert.equal(write(openNew('','08:00'),'x'),'#### 08:00\nx');
});
test('a moment from the phone lands after the open one',()=>{
  const e={...openNew('A','12:30'),value:'typing'},merged=write(e)+'\n\n#### 12:31\nphone\n',f=follow(e,merged);
  assert.equal(write(f,'typing more'),'A\n\n#### 12:30\ntyping more\n\n#### 12:31\nphone\n');
  assert.equal(follow(e,'something else'),null);
  assert.equal(write(follow(openNew('A','12:30'),'A\n\n#### 12:31\nphone'),'mine'),'A\n\n#### 12:30\nmine\n\n#### 12:31\nphone');
});
