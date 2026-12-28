import test from 'node:test';import assert from 'node:assert/strict';
import {qr,correction} from '../src/lib/qr.mjs';
test('error correction matches the published example',()=>{
  // "HELLO WORLD", version 1-M, from the QR standard's worked example.
  assert.deepEqual(correction([32,91,11,120,209,114,220,77,67,64,236,17,236,17,236,17],10),[196,35,39,119,235,215,231,226,93,23]);
});
test('a code is square, has its three corners, and refuses what does not fit',()=>{
  const m=qr('adret:123456@192.168.1.20:8788');
  assert.equal(m.length,25);assert.ok(m.every(r=>r.length===25));
  const corner='1111111100000110111011011101101110110000011111111';
  const at=(x,y)=>Array.from({length:49},(_,i)=>m[y+Math.floor(i/7)][x+i%7]?1:0).join('');
  assert.equal(at(0,0),corner);assert.equal(at(18,0),corner);assert.equal(at(0,18),corner);
  assert.equal(qr('x'.repeat(106)).length,37);assert.throws(()=>qr('x'.repeat(107)),/Too long/);
});
