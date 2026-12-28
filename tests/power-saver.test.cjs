const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const settings={};
const load=Module._load;
Module._load=function(name,...rest){return /db\.cjs$/.test(name)?{getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=v;}}:load.call(this,name,...rest);};
const saver=require('../electron/services/power-saver.cjs');
Module._load=load;
function pc(){
  const heard={};let battery=false,full=false;
  return {power:{isOnBatteryPower:()=>battery,on:(e,f)=>{heard[e]=f;}},fullscreen:()=>full,
    unplug(){battery=true;heard['on-battery']();},plug(){battery=false;heard['on-ac']();},game(on){full=on;}};
}
test('automatic saves on battery and over a full-screen app, and says why',()=>{
  settings['power.saver']='auto';
  const it=pc(),seen=[];saver.start({...it,changed:s=>seen.push(s.why)});
  assert.equal(saver.active(),false);
  it.unplug();assert.deepEqual(saver.state(),{mode:'auto',why:'battery'});
  it.plug();assert.equal(saver.active(),false);
  it.game(true);assert.equal(saver.state().why,'fullscreen');it.game(false);
  assert.deepEqual(seen.filter(Boolean),['battery']);
});
test('on and off by hand win over the battery, and nonsense is refused',()=>{
  const it=pc();saver.start(it);it.unplug();
  assert.equal(saver.set('off').why,'');
  assert.equal(saver.toggle().mode,'on');assert.equal(saver.toggle().mode,'auto');
  assert.throws(()=>saver.set('fast'));
});
test('a model leaves memory soon while saving, and keeps its usual time otherwise',()=>{
  saver.start(pc());saver.set('off');
  assert.deepEqual(saver.keep('a:1','20m'),{keep_alive:'20m'});assert.deepEqual(saver.keep('a:1'),{});
  saver.set('on');
  assert.deepEqual(saver.keep('a:1','20m'),{keep_alive:'20s'});assert.deepEqual(saver.keep('a:1'),{keep_alive:'20s'});
  assert.deepEqual(saver.keep('big-cloud','20m'),{},'nothing to free on this PC');
});
test('only models Adret loaded are freed',async()=>{
  saver.set('off');saver.keep('mine:4b');saver.keep('embed');saver.keep('asleep:1b');
  const rested=[],store={list:async()=>[{name:'mine:4b',awake:true},{name:'embed:latest',awake:true},{name:'asleep:1b',awake:false},{name:'theirs:7b',awake:true}],rest:async n=>rested.push(n)};
  assert.equal(await saver.free(store),2);
  assert.deepEqual(rested,['mine:4b','embed:latest']);
});
