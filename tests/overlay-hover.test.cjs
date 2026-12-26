const test=require('node:test');const assert=require('node:assert/strict');const {EventEmitter}=require('node:events');
const {watchHover}=require('../electron/services/overlay-hover.cjs');
function setup(){
  const hud=new EventEmitter(),sent=[],at={x:0,y:0},state={visible:true};
  Object.assign(hud,{isDestroyed:()=>false,isVisible:()=>state.visible,getBounds:()=>({x:1500,y:60,width:380,height:330}),webContents:{getZoomFactor:()=>1,send:(name,v)=>{assert.equal(name,'overlay:over');sent.push(v);}}});
  return {hover:watchHover(hud,{screen:{getCursorScreenPoint:()=>at},every:1e6}),hud,sent,at,state};
}
test('a resting mouse stays on the pill until it really leaves',()=>{
  const {hover,sent,at,hud}=setup();
  at.x=1700;at.y=80;hover.check();assert.deepEqual(sent,[],'nothing before the pill is measured');
  hover.setShape({x:120,y:8,width:250,height:54});
  for(let i=0;i<5;i++)hover.check();
  assert.deepEqual(sent,[true]);
  at.y=200;hover.check();assert.deepEqual(sent,[true,false],'the empty part of the window does not count');
  hover.setShape({x:120,y:8,width:250,height:240});hover.check();assert.equal(sent.at(-1),true,'an opened panel counts as a whole');
  hud.emit('closed');
});
test('hiding the window ends the hover, and bad sizes are ignored',()=>{
  const {hover,sent,at,state,hud}=setup();
  hover.setShape({x:0,y:0,width:100,height:50});hover.setShape({x:'a'});
  at.x=1510;at.y=70;hover.check();state.visible=false;hud.emit('hide');
  assert.deepEqual(sent,[true,false]);hud.emit('closed');
});
test('the cursor is not read while the window is hidden',t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const hud=new EventEmitter();let reads=0,visible=false;
  Object.assign(hud,{isDestroyed:()=>false,isVisible:()=>visible,getBounds:()=>({x:0,y:0}),webContents:{send(){}}});
  const hover=watchHover(hud,{screen:{getCursorScreenPoint(){reads++;return {x:900,y:900};}},every:100});
  hover.setShape({x:0,y:0,width:10,height:10});
  t.mock.timers.tick(1000);assert.equal(reads,0);
  visible=true;hud.emit('show');t.mock.timers.tick(1000);assert.equal(reads,10);
  visible=false;hud.emit('hide');t.mock.timers.tick(1000);assert.equal(reads,10);
  hud.emit('closed');
});
