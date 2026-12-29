const test=require('node:test'),assert=require('node:assert/strict');
const at=f=>require.resolve('../electron/services/'+f);
function fixture(settings={}){
  require.cache[at('db.cjs')]={id:at('db.cjs'),filename:at('db.cjs'),loaded:true,exports:{getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=String(v);}}};
  delete require.cache[at('emergency-stop.cjs')];
  return {settings,stop:require(at('emergency-stop.cjs'))};
}
test('a day has a few emergency stops, and the next day has them again',()=>{
  const {stop}=fixture(),now=+new Date(2026,11,29,22);
  assert.deepEqual(stop.state(now),{max:stop.PER_DAY,left:stop.PER_DAY});
  for(let i=stop.PER_DAY;i>0;i--){assert.equal(stop.spend(now),true);assert.equal(stop.state(now).left,i-1);}
  assert.equal(stop.spend(now),false);assert.equal(stop.state(now).left,0);
  assert.equal(stop.state(+new Date(2026,11,30,0,1)).left,stop.PER_DAY);
});
test('a damaged value never locks you in',()=>{
  const {settings,stop}=fixture({'focus.emergency':'not json'});
  assert.equal(stop.state().left,stop.PER_DAY);
  settings['focus.emergency']='null';assert.equal(stop.spend(),true);
});
