import test from 'node:test';
import assert from 'node:assert/strict';
import {counted,answers,begin} from '../src/lib/swap.js';

const later=(ms,value,fail)=>new Promise((ok,no)=>setTimeout(()=>fail?no(new Error(value)):ok(value),ms));

test('calls pass through unchanged, whatever they return',async()=>{
  const api=counted({name:'x',settings:{get:async k=>'v:'+k,sync:()=>7,on:()=>()=>'off'}});
  assert.equal(await api.settings.get('a'),'v:a');
  assert.equal(api.settings.sync(),7);assert.equal(api.settings.on()(),'off');assert.equal(api.name,'x');
  assert.equal(counted(undefined),undefined);
});

test('waits for what was asked for, also when it fails, and for the calls that follow',async()=>{
  const api=counted({read:later});begin();
  let shown='';api.read(40,'one').then(()=>api.read(40,'two',true)).catch(()=>{shown='all';});
  await answers();assert.equal(shown,'all');
});

test('gives up on a slow answer, and ignores calls from the view before',async()=>{
  const api=counted({read:later});
  const old=api.read(400,'old');begin();
  let t=Date.now();await answers();assert.ok(Date.now()-t<200,'the old call held the new view');
  const slow=api.read(400,'slow');t=Date.now();await answers(120);
  const took=Date.now()-t;assert.ok(took>=110&&took<300,String(took));
  await Promise.all([old,slow]);
});
