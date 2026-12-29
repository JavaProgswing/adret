// The weather where this computer is, or in a city the user typed. Off until they choose one.
// Open-Meteo gives it without an account: https://open-meteo.com/en/docs (CC BY 4.0, credited next to it).
const db=require('./db.cjs');
const whereabouts=require('./whereabouts.cjs');

const PLACE='weather.place',NOW='weather.now',MIN=60e3,FRESH=30*MIN,STALE=3*60*MIN,MOVED=6*60*MIN;
const read=key=>{try{return JSON.parse(db.getSetting(key)||'null');}catch{return null;}};
const write=(key,value)=>db.setSetting(key,JSON.stringify(value));

/** WMO weather codes as a sky the scenes can draw, and in words. */
const CODES=[[0,'clear','Clear'],[1,'clear','Mostly clear'],[2,'partly','Partly cloudy'],[3,'clouds','Overcast'],[48,'fog','Fog'],[57,'rain','Drizzle'],[61,'rain','Light rain'],[63,'rain','Rain'],[65,'rain','Heavy rain'],
  [67,'rain','Freezing rain'],[71,'snow','Light snow'],[73,'snow','Snow'],[75,'snow','Heavy snow'],[77,'snow','Snow grains'],[81,'rain','Showers'],[82,'rain','Heavy showers'],[86,'snow','Snow showers'],[99,'thunder','Thunderstorm']];
/**
 * The code to go by. All of it is a forecast model, and one may call a tenth of a millimetre from a mostly open sky
 * drizzle while it is dry outside. `rate` is in millimetres an hour, `cloud` in percent. Same rule as Weather.kt.
 */
function believed(code,rate,cloud){
  const rain=code>=51&&code<=65||code>=80&&code<=82;
  return rain&&rate<.4&&cloud<60?cloud<20?0:cloud<50?1:2:code;
}
function skyOf(code){const [,sky,text]=CODES.find(([upto])=>code<=upto)||CODES[0];return {sky,text};}

async function json(url){
  const r=await fetch(url,{headers:{'User-Agent':'weather-client'},signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('The weather service answered '+r.status);
  return r.json();
}
const FORECAST='https://api.open-meteo.com/v1/forecast?current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,precipitation,cloud_cover'
  +'&hourly=temperature_2m,precipitation_probability,weather_code,precipitation,cloud_cover&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max&timezone=auto&timeformat=unixtime&forecast_days=2';
const AIR='https://air-quality-api.open-meteo.com/v1/air-quality?current=us_aqi';
/** The reply in the app's own words. Times are milliseconds. */
function shape(r,air,place,now){
  const c=r.current,d=r.daily,h=r.hourly,from=h.time.findIndex(t=>t*1000>now-30*MIN);
  return {
    at:now,offset:r.utc_offset_seconds??null,place:place.name||'',temp:c.temperature_2m,feels:c.apparent_temperature,humidity:c.relative_humidity_2m,wind:c.wind_speed_10m,night:!c.is_day,...skyOf(believed(c.weather_code,c.precipitation*3600/(c.interval||900),c.cloud_cover)),
    high:d.temperature_2m_max[0],low:d.temperature_2m_min[0],uv:d.uv_index_max[0],rise:d.sunrise[0]*1000,set:d.sunset[0]*1000,
    air:air?.current?.us_aqi??null,
    hours:h.time.slice(from,from+8).map((t,i)=>({at:t*1000,temp:h.temperature_2m[from+i],rain:h.precipitation_probability?.[from+i]??0,sky:skyOf(believed(h.weather_code[from+i],h.precipitation?.[from+i],h.cloud_cover?.[from+i])).sky})),
  };
}
const place=()=>read(PLACE);
let asking=null,failed=0,started=false;
async function load(now){
  let p=place();
  if(!p?.mode||p.mode==='off')return null;
  // A laptop travels, so look again a few times a day. Without an answer the last place still holds.
  if(p.mode==='here'&&!(now-p.found<MOVED)){
    try{p={mode:'here',name:'',...await whereabouts.here(),found:now};write(PLACE,p);}catch(e){if(p.lat===undefined)throw e;}
  }
  const at=`&latitude=${p.lat}&longitude=${p.lon}`,[sky,air]=await Promise.all([json(FORECAST+at),json(AIR+at).catch(()=>null)]);
  const next=shape(sky,air,p,now);write(NOW,next);return next;
}
/** The weather now: {mode, now, error}. Asks after a start and then at most twice an hour, and keeps the last answer for three hours. */
async function get({now=Date.now(),force=false}={}){
  const p=place(),mode=p?.mode||'',old=read(NOW),age=now-(old?.at||0);
  if(!mode||mode==='off')return {mode,now:null};
  const enough=started?FRESH:5*MIN;started=true;
  if(!force&&(age<enough||now-failed<5*MIN))return {mode,city:p.name||'',now:age<STALE?old:null};
  asking||=load(now).finally(()=>{asking=null;});
  try{const next=await asking;failed=0;return {mode,city:place()?.name||'',now:next};}
  catch(e){failed=now;return {mode,city:p.name||'',now:age<STALE?old:null,error:e.message};}
}
/** What was heard last, if it still holds. Never asks. */
const last=(now=Date.now())=>{const w=read(NOW);return w&&now-w.at<STALE?w:null;};
/** `mode` is "here", "city" with one of the places from `find`, or "off", which also forgets the place. */
async function set({mode,city}={}){
  const before=place(),sky=read(NOW);
  db.deleteSetting(NOW);failed=0;
  if(mode==='here')write(PLACE,{mode});
  else if(mode==='city'&&Number.isFinite(city?.lat)&&Number.isFinite(city?.lon))write(PLACE,{mode,name:String(city.name||'').slice(0,60),lat:whereabouts.round(city.lat),lon:whereabouts.round(city.lon)});
  else write(PLACE,{mode:'off'});
  const answer=await get({force:true});
  if(mode!=='here'||place()?.lat!==undefined)return answer;
  // Not found: what was chosen before still holds, so the button stays and can be tried again.
  if(before)write(PLACE,before);else db.deleteSetting(PLACE);
  if(sky)write(NOW,sky);
  return {mode:before?.mode||'',city:before?.name||'',now:sky,error:answer.error};
}
async function find(name){
  const q=String(name||'').trim().slice(0,60);
  if(q.length<2)return [];
  const r=await json('https://geocoding-api.open-meteo.com/v1/search?count=5&name='+encodeURIComponent(q));
  return (r.results||[]).map(p=>({name:p.name,area:[p.admin1,p.country].filter(x=>x&&x!==p.name).join(', '),lat:p.latitude,lon:p.longitude}));
}
module.exports={get,last,set,find,place,skyOf,believed,shape};
