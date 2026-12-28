import test from 'node:test';
import assert from 'node:assert/strict';
import {watchOllama} from '../src/lib/ollama-watch.mjs';

const wait=ms=>new Promise(r=>setTimeout(r,ms));
function screen(){
  const view=new EventTarget(),page={visibilityState:'visible'},it={up:false,shown:false,asked:0,loads:[]};
  const stop=watchOllama({ping:async()=>{it.asked++;if(it.up==='fail')throw Error('no');return it.up;},shown:()=>it.shown,load:async changed=>{it.loads.push(changed);it.shown=it.up;},every:10,view,page});
  return {it,view,page,stop};
}
test('a start or stop outside the app is noticed, once each',async()=>{
  const {it,stop}=screen();
  await wait(40);assert.deepEqual(it.loads,[]);
  it.up=true;await wait(40);assert.equal(it.shown,true);
  it.up=false;await wait(40);assert.equal(it.shown,false);
  assert.deepEqual(it.loads,[true,true]);stop();
});
test('returning to the window reads everything again',async()=>{
  const {it,view,stop}=screen();
  view.dispatchEvent(new Event('focus'));await wait(5);
  assert.deepEqual(it.loads,[false]);stop();
});
test('nothing is asked while hidden or after leaving, and a failure is not the end',async()=>{
  const {it,view,page,stop}=screen();
  page.visibilityState='hidden';await wait(40);assert.equal(it.asked,0);
  page.visibilityState='visible';it.up='fail';await wait(40);it.up=true;await wait(40);assert.equal(it.shown,true);
  stop();const n=it.asked;view.dispatchEvent(new Event('focus'));await wait(40);assert.equal(it.asked,n);
});
