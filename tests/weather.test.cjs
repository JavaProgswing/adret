const test=require('node:test'),assert=require('node:assert/strict');
const settings={},asked=[];
const stub=(name,exports)=>{const p=require.resolve('../electron/services/'+name);require.cache[p]={id:p,filename:p,loaded:true,exports};};
stub('db.cjs',{getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=v;},deleteSetting:k=>{delete settings[k];}});
const where=require('../electron/services/whereabouts.cjs');
let find=async()=>({lat:52.5,lon:13.4});
where.here=()=>find();
const weather=require('../electron/services/weather.cjs');

const T=Date.UTC(2026,11,29,9,20),hour=3600e3;
const hourly=Array.from({length:48},(_,i)=>(Date.UTC(2026,11,29,0)+i*hour)/1000);
const reply={current:{temperature_2m:6.5,apparent_temperature:2.2,relative_humidity_2m:80,weather_code:63,is_day:1,wind_speed_10m:19},
  hourly:{time:hourly,temperature_2m:hourly.map((_,i)=>i),precipitation_probability:hourly.map(()=>40),weather_code:hourly.map(()=>3)},
  daily:{temperature_2m_max:[9],temperature_2m_min:[1],sunrise:[T/1000-4000],sunset:[T/1000+20000],uv_index_max:[1.2]}};
let down=false;
global.fetch=async url=>{asked.push(url);if(down)throw Error('offline');return {ok:true,json:async()=>url.includes('air-quality')?{current:{us_aqi:48}}:reply};};

test('weather codes become a sky and words',()=>{
  assert.deepEqual([0,2,3,45,51,65,75,80,85,95,99].map(c=>weather.skyOf(c).sky),['clear','partly','clouds','fog','rain','rain','snow','rain','snow','thunder','thunder']);
  assert.equal(weather.skyOf(61).text,'Light rain');
});
test('a trace of rain from an open sky is no drizzle',()=>{
  const {believed,shape}=weather;
  assert.deepEqual([[51,.12,23],[51,.12,10],[53,.3,55],[80,.2,30]].map(a=>believed(...a)),[1,0,2,1]);
  assert.deepEqual([[51,.12,90],[51,.6,23],[63,3,20],[66,.1,20],[71,.1,20],[95,0,20],[51,undefined,undefined]].map(a=>believed(...a)),[51,51,63,66,71,95,51],'clouds, real rain, ice, snow and storms stay');
  const now=shape({...reply,current:{...reply.current,weather_code:51,precipitation:.03,cloud_cover:23,interval:900}},null,{},T);assert.equal(now.text,'Mostly clear');
});
test('nothing is asked for until a place is chosen',async()=>{
  assert.deepEqual(await weather.get({now:T}),{mode:'',now:null});
  assert.equal(asked.length,0);
});
test('the place leaves this computer rounded, and the answer is kept for half an hour',async()=>{
  find=async()=>where.read('52.5312 13.3847');
  settings['weather.place']=JSON.stringify({mode:'here'});
  const {now}=await weather.get({now:T});
  assert.ok(asked.every(u=>u.includes('latitude=52.5&longitude=13.4')),asked.join());
  assert.equal([now.temp,now.sky,now.text,now.air,now.hours.length,now.hours[0].temp].join(),'6.5,rain,Rain,48,8,9');
  const before=asked.length;await weather.get({now:T+20*60e3});assert.equal(asked.length,before);
  await weather.get({now:T+40*60e3});assert.ok(asked.length>before);
});
test('after a start it asks again, even when the saved answer is young',async()=>{
  const file=require.resolve('../electron/services/weather.cjs'),had=require.cache[file];delete require.cache[file];
  const fresh=require(file),at=JSON.parse(settings['weather.now']).at,before=asked.length;
  await fresh.get({now:at+2*60e3});assert.equal(asked.length,before,'two minutes old is young enough');
  delete require.cache[file];await require(file).get({now:at+12*60e3});assert.ok(asked.length>before);
  require.cache[file]=had;
});
test('offline, the last answer stands for three hours and then goes',async()=>{
  down=true;
  const soon=await weather.get({now:T+90*60e3});assert.equal(soon.now.temp,6.5);assert.ok(soon.error);
  assert.equal((await weather.get({now:T+6*hour})).now,null);
  down=false;
});
test('a PC that cannot find itself says so, and what was chosen before still holds',async()=>{
  find=async()=>where.read('denied');
  delete settings['weather.place'];delete settings['weather.now'];
  const r=await weather.set({mode:'here'});
  assert.match(r.error,/Windows Settings/);
  assert.equal(r.mode,'','the button stays, so it can be tried again');assert.equal(weather.place(),null);
  await weather.set({mode:'city',city:{name:'Oslo',lat:59.913,lon:10.752}});
  const kept=await weather.set({mode:'here'});
  assert.equal([kept.mode,kept.city,kept.now.temp,weather.place().name].join(),'city,Oslo,6.5,Oslo');
  assert.throws(()=>where.read('unknown'),/Type your city/);
});
test('a found place is kept when only the weather service is away',async()=>{
  find=async()=>({lat:52.5,lon:13.4});down=true;
  const r=await weather.set({mode:'here'});
  assert.equal(r.mode,'here');assert.equal(r.now,null);assert.ok(r.error);assert.equal(weather.place().lat,52.5);
  down=false;assert.equal((await weather.get({force:true})).now.temp,6.5);
});
test('turning it off forgets the place',async()=>{
  await weather.set({mode:'city',city:{name:'Oslo',lat:59.913,lon:10.752}});
  assert.equal(JSON.stringify(weather.place()),JSON.stringify({mode:'city',name:'Oslo',lat:59.9,lon:10.8}));
  await weather.set({mode:'off'});
  assert.equal(JSON.stringify(settings),'{"weather.place":"{\\"mode\\":\\"off\\"}"}');
});
