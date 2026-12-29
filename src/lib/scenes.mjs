/* Which landscape to show. The drawings, and the days each one suits, are in scene-art.mjs. */
import {kindOf} from './kinds.mjs';
import {SCENES,about,dot} from './scene-art.mjs';

export * from './scene-art.mjs';
const keys=new Set(SCENES.map(s=>s.key));
/** Every day of the year, then the ones for a festival or a day of your own. */
export const EVERYDAY=SCENES.filter(s=>s.fits).map(s=>s.key),FESTIVE=SCENES.filter(s=>!s.fits&&s.key!=='plain').map(s=>s.key);
/** Dates as [date, scene, name]: FIXED ones come every year, MOVING ones carry their year. */
const dates=SCENES.flatMap(s=>Object.entries(s.on||{}).map(([date,name])=>[date,s.key,name]));
export const FIXED=dates.filter(([d])=>d.length===5),MOVING=dates.filter(([d])=>d.length>5);
const two=n=>String(n).padStart(2,'0');
/** The occasion on this date, or null. The user's own days come first. */
export function occasionOn(date,own=[]){
  const md=two(date.getMonth()+1)+'-'+two(date.getDate()),mine=own.find(o=>o.date===md);
  if(mine)return {name:mine.name,scene:mine.scene,own:true};
  const found=MOVING.find(([d])=>d===date.getFullYear()+'-'+md)||FIXED.find(([d])=>d===md);
  return found?{name:found[2],scene:found[1]}:null;
}
/** The next occasion after today, for the settings page. */
export function nextOccasion(date,own=[]){
  for(let i=1;i<=366;i++){const d=new Date(date.getFullYear(),date.getMonth(),date.getDate()+i,12),o=occasionOn(d,own);if(o)return {...o,date:d};}
  return null;
}
export const FOR_TASK={codeforces:'rocket',leetcode:'rocket',codechef:'rocket',dsa:'rocket',server:'city',net:'city',window:'city',pad:'city',research:'desk',book:'desk',pen:'desk',scan:'desk',send:'train',heart:'peak'};
/* What an automatic day looks like. The first group that fits is used, and its pictures take turns.
   Tasks that are due go by the picture that stands for them, and a season is two months from the one named. */
const TASKS={code:'rocket',build:'city',study:'desk',send:'train',health:'peak'},SEASONS=['jan','mar','may','jul','sep','nov'];
export const GROUPS=['contest','classes','off','calm',...Object.keys(TASKS),...SEASONS];
const fits=group=>SCENES.filter(s=>s.fits?.split(' ').includes(group)).map(s=>s.key);
export const SMART={
  contest:fits('contest'),due:Object.fromEntries(Object.entries(TASKS).map(([group,scene])=>[scene,fits(group)])),
  classes:fits('classes'),off:fits('off'),calm:fits('calm'),seasons:SEASONS.map(fits),
};
export const WEATHERS=['auto','clear','clouds','rain','thunder','snow','fog','petals'];
export const DEFAULTS={mode:'daily',one:'peak',week:['island','peak','train','sea','city','balloon','camp'],occasions:true,own:[],tasks:true,weather:'auto'};
/** Fills in missing or wrong parts of a saved choice. */
export function cleanPrefs(raw){
  const p={...DEFAULTS,...(raw&&typeof raw==='object'?raw:{})},ok=k=>keys.has(k);
  if(!['daily','week','one'].includes(p.mode))p.mode='daily';
  if(!ok(p.one))p.one='peak';
  p.week=DEFAULTS.week.map((d,i)=>ok(p.week?.[i])?p.week[i]:d);
  p.own=(Array.isArray(p.own)?p.own:[]).filter(o=>/^\d\d-\d\d$/.test(o?.date||'')&&ok(o.scene)).slice(0,30).map(o=>({name:String(o.name||'').slice(0,40),date:o.date,scene:o.scene}));
  if(!WEATHERS.includes(p.weather))p.weather='auto';
  p.occasions=p.occasions!==false;p.tasks=p.tasks!==false;
  return p;
}
/** The picture for an automatic day, and why. `day` holds what is known about it (services/scene-day.cjs). */
export function smartScene(date,day=null,turn=0){
  const known=day&&day.date===date.getFullYear()+'-'+two(date.getMonth()+1)+'-'+two(date.getDate())?day:{};
  const one=(list,why)=>({scene:list[(dayNumber(date)+turn)%list.length],why});
  if(known.contest)return one(SMART.contest,'Contest today');
  // The first due task that has a picture of its own kind.
  for(const title of [].concat(known.due||[])){
    const list=SMART.due[FOR_TASK[kindOf(title)]];
    if(list)return one(list,'Due: '+title);
  }
  if(known.classes>=4)return one(SMART.classes,known.classes+' classes');
  if(known.off)return one(SMART.off,'Day off');
  if(known.focus>=240)return one(SMART.calm,'After a long day');
  return one(SMART.seasons[date.getMonth()>>1],date.toLocaleDateString([],{month:'long'}));
}
const dayNumber=d=>Math.floor((d.getTime()-d.getTimezoneOffset()*60000)/86400000);
/** `task` is the kind of the running block ("rest" for a break). `turn` keeps two on one page apart. */
export function sceneFor(date,prefs=DEFAULTS,{turn=0,task=''}={}){
  if(task&&prefs.tasks){if(task==='rest')return 'island';if(FOR_TASK[task])return FOR_TASK[task];}
  if(prefs.occasions||prefs.own.length){const o=occasionOn(date,prefs.own);if(o&&(o.own||prefs.occasions))return o.scene;}
  if(prefs.mode==='one')return prefs.one;
  if(prefs.mode==='week')return prefs.week[date.getDay()];
  return smartScene(date,prefs.day,turn).scene;
}
/** Weather in the picture. "auto" is the real sky when it is known (`prefs.sky`, services/weather.cjs), and clear on most days when not. */
export function weatherFor(date,prefs=DEFAULTS,scene=''){
  const own=about(scene).weather,real=prefs.weather==='auto'&&prefs.sky?.sky;
  // An empty sky has room for the real one. Indoors and in the desert it stays as drawn.
  if(own==='none')return scene==='plain'&&real&&real!=='partly'&&real!=='clear'?real:'';
  if(real&&!own)return real==='partly'||real==='clear'?'':real;
  if(prefs.weather!=='auto')return prefs.weather==='clear'?'':prefs.weather;
  if(own)return own;
  if(FESTIVE.includes(scene))return '';
  // Rain in the monsoon months, petals in spring.
  const n=dayNumber(date)*7919%100,month=date.getMonth(),wet=month>4&&month<9?45:10;
  return n<wet?'rain':n<wet+(month>0&&month<4?25:6)?'petals':'';
}
/** Share of the moon that is lit, 0 to 1, and whether it is growing. */
export function moonOn(date){const age=((date.getTime()/86400000-10962.76)%29.530588+29.530588)%29.530588;return {lit:(1-Math.cos(2*Math.PI*age/29.530588))/2,growing:age<14.77};}
/** The lit part of the moon as a path around 0,0. A new moon is drawn as the thinnest crescent. */
export function moonPath(date,r=13){
  const now=moonOn(date),lit=Math.max(.07,now.lit),{growing}=now;
  if(lit>.97)return dot(0,0,r);
  const x=Math.round(10*Math.max(.6,Math.abs(1-2*lit)*r))/10,side=growing?1:0;
  return `M0 ${-r}A${r} ${r} 0 0 ${side} 0 ${r}A${x} ${r} 0 0 ${(lit<.5)===growing?0:1} 0 ${-r}z`;
}
